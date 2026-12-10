// Fasad database JakLudo. Pool, antrean query, dan registri state ada di core/db; snapshot room di
// core/rooms; leaderboard, toko, dan pembayaran di modul masing-masing. File ini tinggal memegang
// user, password, verifikasi email, profil, referral, admin user, dan sesi (langkah berikutnya),
// serta menyusun semua potongan state saat dimuat (bagian PENYUSUNAN). Fungsi baru tidak masuk sini.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { promisify } = require('util');
const { Pool } = require('pg');
const {
  getPoolConfig,
  ensureDatabaseExists,
  runSchemaMigrations,
  migrateSqliteToPostgres,
  migrateLegacyJsonToPostgres,
  readSqliteDatabase
} = require('./migrate');
const core = require('./core/db');
const rooms = require('./core/rooms/snapshot');
const leaderboard = require('./modules/leaderboard');
const shop = require('./modules/shop');
const payments = require('./modules/payments');

const { DATA_DIR, DB_FILE, LOCAL_STATE_FILE } = core;
const { execPg, execPgTransaction, persistLocalFallback, getPool } = core;

const scrypt = promisify(crypto.scrypt);

const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 hari
const REFERRAL_REWARD_COINS = 50; // Hadiah 50 coins saat kode referral digunakan oleh pendaftar baru

// Keadaan user, sesi, dan referral di memori (potongan state milik fasad ini)
const state = {
  usersById: new Map(),       // id -> { id, username, name, passwordHash, authType, avatar, email, googleId, createdAt, referralCode, referredBy }
  usersByUsername: new Map(), // lower(username) -> id
  usersByGoogleId: new Map(), // googleId -> id
  usersByEmail: new Map(),    // lower(email) -> id
  usersByReferralCode: new Map(), // upper(referralCode) -> id
  sessions: new Map(),        // tokenHash -> { tokenHash, userId, createdAt, expiresAt }
  referrals: new Map(),       // id -> referral record
  referralsByReferrer: new Map() // referrerId -> Array of referral records
};

let initPromise = null;

const hashToken = token => crypto.createHash('sha256').update(token).digest('hex');


function getAdminUsernameSet() {
  const raw = process.env.ADMIN_USERNAMES || 'admin';
  return new Set(
    raw
      .split(',')
      .map(s => s.trim().toLowerCase())
      .filter(Boolean)
  );
}

function resolveUserRole(role, username) {
  if (role === 'admin') return 'admin';
  const uname = String(username || '').trim().toLowerCase();
  if (uname && getAdminUsernameSet().has(uname)) return 'admin';
  return 'player';
}

function isUserAdmin(userOrRow) {
  if (!userOrRow) return false;
  return resolveUserRole(userOrRow.role, userOrRow.username) === 'admin';
}

function generateUniqueReferralCode() {
  for (let i = 0; i < 500; i++) {
    const code = String(crypto.randomInt(100000, 1000000));
    if (!state.usersByReferralCode.has(code)) {
      return code;
    }
  }
  return String(Date.now()).slice(-6);
}

function findUserByReferralCode(code) {
  if (!code || typeof code !== 'string') return null;
  const clean = code.trim().toUpperCase();
  const id = state.usersByReferralCode.get(clean);
  return id ? findUserById(id) : null;
}

function recordReferralInState(ref) {
  if (!ref || !ref.id) return;
  const normalized = {
    id: ref.id,
    referrerId: ref.referrerId || ref.referrer_id,
    referredUserId: ref.referredUserId || ref.referred_user_id,
    referralCode: (ref.referralCode || ref.referral_code || '').toUpperCase(),
    rewardPoints: Number(ref.rewardPoints || ref.reward_points || REFERRAL_REWARD_COINS),
    createdAt: ref.createdAt || ref.created_at || new Date().toISOString()
  };
  state.referrals.set(normalized.id, normalized);
  if (!state.referralsByReferrer.has(normalized.referrerId)) {
    state.referralsByReferrer.set(normalized.referrerId, []);
  }
  const arr = state.referralsByReferrer.get(normalized.referrerId);
  if (!arr.some(r => r.id === normalized.id)) {
    arr.push(normalized);
  }
}

function setUserInState(u) {
  let referralCode = u.referralCode || u.referral_code || null;
  if (!referralCode && u.username) {
    referralCode = generateUniqueReferralCode();
  }
  const referredBy = u.referredBy || u.referred_by || null;
  const row = {
    id: u.id,
    username: u.username,
    name: u.name || u.username,
    passwordHash: u.passwordHash ?? u.password_hash ?? null,
    authType: u.authType || u.auth_type || 'password',
    avatar: u.avatar || null,
    email: u.email || null,
    googleId: u.googleId || u.google_id || null,
    role: resolveUserRole(u.role, u.username),
    referralCode,
    referredBy,
    emailVerified:
      u.emailVerified !== undefined
        ? Boolean(u.emailVerified)
        : u.email_verified !== undefined
        ? Boolean(u.email_verified)
        : true,
    emailVerifiedAt: u.emailVerifiedAt ?? u.email_verified_at ?? null,
    emailVerificationTokenHash: u.emailVerificationTokenHash ?? u.email_verification_token_hash ?? null,
    emailVerificationExpiresAt: u.emailVerificationExpiresAt ?? u.email_verification_expires_at ?? null,
    emailVerificationSentAt: u.emailVerificationSentAt ?? u.email_verification_sent_at ?? null,
    createdAt: u.createdAt || u.created_at || new Date().toISOString()
  };
  state.usersById.set(row.id, row);
  state.usersByUsername.set(row.username.toLowerCase(), row.id);
  if (row.googleId) {
    state.usersByGoogleId.set(String(row.googleId), row.id);
  }
  if (row.email) {
    state.usersByEmail.set(String(row.email).toLowerCase(), row.id);
  }
  if (referralCode) {
    state.usersByReferralCode.set(referralCode.toUpperCase(), row.id);
  }
}

// ==========================================
// PENYUSUNAN STATE
// ==========================================

// Slice user dan sesi milik fasad ini. Potongan lain didaftarkan oleh modul pemiliknya.
// Urutan pendaftaran = urutan memuat jakludo-state.json (kunci ditulis dalam urutan tetap oleh core/db).
const usersSlice = {
  name: 'users',
  dump: () => ({
    users: Array.from(state.usersById.values()),
    referrals: Array.from(state.referrals.values())
  }),
  load: dump => {
    for (const u of dump.users || []) setUserInState(u);
    for (const ref of dump.referrals || []) recordReferralInState(ref);
  },
  fetch: activePool => Promise.all([
    activePool.query('SELECT * FROM users'),
    activePool.query('SELECT * FROM referrals ORDER BY created_at ASC').catch(() => ({ rows: [] }))
  ]),
  apply: ([usersRes, refRes]) => {
    state.usersById.clear();
    state.usersByUsername.clear();
    state.usersByEmail.clear();
    state.usersByGoogleId.clear();
    state.usersByReferralCode.clear();
    state.referrals.clear();
    state.referralsByReferrer.clear();
    for (const r of usersRes.rows) setUserInState(r);
    for (const r of refRes.rows || []) recordReferralInState(r);
  }
};

const sessionsSlice = {
  name: 'sessions',
  dump: () => ({ sessions: Array.from(state.sessions.values()) }),
  load: dump => {
    for (const s of dump.sessions || []) {
      if (s.expiresAt > Date.now()) state.sessions.set(s.tokenHash, s);
    }
  },
  fetch: activePool => activePool.query(
    'SELECT token_hash, user_id, created_at, expires_at FROM sessions WHERE expires_at > $1',
    [Date.now()]
  ),
  apply: res => {
    state.sessions.clear();
    for (const r of res.rows) {
      state.sessions.set(r.token_hash, {
        tokenHash: r.token_hash,
        userId: r.user_id,
        createdAt: Number(r.created_at),
        expiresAt: Number(r.expires_at)
      });
    }
  }
};

core.registerStateSlice(usersSlice);
core.registerStateSlice(shop.stateSlice);
core.registerStateSlice(sessionsSlice);
core.registerStateSlice(leaderboard.stateSlice);
core.registerStateSlice(rooms.stateSlice);
core.registerStateSlice(payments.stateSlice);

// Dependensi ke data user disuntik sekali; modul domain tidak mengimpor db.js
leaderboard.bindUsers({ findUserById, isUserAdmin, resolveUserRole, sanitizeUser });
shop.bindUsers({ findUserById, sanitizeUser });
payments.bindUsers({ findUserById, sanitizeUser });

