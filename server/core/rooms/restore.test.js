// Tes kerangka pemulihan room (core/rooms/restore.js): pendaftaran game, batas umur snapshot, klaim kode,
// dan penutupan snapshot yang tidak bisa dipulihkan. Game di sini adalah game uji dengan nama unik.
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'jakludo-room-framework-'));
process.env.JAKLUDO_DATA_DIR = dataDir;
process.env.NODE_ENV = 'test';

const registry = require('./registry');
const roomSnapshot = require('./snapshot');
const roomRestore = require('./restore');

const MINUTE = 60 * 1000;

test.after(() => {
  roomSnapshot.stateSlice.apply({ rows: [] });
  fs.rmSync(dataDir, { recursive: true, force: true });
});

function fakeGame(name, { restore, resume } = {}) {
  const calls = { restore: [], resume: [] };
  roomRestore.registerRoomGame({
    game: name,
    serialize: room => ({ id: room.id, players: room.players, status: room.status }),
    restore: data => {
      calls.restore.push(data.code);
      if (restore) return restore(data);
      return { id: `${name}-${data.code}`, code: data.code, status: data.state.status, players: data.state.players };
    },
    resume: room => {
      calls.resume.push(room.code);
      if (resume) resume(room);
    }
  });
  return calls;
}

function seedRows(rows) {
  roomSnapshot.stateSlice.apply({
    rows: rows.map(({ code, game, state, updatedAt }) => ({ code, game, state, updated_at: updatedAt }))
  });
}

test('registerRoomGame menolak nama game kosong dan handler yang tidak lengkap', () => {
  assert.throws(() => roomRestore.registerRoomGame({ game: '  ', serialize() {}, restore() {}, resume() {} }), /nama game wajib diisi/);
  assert.throws(() => roomRestore.registerRoomGame({ game: 'uji-tanpa-serialize', restore() {}, resume() {} }), /menyediakan serialize\(\)/);
  assert.throws(() => roomRestore.registerRoomGame({ game: 'uji-tanpa-resume', serialize() {}, restore() {} }), /menyediakan resume\(\)/);
  assert.equal(roomRestore.registeredGames().includes('uji-tanpa-resume'), false);
});

test('batas umur default 30 menit dan bisa diatur lewat ROOM_RESTORE_MAX_AGE_MS', () => {
  const saved = process.env.ROOM_RESTORE_MAX_AGE_MS;
  try {
    delete process.env.ROOM_RESTORE_MAX_AGE_MS;
    assert.equal(roomRestore.getRestoreMaxAgeMs(), 30 * MINUTE);
    process.env.ROOM_RESTORE_MAX_AGE_MS = '';
    assert.equal(roomRestore.getRestoreMaxAgeMs(), 30 * MINUTE, 'env kosong memakai default, bukan 0');
    process.env.ROOM_RESTORE_MAX_AGE_MS = 'bukan-angka';
    assert.equal(roomRestore.getRestoreMaxAgeMs(), 30 * MINUTE);
    process.env.ROOM_RESTORE_MAX_AGE_MS = '90000';
    assert.equal(roomRestore.getRestoreMaxAgeMs(), 90000);
    process.env.ROOM_RESTORE_MAX_AGE_MS = '0';
    assert.equal(roomRestore.getRestoreMaxAgeMs(), 0);
  } finally {
    if (saved === undefined) delete process.env.ROOM_RESTORE_MAX_AGE_MS;
    else process.env.ROOM_RESTORE_MAX_AGE_MS = saved;
  }
});

test('snapshot lebih tua dari batas ditutup dan tidak dipulihkan, sedangkan yang masih baru dipulihkan', t => {
  t.mock.method(console, 'log', () => {});
  const calls = fakeGame('uji-umur');
  const now = Date.now();
  seedRows([
    { code: 'UMRTU', game: 'uji-umur', state: { status: 'playing', players: [] }, updatedAt: now - 31 * MINUTE },
    { code: 'UMRBR', game: 'uji-umur', state: { status: 'playing', players: [] }, updatedAt: now - 5 * MINUTE }
  ]);

  const summary = roomRestore.restoreRooms('uji-umur', { now, maxAgeMs: 30 * MINUTE });

  assert.deepEqual(summary, { restored: 1, closed: 1, skipped: 0 });
  assert.deepEqual(calls.restore, ['UMRBR'], 'snapshot tua tidak boleh sampai ke restore');
  assert.deepEqual(calls.resume, ['UMRBR']);
  assert.equal(registry.gameOf('UMRBR'), 'uji-umur');
  assert.equal(registry.has('UMRTU'), false, 'kode snapshot yang ditutup tidak diklaim');
  const left = roomSnapshot.loadRooms('uji-umur').map(r => r.code);
  assert.deepEqual(left, ['UMRBR'], 'snapshot yang ditutup dihapus dari tabel rooms');
  registry.release('UMRBR');
  seedRows([]);
});

