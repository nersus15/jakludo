// Kunci chat end-to-end per user (docs/RENCANA-E2EE-CHAT.md). Server hanya menyimpan public key dan private key
// yang sudah dibungkus. Pembukaan dan enkripsi pesan terjadi di browser.
//
// Dua mode private key:
//   'password' : dibungkus klien dengan kunci turunan dari password login. Server tidak bisa membukanya.
//   'server'   : dibungkus server (CHAT_SERVER_KEY atau data/chat-server.key) untuk user tanpa password.
//   'lost'     : password direset admin, kunci lama tidak bisa dibuka lagi. Klien membuat kunci baru.
//
// Penulisan write-through: DB dulu (runPg atau transaksi milik pemanggil), memori setelah sukses.
// Pembuatan kunci mode server dilakukan malas saat user pertama kali butuh kunci (GET /me atau public key).
'use strict';

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { runPg, runPgTransaction, persistLocalFallback, getPool, DATA_DIR } = require('../../core/db');

const SPKI_P256_BYTES = 91;          // public key ECDH P-256 format SPKI DER
const WRAPPED_MAX_BYTES = 512;       // private key PKCS8 P-256 (~138 byte) + tag AES-GCM
const IV_BYTES = 12;
const SALT_BYTES = 16;
const PBKDF2_MIN_ITERATIONS = 100000;
const PBKDF2_MAX_ITERATIONS = 10000000;
const SERVER_KEY_FILE = path.join(DATA_DIR, 'chat-server.key');

// Keadaan kunci di memori: userId -> baris kunci
const state = {
  keysByUser: new Map()
};

// Dipakai pemanggil (updateUserProfile) untuk membatalkan transaksi bila versi kunci berubah.
const CONFLICT_MESSAGE = 'Kunci chat sudah berubah. Muat ulang halaman lalu coba lagi.';

class ChatKeyConflictError extends Error {
  constructor(message = CONFLICT_MESSAGE) {
    super(message);
    this.name = 'ChatKeyConflictError';
    this.status = 409;
    this.chatKeyConflict = true;
  }
}

function isCanonicalBase64(value) {
  if (typeof value !== 'string' || value.length === 0 || value.length % 4 !== 0) return false;
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(value)) return false;
  return Buffer.from(value, 'base64').toString('base64') === value;
}

function decodedLength(value) {
  return Buffer.from(value, 'base64').length;
}

// Validasi bentuk kunci dari klien. Bentuk saja: server tidak bisa memeriksa isi yang terbungkus.
function parseOwnKeyPayload(input = {}) {
  const { publicKey, wrappedPrivateKey, wrapIv, kdfSalt, kdfIterations } = input;
  if (!isCanonicalBase64(publicKey) || decodedLength(publicKey) !== SPKI_P256_BYTES) {
    return { error: 'Public key chat tidak valid.' };
  }
  if (!isCanonicalBase64(wrappedPrivateKey) || decodedLength(wrappedPrivateKey) > WRAPPED_MAX_BYTES) {
    return { error: 'Private key chat tidak valid.' };
  }
  if (!isCanonicalBase64(wrapIv) || decodedLength(wrapIv) !== IV_BYTES) {
    return { error: 'IV kunci chat tidak valid.' };
  }
  if (!isCanonicalBase64(kdfSalt) || decodedLength(kdfSalt) !== SALT_BYTES) {
    return { error: 'Salt kunci chat tidak valid.' };
  }
  const iterations = Number(kdfIterations);
  if (!Number.isInteger(iterations) || iterations < PBKDF2_MIN_ITERATIONS || iterations > PBKDF2_MAX_ITERATIONS) {
    return { error: 'Jumlah iterasi kunci chat tidak valid.' };
  }
  return { value: { publicKey, wrappedPrivateKey, wrapIv, kdfSalt, kdfIterations: iterations } };
}

function rowFromDb(r) {
  return {
    userId: r.user_id,
    keyVersion: Number(r.key_version),
    mode: r.mode,
    publicKey: r.public_key || '',
    wrappedPrivateKey: r.wrapped_private_key || '',
    wrapIv: r.wrap_iv || '',
    kdfSalt: r.kdf_salt || null,
    kdfIterations: r.kdf_iterations == null ? null : Number(r.kdf_iterations),
    updatedAt: Number(r.updated_at)
  };
}