// Hidrator store game lama. Dimuat saat dipanggil, berurutan setelah slice di atas.
core.registerHydrator(() => require('./social/store').hydrateFromPostgres());
core.registerHydrator(() => require('./quiz/store').hydrateFromPostgres());
core.registerHydrator(() => require('./chess/store').hydrateFromPostgres());
core.registerHydrator(() => require('./snakes/store').hydrateFromPostgres());
core.registerHydrator(() => require('./economy/store').hydrateFromPostgres());
core.registerHydrator(() => require('./email/queue').hydrateFromPostgres());
core.registerHydrator(() => require('./email/unsubscribe').hydrateFromPostgres());
core.registerHydrator(() => require('./weeklyRewards/store').hydrateFromPostgres());
core.registerHydrator(() => require('./echo/store').hydrateFromPostgres());

// Impor dari JSON lama atau SQLite lokal untuk kebutuhan offline/test
function bootstrapLocalState() {
  core.seedDefaults();

  if (fs.existsSync(LOCAL_STATE_FILE)) {
    try {
      const dump = JSON.parse(fs.readFileSync(LOCAL_STATE_FILE, 'utf8'));
      core.loadLocalDump(dump);
    } catch {
      // Abaikan jika gagal dibaca
    }
  }

  // Cek juga file SQLite (jakludo.db) jika ada
  if (fs.existsSync(DB_FILE)) {
    try {
      const sq = readSqliteDatabase(DB_FILE);
      if (sq) {
        for (const u of sq.users) {
          setUserInState(u);
          if (Number(u.shield_count) > 0) shop.setItemInState(u.id, 'blackholeShield', Number(u.shield_count));
          if (Number(u.force_return_count) > 0) shop.setItemInState(u.id, 'forceReturn', Number(u.force_return_count));
        }
        for (const it of sq.user_items) shop.setItemInState(it.user_id, it.item_id, it.quantity);
        for (const s of sq.sessions) {
          if (Number(s.expires_at) > Date.now()) {
            state.sessions.set(s.token_hash, {
              tokenHash: s.token_hash,
              userId: s.user_id,
              createdAt: Number(s.created_at),
              expiresAt: Number(s.expires_at)
            });
          }
        }
        for (const e of sq.leaderboard) {
          leaderboard.putEntry({
            userId: e.user_id,
            username: e.username,
            name: e.name || e.username,
            avatar: e.avatar || null,
            wins: Number(e.wins || 0),
            matchesPlayed: Number(e.matches_played || 0),
            points: Number(e.points || 0),
            authType: e.auth_type || 'password'
          });
        }
        for (const r of sq.rooms) {
          try {
            const parsed = typeof r.state === 'string' ? JSON.parse(r.state) : r.state;
            rooms.putRoomInState(r.code, { code: r.code, state: parsed, updatedAt: Number(r.updated_at) });
          } catch {}
        }
      }
    } catch {}
  }

  // Impor file JSON generasi pertama (users.json, sessions.json, leaderboard.json)
  const files = {
    users: path.join(DATA_DIR, 'users.json'),
    sessions: path.join(DATA_DIR, 'sessions.json'),
    leaderboard: path.join(DATA_DIR, 'leaderboard.json')
  };
  if (!Object.values(files).some(f => fs.existsSync(f))) return;

  const load = (file, fallback) => {
    if (!fs.existsSync(file)) return fallback;
    const content = fs.readFileSync(file, 'utf8').trim();
    if (!content) return fallback;
    try {
      return JSON.parse(content);
    } catch (err) {
      throw new Error(`[DB FATAL] ${file} tidak valid (${err.message}). Perbaiki/pulihkan file ini agar data bisa dipindahkan.`);
    }
  };
  const users = load(files.users, []);
  const sessions = load(files.sessions, {});
  const leaderboardRows = load(files.leaderboard, []);

  for (const u of users) {
    setUserInState(u);
    for (const [itemId, qty] of Object.entries(u.inventory || {})) {
      if (qty > 0) shop.setItemInState(u.id, itemId, qty);
    }
  }
  for (const [token, s] of Object.entries(sessions)) {
    if (s && state.usersById.has(s.userId) && s.expiresAt > Date.now()) {
      const th = hashToken(token);
      state.sessions.set(th, { tokenHash: th, userId: s.userId, createdAt: s.createdAt || Date.now(), expiresAt: s.expiresAt });
    }
  }
  for (const e of leaderboardRows) {
    if (!e.userId || !e.username) continue;
    leaderboard.putEntry({
      userId: e.userId,
      username: e.username,
      name: e.name || e.username,
      avatar: e.avatar || null,
      wins: e.wins || 0,
      matchesPlayed: e.matchesPlayed || 0,
      points: e.points || 0,
      authType: e.authType || 'player'
    });
  }

  const stamp = Date.now();
  for (const file of Object.values(files)) {
    if (fs.existsSync(file)) fs.renameSync(file, `${file}.migrated-${stamp}`);
  }
  persistLocalFallback();
  console.log(`[DB] Data JSON lama dimigrasikan: ${users.length} user, ${leaderboardRows.length} baris leaderboard.`);
}

// Inisialisasi koneksi PostgreSQL, jalankan migrasi skema & migrasi data SQLite otomatis, lalu muat state
async function init(options = {}) {
  if (core.isInitialized() && !options.force) return;
  if (initPromise && !options.force) return initPromise;

  initPromise = (async () => {
    core.reopen();
    const customPool = options.pool || null;
    const poolConfig = customPool ? null : getPoolConfig(options.env || process.env);

    if (customPool || poolConfig) {
      if (!customPool && poolConfig) {
        await ensureDatabaseExists(poolConfig);
      }
      const activePool = customPool || new Pool(poolConfig);
      core.attachPool(activePool);
      activePool.on('error', err => console.error('[PG POOL ERROR]', err.message));

      await runSchemaMigrations(activePool);
      await migrateLegacyJsonToPostgres(activePool, DATA_DIR);
      if (fs.existsSync(DB_FILE)) {
        await migrateSqliteToPostgres(activePool, { sqliteFile: DB_FILE, renameAfter: true });
      }
      await core.hydrate(activePool);
      console.log(`[PG] Terhubung ke PostgreSQL (${state.usersById.size} user, ${leaderboard.countEntries()} leaderboard, ${rooms.countRooms()} room aktif).`);
    } else {
      console.warn('[DB] DATABASE_URL belum diset; berjalan dengan penyimpanan lokal di', DATA_DIR);
    }

    core.markInitialized();
  })();

  return initPromise;
}

// Jalankan bootstrap lokal sinkron saat modul di-require agar unit test langsung siap
bootstrapLocalState();



function buildUserObject(row) {
  if (!row) return null;
  return {
    id: row.id,
    username: row.username,
    name: row.name,
    passwordHash: row.passwordHash,
    authType: row.authType,
    avatar: row.avatar,
    email: row.email || undefined,
    googleId: row.googleId || undefined,
    role: resolveUserRole(row.role, row.username),
    adminPermissions: Array.isArray(row.adminPermissions) ? row.adminPermissions : undefined,
    referralCode: row.referralCode,
    referredBy: row.referredBy,
    emailVerified: row.emailVerified !== false,
    emailVerifiedAt: row.emailVerifiedAt || null,
    createdAt: row.createdAt,
    inventory: shop.getUserItems(row.id)
  };
}

function findUserById(id) {
  if (typeof id !== 'string') return null;
  const row = state.usersById.get(id);
  if (row) return buildUserObject(row);
  if (id.startsWith('bot_')) {
    const botProfileMap = {
      bot_quiz_rex: { name: 'Rian Pratama', username: 'rian_pratama', avatar: '1' },
      bot_quiz_luna: { name: 'Nadia Safitri', username: 'nadiasafitri', avatar: '2' },
      bot_quiz_blaze: { name: 'Dimas Setiawan', username: 'dimas_stw', avatar: '3' },
      bot_quiz_terra: { name: 'Citra Kirana', username: 'citrakirana', avatar: '4' },
      bot_quiz_flora: { name: 'Reza Aditya', username: 'reza_aditya', avatar: '5' },
      bot_quiz_frosty: { name: 'Indah Permata', username: 'indah_prm', avatar: '6' },
      bot_quiz_budi: { name: 'Budi Santoso', username: 'budi_santoso', avatar: '1' },
      bot_quiz_alya: { name: 'Alya Putri', username: 'alya_putri', avatar: '2' },
      bot_quiz_fajar: { name: 'Fajar Nugraha', username: 'fajar_nugraha', avatar: '3' },
      bot_quiz_sitir: { name: 'Siti Rahma', username: 'siti_rahma', avatar: '4' },
      bot_quiz_kevin: { name: 'Kevin Wijaya', username: 'kevin_wijaya', avatar: '5' },
      bot_quiz_dewi: { name: 'Dewi Lestari', username: 'dewi_lestari', avatar: '6' }
    };
    const mapped = botProfileMap[id];
    const rawName = id.replace(/^bot_(quiz_)?/, '');
    const cleanName = rawName.charAt(0).toUpperCase() + rawName.slice(1);
    return {
      id,
      username: mapped?.username || id,
      name: mapped?.name || cleanName || 'Pemain',
      passwordHash: '',
      authType: 'bot',
      avatar: mapped?.avatar || '1',
      createdAt: Date.now(),
      inventory: {}
    };
  }
  return null;
}

