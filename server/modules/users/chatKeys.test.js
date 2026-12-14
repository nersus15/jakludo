// Integration test kunci chat E2EE milik user (GET/PUT /api/chat-keys/me, ganti password, reset admin).
// Mode lokal (state di memori). Pesan dan kunci DM dites di server/modules/social/chat.test.js.
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');

const helpers = require('../../testing/helpers');
const dataDir = helpers.useTempDataDir();
const { server, rooms, shutdown } = require('../../index');
const bootstrap = require('../../bootstrap/state');
const usersApi = require('./index');
const fixture = require('../../testing/chatKeyFixture');
bootstrap.initLocal();

const harness = helpers.createHarness({ server, rooms, shutdown, dataDir });

let url;
let seq = 0;

test.before(async () => {
  url = await harness.start();
});

test.after(async () => {
  await harness.stop();
});

async function register() {
  const username = `ck_${Date.now().toString(36)}_${++seq}`;
  const res = await fetch(`${url}/api/auth/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username, email: `${username}@playgo.test`, password: 'Rahasia#123', name: username })
  });
  const body = await res.json();
  return { token: body.token, user: body.user };
}

function call(token, method, route, body) {
  return fetch(`${url}${route}`, {
    method,
    headers: {
      Authorization: `Bearer ${token}`,
      ...(body ? { 'Content-Type': 'application/json' } : {})
    },
    body: body ? JSON.stringify(body) : undefined
  }).then(async r => ({ status: r.status, ...(await r.json()) }));
}

test('GET /chat-keys/me membuat kunci mode server sekali, dan private key-nya bisa dibaca sebagai P-256', async () => {
  const alice = await register();
  const first = await call(alice.token, 'GET', '/api/chat-keys/me');
  assert.equal(first.status, 200);
  assert.equal(first.mode, 'server');
  assert.equal(first.keyVersion, 1);
  assert.equal(Buffer.from(first.publicKey, 'base64').length, 91);
  // Kunci privat PKCS8 P-256 harus bisa diimpor Node (kunci yang sama dengan public key)
  const priv = crypto.createPrivateKey({ key: Buffer.from(first.privateKey, 'base64'), format: 'der', type: 'pkcs8' });
  const pubFromPriv = crypto.createPublicKey(priv).export({ type: 'spki', format: 'der' }).toString('base64');
  assert.equal(pubFromPriv, first.publicKey);

  const second = await call(alice.token, 'GET', '/api/chat-keys/me');
  assert.equal(second.publicKey, first.publicKey, 'GET kedua tidak membuat kunci baru');
  assert.equal(second.privateKey, first.privateKey);
});

test('PUT /chat-keys/me membungkus ulang kunci dengan password (mode password), versi dicek', async () => {
  const bob = await register();
  const me = await call(bob.token, 'GET', '/api/chat-keys/me');
  const payload = fixture.clientKeyPayload({ publicKey: me.publicKey, expectedVersion: 1 });

  const saved = await call(bob.token, 'PUT', '/api/chat-keys/me', payload);
  assert.equal(saved.status, 200);
  assert.equal(saved.mode, 'password');
  assert.equal(saved.keyVersion, 1);

  const after = await call(bob.token, 'GET', '/api/chat-keys/me');
  assert.equal(after.mode, 'password');
  assert.equal(after.wrappedPrivateKey, payload.wrappedPrivateKey);
  assert.equal(after.wrapIv, payload.wrapIv);
  assert.equal(after.kdfSalt, payload.kdfSalt);
  assert.equal(after.kdfIterations, 600000);
  assert.equal(after.privateKey, undefined, 'mode password tidak mengirim private key polos');

  // Versi salah -> konflik
  const stale = await call(bob.token, 'PUT', '/api/chat-keys/me', { ...payload, expectedVersion: 7 });
  assert.equal(stale.status, 409);

  // Public key berbeda saat mode password -> ditolak (kunci tidak boleh berganti diam-diam)
  const swapped = await call(bob.token, 'PUT', '/api/chat-keys/me', fixture.clientKeyPayload({ expectedVersion: 1 }));
  assert.equal(swapped.status, 409);
});

test('PUT /chat-keys/me menolak bentuk kunci yang salah', async () => {
  const carol = await register();
  const me = await call(carol.token, 'GET', '/api/chat-keys/me');
  const base = fixture.clientKeyPayload({ publicKey: me.publicKey, expectedVersion: 1 });

  const badPub = await call(carol.token, 'PUT', '/api/chat-keys/me', { ...base, publicKey: crypto.randomBytes(40).toString('base64') });
  assert.equal(badPub.status, 400);
  const badIv = await call(carol.token, 'PUT', '/api/chat-keys/me', { ...base, wrapIv: crypto.randomBytes(8).toString('base64') });
  assert.equal(badIv.status, 400);
  const badIter = await call(carol.token, 'PUT', '/api/chat-keys/me', { ...base, kdfIterations: 10 });
  assert.equal(badIter.status, 400);
  const noVersion = await call(carol.token, 'PUT', '/api/chat-keys/me', { ...base, expectedVersion: undefined });
  assert.equal(noVersion.status, 400);
});

test('reset password admin menandai kunci lost, versi naik, dan kunci baru bisa dibuat', async () => {
  const dan = await register();
  const me = await call(dan.token, 'GET', '/api/chat-keys/me');
  await call(dan.token, 'PUT', '/api/chat-keys/me', fixture.clientKeyPayload({ publicKey: me.publicKey, expectedVersion: 1 }));

  // Reset admin (jalur yang sama dengan panel admin: adminUpdateUser dengan newPassword)
  const reset = await usersApi.adminUpdateUser(dan.user.id, { newPassword: 'Baru#Sekali123' });
  assert.equal(reset.success, true);

  const lost = await call(dan.token, 'GET', '/api/chat-keys/me');
  assert.equal(lost.mode, 'lost');
  assert.equal(lost.keyVersion, 2);
  assert.equal(lost.publicKey, null);
  assert.equal(lost.wrappedPrivateKey, undefined);

  // Kunci lama (versi 1) ditolak, kunci baru di versi 2 diterima dan public key boleh berganti
  const stale = await call(dan.token, 'PUT', '/api/chat-keys/me', fixture.clientKeyPayload({ expectedVersion: 1 }));
  assert.equal(stale.status, 409);
  const fresh = await call(dan.token, 'PUT', '/api/chat-keys/me', fixture.clientKeyPayload({ expectedVersion: 2 }));
  assert.equal(fresh.status, 200);
  assert.equal(fresh.mode, 'password');
  assert.equal(fresh.keyVersion, 2);
});

test('ganti password profil wajib membawa kunci chat dan membungkusnya dalam satu request', async () => {
  const eve = await register();
  const me = await call(eve.token, 'GET', '/api/chat-keys/me');
  const noKey = await call(eve.token, 'PUT', '/api/auth/profile', { currentPassword: 'Rahasia#123', newPassword: 'Ganti#Dulu456' });
  assert.equal(noKey.status, 400);
  assert.match(noKey.error, /Kunci chat wajib/);

  const ok = await call(eve.token, 'PUT', '/api/auth/profile', {
    currentPassword: 'Rahasia#123',
    newPassword: 'Ganti#Dulu456',
    chatKey: fixture.clientKeyPayload({ publicKey: me.publicKey, expectedVersion: 1 })
  });
  assert.equal(ok.status, 200);
  const after = await call(eve.token, 'GET', '/api/chat-keys/me');
  assert.equal(after.mode, 'password');
  assert.equal(after.keyVersion, 1);
  assert.equal(after.publicKey, me.publicKey, 'public key tetap sama setelah ganti password');
});

test('public key hanya diberikan untuk diri sendiri dan teman', async () => {
  const frank = await register();
  const grace = await register();
  const stranger = await register();
  await call(frank.token, 'POST', '/api/friends/request', { username: grace.user.username });
  await call(grace.token, 'POST', `/api/friends/${frank.user.id}/accept`);

  const forStranger = await call(frank.token, 'GET', `/api/chat-keys?userIds=${stranger.user.id}`);
  assert.equal(forStranger.status, 403);

  const forFriend = await call(frank.token, 'GET', `/api/chat-keys?userIds=${grace.user.id}`);
  assert.equal(forFriend.status, 200);
  assert.equal(forFriend.keys[0].userId, grace.user.id);
  assert.equal(Buffer.from(forFriend.keys[0].publicKey, 'base64').length, 91);

  const bad = await call(frank.token, 'GET', '/api/chat-keys?userIds=');
  assert.equal(bad.status, 400);
});
