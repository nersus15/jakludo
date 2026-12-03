'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { io: ioClient } = require('socket.io-client');

const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'playgo-feedback-test-'));
process.env.JAKLUDO_DATA_DIR = dataDir;
process.env.NODE_ENV = 'test';

const { server, shutdown } = require('../index');
const db = require('../db');

let url = '';

test.before(async () => {
  await new Promise(resolve => server.listen(0, resolve));
  url = `http://localhost:${server.address().port}`;
});

test.after(async () => {
  shutdown();
  await new Promise(resolve => server.close(resolve));
  fs.rmSync(dataDir, { recursive: true, force: true });
});

async function registerUser(username, isAdmin = false) {
  const res = await fetch(`${url}/api/auth/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      username,
      email: `${username}@playgo.test`,
      password: 'Rahasia#123',
      name: username
    })
  });
  const data = await res.json();
  assert.equal(res.status, 200, `Registrasi ${username} gagal: ${JSON.stringify(data)}`);
  if (isAdmin && data.user?.id) {
    await db.setUserRole(data.user.id, 'admin');
  }
  return data;
}

async function apiJson(route, { method = 'GET', token = '', body = undefined } = {}) {
  const headers = {};
  if (token) headers.Authorization = `Bearer ${token}`;
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const res = await fetch(`${url}${route}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined
  });
  const data = await res.json().catch(() => ({}));
  return { status: res.status, data };
}

test('Validasi rating wajib integer 1-5 & guest feedback bekerja', async () => {
  // Rating tidak valid
  const invalid0 = await apiJson('/api/feedback', {
    method: 'POST',
    body: { rating: 0, comment: 'Harus ditolak' }
  });
  assert.equal(invalid0.status, 400);
  assert.equal(invalid0.data.success, false);

  const invalid6 = await apiJson('/api/feedback', {
    method: 'POST',
    body: { rating: 6, comment: 'Terlalu tinggi' }
  });
  assert.equal(invalid6.status, 400);

  // Guest submit valid
  const guestOk = await apiJson('/api/feedback', {
    method: 'POST',
    body: {
      rating: 4,
      comment: 'Balap mobil ECHO asyik banget!',
      playerName: 'Budi Tamu',
      gameType: 'echo_car_race',
      source: 'post_game_modal'
    }
  });
  assert.equal(guestOk.status, 201);
  assert.equal(guestOk.data.success, true);
  assert.equal(guestOk.data.item.playerName, 'Budi Tamu');
  assert.equal(guestOk.data.item.isGuest, true);
  assert.equal(guestOk.data.item.rating, 4);
  assert.equal(guestOk.data.item.gameType, 'echo_car_race');
  assert.equal(guestOk.data.item.source, 'post_game_modal');
});