function findUserByUsername(username) {
  if (!username) return null;
  const id = state.usersByUsername.get(String(username).toLowerCase());
  return id ? findUserById(id) : null;
}

function findUserByGoogleId(googleId) {
  if (!googleId) return null;
  const id = state.usersByGoogleId.get(String(googleId));
  return id ? findUserById(id) : null;
}

function findUserByEmail(email) {
  if (!email) return null;
  const id = state.usersByEmail.get(String(email).toLowerCase());
  return id ? findUserById(id) : null;
}

// ==========================================
// STANDARD KEAMANAN PASSWORD & VALIDASI
// ==========================================

function validateUsername(username) {
  if (!username || typeof username !== 'string') {
    return { valid: false, message: 'Username wajib diisi.' };
  }
  const clean = username.trim();
  if (clean.length < 3 || clean.length > 20) {
    return { valid: false, message: 'Username harus memiliki panjang 3-20 karakter.' };
  }
  if (!/^[a-zA-Z0-9_]+$/.test(clean)) {
    return { valid: false, message: 'Username hanya boleh berisi huruf, angka, dan underscore (_).' };
  }
  return { valid: true, cleanUsername: clean };
}

function validateEmail(email) {
  if (!email || typeof email !== 'string' || !email.trim()) {
    return { valid: false, message: 'Email wajib diisi.' };
  }
  const clean = email.trim().toLowerCase();
  if (clean.length > 254) {
    return { valid: false, message: 'Email maksimal 254 karakter.' };
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(clean)) {
    return { valid: false, message: 'Format email tidak valid.' };
  }
  return { valid: true, cleanEmail: clean };
}

function validatePassword(password) {
  if (!password || typeof password !== 'string') {
    return { valid: false, message: 'Password wajib diisi.' };
  }
  if (password.length < 8) {
    return { valid: false, message: 'Password minimal 8 karakter.' };
  }
  if (password.length > 128) {
    return { valid: false, message: 'Password maksimal 128 karakter.' };
  }
  if (!/[a-z]/.test(password)) {
    return { valid: false, message: 'Password harus mengandung minimal 1 huruf kecil.' };
  }
  if (!/[A-Z]/.test(password)) {
    return { valid: false, message: 'Password harus mengandung minimal 1 huruf besar.' };
  }
  if (!/[0-9]/.test(password)) {
    return { valid: false, message: 'Password harus mengandung minimal 1 angka.' };
  }
  if (!/[!@#$%^&*()_+\-=\[\]{};':"\\|,.<>\/?~`]/.test(password)) {
    return { valid: false, message: 'Password harus mengandung minimal 1 karakter spesial/simbol (@#$% dll).' };
  }
  return { valid: true };
}

async function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const derivedKey = await scrypt(password, salt, 64);
  return `scrypt:${salt}:${derivedKey.toString('hex')}`;
}

async function verifyPassword(password, storedHash) {
  try {
    const [algorithm, salt, originalKeyHex] = String(storedHash).split(':');
    if (algorithm !== 'scrypt' || !salt || !originalKeyHex) return false;
    const derivedKey = await scrypt(password, salt, 64);
    const originalKey = Buffer.from(originalKeyHex, 'hex');
    if (originalKey.length !== derivedKey.length) return false;
    return crypto.timingSafeEqual(derivedKey, originalKey);
  } catch (err) {
    console.error('Password verify error:', err);
    return false;
  }
}

// ==========================================
// MANAJEMEN USER & VERIFIKASI EMAIL
// ==========================================

const EMAIL_VERIFICATION_TTL_MS = 24 * 60 * 60 * 1000;
const EMAIL_VERIFICATION_RESEND_COOLDOWN_MS = 60 * 1000;

function isEmailVerificationRequired() {
  const flag = String(process.env.REQUIRE_EMAIL_VERIFICATION || '').trim().toLowerCase();
  if (flag === '0' || flag === 'false') return false;
  if (flag === '1' || flag === 'true') return true;
  return process.env.NODE_ENV !== 'test';
}

function maskEmail(email) {
  const clean = String(email || '').trim().toLowerCase();
  const at = clean.indexOf('@');
  if (at <= 0) return clean;
  const local = clean.slice(0, at);
  const domain = clean.slice(at + 1);
  const visible = local.slice(0, Math.min(2, local.length));
  return `${visible}***@${domain}`;
}

function createVerificationTokenRecord(nowMs = Date.now()) {
  const rawToken = crypto.randomBytes(32).toString('hex');
  return {
    rawToken,
    tokenHash: hashToken(rawToken),
    expiresAt: new Date(nowMs + EMAIL_VERIFICATION_TTL_MS).toISOString(),
    sentAt: new Date(nowMs).toISOString()
  };
}

function timingSafeHexEqual(a, b) {
  const strA = String(a || '');
  const strB = String(b || '');
  if (!strA || strA.length !== strB.length) return false;
  try {
    return crypto.timingSafeEqual(Buffer.from(strA, 'utf8'), Buffer.from(strB, 'utf8'));
  } catch {
    return false;
  }
}

async function registerUser({ username, email, password, name, referralCode, requireEmailVerification }) {
  const userValid = validateUsername(username);
  if (!userValid.valid) return { error: userValid.message };

  const emailValid = validateEmail(email);
  if (!emailValid.valid) return { error: emailValid.message };

  const passValid = validatePassword(password);
  if (!passValid.valid) return { error: passValid.message };

  if (findUserByUsername(userValid.cleanUsername)) {
    return { error: 'Username sudah digunakan, silakan pilih username lain.' };
  }
  if (findUserByEmail(emailValid.cleanEmail)) {
    return { error: 'Email sudah terdaftar, silakan gunakan email lain.' };
  }

  let referrer = null;
  let cleanRefCode = null;
  if (referralCode && typeof referralCode === 'string') {
    cleanRefCode = referralCode.trim().toUpperCase();
    if (cleanRefCode) {
      referrer = findUserByReferralCode(cleanRefCode);
      if (!referrer) {
        return { error: 'Kode referral tidak valid atau tidak ditemukan.' };
      }
      if (referrer.username.toLowerCase() === userValid.cleanUsername.toLowerCase()) {
        return { error: 'Tidak dapat menggunakan kode referral milik sendiri.' };
      }
    }
  }

  const passwordHash = await hashPassword(password);
  // Cek ulang setelah proses scrypt async selesai untuk mencegah pendaftaran ganda bersamaan
  if (findUserByUsername(userValid.cleanUsername)) {
    return { error: 'Username sudah digunakan, silakan pilih username lain.' };
  }
  if (findUserByEmail(emailValid.cleanEmail)) {
    return { error: 'Email sudah terdaftar, silakan gunakan email lain.' };
  }

  const displayName = (typeof name === 'string' ? name.trim().slice(0, 18) : '') || userValid.cleanUsername;
  const id = 'user_' + crypto.randomUUID();
  const createdAt = new Date().toISOString();
  const myReferralCode = generateUniqueReferralCode();
  const referredByUserId = referrer ? referrer.id : null;
  const mustVerify =
    requireEmailVerification !== undefined ? Boolean(requireEmailVerification) : isEmailVerificationRequired();
  const verif = mustVerify ? createVerificationTokenRecord() : null;
  const emailVerified = !mustVerify;
  const emailVerifiedAt = mustVerify ? null : createdAt;

  if (getPool()) {
    try {
      await execPgTransaction(async client => {
        await client.query(
          `INSERT INTO users (
             id, username, name, password_hash, auth_type, avatar, email, created_at, referral_code, referred_by,
             email_verified, email_verified_at, email_verification_token_hash, email_verification_expires_at, email_verification_sent_at
           )
           VALUES ($1, $2, $3, $4, 'password', '🎯', $5, $6, $7, $8, $9, $10, $11, $12, $13)`,
          [
            id,
            userValid.cleanUsername,
            displayName,
            passwordHash,
            emailValid.cleanEmail,
            createdAt,
            myReferralCode,
            referredByUserId,
            emailVerified,
            emailVerifiedAt,
            verif ? verif.tokenHash : null,
            verif ? verif.expiresAt : null,
            verif ? verif.sentAt : null
          ]
        );
        await leaderboard.insertStarterRowTx(client, {
          id,
          username: userValid.cleanUsername,
          name: displayName,
          avatar: '🎯',
          points: leaderboard.STARTER_POINTS,
          authType: 'password'
        });
        if (referrer) {
          const refId = 'ref_' + crypto.randomUUID();
          await client.query(
            `INSERT INTO referrals (id, referrer_id, referred_user_id, referral_code, reward_points, created_at)
             VALUES ($1, $2, $3, $4, $5, $6)
             ON CONFLICT (referred_user_id) DO NOTHING`,
            [refId, referrer.id, id, cleanRefCode, REFERRAL_REWARD_COINS, createdAt]
          );
          await leaderboard.addPointsTx(client, referrer.id, REFERRAL_REWARD_COINS);
        }
      });
    } catch (err) {
      if (String(err.code) === '23505' || String(err.message).includes('unique')) {
        const detail = `${err.constraint || ''} ${err.detail || ''} ${err.message || ''}`.toLowerCase();
        if (detail.includes('email')) {
          return { error: 'Email sudah terdaftar, silakan gunakan email lain.' };
        }
        if (detail.includes('username')) {
          return { error: 'Username sudah digunakan, silakan pilih username lain.' };
        }
        return { error: 'Username atau email sudah digunakan.' };
      }
      throw err;
    }
  }

  setUserInState({
    id,
    username: userValid.cleanUsername,
    name: displayName,
    passwordHash,
    authType: 'password',
    avatar: '🎯',
    email: emailValid.cleanEmail,
    createdAt,
    referralCode: myReferralCode,
    referredBy: referredByUserId,
    emailVerified,
    emailVerifiedAt,
    emailVerificationTokenHash: verif ? verif.tokenHash : null,
    emailVerificationExpiresAt: verif ? verif.expiresAt : null,
    emailVerificationSentAt: verif ? verif.sentAt : null
  });
  leaderboard.putEntry({
    userId: id,
    username: userValid.cleanUsername,
    name: displayName,
    avatar: '🎯',
    wins: 0,
    matchesPlayed: 0,
    points: leaderboard.STARTER_POINTS,
    authType: 'password'
  });

  if (referrer) {
    const refRecord = {
      id: 'ref_' + crypto.randomUUID(),
      referrerId: referrer.id,
      referredUserId: id,
      referralCode: cleanRefCode,
      rewardPoints: REFERRAL_REWARD_COINS,
      createdAt
    };
    recordReferralInState(refRecord);
    const referrerEntry = leaderboard.getEntry(referrer.id);
    if (referrerEntry) {
      referrerEntry.points += REFERRAL_REWARD_COINS;
    }
  }

  persistLocalFallback();

  if (mustVerify) {
    return {
      user: sanitizeUser(findUserById(id)),
      token: null,
      requiresEmailVerification: true,
      verificationToken: verif.rawToken,
      verificationExpiresAt: verif.expiresAt
    };
  }

  return {
    user: sanitizeUser(findUserById(id)),
    token: createSession(id),
    requiresEmailVerification: false
  };
}