function getRow(userId) {
  return state.keysByUser.get(userId) || null;
}

// ==========================================
// KUNCI SERVER (mode 'server')
// ==========================================

let serverKeyCache = null;

function loadServerKey() {
  if (serverKeyCache) return serverKeyCache;
  const fromEnv = String(process.env.CHAT_SERVER_KEY || '').trim();
  if (fromEnv) {
    const buf = Buffer.from(fromEnv, 'base64');
    if (buf.length !== 32) throw new Error('CHAT_SERVER_KEY harus 32 byte dalam base64.');
    serverKeyCache = buf;
    return buf;
  }
  if (!fs.existsSync(SERVER_KEY_FILE)) {
    fs.mkdirSync(path.dirname(SERVER_KEY_FILE), { recursive: true });
    try {
      fs.writeFileSync(SERVER_KEY_FILE, crypto.randomBytes(32).toString('base64'), { mode: 0o600, flag: 'wx' });
    } catch (err) {
      if (err.code !== 'EEXIST') throw err; // proses lain membuatnya lebih dulu; baca berkas itu
    }
  }
  const buf = Buffer.from(fs.readFileSync(SERVER_KEY_FILE, 'utf8').trim(), 'base64');
  if (buf.length !== 32) throw new Error('chat-server.key rusak: harus 32 byte.');
  serverKeyCache = buf;
  return buf;
}

function wrapWithServerKey(plainBuf) {
  const iv = crypto.randomBytes(IV_BYTES);
  const cipher = crypto.createCipheriv('aes-256-gcm', loadServerKey(), iv);
  const body = Buffer.concat([cipher.update(plainBuf), cipher.final(), cipher.getAuthTag()]);
  return { wrapped: body.toString('base64'), iv: iv.toString('base64') };
}

function unwrapWithServerKey(wrappedB64, ivB64) {
  const body = Buffer.from(wrappedB64, 'base64');
  const tag = body.subarray(body.length - 16);
  const data = body.subarray(0, body.length - 16);
  const decipher = crypto.createDecipheriv('aes-256-gcm', loadServerKey(), Buffer.from(ivB64, 'base64'));
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(data), decipher.final()]);
}

// Private key mode server untuk user (dipakai klien hanya saat user sendiri login)
function serverPrivateKeyBase64(row) {
  return unwrapWithServerKey(row.wrappedPrivateKey, row.wrapIv).toString('base64');
}

// Membuat baris kunci mode server bila user belum punya. Aman dipanggil berulang dan paralel.
async function ensureServerKeyRow(userId) {
  const existing = getRow(userId);
  if (existing) return existing;

  const { publicKey, privateKey } = crypto.generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
  const publicB64 = publicKey.export({ type: 'spki', format: 'der' }).toString('base64');
  const privatePkcs8 = privateKey.export({ type: 'pkcs8', format: 'der' });
  const wrapped = wrapWithServerKey(privatePkcs8);
  const now = Date.now();

  if (getPool()) {
    await runPg(
      `INSERT INTO user_chat_keys
        (user_id, key_version, mode, public_key, wrapped_private_key, wrap_iv, kdf_salt, kdf_iterations, updated_at)
       VALUES ($1, 1, 'server', $2, $3, $4, NULL, NULL, $5)
       ON CONFLICT (user_id) DO NOTHING`,
      [userId, publicB64, wrapped.wrapped, wrapped.iv, now]
    );
    // Baca ulang dari DB: bila ada pembuat paralel, baris yang menang yang dipakai
    const { rows } = await getPool().query('SELECT * FROM user_chat_keys WHERE user_id = $1', [userId]);
    if (rows[0]) state.keysByUser.set(userId, rowFromDb(rows[0]));
    return getRow(userId);
  }

  const row = {
    userId,
    keyVersion: 1,
    mode: 'server',
    publicKey: publicB64,
    wrappedPrivateKey: wrapped.wrapped,
    wrapIv: wrapped.iv,
    kdfSalt: null,
    kdfIterations: null,
    updatedAt: now
  };
  state.keysByUser.set(userId, row);
  persistLocalFallback();
  return row;
}

