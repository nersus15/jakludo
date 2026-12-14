// Sesi kunci chat di browser (docs/RENCANA-E2EE-CHAT.md, "Siklus kunci user").
// Membuka private key user, menyimpan CryptoKey non-extractable di IndexedDB per userId, lalu mengenkripsi dan
// mendekripsi pesan DM. Password tidak pernah disimpan: hanya dipakai saat membuka atau membungkus ulang kunci.
//
// Status: idle | loading | ready | locked (perlu password) | needs-key (kunci lama hilang, buat baru) | error
import * as chat from './chatCrypto.mjs';

const DB_NAME = 'playgo-chat-keys';
const STORE = 'keys';
const PEER_CACHE_MS = 5 * 60 * 1000;
export const LOCKED_TEXT = 'Pesan terenkripsi. Buka kunci chat untuk membacanya.';
export const OLD_KEY_TEXT = 'Pesan tidak bisa dibuka (kunci lama).';
export const KEY_LOAD_TEXT = 'Pesan terenkripsi. Kunci lawan bicara gagal dimuat, coba lagi nanti.';

const session = {
  userId: '',
  token: '',
  status: 'idle',
  error: '',
  keyVersion: 0,
  publicKey: '',
  privateKey: null,
  peers: new Map(),     // peerId -> { at, info }
  dmKeys: new Map(),    // "peer|versiSaya|versiPeer" -> Promise<CryptoKey>
  listeners: new Set(),
  snapshot: { status: 'idle', error: '', keyVersion: 0, userId: '' }
};

// ==========================================
// STATE UNTUK UI
// ==========================================

function publish(patch) {
  Object.assign(session, patch);
  session.snapshot = {
    status: session.status,
    error: session.error,
    keyVersion: session.keyVersion,
    userId: session.userId
  };
  for (const fn of session.listeners) fn(session.snapshot);
}

export function getChatKeyState() {
  return session.snapshot;
}

export function subscribeChatKey(fn) {
  session.listeners.add(fn);
  return () => session.listeners.delete(fn);
}

function resetMemory() {
  session.privateKey = null;
  session.publicKey = '';
  session.keyVersion = 0;
  session.peers.clear();
  session.dmKeys.clear();
}

// ==========================================
// PENYIMPANAN LOKAL (IndexedDB)
// ==========================================

let dbPromise = null;