async function loginUser({ username, password }) {
  if (typeof username !== 'string' || typeof password !== 'string' || !username || !password) {
    return { error: 'Username dan password wajib diisi.' };
  }

  const user = findUserByUsername(username.trim());
  if (!user || !user.passwordHash) {
    return { error: 'Username atau password salah.' };
  }
  if (!(await verifyPassword(password, user.passwordHash))) {
    return { error: 'Username atau password salah.' };
  }
  if (user.authType === 'password' && user.emailVerified === false) {
    return {
      error: 'Email akun kamu belum diverifikasi. Silakan cek kotak masuk email atau kirim ulang tautan verifikasi.',
      code: 'EMAIL_NOT_VERIFIED',
      requiresEmailVerification: true,
      email: user.email,
      maskedEmail: maskEmail(user.email)
    };
  }
  return { user: sanitizeUser(user), token: createSession(user.id) };
}

async function verifyUserEmailByToken(rawToken) {
  const token = typeof rawToken === 'string' ? rawToken.trim().toLowerCase() : '';
  if (!/^[a-f0-9]{64}$/.test(token)) {
    return { error: 'Tautan verifikasi tidak valid.', code: 'INVALID_VERIFICATION_TOKEN' };
  }
  const incomingHash = hashToken(token);
  let matchedUser = null;
  for (const u of state.usersById.values()) {
    if (u.emailVerificationTokenHash && timingSafeHexEqual(u.emailVerificationTokenHash, incomingHash)) {
      matchedUser = u;
      break;
    }
  }
  if (!matchedUser) {
    return { error: 'Tautan verifikasi tidak valid atau sudah pernah digunakan.', code: 'INVALID_VERIFICATION_TOKEN' };
  }
  if (matchedUser.emailVerified === true) {
    return { user: sanitizeUser(findUserById(matchedUser.id)), token: createSession(matchedUser.id), alreadyVerified: true };
  }
  const expiresMs = matchedUser.emailVerificationExpiresAt ? Date.parse(matchedUser.emailVerificationExpiresAt) : 0;
  if (!Number.isFinite(expiresMs) || Date.now() > expiresMs) {
    return {
      error: 'Tautan verifikasi sudah kedaluwarsa. Silakan kirim ulang tautan verifikasi baru.',
      code: 'EXPIRED_VERIFICATION_TOKEN',
      email: matchedUser.email,
      maskedEmail: maskEmail(matchedUser.email)
    };
  }

  const nowIso = new Date().toISOString();
  matchedUser.emailVerified = true;
  matchedUser.emailVerifiedAt = nowIso;
  matchedUser.emailVerificationTokenHash = null;
  matchedUser.emailVerificationExpiresAt = null;

  if (getPool()) {
    await execPg(
      `UPDATE users
       SET email_verified = TRUE,
           email_verified_at = $1,
           email_verification_token_hash = NULL,
           email_verification_expires_at = NULL
       WHERE id = $2`,
      [nowIso, matchedUser.id]
    );
  }
  persistLocalFallback();

  return {
    user: sanitizeUser(findUserById(matchedUser.id)),
    token: createSession(matchedUser.id),
    alreadyVerified: false
  };
}

async function issueNewEmailVerificationToken(identifier, { cooldownMs = EMAIL_VERIFICATION_RESEND_COOLDOWN_MS } = {}) {
  const clean = typeof identifier === 'string' ? identifier.trim().toLowerCase() : '';
  if (!clean) {
    return { error: 'Email atau username wajib diisi.' };
  }
  const userId = clean.includes('@') ? state.usersByEmail.get(clean) : state.usersByUsername.get(clean);
  const row = userId ? state.usersById.get(userId) : null;
  if (!row) {
    return { notFound: true };
  }
  if (row.emailVerified !== false) {
    return { alreadyVerified: true };
  }
  if (!row.email) {
    return { error: 'Akun ini belum memiliki alamat email.' };
  }

  const nowMs = Date.now();
  const sentMs = row.emailVerificationSentAt ? Date.parse(row.emailVerificationSentAt) : 0;
  if (Number.isFinite(sentMs) && sentMs > 0 && nowMs - sentMs < cooldownMs) {
    const retryAfterSeconds = Math.max(1, Math.ceil((cooldownMs - (nowMs - sentMs)) / 1000));
    return {
      cooldown: true,
      retryAfterSeconds,
      email: row.email,
      maskedEmail: maskEmail(row.email)
    };
  }

  const verif = createVerificationTokenRecord(nowMs);
  row.emailVerificationTokenHash = verif.tokenHash;
  row.emailVerificationExpiresAt = verif.expiresAt;
  row.emailVerificationSentAt = verif.sentAt;

  if (getPool()) {
    await execPg(
      `UPDATE users
       SET email_verification_token_hash = $1,
           email_verification_expires_at = $2,
           email_verification_sent_at = $3
       WHERE id = $4`,
      [verif.tokenHash, verif.expiresAt, verif.sentAt, row.id]
    );
  }
  persistLocalFallback();

  return {
    user: sanitizeUser(findUserById(row.id)),
    email: row.email,
    maskedEmail: maskEmail(row.email),
    verificationToken: verif.rawToken,
    verificationExpiresAt: verif.expiresAt
  };
}

