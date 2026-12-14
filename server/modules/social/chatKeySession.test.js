// Tes sesi kunci chat di browser (client/src/features/social/crypto/chatKeySession.mjs) terhadap server sungguhan.
// Yang dikunci: login membuka kunci dan mengubah mode server -> password, sesi dipulihkan tanpa password
// (locked), password salah ditolak, pesan DM dua arah terbaca, reset admin membuat needs-key lalu kunci baru,
// pesan lama dari kunci lama tidak terbuka, ganti password membungkus ulang kunci, dan logout menghapus sesi.
// Tanpa IndexedDB (Node): penyimpanan lokal dilewati, jadi yang diuji adalah alur kunci dan API.
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { pathToFileURL } = require('url');

const helpers = require('../../testing/helpers');
const dataDir = helpers.useTempDataDir();
const { server, rooms, shutdown } = require('../../index');
const bootstrap = require('../../bootstrap/state');
const usersApi = require('../users');
bootstrap.initLocal();

const harness = helpers.createHarness({ server, rooms, shutdown, dataDir });
const PASSWORD = 'Rahasia#123';

let url;
let session;
const realFetch = globalThis.fetch;
let seq = 0;

test.before(async () => {
  url = await harness.start();
  // Session memakai path relatif seperti di browser. Node butuh URL absolut.
  globalThis.fetch = (input, init) => realFetch(typeof input === 'string' && input.startsWith('/') ? url + input : input, init);
  session = await import(pathToFileURL(path.join(__dirname, '../../../client/src/features/social/crypto/chatKeySession.mjs')).href);
});

test.after(async () => {
  globalThis.fetch = realFetch;
  await harness.stop();
});