// ==========================================
// BACA UNTUK KLIEN
// ==========================================

// Kunci milik user sendiri. Mode password: blob terbungkus (klien membuka). Mode server: private key (lewat TLS).
async function getOwnKeyForClient(userId) {
  const row = await ensureServerKeyRow(userId);
  const base = { keyVersion: row.keyVersion, mode: row.mode, publicKey: row.publicKey || null };
  if (row.mode === 'password') {
    return {
      ...base,
      wrappedPrivateKey: row.wrappedPrivateKey,
      wrapIv: row.wrapIv,
      kdfSalt: row.kdfSalt,
      kdfIterations: row.kdfIterations
    };
  }
  if (row.mode === 'server') {
    return { ...base, privateKey: serverPrivateKeyBase64(row) };
  }
  return { ...base, publicKey: null }; // lost
}

// Public key untuk lawan bicara. Kunci mode server dibuat malas. Mode lost tidak punya public key yang berlaku.
async function getPublicKeysFor(userIds) {
  const out = new Map();
  for (const userId of userIds) {
    const row = await ensureServerKeyRow(userId);
    out.set(userId, {
      userId,
      keyVersion: row.keyVersion,
      mode: row.mode,
      publicKey: row.mode === 'lost' ? null : row.publicKey
    });
  }
  return out;
}

// ==========================================
// TULIS
// ==========================================

// Menyimpan kunci mode password (buat baru, bungkus ulang, atau kunci baru setelah reset).
// Aturan: expectedVersion harus sama dengan versi yang tersimpan. Public key hanya boleh berganti saat 'lost'.
// Dikerjakan dalam satu transaksi bila dipanggil dari updateUserProfile lewat client: pemanggil memberi client-nya.
function planOwnKeyWrite(userId, input, expectedVersion) {
  const parsed = parseOwnKeyPayload(input);
  if (parsed.error) return { error: parsed.error, status: 400 };
  if (!Number.isInteger(expectedVersion) || expectedVersion < 1) {
    return { error: 'Versi kunci chat (expectedVersion) wajib diisi.', status: 400 };
  }
  const current = getRow(userId);
  if (current) {
    if (current.keyVersion !== expectedVersion) {
      return { error: CONFLICT_MESSAGE, status: 409 };
    }
    if (current.mode !== 'lost' && current.publicKey !== parsed.value.publicKey) {
      return { error: 'Kunci chat tidak cocok dengan kunci yang tersimpan. Muat ulang halaman.', status: 409 };
    }
  } else if (expectedVersion !== 1) {
    return { error: CONFLICT_MESSAGE, status: 409 };
  }
  return {
    row: {
      userId,
      keyVersion: current ? current.keyVersion : 1,
      mode: 'password',
      publicKey: parsed.value.publicKey,
      wrappedPrivateKey: parsed.value.wrappedPrivateKey,
      wrapIv: parsed.value.wrapIv,
      kdfSalt: parsed.value.kdfSalt,
      kdfIterations: parsed.value.kdfIterations,
      updatedAt: Date.now()
    },
    expectedVersion
  };
}

// SQL upsert bersyarat: hanya menulis bila versi dan public key masih sesuai rencana (atomik di DB).
const UPSERT_OWN_KEY_SQL = `
  INSERT INTO user_chat_keys
    (user_id, key_version, mode, public_key, wrapped_private_key, wrap_iv, kdf_salt, kdf_iterations, updated_at)
  VALUES ($1, $2, 'password', $3, $4, $5, $6, $7, $8)
  ON CONFLICT (user_id) DO UPDATE SET
    mode = 'password',
    public_key = EXCLUDED.public_key,
    wrapped_private_key = EXCLUDED.wrapped_private_key,
    wrap_iv = EXCLUDED.wrap_iv,
    kdf_salt = EXCLUDED.kdf_salt,
    kdf_iterations = EXCLUDED.kdf_iterations,
    updated_at = EXCLUDED.updated_at
  WHERE user_chat_keys.key_version = $9
    AND (user_chat_keys.mode = 'lost' OR user_chat_keys.public_key = EXCLUDED.public_key)`;

