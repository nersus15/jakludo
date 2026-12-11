// Tes unit aturan hadiah Coins yang bisa diatur admin (B9): validasi skema, penyimpanan override, dan snapshot.
// Tes HTTP admin ada di server/admin/rewards-rules.test.js; tes pertandingan di rules-match.test.js.
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'jakludo-reward-rules-'));
process.env.JAKLUDO_DATA_DIR = dataDir;
process.env.NODE_ENV = 'test';

const rewards = require('./index');
const { GAMES } = require('./config');

test.beforeEach(() => rewards.resetForTests());
test.after(() => {
  rewards.resetForTests();
  fs.rmSync(dataDir, { recursive: true, force: true });
});

const copy = value => JSON.parse(JSON.stringify(value));
const human = (id) => ({ id, userId: `u_${id}`, isBot: false, hasAccount: true });

test('aturan bawaan lolos validasi dan menjadi nilai awal tiap game', () => {
  for (const game of Object.keys(GAMES)) {
    const defaults = rewards.getDefaultRules(game);
    assert.deepEqual(rewards.validateRules(game, copy(defaults)), defaults, `${game} bawaan harus valid`);
    assert.deepEqual(rewards.getRules(game), defaults);
    assert.equal(rewards.isOverridden(game), false);
  }
});

test('validasi menolak input salah dengan status 400 dan pesan yang menunjuk field', () => {
  const base = copy(rewards.getDefaultRules('ludo'));
  const cases = [
    ['bukan objek', null, /harus berupa objek/],
    ['angka dikirim sebagai teks', { ...base, dailyBonus: '5' }, /dailyBonus: harus bilangan bulat/],
    ['pecahan', { ...base, dailyBonus: 5.5 }, /dailyBonus: harus bilangan bulat/],
    ['negatif', { ...base, dailyBonus: -1 }, /dailyBonus: tidak boleh negatif/],
    ['di atas batas', { ...base, dailyBonus: 1001 }, /dailyBonus: maksimal 1000/],
    ['key tidak dikenal', { ...base, bonusLain: 1 }, /bonusLain: tidak dikenal/],
    ['key wajib hilang', (() => { const x = copy(base); delete x.dailyBonus; return x; })(), /dailyBonus: wajib diisi/],
    ['jumlah hadiah peringkat tidak sesuai pemain', { ...base, placement: { ...base.placement, 3: [30, 15] } }, /placement\.3: harus berupa daftar 3 angka/],
    ['peringkat bawah mendapat lebih banyak', { ...base, placement: { ...base.placement, 2: [5, 30] } }, /placement\.2: peringkat yang lebih rendah/],
    ['kind diubah', { ...base, kind: 'winner' }, /kind: tidak boleh diubah/],
    ['soloBots diubah', { ...base, soloBots: 'allowed' }, /soloBots: tidak boleh diubah/],
    ['countBotMatches bukan boolean', { ...base, countBotMatches: 'ya' }, /countBotMatches: harus true atau false/],
    ['alasan selesai diubah', { ...base, exit: { reasons: ['resigned'] } }, /exit\.reasons: tidak boleh diubah/]
  ];
  for (const [label, input, pattern] of cases) {
    assert.throws(
      () => rewards.validateRules('ludo', input),
      err => err.status === 400 && pattern.test(err.message),
      label
    );
  }
  assert.throws(() => rewards.validateRules('tetris', {}), err => err.status === 404);
});

test('override lama (format botOpponent / winnerMustBeHuman, tanpa countBotMatches) tetap valid dan memakai default', () => {
  const legacy = {
    kind: 'winner',
    win: 40,
    draw: { amount: 5, minSteps: 6 },
    botOpponent: 'none',
    winnerMustBeHuman: true,
    exit: { reasons: ['resigned', 'abandonment'], minSteps: 4 }
  };
  const parsed = rewards.validateRules('chess', legacy);
  assert.equal(parsed.win, 40, 'angka override lama tidak hilang');
  assert.equal(parsed.countBotMatches, false, 'flag baru memakai default');
  assert.equal(parsed.soloBots, 'allowed', 'struktur dikunci dari config');
  assert.equal('botOpponent' in parsed, false);
  assert.equal('winnerMustBeHuman' in parsed, false);

  // Input admin lama yang masih mengirim kunci format lama juga diterima
  assert.equal(rewards.validateRules('ludo', { ...copy(rewards.getDefaultRules('ludo')), botOpponent: 'matchmaking' }).dailyBonus, 5);

  rewards.stateSlice.apply({
    rows: [{ game: 'chess', rules: legacy, updated_at: new Date(), updated_by: 'adm_4' }]
  });
  assert.equal(rewards.getRules('chess').win, 40);
  assert.equal(rewards.getRules('chess').countBotMatches, false);
  assert.equal(rewards.describeRule('chess').source, 'database');
});

test('countBotMatches diubah admin: tersimpan, dimuat ulang utuh, dan bisa dikembalikan ke bawaan', async () => {
  await rewards.updateRules('ludo', { ...copy(rewards.getDefaultRules('ludo')), countBotMatches: true }, { adminUser: { id: 'adm_5' } });
  assert.equal(rewards.getRules('ludo').countBotMatches, true);
  const dump = copy(rewards.stateSlice.dump());
  rewards.resetForTests();
  assert.equal(rewards.getRules('ludo').countBotMatches, false);
  rewards.stateSlice.load(dump);
  assert.equal(rewards.getRules('ludo').countBotMatches, true);

  await rewards.resetRules('ludo');
  assert.equal(rewards.getRules('ludo').countBotMatches, false);
});