async function loginOrRegisterGoogleUser({ googleId, email, name, avatar, referralCode }) {
  if (!googleId && !email) {
    return { error: 'Identitas akun Google tidak lengkap.' };
  }

  // 1. Cek apakah user sudah pernah terdaftar dengan Google ID ini
  if (googleId) {
    const existingByGoogleId = findUserByGoogleId(googleId);
    if (existingByGoogleId) {
      return { user: sanitizeUser(existingByGoogleId), token: createSession(existingByGoogleId.id) };
    }
  }

  // 2. Cek apakah ada akun yang terdaftar dengan email yang sama (link akun & verifikasi email via Google)
  if (email) {
    const cleanEmail = String(email).trim().toLowerCase();
    const existingId = state.usersByEmail.get(cleanEmail);
    const row = existingId ? state.usersById.get(existingId) : null;
    if (row) {
      let changed = false;
      if (googleId && !row.googleId) {
        row.googleId = String(googleId);
        state.usersByGoogleId.set(String(googleId), row.id);
        changed = true;
      }
      if (row.emailVerified === false) {
        row.emailVerified = true;
        row.emailVerifiedAt = new Date().toISOString();
        row.emailVerificationTokenHash = null;
        row.emailVerificationExpiresAt = null;
        changed = true;
      }
      if (changed) {
        if (getPool()) {
          await execPg(
            `UPDATE users
             SET google_id = COALESCE(google_id, $1),
                 email_verified = TRUE,
                 email_verified_at = COALESCE(email_verified_at, $2),
                 email_verification_token_hash = NULL,
                 email_verification_expires_at = NULL
             WHERE id = $3`,
            [googleId ? String(googleId) : null, row.emailVerifiedAt || new Date().toISOString(), row.id]
          );
        }
        persistLocalFallback();
      }
      return { user: sanitizeUser(findUserById(row.id)), token: createSession(row.id) };
    }
  }

  // 3. User baru: buat username yang unik
  let referrer = null;
  let cleanRefCode = null;
  if (referralCode && typeof referralCode === 'string') {
    cleanRefCode = referralCode.trim().toUpperCase();
    if (cleanRefCode) {
      referrer = findUserByReferralCode(cleanRefCode);
    }
  }

  const rawBase = (email ? email.split('@')[0] : '') || (name || 'player');
  let cleanUsername = rawBase.toLowerCase().replace(/[^a-z0-9_]/g, '').slice(0, 15);
  if (cleanUsername.length < 3) cleanUsername = 'player_' + crypto.randomInt(100, 999);

  let finalUsername = cleanUsername;
  let counter = 1;
  while (findUserByUsername(finalUsername)) {
    const suffix = String(counter);
    finalUsername = cleanUsername.slice(0, 20 - suffix.length) + suffix;
    counter++;
  }

  const displayName = (typeof name === 'string' ? name.trim().slice(0, 18) : '') || finalUsername;
  const id = 'user_' + crypto.randomUUID();
  const createdAt = new Date().toISOString();
  const userAvatar = (typeof avatar === 'string' && avatar.trim()) ? avatar.trim() : '🎯';
  const userEmail = (typeof email === 'string' && email.trim()) ? email.trim().toLowerCase() : null;
  const userGoogleId = googleId ? String(googleId) : null;
  const myReferralCode = generateUniqueReferralCode();
  const referredByUserId = referrer ? referrer.id : null;

  if (getPool()) {
    try {
      await execPgTransaction(async client => {
        await client.query(
          `INSERT INTO users (id, username, name, password_hash, auth_type, avatar, email, google_id, created_at, referral_code, referred_by, email_verified, email_verified_at)
           VALUES ($1, $2, $3, NULL, 'google', $4, $5, $6, $7, $8, $9, TRUE, $7)`,
          [id, finalUsername, displayName, userAvatar, userEmail, userGoogleId, createdAt, myReferralCode, referredByUserId]
        );
        await leaderboard.insertStarterRowTx(client, {
          id,
          username: finalUsername,
          name: displayName,
          avatar: userAvatar,
          points: leaderboard.STARTER_POINTS,
          authType: 'google'
        });
        if (referrer) {
          const refId = 'ref_' + crypto.randomUUID();
          await client.query(
            `INSERT INTO referrals (id, referrer_id, referred_user_id, referral_code, reward_points, created_at)
             VALUES ($1, $2, $3, $4, $5, $6)
             ON CONFLICT (referred_user_id) DO NOTHING`,
            [refId, referrer.id, id, cleanRefCode, REFERRAL_REWARD_COINS, createdAt]
          );
          await leaderboard.addPointsTx(client, referrer.id, REFERRAL_REWARD_COINS);
        }
      });
    } catch (err) {
      if (String(err.code) === '23505' || String(err.message).includes('unique')) {
        if (userGoogleId && findUserByGoogleId(userGoogleId)) {
          const u = findUserByGoogleId(userGoogleId);
          return { user: sanitizeUser(u), token: createSession(u.id) };
        }
        if (userEmail && findUserByEmail(userEmail)) {
          const u = findUserByEmail(userEmail);
          return { user: sanitizeUser(u), token: createSession(u.id) };
        }
      }
      throw err;
    }
  }

  setUserInState({
    id,
    username: finalUsername,
    name: displayName,
    passwordHash: null,
    authType: 'google',
    avatar: userAvatar,
    email: userEmail,
    googleId: userGoogleId,
    createdAt,
    referralCode: myReferralCode,
    referredBy: referredByUserId,
    emailVerified: true,
    emailVerifiedAt: createdAt
  });

  leaderboard.putEntry({
    userId: id,
    username: finalUsername,
    name: displayName,
    avatar: userAvatar,
    wins: 0,
    matchesPlayed: 0,
    points: leaderboard.STARTER_POINTS,
    authType: 'google'
  });

  if (referrer) {
    const refRecord = {
      id: 'ref_' + crypto.randomUUID(),
      referrerId: referrer.id,
      referredUserId: id,
      referralCode: cleanRefCode,
      rewardPoints: REFERRAL_REWARD_COINS,
      createdAt
    };
    recordReferralInState(refRecord);
    const referrerEntry = leaderboard.getEntry(referrer.id);
    if (referrerEntry) {
      referrerEntry.points += REFERRAL_REWARD_COINS;
    }
  }

  persistLocalFallback();

  return {
    user: sanitizeUser(findUserById(id)),
    token: createSession(id),
    isNewUser: true
  };
}

function syncUserRoleInState(userId, role) {
  const row = state.usersById.get(userId);
  if (!row) return null;
  row.role = resolveUserRole(role, row.username);
  return row;
}

async function setUserRole(userId, role) {
  const row = state.usersById.get(userId);
  if (!row) return null;
  const resolved = role === 'admin' ? 'admin' : 'player';
  row.role = resolveUserRole(resolved, row.username);
  if (getPool()) {
    await getPool().query('UPDATE users SET role = $1 WHERE id = $2', [row.role, userId]);
  }
  persistLocalFallback();
  return sanitizeUser(findUserById(userId));
}

function sanitizeUser(u) {
  if (!u) return null;
  const entry = leaderboard.getEntry(u.id);
  const points = entry ? entry.points : 0;
  let diamonds = 0;
  let equippedLudoSkin = null;
  let ownedLudoSkins = [];
  try {
    const economyStore = require('./economy/store');
    if (typeof economyStore.getDiamondBalanceSync === 'function') {
      diamonds = economyStore.getDiamondBalanceSync(u.id);
    }
    if (typeof economyStore.getEquippedSkinSync === 'function') {
      equippedLudoSkin = economyStore.getEquippedSkinSync(u.id);
    }
    if (typeof economyStore.getOwnedSkinIdsSync === 'function') {
      ownedLudoSkins = economyStore.getOwnedSkinIdsSync(u.id);
    }
  } catch {
    // Abaikan jika modul economy belum dimuat
  }
  const role = resolveUserRole(u.role, u.username);
  const myRefs = state.referralsByReferrer.get(u.id) || [];
  const referralCount = myRefs.length;
  const referralBonusCoins = myRefs.reduce((acc, r) => acc + (Number(r.rewardPoints || r.reward_points) || REFERRAL_REWARD_COINS), 0);

  return {
    id: u.id,
    username: u.username,
    name: u.name,
    avatar: u.avatar,
    email: u.email,
    emailVerified: u.emailVerified !== false,
    authType: u.authType,
    role,
    isAdmin: role === 'admin',
    points,
    coins: points,
    diamonds,
    referralCode: u.referralCode,
    referredBy: u.referredBy,
    referralCount,
    referralBonusCoins,
    equippedLudoSkin,
    ownedLudoSkins,
    inventory: { ...u.inventory },
    itemPurchaseLimit: shop.MONTHLY_ITEM_PURCHASE_LIMIT,
    itemPurchasesThisMonth: shop.getMonthlyPurchases(u.id)
  };
}

function getReferralInfo(userId) {
  const user = findUserById(userId);
  if (!user) return null;
  const rawRefs = state.referralsByReferrer.get(user.id) || [];
  const history = rawRefs.map(r => {
    const u = findUserById(r.referredUserId);
    return {
      id: r.id,
      userId: r.referredUserId,
      username: u ? u.username : 'Pemain',
      name: u ? u.name : 'Pemain',
      avatar: u ? u.avatar : '🎯',
      rewardPoints: Number(r.rewardPoints || r.reward_points) || REFERRAL_REWARD_COINS,
      createdAt: r.createdAt
    };
  }).reverse();

  const totalCoinsEarned = history.reduce((sum, h) => sum + h.rewardPoints, 0);

  return {
    referralCode: user.referralCode,
    rewardCoins: REFERRAL_REWARD_COINS,
    totalReferrals: history.length,
    totalCoinsEarned,
    history
  };
}