function upsertParams(row, expectedVersion) {
  return [
    row.userId,
    row.keyVersion,
    row.publicKey,
    row.wrappedPrivateKey,
    row.wrapIv,
    row.kdfSalt,
    row.kdfIterations,
    row.updatedAt,
    expectedVersion
  ];
}

// Dipanggil di dalam transaksi milik pemanggil (updateUserProfile). Melempar ChatKeyConflictError bila tidak cocok.
async function writeOwnKeyTx(client, plan) {
  const result = await client.query(UPSERT_OWN_KEY_SQL, upsertParams(plan.row, plan.expectedVersion));
  if (result.rowCount !== 1) throw new ChatKeyConflictError();
}

function applyOwnKeyToState(row) {
  state.keysByUser.set(row.userId, row);
  persistLocalFallback();
}

// Simpan dari endpoint PUT /api/chat-keys/me
async function saveOwnKey(userId, input, expectedVersion) {
  const plan = planOwnKeyWrite(userId, input, expectedVersion);
  if (plan.error) return plan;
  if (getPool()) {
    try {
      await runPgTransaction(client => writeOwnKeyTx(client, plan));
    } catch (err) {
      if (err.chatKeyConflict) return { error: err.message, status: 409 };
      throw err;
    }
  }
  applyOwnKeyToState(plan.row);
  return { row: plan.row };
}

// Admin mereset password: kunci mode password tidak bisa dibuka lagi. Versi naik supaya pesan lama
// dikenali sebagai "kunci lama". Mengembalikan SQL dan parameter untuk transaksi pemanggil.
const MARK_LOST_SQL = `
  UPDATE user_chat_keys
  SET mode = 'lost', key_version = key_version + 1, public_key = '', wrapped_private_key = '',
      wrap_iv = '', kdf_salt = NULL, kdf_iterations = NULL, updated_at = $2
  WHERE user_id = $1 AND mode = 'password'`;

async function markLostTx(client, userId) {
  await client.query(MARK_LOST_SQL, [userId, Date.now()]);
}

function markLostInState(userId) {
  const row = getRow(userId);
  if (!row || row.mode !== 'password') return;
  state.keysByUser.set(userId, {
    ...row,
    mode: 'lost',
    keyVersion: row.keyVersion + 1,
    publicKey: '',
    wrappedPrivateKey: '',
    wrapIv: '',
    kdfSalt: null,
    kdfIterations: null,
    updatedAt: Date.now()
  });
}

function forgetUserInState(userId) {
  state.keysByUser.delete(userId);
}

// ==========================================
// STATE SLICE (persistensi lokal dan hidrasi PostgreSQL)
// ==========================================

const stateSlice = {
  name: 'chatKeys',
  dump: () => ({
    keys: Array.from(state.keysByUser.values()).map(row => ({ ...row }))
  }),
  load: dump => {
    for (const row of dump.keys || []) state.keysByUser.set(row.userId, row);
  },
  fetch: activePool => activePool.query('SELECT * FROM user_chat_keys'),
  apply: res => {
    state.keysByUser.clear();
    for (const r of res.rows) state.keysByUser.set(r.user_id, rowFromDb(r));
  }
};

module.exports = {
  stateSlice,
  ChatKeyConflictError,
  parseOwnKeyPayload,
  ensureServerKeyRow,
  getOwnKeyForClient,
  getPublicKeysFor,
  getRow,
  saveOwnKey,
  planOwnKeyWrite,
  writeOwnKeyTx,
  applyOwnKeyToState,
  markLostTx,
  markLostInState,
  forgetUserInState,
  // untuk tes dan pemakai kunci server lain (tidak diekspor ke modul lain selain users/index.js)
  _internal: { loadServerKey, wrapWithServerKey, unwrapWithServerKey, SERVER_KEY_FILE }
};