test('batas umur dari env dibaca saat pemulihan berjalan', t => {
  t.mock.method(console, 'log', () => {});
  const saved = process.env.ROOM_RESTORE_MAX_AGE_MS;
  process.env.ROOM_RESTORE_MAX_AGE_MS = String(2 * MINUTE);
  try {
    const calls = fakeGame('uji-env');
    const now = Date.now();
    seedRows([{ code: 'ENVUJ', game: 'uji-env', state: { status: 'waiting', players: [] }, updatedAt: now - 3 * MINUTE }]);
    const summary = roomRestore.restoreRooms('uji-env', { now });
    assert.equal(summary.closed, 1);
    assert.deepEqual(calls.restore, []);
  } finally {
    if (saved === undefined) delete process.env.ROOM_RESTORE_MAX_AGE_MS;
    else process.env.ROOM_RESTORE_MAX_AGE_MS = saved;
    seedRows([]);
  }
});

test('kode snapshot yang sudah dipakai game lain dilewati dan snapshotnya tetap ada', t => {
  const errors = t.mock.method(console, 'error', () => {});
  t.mock.method(console, 'log', () => {});
  const calls = fakeGame('uji-bentrok');
  registry.claim('BNTRK', 'uji-lain');
  seedRows([{ code: 'BNTRK', game: 'uji-bentrok', state: { status: 'waiting', players: [] }, updatedAt: Date.now() }]);

  const summary = roomRestore.restoreRooms('uji-bentrok');

  assert.deepEqual(summary, { restored: 0, closed: 0, skipped: 1 });
  assert.deepEqual(calls.restore, [], 'restore tidak dipanggil bila kode bentrok');
  assert.equal(errors.mock.callCount(), 1);
  assert.equal(registry.gameOf('BNTRK'), 'uji-lain');
  assert.equal(roomSnapshot.loadRooms('uji-bentrok').length, 1, 'snapshot yang bentrok tidak dihapus');
  registry.release('BNTRK');
  seedRows([]);
});

test('restore yang menolak snapshot melepas kodenya dan tidak memanggil resume', t => {
  const errors = t.mock.method(console, 'error', () => {});
  t.mock.method(console, 'log', () => {});
  const calls = fakeGame('uji-tolak', { restore: () => null });
  seedRows([{ code: 'TLKAK', game: 'uji-tolak', state: { status: 'waiting' }, updatedAt: Date.now() }]);

  const summary = roomRestore.restoreRooms('uji-tolak');

  assert.deepEqual(summary, { restored: 0, closed: 0, skipped: 1 });
  assert.deepEqual(calls.restore, ['TLKAK']);
  assert.deepEqual(calls.resume, []);
  assert.equal(registry.has('TLKAK'), false, 'kode dilepas agar bisa dipakai room baru');
  assert.equal(errors.mock.callCount(), 1);
  seedRows([]);
});

test('saveRoomSnapshot menulis snapshot dengan game pemiliknya, dan pemulihan hanya mengambil game itu', t => {
  t.mock.method(console, 'log', () => {});
  const mine = fakeGame('uji-simpan-a');
  const other = fakeGame('uji-simpan-b');
  seedRows([]);

  roomRestore.saveRoomSnapshot('uji-simpan-a', { id: 'r1', code: 'SIMPN', status: 'waiting', players: [] });
  roomRestore.saveRoomSnapshot('uji-simpan-b', { id: 'r2', code: 'SIMPO', status: 'waiting', players: [] });

  assert.deepEqual(roomSnapshot.loadRooms('uji-simpan-a').map(r => r.code), ['SIMPN']);
  assert.deepEqual(roomSnapshot.loadRooms('uji-simpan-b').map(r => r.code), ['SIMPO']);

  roomRestore.restoreRooms('uji-simpan-a', { now: Date.now() });
  assert.deepEqual(mine.restore, ['SIMPN']);
  assert.deepEqual(other.restore, [], 'game lain tidak ikut dipulihkan');
  registry.release('SIMPN');
  roomRestore.deleteRoomSnapshot('SIMPO');
  seedRows([]);
});