async function register(password = PASSWORD) {
  const username = `sess_${Date.now().toString(36)}_${++seq}`;
  const res = await realFetch(`${url}/api/auth/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username, email: `${username}@playgo.test`, password, name: username })
  });
  const body = await res.json();
  return { token: body.token, user: body.user, username, password };
}

function api(token, method, route, body) {
  return realFetch(`${url}${route}`, {
    method,
    headers: { Authorization: `Bearer ${token}`, ...(body ? { 'Content-Type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined
  }).then(async r => ({ status: r.status, ...(await r.json()) }));
}

async function makeFriends(a, b) {
  await api(a.token, 'POST', '/api/friends/request', { username: b.user.username });
  await api(b.token, 'POST', `/api/friends/${a.user.id}/accept`);
}

const users = {};

test('login dengan password membuka kunci dan mengubah kunci server menjadi mode password', async () => {
  users.ana = await register();
  users.budi = await register();
  await makeFriends(users.ana, users.budi);

  await session.startChatKeys({ userId: users.ana.user.id, token: users.ana.token, password: PASSWORD });
  assert.equal(session.getChatKeyState().status, 'ready');
  const me = await api(users.ana.token, 'GET', '/api/chat-keys/me');
  assert.equal(me.mode, 'password', 'salinan mode server diganti blob yang dibungkus password');
  assert.equal(me.privateKey, undefined);
});

test('pesan DM dua arah terbaca oleh lawan bicara, dan isi yang terkirim berupa ciphertext', async () => {
  await session.startChatKeys({ userId: users.ana.user.id, token: users.ana.token, password: PASSWORD });
  const body = await session.encryptDirectText(users.budi.user.id, 'Halo Budi, main Ludo yuk!');
  const sent = await api(users.ana.token, 'POST', `/api/friends/${users.budi.user.id}/messages`, body);
  assert.equal(sent.status, 200);
  assert.equal(sent.message.enc, 1);
  assert.notEqual(sent.message.text, 'Halo Budi, main Ludo yuk!');
  users.anaMsg = sent.message;

  // Sisi Budi: sesi pindah ke Budi (login dengan password Budi)
  await session.startChatKeys({ userId: users.budi.user.id, token: users.budi.token, password: PASSWORD });
  const opened = await session.revealDirectMessage(sent.message, users.ana.user.id);
  assert.equal(opened.text, 'Halo Budi, main Ludo yuk!');
  assert.equal(opened.encState, 'ok');

  // Balasan dari Budi terbaca oleh Ana
  const reply = await session.encryptDirectText(users.ana.user.id, 'Siap!');
  const sentBack = await api(users.budi.token, 'POST', `/api/friends/${users.ana.user.id}/messages`, reply);
  await session.startChatKeys({ userId: users.ana.user.id, token: users.ana.token, password: PASSWORD });
  const back = await session.revealDirectMessage(sentBack.message, users.budi.user.id);
  assert.equal(back.text, 'Siap!');
});

test('sesi dipulihkan tanpa password: terkunci, password salah ditolak, password benar membuka', async () => {
  await session.clearChatKeys(users.ana.user.id);
  assert.equal(session.getChatKeyState().status, 'idle');

  await session.startChatKeys({ userId: users.ana.user.id, token: users.ana.token });
  assert.equal(session.getChatKeyState().status, 'locked');
  await assert.rejects(session.encryptDirectText(users.budi.user.id, 'coba'), /belum terbuka/);

  // Pesan yang belum bisa dibuka tampil sebagai teks terkunci, bukan ciphertext
  const hidden = await session.revealDirectMessage(users.anaMsg, users.budi.user.id);
  assert.equal(hidden.encState, 'locked');
  assert.equal(hidden.text, session.LOCKED_TEXT);

  await session.unlockChatKey('Salah#999');
  assert.equal(session.getChatKeyState().status, 'locked');
  assert.match(session.getChatKeyState().error, /tidak cocok/);

  await session.unlockChatKey(PASSWORD);
  assert.equal(session.getChatKeyState().status, 'ready');
});

test('reset admin: kunci lama hilang, login meminta kunci baru, pesan lama tidak terbuka', async () => {
  // Pesan Ana ke Budi dibuat dengan kunci sebelum reset
  await session.startChatKeys({ userId: users.ana.user.id, token: users.ana.token, password: PASSWORD });
  const preReset = await session.encryptDirectText(users.budi.user.id, 'sebelum reset');
  const sentPre = await api(users.ana.token, 'POST', `/api/friends/${users.budi.user.id}/messages`, preReset);
  assert.equal(sentPre.status, 200);

  await usersApi.adminUpdateUser(users.ana.user.id, { newPassword: 'Reset#Admin999' });

  await session.startChatKeys({ userId: users.ana.user.id, token: users.ana.token, password: 'Reset#Admin999' });
  assert.equal(session.getChatKeyState().status, 'needs-key');
  await assert.rejects(session.encryptDirectText(users.budi.user.id, 'kirim'), /belum terbuka/);

  // Kunci baru dibuat dari password reset, versi naik
  await session.createChatKey('Reset#Admin999');
  assert.equal(session.getChatKeyState().status, 'ready');
  assert.equal(session.getChatKeyState().keyVersion, 2);

  // Budi tidak bisa membuka pesan dari kunci lama Ana
  await session.startChatKeys({ userId: users.budi.user.id, token: users.budi.token, password: PASSWORD });
  const oldMsg = await session.revealDirectMessage(sentPre.message, users.ana.user.id);
  assert.equal(oldMsg.encState, 'old-key');
  assert.equal(oldMsg.text, session.OLD_KEY_TEXT);

  // Pesan baru dengan kunci baru terbaca
  await session.startChatKeys({ userId: users.ana.user.id, token: users.ana.token, password: 'Reset#Admin999' });
  const fresh = await session.encryptDirectText(users.budi.user.id, 'setelah kunci baru');
  const sentFresh = await api(users.ana.token, 'POST', `/api/friends/${users.budi.user.id}/messages`, fresh);
  await session.startChatKeys({ userId: users.budi.user.id, token: users.budi.token, password: PASSWORD });
  const readFresh = await session.revealDirectMessage(sentFresh.message, users.ana.user.id);
  assert.equal(readFresh.text, 'setelah kunci baru');
});

test('ganti password membungkus ulang kunci: password lama tidak lagi membuka', async () => {
  await session.startChatKeys({ userId: users.ana.user.id, token: users.ana.token, password: 'Reset#Admin999' });
  const change = await session.prepareChatKeyForPasswordChange({ currentPassword: 'Reset#Admin999', newPassword: 'Baru#Lagi777' });
  const saved = await api(users.ana.token, 'PUT', '/api/auth/profile', {
    currentPassword: 'Reset#Admin999',
    newPassword: 'Baru#Lagi777',
    chatKey: change.chatKey
  });
  assert.equal(saved.status, 200, JSON.stringify(saved));
  change.commit();
  assert.equal(session.getChatKeyState().status, 'ready');

  await session.clearChatKeys(users.ana.user.id);
  await session.startChatKeys({ userId: users.ana.user.id, token: users.ana.token, password: 'Reset#Admin999' });
  assert.equal(session.getChatKeyState().status, 'locked', 'password lama tidak membuka kunci setelah diganti');
  await session.unlockChatKey('Baru#Lagi777');
  assert.equal(session.getChatKeyState().status, 'ready');
});

test('ganti password dengan password saat ini yang salah ditolak sebelum server berubah', async () => {
  await assert.rejects(
    session.prepareChatKeyForPasswordChange({ currentPassword: 'Salah#999', newPassword: 'Lainnya#1234' }),
    /tidak sesuai/
  );
  const me = await api(users.ana.token, 'GET', '/api/chat-keys/me');
  assert.equal(me.mode, 'password');
});

test('logout menghapus sesi kunci dari memori', async () => {
  await session.startChatKeys({ userId: users.ana.user.id, token: users.ana.token, password: 'Baru#Lagi777' });
  await session.clearChatKeys(users.ana.user.id);
  assert.equal(session.getChatKeyState().status, 'idle');
  await assert.rejects(session.encryptDirectText(users.budi.user.id, 'x'), /belum terbuka/);
});