function openDb() {
  if (!dbPromise) {
    dbPromise = new Promise((resolve, reject) => {
      if (!globalThis.indexedDB) {
        reject(new Error('IndexedDB tidak tersedia di browser ini.'));
        return;
      }
      const request = indexedDB.open(DB_NAME, 1);
      request.onupgradeneeded = () => request.result.createObjectStore(STORE);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    dbPromise.catch(() => {
      dbPromise = null;
    });
  }
  return dbPromise;
}

async function idbRun(mode, action) {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, mode);
    const request = action(tx.objectStore(STORE));
    tx.oncomplete = () => resolve(request ? request.result : undefined);
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}

// Gagal membaca atau menulis IndexedDB tidak menghentikan chat: kunci tinggal dibuka ulang dengan password.
async function readLocal(userId) {
  try {
    return (await idbRun('readonly', store => store.get(userId))) || null;
  } catch {
    return null;
  }
}

async function writeLocal(userId, privateKey, publicKey, keyVersion) {
  try {
    await idbRun('readwrite', store => store.put({ privateKey, publicKey, keyVersion }, userId));
  } catch {
    // Diabaikan: kunci tetap dipakai untuk sesi ini
  }
}

async function removeLocal(userId) {
  try {
    await idbRun('readwrite', store => store.delete(userId));
  } catch {
    // Diabaikan
  }
}

// ==========================================
// API
// ==========================================

async function api(method, route, body) {
  const res = await fetch(route, {
    method,
    headers: {
      Authorization: `Bearer ${session.token}`,
      ...(body ? { 'Content-Type': 'application/json' } : {})
    },
    body: body ? JSON.stringify(body) : undefined
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.success) {
    const err = new Error(data.error || 'Permintaan kunci chat gagal.');
    err.status = res.status;
    throw err;
  }
  return data;
}

// ==========================================
// SIKLUS KUNCI
// ==========================================

function adopt(userId, privateKey, publicKey, keyVersion) {
  session.dmKeys.clear();
  publish({ status: 'ready', error: '', privateKey, publicKey, keyVersion });
  writeLocal(userId, privateKey, publicKey, keyVersion);
}

// Dipanggil saat login (dengan password), saat sesi dipulihkan (tanpa password), dan saat tab dibuka lagi.
// Aman dipanggil berulang: bila user yang sama sudah siap atau sedang dibuka, tidak mengerjakan ulang.
export async function startChatKeys({ userId, token, password = '' }) {
  if (!userId || !token) return;
  if (session.userId !== userId) {
    resetMemory();
    session.userId = userId;
  }
  session.token = token;
  publish({ status: 'loading', error: '' });

  try {
    const server = await api('GET', '/api/chat-keys/me');

    if (server.mode === 'lost') {
      await removeLocal(userId);
      resetMemory();
      publish({ status: 'needs-key', error: '', keyVersion: server.keyVersion });
      return;
    }

    const local = await readLocal(userId);
    if (local && local.publicKey === server.publicKey && local.keyVersion === server.keyVersion) {
      adopt(userId, local.privateKey, local.publicKey, local.keyVersion);
      return;
    }

    if (server.mode === 'server') {
      // Pemain tanpa password (mis. login Google): kunci mode server dipakai apa adanya.
      const pkcs8 = chat.fromBase64(server.privateKey);
      const privateKey = await chat.importPrivateKey(pkcs8);
      if (password) await upgradeServerKey(password, pkcs8, server);
      adopt(userId, privateKey, server.publicKey, server.keyVersion);
      return;
    }

    // Mode password
    if (!password) {
      publish({ status: 'locked', error: '', keyVersion: server.keyVersion });
      return;
    }
    let pkcs8;
    try {
      pkcs8 = await chat.unwrapPrivateKey(password, server);
    } catch (err) {
      if (err instanceof chat.WrongPasswordError) {
        publish({ status: 'locked', error: 'Password tidak cocok dengan kunci chat. Coba lagi.', keyVersion: server.keyVersion });
        return;
      }
      throw err;
    }
    const privateKey = await chat.importPrivateKey(pkcs8);
    adopt(userId, privateKey, server.publicKey, server.keyVersion);
  } catch (err) {
    publish({ status: 'error', error: err.message || 'Kunci chat gagal dibuka.' });
  }
}

// Mode server -> password: dibungkus dengan password login, lalu salinan server dihapus lewat PUT.
// Gagal di sini tidak menghentikan chat; upgrade dicoba lagi saat login berikutnya.
async function upgradeServerKey(password, pkcs8, server) {
  try {
    const blob = await chat.wrapPrivateKey(password, pkcs8);
    await api('PUT', '/api/chat-keys/me', {
      publicKey: server.publicKey,
      ...blob,
      expectedVersion: server.keyVersion
    });
  } catch {
    // Kunci mode server tetap dipakai untuk sesi ini
  }
}

// Dipanggil saat App memuat sesi: tidak mengerjakan ulang bila user yang sama sudah siap atau sedang dibuka
// (misalnya setelah login dengan password, yang sudah memulai pembukaan kunci).
export function ensureChatKeys({ userId, token, password = '' }) {
  const state = session.snapshot;
  if (state.userId === userId && (state.status === 'ready' || state.status === 'loading') && session.token === token) {
    return;
  }
  return startChatKeys({ userId, token, password });
}

// Membuka mode password dengan password yang baru diketik di UI.
export async function unlockChatKey(password) {
  if (!session.userId || !session.token) return;
  await startChatKeys({ userId: session.userId, token: session.token, password });
}

// Kunci lama hilang (reset admin): buat pasangan baru, bungkus dengan password, simpan. Versi tidak diubah server.
export async function createChatKey(password) {
  if (!session.userId || !session.token) return;
  publish({ status: 'loading', error: '' });
  try {
    const server = await api('GET', '/api/chat-keys/me');
    const pair = await chat.generateKeyPair();
    const pkcs8 = await chat.exportPrivateKeyPkcs8(pair.privateKey);
    const publicKey = await chat.exportPublicKeyBase64(pair.publicKey);
    const blob = await chat.wrapPrivateKey(password, pkcs8);
    await api('PUT', '/api/chat-keys/me', { publicKey, ...blob, expectedVersion: server.keyVersion });
    const privateKey = await chat.importPrivateKey(pkcs8);
    adopt(session.userId, privateKey, publicKey, server.keyVersion);
  } catch (err) {
    publish({ status: 'needs-key', error: err.message || 'Kunci chat baru gagal dibuat.' });
    throw err;
  }
}

// Dipanggil sebelum PATCH profil yang mengganti password. Mengembalikan blob kunci untuk request itu dan
// commit() yang dipanggil setelah server menerima perubahan. Kunci lama dibuka dengan password saat ini.
export async function prepareChatKeyForPasswordChange({ currentPassword, newPassword }) {
  const server = await api('GET', '/api/chat-keys/me');
  let pkcs8;
  let publicKey;
  if (server.mode === 'password') {
    try {
      pkcs8 = await chat.unwrapPrivateKey(currentPassword, server);
    } catch {
      throw new Error('Password saat ini tidak sesuai dengan kunci chat.');
    }
    publicKey = server.publicKey;
  } else if (server.mode === 'server') {
    pkcs8 = chat.fromBase64(server.privateKey);
    publicKey = server.publicKey;
  } else {
    // lost: kunci baru, versi tetap (sudah naik saat reset)
    const pair = await chat.generateKeyPair();
    pkcs8 = await chat.exportPrivateKeyPkcs8(pair.privateKey);
    publicKey = await chat.exportPublicKeyBase64(pair.publicKey);
  }

  const blob = await chat.wrapPrivateKey(newPassword, pkcs8);
  const privateKey = await chat.importPrivateKey(pkcs8);
  const keyVersion = server.keyVersion;
  return {
    chatKey: { publicKey, ...blob, expectedVersion: keyVersion },
    commit: () => {
      if (session.userId) adopt(session.userId, privateKey, publicKey, keyVersion);
    }
  };
}

// Logout: kunci di IndexedDB dihapus dan memori dikosongkan.
export async function clearChatKeys(userId) {
  if (userId) await removeLocal(userId);
  session.userId = '';
  session.token = '';
  resetMemory();
  publish({ status: 'idle', error: '' });
}

// ==========================================
// DM: ENKRIPSI DAN DEKRIPSI
// ==========================================

async function peerInfo(peerId, { fresh = false } = {}) {
  const cached = session.peers.get(peerId);
  if (!fresh && cached && Date.now() - cached.at < PEER_CACHE_MS) return cached.info;
  const data = await api('GET', `/api/chat-keys?userIds=${encodeURIComponent(peerId)}`);
  const info = data.keys[0];
  session.peers.set(peerId, { at: Date.now(), info });
  return info;
}

function dmKeyFor(peerId, peer) {
  const id = `${peerId}|${session.keyVersion}|${peer.keyVersion}`;
  if (!session.dmKeys.has(id)) {
    const promise = (async () => {
      const theirPublic = await chat.importPublicKey(peer.publicKey);
      return chat.deriveDmKey(session.privateKey, theirPublic);
    })();
    session.dmKeys.set(id, promise);
    promise.catch(() => session.dmKeys.delete(id));
  }
  return session.dmKeys.get(id);
}

// Menghasilkan body untuk POST /api/friends/:id/messages. Melempar error bila kunci belum terbuka.
export async function encryptDirectText(peerId, text) {
  if (session.status !== 'ready' || !session.privateKey) {
    throw new Error('Kunci chat belum terbuka. Masukkan password chat dulu.');
  }
  const peer = await peerInfo(peerId, { fresh: true });
  if (!peer.publicKey) {
    throw new Error('Lawan bicara belum punya kunci chat baru. Pesan belum bisa dikirim.');
  }
  const key = await dmKeyFor(peerId, peer);
  const sealed = await chat.encryptText(key, text);
  return {
    enc: 1,
    ciphertext: sealed.ciphertext,
    iv: sealed.iv,
    keyVersion: session.keyVersion,
    recipientKeyVersion: peer.keyVersion
  };
}

async function openText(message, peerId) {
  if (!message || Number(message.enc) !== 1) return { text: message?.text ?? '', state: 'plain' };
  if (session.status !== 'ready' || !session.privateKey) return { text: LOCKED_TEXT, state: 'locked' };
  // Gagal mengambil kunci lawan bicara (jaringan, bukan kunci basi)
  let cached;
  try {
    cached = await peerInfo(peerId);
  } catch {
    return { text: KEY_LOAD_TEXT, state: 'error' };
  }
  // Kunci peer di cache bisa basi setelah reset; coba sekali lagi dengan data segar.
  for (const peer of [cached, null]) {
    try {
      const current = peer || (await peerInfo(peerId, { fresh: true }));
      if (!current.publicKey) break;
      const key = await dmKeyFor(peerId, current);
      return { text: await chat.decryptText(key, message.text, message.encIv), state: 'ok' };
    } catch {
      // lanjut ke data segar, atau jatuh ke kunci lama
    }
  }
  return { text: OLD_KEY_TEXT, state: 'old-key' };
}

// Pesan DM siap ditampilkan: text sudah plaintext, dan balasannya juga. peerId adalah lawan bicara di chat ini.
export async function revealDirectMessage(message, peerId) {
  const main = await openText(message, peerId);
  let replyTo = message.replyTo || null;
  if (replyTo && Number(replyTo.enc) === 1) {
    const reply = await openText(replyTo, peerId);
    replyTo = { ...replyTo, text: reply.text };
  }
  return { ...message, text: main.text, encState: main.state, replyTo };
}