test('Alur status 1x user login, akses Admin CMS 403/200, dan event realtime Socket.IO', async () => {
  const player = await registerUser('feedback_player', false);
  const admin = await registerUser('feedback_admin', true);

  // Non-admin ditolak untuk endpoint CMS dan subscription socket admin
  const forbiddenRes = await apiJson('/api/admin/feedback', { token: player.token });
  assert.equal(forbiddenRes.status, 403);

  // Cek status sebelum kirim
  const statusBefore = await apiJson('/api/feedback/status', { token: player.token });
  assert.equal(statusBefore.status, 200);
  assert.equal(statusBefore.data.hasSubmitted, false);

  // Sambungkan Socket.IO admin ke room realtime admin:feedback
  const adminSocket = ioClient(url, {
    auth: { token: admin.token },
    transports: ['websocket']
  });
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Admin socket connect timeout')), 4000);
    adminSocket.on('connect', () => {
      clearTimeout(timer);
      resolve();
    });
    adminSocket.on('connect_error', err => {
      clearTimeout(timer);
      reject(err);
    });
  });

  // Non-admin socket ditolak subscribe
  const nonAdminSocket = ioClient(url, {
    auth: { token: player.token },
    transports: ['websocket']
  });
  await new Promise(resolve => nonAdminSocket.on('connect', resolve));
  const nonAdminSub = await new Promise(resolve => {
    nonAdminSocket.emit('admin:feedback:subscribe', { token: player.token }, resolve);
  });
  assert.equal(nonAdminSub.ok, false);
  nonAdminSocket.disconnect();

  const adminSub = await new Promise(resolve => {
    adminSocket.emit('admin:feedback:subscribe', { token: admin.token }, resolve);
  });
  assert.equal(adminSub.ok, true);

  // Dengarkan event realtime baru/update/hapus
  const newPromise = new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Realtime admin:feedback:new timeout')), 4000);
    adminSocket.once('admin:feedback:new', payload => {
      clearTimeout(timer);
      resolve(payload);
    });
  });

  const submitRes = await apiJson('/api/feedback', {
    method: 'POST',
    token: player.token,
    body: {
      rating: 5,
      comment: 'Ludo dan Echo seru buat mabar malam minggu!',
      gameType: 'ludo',
      source: 'post_game_modal'
    }
  });
  assert.equal(submitRes.status, 201);
  const createdId = submitRes.data.item.id;

  const realtimeNew = await newPromise;
  assert.equal(realtimeNew.item.id, createdId);
  assert.equal(realtimeNew.item.rating, 5);
  assert.equal(realtimeNew.item.playerName, 'feedback_player');

  // Status sesudah kirim jadi true agar modal 1x pasca-game tidak muncul lagi di login berikutnya
  const statusAfter = await apiJson('/api/feedback/status', { token: player.token });
  assert.equal(statusAfter.status, 200);
  assert.equal(statusAfter.data.hasSubmitted, true);

  // Admin list & summary
  const listRes = await apiJson('/api/admin/feedback?rating=5', { token: admin.token });
  assert.equal(listRes.status, 200);
  assert.ok(listRes.data.items.some(it => it.id === createdId));
  assert.ok(listRes.data.summary.averageRating >= 4);

  // Update status & note memicu admin:feedback:updated
  const updatedPromise = new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Realtime admin:feedback:updated timeout')), 4000);
    adminSocket.once('admin:feedback:updated', payload => {
      clearTimeout(timer);
      resolve(payload);
    });
  });

  const patchRes = await apiJson(`/api/admin/feedback/${createdId}`, {
    method: 'PATCH',
    token: admin.token,
    body: { status: 'resolved', adminNote: 'Sudah ditindaklanjuti' }
  });
  assert.equal(patchRes.status, 200);
  assert.equal(patchRes.data.item.status, 'resolved');
  assert.equal(patchRes.data.item.adminNote, 'Sudah ditindaklanjuti');

  const realtimeUpdated = await updatedPromise;
  assert.equal(realtimeUpdated.item.status, 'resolved');

  // Delete memicu admin:feedback:deleted
  const deletedPromise = new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Realtime admin:feedback:deleted timeout')), 4000);
    adminSocket.once('admin:feedback:deleted', payload => {
      clearTimeout(timer);
      resolve(payload);
    });
  });

  const delRes = await apiJson(`/api/admin/feedback/${createdId}`, {
    method: 'DELETE',
    token: admin.token
  });
  assert.equal(delRes.status, 200);
  assert.equal(delRes.data.id, createdId);

  const realtimeDeleted = await deletedPromise;
  assert.equal(realtimeDeleted.id, createdId);

  adminSocket.disconnect();

  // Admin email broadcast endpoints (403 non-admin, dryRun & testEmail admin)
  const blastForbidden = await apiJson('/api/admin/feedback/email-blast', {
    method: 'POST',
    token: player.token,
    body: { dryRun: true }
  });
  assert.equal(blastForbidden.status, 403);

  const blastDry = await apiJson('/api/admin/feedback/email-blast', {
    method: 'POST',
    token: admin.token,
    body: {
      dryRun: true,
      campaignKey: 'feedback_test_v1',
      customSubject: 'Beri nilai PlayGo yuk!'
    }
  });
  assert.equal(blastDry.status, 200);
  assert.equal(blastDry.data.success, true);
  assert.equal(blastDry.data.dryRun, true);
  assert.equal(blastDry.data.preview.subject, 'Beri nilai PlayGo yuk!');
  assert.ok(blastDry.data.preview.html.includes('?feedback=1'));

  const blastTest = await apiJson('/api/admin/feedback/email-blast', {
    method: 'POST',
    token: admin.token,
    body: {
      dryRun: false,
      campaignKey: 'feedback_test_v1',
      testEmail: 'tester_fb@playgo.test'
    }
  });
  assert.equal(blastTest.status, 200);
  assert.equal(blastTest.data.mode, 'test');
  assert.equal(blastTest.data.enqueued, 1);
});