async function claimReferral({ userId, referralCode }) {
  if (!userId) return { error: 'Silakan login terlebih dahulu.' };
  if (!referralCode || typeof referralCode !== 'string') {
    return { error: 'Kode referral wajib diisi.' };
  }
  const cleanCode = referralCode.trim();
  if (!/^\d{6}$/.test(cleanCode)) {
    return { error: 'Kode referral harus berupa 6 digit angka.' };
  }

  const user = findUserById(userId);
  if (!user) return { error: 'User tidak ditemukan.' };

  // Pastikan user belum pernah klaim kode referral
  if (user.referredBy) {
    return { error: 'Anda sudah pernah menggunakan kode referral.' };
  }

  for (const ref of state.referrals.values()) {
    if (ref.referredUserId === user.id) {
      return { error: 'Anda sudah pernah menggunakan kode referral.' };
    }
  }

  const referrer = findUserByReferralCode(cleanCode);
  if (!referrer) {
    return { error: 'Kode referral tidak valid atau tidak ditemukan.' };
  }
  if (referrer.id === user.id || referrer.username.toLowerCase() === user.username.toLowerCase()) {
    return { error: 'Tidak dapat menggunakan kode referral milik sendiri.' };
  }

  const createdAt = new Date().toISOString();
  const refId = 'ref_' + crypto.randomUUID();

  if (getPool()) {
    try {
      await execPgTransaction(async client => {
        await client.query(
          `INSERT INTO referrals (id, referrer_id, referred_user_id, referral_code, reward_points, created_at)
           VALUES ($1, $2, $3, $4, $5, $6)
           ON CONFLICT (referred_user_id) DO NOTHING`,
          [refId, referrer.id, user.id, cleanCode, REFERRAL_REWARD_COINS, createdAt]
        );
        await client.query(
          'UPDATE users SET referred_by = $1 WHERE id = $2 AND referred_by IS NULL',
          [referrer.id, user.id]
        );
        await leaderboard.addPointsTx(client, referrer.id, REFERRAL_REWARD_COINS);
      });
    } catch (err) {
      if (String(err.code) === '23505' || String(err.message).includes('unique')) {
        return { error: 'Anda sudah pernah menggunakan kode referral.' };
      }
      throw err;
    }
  }

  // Update in-memory state
  const row = state.usersById.get(user.id);
  if (row) {
    row.referredBy = referrer.id;
  }

  const refRecord = {
    id: refId,
    referrerId: referrer.id,
    referredUserId: user.id,
    referralCode: cleanCode,
    rewardPoints: REFERRAL_REWARD_COINS,
    createdAt
  };
  recordReferralInState(refRecord);

  const referrerEntry = leaderboard.getEntry(referrer.id);
  if (referrerEntry) {
    referrerEntry.points += REFERRAL_REWARD_COINS;
  }

  persistLocalFallback();

  return {
    success: true,
    message: `Berhasil! Kode referral dari ${referrer.name} diterapkan. Hadiah +50 Coins telah dikirimkan ke ${referrer.name}!`,
    user: sanitizeUser(findUserById(user.id)),
    referrer: {
      username: referrer.username,
      name: referrer.name
    }
  };
}

function updateUserAvatar(userId, avatarUrl) {
  const row = state.usersById.get(userId);
  if (!row) return null;
  const cleanAvatar = String(avatarUrl || '🎯').trim();
  row.avatar = cleanAvatar;
  const lb = leaderboard.getEntry(userId);
  if (lb) lb.avatar = cleanAvatar;
  persistLocalFallback();

  execPgTransaction(async client => {
    await client.query('UPDATE users SET avatar = $1 WHERE id = $2', [cleanAvatar, userId]);
    await leaderboard.setAvatarTx(client, userId, cleanAvatar);
  });

  return sanitizeUser(findUserById(userId));
}

function updateUserEmail(userId, email) {
  const row = state.usersById.get(userId);
  if (!row) return null;
  const cleanEmail = email ? String(email).trim().toLowerCase() : null;
  if (row.email) {
    state.usersByEmail.delete(String(row.email).toLowerCase());
  }
  row.email = cleanEmail;
  if (cleanEmail) {
    state.usersByEmail.set(cleanEmail, userId);
  }
  persistLocalFallback();

  execPg('UPDATE users SET email = $1 WHERE id = $2', [cleanEmail, userId]);
  return sanitizeUser(findUserById(userId));
}

async function updateUserProfile(userId, { name, username, email, currentPassword, newPassword } = {}) {
  const row = state.usersById.get(userId);
  if (!row) return { error: 'Pemain tidak ditemukan.' };

  let nextName = row.name;
  if (name !== undefined) {
    if (typeof name !== 'string') return { error: 'Format nama tidak valid.' };
    const cleanName = name.trim().slice(0, 30);
    if (!cleanName) return { error: 'Nama tampilan tidak boleh kosong.' };
    nextName = cleanName;
  }

  let nextUsername = row.username;
  if (username !== undefined) {
    const userValid = validateUsername(username);
    if (!userValid.valid) return { error: userValid.message };
    const cleanUsername = userValid.cleanUsername;
    if (cleanUsername.toLowerCase() !== row.username.toLowerCase()) {
      const existing = findUserByUsername(cleanUsername);
      if (existing && existing.id !== userId) {
        return { error: 'Username sudah digunakan oleh akun lain.' };
      }
      nextUsername = cleanUsername;
    }
  }

  let nextEmail = row.email || null;
  if (email !== undefined) {
    if (email === null || email === '') {
      nextEmail = null;
    } else {
      if (typeof email !== 'string') return { error: 'Format email tidak valid.' };
      const cleanEmail = email.trim().toLowerCase();
      const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
      if (!emailRegex.test(cleanEmail)) {
        return { error: 'Format email tidak valid.' };
      }
      const existing = findUserByEmail(cleanEmail);
      if (existing && existing.id !== userId) {
        return { error: 'Email sudah digunakan oleh akun lain.' };
      }
      nextEmail = cleanEmail;
    }
  }

  let nextPasswordHash = row.passwordHash;
  if (newPassword) {
    if (row.passwordHash) {
      if (!currentPassword) {
        return { error: 'Password saat ini wajib diisi untuk mengubah password.' };
      }
      const match = await verifyPassword(currentPassword, row.passwordHash);
      if (!match) {
        return { error: 'Password saat ini tidak sesuai.' };
      }
    }
    const passValid = validatePassword(newPassword);
    if (!passValid.valid) return { error: passValid.message };
    nextPasswordHash = await hashPassword(newPassword);
  }

  // Update PostgreSQL jika aktif
  if (getPool()) {
    try {
      await execPgTransaction(async client => {
        await client.query(
          `UPDATE users
           SET name = $1, username = $2, email = $3, password_hash = $4
           WHERE id = $5`,
          [nextName, nextUsername, nextEmail, nextPasswordHash, userId]
        );
        await leaderboard.setNameTx(client, userId, nextName, nextUsername);
      });
    } catch (err) {
      if (String(err.code) === '23505' || String(err.message).includes('unique')) {
        return { error: 'Username atau email sudah digunakan oleh akun lain.' };
      }
      throw err;
    }
  }

  // Update in-memory state
  const prevUsername = row.username;
  const prevEmail = row.email;

  if (prevUsername.toLowerCase() !== nextUsername.toLowerCase()) {
    state.usersByUsername.delete(prevUsername.toLowerCase());
    state.usersByUsername.set(nextUsername.toLowerCase(), userId);
  }

  if (prevEmail && (!nextEmail || prevEmail.toLowerCase() !== nextEmail.toLowerCase())) {
    state.usersByEmail.delete(prevEmail.toLowerCase());
  }
  if (nextEmail) {
    state.usersByEmail.set(nextEmail.toLowerCase(), userId);
  }

  row.name = nextName;
  row.username = nextUsername;
  row.email = nextEmail;
  row.passwordHash = nextPasswordHash;

  const lb = leaderboard.getEntry(userId);
  if (lb) {
    lb.name = nextName;
    lb.username = nextUsername;
  }

  persistLocalFallback();

  return { success: true, user: sanitizeUser(findUserById(userId)) };
}

function countUserSessions(userId) {
  if (!userId) return 0;
  const now = Date.now();
  let count = 0;
  for (const s of state.sessions.values()) {
    if (s.userId === userId && s.expiresAt > now) count++;
  }
  return count;
}