test('baris snapshot tanpa kolom game (format sebelum migrasi 039) dianggap game ludo', () => {
  seedRows([]);
  roomSnapshot.stateSlice.apply({
    rows: [{ code: 'LAMA1', state: { status: 'waiting' }, updated_at: Date.now() }]
  });
  assert.deepEqual(roomSnapshot.loadRooms('ludo').map(r => r.code), ['LAMA1']);
  assert.deepEqual(roomSnapshot.loadRooms('snakes').map(r => r.code), []);
  seedRows([]);
});

test('onDiscard dipanggil dengan alasan expired untuk snapshot tua, dan failed untuk snapshot yang gagal dipulihkan', t => {
  t.mock.method(console, 'log', () => {});
  t.mock.method(console, 'error', () => {});
  const discarded = [];
  roomRestore.registerRoomGame({
    game: 'uji-buang',
    serialize: room => ({ id: room.id, code: room.code, players: [] }),
    restore: data => (data.state.broken ? null : { id: 'x', code: data.code, players: [] }),
    resume: () => {},
    onDiscard: info => discarded.push({ code: info.code, reason: info.reason, matchId: info.state.matchId || null })
  });
  const now = Date.now();
  seedRows([
    { code: 'BUANG', game: 'uji-buang', state: { matchId: 'm-tua' }, updatedAt: now - 31 * MINUTE },
    { code: 'GAGAL', game: 'uji-buang', state: { broken: true, matchId: 'm-gagal' }, updatedAt: now - MINUTE }
  ]);

  const summary = roomRestore.restoreRooms('uji-buang', { now, maxAgeMs: 30 * MINUTE });

  assert.deepEqual(summary, { restored: 0, closed: 1, skipped: 1 });
  assert.deepEqual(discarded, [
    { code: 'BUANG', reason: 'expired', matchId: 'm-tua' },
    { code: 'GAGAL', reason: 'failed', matchId: 'm-gagal' }
  ]);
  const left = roomSnapshot.loadRooms('uji-buang').map(r => r.code);
  assert.deepEqual(left, ['GAGAL'], 'snapshot yang gagal dipulihkan tetap dibiarkan, yang tua ditutup');
  roomRestore.deleteRoomSnapshot('GAGAL');
  seedRows([]);
});

test('galat onDiscard dicatat dan tidak menghentikan pemulihan game', t => {
  const errors = t.mock.method(console, 'error', () => {});
  t.mock.method(console, 'log', () => {});
  const restored = [];
  roomRestore.registerRoomGame({
    game: 'uji-galat-buang',
    serialize: () => ({}),
    restore: data => {
      restored.push(data.code);
      return { id: 'y', code: data.code, status: 'waiting', players: [] };
    },
    resume: () => {},
    onDiscard: () => {
      throw new Error('rusak');
    }
  });
  seedRows([
    { code: 'GBTUA', game: 'uji-galat-buang', state: { players: [] }, updatedAt: Date.now() - 31 * MINUTE },
    { code: 'GBBRU', game: 'uji-galat-buang', state: { players: [] }, updatedAt: Date.now() }
  ]);

  const summary = roomRestore.restoreRooms('uji-galat-buang', { now: Date.now(), maxAgeMs: 30 * MINUTE });

  assert.deepEqual(summary, { restored: 1, closed: 1, skipped: 0 });
  assert.deepEqual(restored, ['GBBRU']);
  assert.equal(errors.mock.callCount(), 1);
  registry.release('GBBRU');
  seedRows([]);
});

test('registerRoomGame menolak onDiscard yang bukan fungsi', () => {
  assert.throws(
    () => roomRestore.registerRoomGame({ game: 'uji-discard-salah', serialize() {}, restore() {}, resume() {}, onDiscard: 'x' }),
    /onDiscard harus fungsi/
  );
});