test('validasi menerima batas bawah 0 dan batas atas 1000', () => {
  const quiz = copy(rewards.getDefaultRules('quiz'));
  assert.equal(rewards.validateRules('quiz', { ...quiz, win: 0 }).win, 0);
  assert.equal(rewards.validateRules('quiz', { ...quiz, win: 1000 }).win, 1000);
});

test('updateRules: nilai baru berlaku, nilai lama tetap utuh di snapshot yang sudah diambil', async () => {
  const snapshot = rewards.getRules('quiz');
  const { previous, current } = await rewards.updateRules('quiz', { ...copy(snapshot), win: 25 }, { adminUser: { id: 'adm_1' } });

  assert.equal(previous.win, 10);
  assert.equal(current.win, 25);
  assert.equal(rewards.getRules('quiz').win, 25);
  assert.equal(snapshot.win, 10, 'snapshot yang sudah diambil tidak berubah');
  assert.equal(rewards.isOverridden('quiz'), true);
  assert.equal(rewards.describeRule('quiz').source, 'database');

  const players = [human('a'), human('b')];
  assert.deepEqual(rewards.evaluateMatch('quiz', { players, winnerId: 'a' }, snapshot).awards, { a: { points: 10 } });
  assert.deepEqual(rewards.evaluateMatch('quiz', { players, winnerId: 'a' }).awards, { a: { points: 25 } });
});

test('updateRules yang gagal validasi tidak mengubah aturan yang berlaku', async () => {
  await assert.rejects(
    rewards.updateRules('chess', { ...copy(rewards.getDefaultRules('chess')), win: -5 }),
    err => err.status === 400
  );
  assert.equal(rewards.getRules('chess').win, 15);
  assert.equal(rewards.isOverridden('chess'), false);
});

test('resetRules mengembalikan game ke config kode dan mengembalikan nilai sebelumnya', async () => {
  await rewards.updateRules('snakes', { ...copy(rewards.getDefaultRules('snakes')), win: 40 });
  const { previous, current } = await rewards.resetRules('snakes');
  assert.equal(previous.win, 40);
  assert.equal(current.win, 15);
  assert.equal(rewards.getRules('snakes').win, 15);
  assert.equal(rewards.describeRule('snakes').source, 'config');
  assert.equal(rewards.describeRule('snakes').updatedAt, null);
});

test('snapshot yang tidak valid memakai aturan yang berlaku, tidak melempar', () => {
  const players = [human('a'), human('b')];
  const original = console.error;
  console.error = () => {};
  try {
    assert.deepEqual(rewards.evaluateMatch('quiz', { players, winnerId: 'a' }, { win: 'rusak' }).awards, { a: { points: 10 } });
  } finally {
    console.error = original;
  }
});

test('evaluateMatch dan isRewardable tanpa snapshot memakai aturan yang berlaku', async () => {
  await rewards.updateRules('ludo', { ...copy(rewards.getDefaultRules('ludo')), dailyBonus: 9 });
  const players = [human('a'), human('b')];
  const { awards } = rewards.evaluateMatch('ludo', {
    players: players.map(p => ({ ...p, lastDailyBonus: '2031-01-01' })),
    winnerId: 'a',
    ranking: ['a', 'b'],
    today: '2031-01-02'
  });
  assert.deepEqual(awards.a, { points: 30, dailyBonus: 9 });
  assert.equal(rewards.isRewardable('ludo', { players, reason: 'forfeit', allowBotMatch: true }), false);
});

test('slice lokal: kunci rewardRules hanya ditulis bila ada override, dan dimuat ulang utuh', async () => {
  const slice = rewards.stateSlice;
  assert.deepEqual(slice.dump(), {}, 'tanpa override tidak ada kunci baru di jakludo-state.json');

  await rewards.updateRules('chess', { ...copy(rewards.getDefaultRules('chess')), win: 30 }, { adminUser: { id: 'adm_2' } });
  const dump = copy(slice.dump());
  assert.equal(dump.rewardRules.chess.rules.win, 30);
  assert.equal(dump.rewardRules.chess.updatedBy, 'adm_2');

  rewards.resetForTests();
  assert.equal(rewards.getRules('chess').win, 15);
  slice.load(dump);
  assert.equal(rewards.getRules('chess').win, 30);
  assert.equal(rewards.describeRule('chess').source, 'database');
});

test('slice lokal: entri yang tidak valid dilewati dan game lain tetap memakai config', () => {
  const original = console.error;
  console.error = () => {};
  try {
    rewards.stateSlice.load({ rewardRules: { chess: { rules: { win: 'rusak' } }, tetris: { rules: {} } } });
  } finally {
    console.error = original;
  }
  assert.equal(rewards.getRules('chess').win, 15);
  assert.equal(rewards.isOverridden('chess'), false);
  assert.equal(rewards.isOverridden('tetris'), false);
});

test('hasil baca database menggantikan override lokal (apply)', () => {
  rewards.resetForTests();
  rewards.stateSlice.apply({
    rows: [{ game: 'quiz', rules: { ...copy(rewards.getDefaultRules('quiz')), win: 17 }, updated_at: new Date(), updated_by: 'adm_3' }]
  });
  assert.equal(rewards.getRules('quiz').win, 17);
  assert.equal(rewards.describeRule('quiz').updatedBy, 'adm_3');
  assert.equal(rewards.getRules('chess').win, 15);
});