async function revokeUserSessions(userId) {
  if (!userId) return { revokedCount: 0 };
  let revokedCount = 0;
  for (const [tokenHash, s] of state.sessions.entries()) {
    if (s.userId === userId) {
      state.sessions.delete(tokenHash);
      revokedCount++;
    }
  }
  if (getPool()) {
    const res = await getPool().query('DELETE FROM sessions WHERE user_id = $1', [userId]);
    if (typeof res?.rowCount === 'number') {
      revokedCount = Math.max(revokedCount, res.rowCount);
    }
  }
  persistLocalFallback();
  return { revokedCount };
}

function listAllUsers() {
  const result = [];
  for (const row of state.usersById.values()) {
    const sanitized = sanitizeUser(row);
    const lb = leaderboard.getEntry(row.id);
    result.push({
      ...sanitized,
      createdAt: row.createdAt || null,
      wins: lb ? Number(lb.wins || 0) : 0,
      matchesPlayed: lb ? Number(lb.matchesPlayed || 0) : 0,
      googleLinked: Boolean(row.googleId),
      hasPassword: Boolean(row.passwordHash),
      activeSessionsCount: countUserSessions(row.id)
    });
  }
  return result;
}

async function adminCreateUser({ username, password, name, email = null, role = 'player', points = leaderboard.STARTER_POINTS } = {}) {
  const userValid = validateUsername(username);
  if (!userValid.valid) return { error: userValid.message, status: 400 };

  const passValid = validatePassword(password);
  if (!passValid.valid) return { error: passValid.message, status: 400 };

  if (findUserByUsername(userValid.cleanUsername)) {
    return { error: 'Username sudah digunakan, silakan pilih username lain.', status: 400 };
  }

  let cleanEmail = null;
  if (email !== undefined && email !== null && String(email).trim() !== '') {
    cleanEmail = String(email).trim().toLowerCase();
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailRegex.test(cleanEmail)) {
      return { error: 'Format email tidak valid.', status: 400 };
    }
    if (findUserByEmail(cleanEmail)) {
      return { error: 'Email sudah digunakan oleh akun lain.', status: 400 };
    }
  }

  const parsedPoints = points === undefined || points === null || points === '' ? leaderboard.STARTER_POINTS : Number(points);
  if (!Number.isInteger(parsedPoints) || parsedPoints < 0 || parsedPoints > 100000000) {
    return { error: 'Saldo Coins awal harus bilangan bulat antara 0 dan 100.000.000.', status: 400 };
  }

  const requestedRole = role === 'admin' ? 'admin' : 'player';
  const resolvedRole = resolveUserRole(requestedRole, userValid.cleanUsername);
  const passwordHash = await hashPassword(password);

  // Cek ulang setelah proses scrypt async selesai
  if (findUserByUsername(userValid.cleanUsername)) {
    return { error: 'Username sudah digunakan, silakan pilih username lain.', status: 400 };
  }
  if (cleanEmail && findUserByEmail(cleanEmail)) {
    return { error: 'Email sudah digunakan oleh akun lain.', status: 400 };
  }

  const displayName = (typeof name === 'string' ? name.trim().slice(0, 30) : '') || userValid.cleanUsername;
  const id = 'user_' + crypto.randomUUID();
  const createdAt = new Date().toISOString();
  const myReferralCode = generateUniqueReferralCode();

  if (getPool()) {
    try {
      await execPgTransaction(async client => {
        await client.query(
          `INSERT INTO users (id, username, name, password_hash, auth_type, avatar, email, role, created_at, referral_code, referred_by, email_verified, email_verified_at)
           VALUES ($1, $2, $3, $4, 'password', '🎯', $5, $6, $7, $8, NULL, TRUE, $7)`,
          [id, userValid.cleanUsername, displayName, passwordHash, cleanEmail, resolvedRole, createdAt, myReferralCode]
        );
        await leaderboard.insertRowWithPointsTx(client, {
          id,
          username: userValid.cleanUsername,
          name: displayName,
          avatar: '🎯',
          points: parsedPoints,
          authType: 'password'
        });
      });
    } catch (err) {
      if (String(err.code) === '23505' || String(err.message).includes('unique')) {
        return { error: 'Username atau email sudah digunakan.', status: 400 };
      }
      throw err;
    }
  }

  setUserInState({
    id,
    username: userValid.cleanUsername,
    name: displayName,
    passwordHash,
    authType: 'password',
    avatar: '🎯',
    email: cleanEmail,
    role: resolvedRole,
    createdAt,
    referralCode: myReferralCode,
    referredBy: null,
    emailVerified: true,
    emailVerifiedAt: createdAt
  });
  leaderboard.putEntry({
    userId: id,
    username: userValid.cleanUsername,
    name: displayName,
    avatar: '🎯',
    wins: 0,
    matchesPlayed: 0,
    points: parsedPoints,
    authType: 'password'
  });

  persistLocalFallback();
  return { success: true, user: sanitizeUser(findUserById(id)) };
}

async function adminUpdateUser(userId, { name, username, email, role, newPassword, points, authType } = {}) {
  const row = state.usersById.get(userId);
  if (!row) return { error: 'Pengguna tidak ditemukan.', status: 404 };

  let nextName = row.name;
  if (name !== undefined) {
    if (typeof name !== 'string') return { error: 'Format nama tidak valid.', status: 400 };
    const cleanName = name.trim().slice(0, 30);
    if (!cleanName) return { error: 'Nama tampilan tidak boleh kosong.', status: 400 };
    nextName = cleanName;
  }

  let nextUsername = row.username;
  if (username !== undefined && String(username).trim() !== row.username) {
    const userValid = validateUsername(username);
    if (!userValid.valid) return { error: userValid.message, status: 400 };
    const cleanUsername = userValid.cleanUsername;
    if (cleanUsername.toLowerCase() !== row.username.toLowerCase()) {
      const existing = findUserByUsername(cleanUsername);
      if (existing && existing.id !== userId) {
        return { error: 'Username sudah digunakan oleh akun lain.', status: 400 };
      }
    }
    nextUsername = cleanUsername;
  }

  let nextEmail = row.email || null;
  if (email !== undefined) {
    if (email === null || String(email).trim() === '') {
      nextEmail = null;
    } else {
      if (typeof email !== 'string') return { error: 'Format email tidak valid.', status: 400 };
      const cleanEmail = email.trim().toLowerCase();
      const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
      if (!emailRegex.test(cleanEmail)) {
        return { error: 'Format email tidak valid.', status: 400 };
      }
      const existing = findUserByEmail(cleanEmail);
      if (existing && existing.id !== userId) {
        return { error: 'Email sudah digunakan oleh akun lain.', status: 400 };
      }
      nextEmail = cleanEmail;
    }
  }

  let nextAuthType = row.authType || 'password';
  if (authType !== undefined) {
    if (authType !== 'password' && authType !== 'google') {
      return { error: 'Tipe autentikasi tidak valid.', status: 400 };
    }
    nextAuthType = authType;
  }

  let nextRole = row.role || 'player';
  if (role !== undefined) {
    if (role !== 'admin' && role !== 'player') {
      return { error: 'Role tidak valid (harus admin atau player).', status: 400 };
    }
    if (role === 'player' && getAdminUsernameSet().has(nextUsername.toLowerCase())) {
      return {
        error: `Username "${nextUsername}" terdaftar di ADMIN_USERNAMES (.env) sehingga role-nya tidak dapat diturunkan lewat CMS.`,
        status: 400
      };
    }
    nextRole = resolveUserRole(role, nextUsername);
  } else {
    nextRole = resolveUserRole(nextRole, nextUsername);
  }

  let nextPasswordHash = row.passwordHash;
  if (newPassword !== undefined && newPassword !== null && String(newPassword) !== '') {
    const passValid = validatePassword(newPassword);
    if (!passValid.valid) return { error: passValid.message, status: 400 };
    nextPasswordHash = await hashPassword(newPassword);
  }

  const curEntry = leaderboard.ensureLeaderboardEntry(row);
  let nextPoints = Number(curEntry.points || 0);
  if (points !== undefined && points !== null && points !== '') {
    const parsedPoints = Number(points);
    if (!Number.isInteger(parsedPoints) || parsedPoints < 0 || parsedPoints > 100000000) {
      return { error: 'Coins harus bilangan bulat antara 0 dan 100.000.000.', status: 400 };
    }
    nextPoints = parsedPoints;
  }

  if (getPool()) {
    try {
      await execPgTransaction(async client => {
        await client.query(
          `UPDATE users
           SET name = $1, username = $2, email = $3, password_hash = $4, role = $5, auth_type = $6
           WHERE id = $7`,
          [nextName, nextUsername, nextEmail, nextPasswordHash, nextRole, nextAuthType, userId]
        );
        await leaderboard.ensureGlobalLeaderboardRow(client, {
          ...row,
          name: nextName,
          username: nextUsername,
          authType: nextAuthType
        });
        await leaderboard.setAdminFieldsTx(client, userId, { name: nextName, username: nextUsername, authType: nextAuthType, points: nextPoints });
      });
    } catch (err) {
      if (String(err.code) === '23505' || String(err.message).includes('unique')) {
        return { error: 'Username atau email sudah digunakan oleh akun lain.', status: 400 };
      }
      throw err;
    }
  }

  const prevUsername = row.username;
  const prevEmail = row.email;

  if (prevUsername.toLowerCase() !== nextUsername.toLowerCase()) {
    state.usersByUsername.delete(prevUsername.toLowerCase());
    state.usersByUsername.set(nextUsername.toLowerCase(), userId);
  }
  if (prevEmail && (!nextEmail || prevEmail.toLowerCase() !== nextEmail.toLowerCase())) {
    state.usersByEmail.delete(prevEmail.toLowerCase());
  }
  if (nextEmail) {
    state.usersByEmail.set(nextEmail.toLowerCase(), userId);
  }

  row.name = nextName;
  row.username = nextUsername;
  row.email = nextEmail;
  row.passwordHash = nextPasswordHash;
  row.role = nextRole;
  row.authType = nextAuthType;

  curEntry.name = nextName;
  curEntry.username = nextUsername;
  curEntry.authType = nextAuthType;
  curEntry.points = nextPoints;

  persistLocalFallback();
  return { success: true, user: sanitizeUser(findUserById(userId)) };
}

async function adminDeleteUser(userId) {
  const row = state.usersById.get(userId);
  if (!row) return { error: 'Pengguna tidak ditemukan.', status: 404 };

  if (getPool()) {
    await execPgTransaction(async client => {
      await leaderboard.deleteRowTx(client, userId);
      await client.query('DELETE FROM users WHERE id = $1', [userId]);
    });
  }

  state.usersById.delete(userId);
  if (row.username) state.usersByUsername.delete(row.username.toLowerCase());
  if (row.googleId) state.usersByGoogleId.delete(String(row.googleId));
  if (row.email) state.usersByEmail.delete(String(row.email).toLowerCase());
  if (row.referralCode) state.usersByReferralCode.delete(String(row.referralCode).toUpperCase());
  shop.forgetUser(userId);
  leaderboard.deleteEntry(userId);

  for (const [tokenHash, s] of state.sessions.entries()) {
    if (s.userId === userId) state.sessions.delete(tokenHash);
  }
  payments.forgetUser(userId);
  state.referralsByReferrer.delete(userId);
  for (const [refId, ref] of state.referrals.entries()) {
    if (ref.referrerId === userId || ref.referredUserId === userId) {
      state.referrals.delete(refId);
    }
  }
  for (const [referrerId, arr] of state.referralsByReferrer.entries()) {
    state.referralsByReferrer.set(
      referrerId,
      arr.filter(r => r.referredUserId !== userId && r.referrerId !== userId)
    );
  }

  persistLocalFallback();
  return { success: true, deletedUserId: userId, username: row.username };
}

// ==========================================
// SESSION MANAGEMENT (TOKEN)
// ==========================================

function createSession(userId) {
  const token = crypto.randomBytes(32).toString('hex');
  const now = Date.now();
  const expiresAt = now + SESSION_TTL_MS;
  const tokenHash = hashToken(token);

  state.sessions.set(tokenHash, { tokenHash, userId, createdAt: now, expiresAt });
  execPg(
    `INSERT INTO sessions (token_hash, user_id, created_at, expires_at)
     VALUES ($1, $2, $3, $4)
     ON CONFLICT (token_hash) DO UPDATE SET expires_at = EXCLUDED.expires_at`,
    [tokenHash, userId, now, expiresAt]
  );
  persistLocalFallback();
  return token;
}

function getUserByToken(token) {
  if (!token || typeof token !== 'string') return null;
  const hash = hashToken(token);
  const session = state.sessions.get(hash);
  if (!session) return null;
  if (Date.now() > session.expiresAt) {
    state.sessions.delete(hash);
    execPg('DELETE FROM sessions WHERE token_hash = $1', [hash]);
    persistLocalFallback();
    return null;
  }
  const user = findUserById(session.userId);
  if (user && user.authType === 'password' && user.emailVerified === false) {
    return null;
  }
  return user;
}

function deleteSession(token) {
  if (!token || typeof token !== 'string') return false;
  const hash = hashToken(token);
  const existed = state.sessions.delete(hash);
  if (existed) {
    execPg('DELETE FROM sessions WHERE token_hash = $1', [hash]);
    persistLocalFallback();
  }
  return existed;
}

function pruneExpiredSessions() {
  const now = Date.now();
  let removed = 0;
  for (const [hash, s] of state.sessions.entries()) {
    if (s.expiresAt < now) {
      state.sessions.delete(hash);
      removed++;
    }
  }
  if (removed > 0) persistLocalFallback();
  execPg('DELETE FROM sessions WHERE expires_at < $1', [now]);
  return removed;
}

pruneExpiredSessions();
setInterval(pruneExpiredSessions, 60 * 60 * 1000).unref();

module.exports = {
  DB_FILE,
  DATA_DIR,
  init,
  flush: core.flush,
  getStatus: core.getStatus,
  // Dipakai modul lain (server/social) untuk menulis ke PostgreSQL dengan antrean yang sama
  getPool: core.getPool,
  execPg: core.execPg,
  execPgTransaction: core.execPgTransaction,
  getUserByUsername: findUserByUsername,
  validateUsername,
  validateEmail,
  validatePassword,
  hashPassword,
  verifyPassword,
  registerUser,
  loginUser,
  loginOrRegisterGoogleUser,
  isEmailVerificationRequired,
  maskEmail,
  verifyUserEmailByToken,
  issueNewEmailVerificationToken,
  findUserByGoogleId,
  findUserByEmail,
  getUserByToken,
  getUserById: findUserById,
  deleteSession,
  pruneExpiredSessions,
  countUserSessions,
  revokeUserSessions,
  listAllUsers,
  adminCreateUser,
  adminUpdateUser,
  adminDeleteUser,
  recordMatchResult: leaderboard.recordMatchResult,
  rankPoints: leaderboard.rankPoints,
  getLeaderboard: leaderboard.getLeaderboard,
  queryGlobalLeaderboard: leaderboard.queryGlobalLeaderboard,
  checkIsLudoKing: leaderboard.checkIsLudoKing,
  sanitizeUser,
  updateUserAvatar,
  updateUserEmail,
  updateUserProfile,
  getUserItems: shop.getUserItems,
  queryShopItems: shop.queryShopItems,
  getShopItemById: shop.getShopItemById,
  queryDiamondPackages: payments.queryDiamondPackages,
  getDiamondPackageById: payments.getDiamondPackageById,
  queryCoinPackages: payments.queryDiamondPackages,
  getCoinPackageById: payments.getDiamondPackageById,
  purchaseItem: shop.purchaseItem,
  MONTHLY_ITEM_PURCHASE_LIMIT: shop.MONTHLY_ITEM_PURCHASE_LIMIT,
  getMonthlyPurchases: shop.getMonthlyPurchases,
  consumeUserItem: shop.consumeUserItem,
  setUserItemQuantities: shop.setUserItemQuantities,
  setUserPoints: leaderboard.setUserPoints,
  adjustUserPoints: leaderboard.adjustUserPoints,
  awardUserPoints: leaderboard.awardUserPoints,
  createTopupOrder: payments.createTopupOrder,
  getTopupOrder: payments.getTopupOrder,
  listUserTopupOrders: payments.listUserTopupOrders,
  listAllTopupOrders: payments.listAllTopupOrders,
  cancelTopupOrder: payments.cancelTopupOrder,
  adminCancelTopupOrder: payments.adminCancelTopupOrder,
  completeTopupOrder: payments.completeTopupOrder,
  saveRoom: rooms.saveRoom,
  findUserById,
  findUserByUsername,
  ensureGlobalLeaderboardRow: leaderboard.ensureGlobalLeaderboardRow,
  getUserPoints: leaderboard.getUserPoints,
  adjustUserPointsInState: leaderboard.adjustUserPointsInState,
  deductUserPoints: leaderboard.deductUserPoints,
  isUserAdmin,
  setUserRole,
  setAdminPermissionsInState(userId, permissions) {
    const row = state.usersById.get(userId);
    if (!row) return false;
    row.adminPermissions = Array.isArray(permissions) ? [...permissions] : undefined;
    return true;
  },
  syncUserRoleInState,
  REFERRAL_REWARD_COINS,
  findUserByReferralCode,
  getReferralInfo,
  claimReferral,
  deleteRoom: rooms.deleteRoom,
  loadRooms: rooms.loadRooms,
  close: core.close
};
