// Aturan bersama pemberian Coins (hadiah pertandingan) untuk SEMUA game di PlayGo.
// Angka dan syarat per game ada di config.js. Game tidak menulis angka hadiah sendiri: game memanggil
// evaluateMatch(game, fakta) lalu mencatat hasilnya lewat jalur yang sudah ada (leaderboard / store game).
//
// Aturan dasar (berlaku untuk game yang memakai botOpponent 'min-humans' / 'matchmaking'):
// - ada minimal 2 pemain manusia (pemenang + minimal 1 pemain asli lain). Bot boleh ikut, tapi
//   menang hanya melawan bot tidak memberi hadiah;
// - pertandingan tidak berakhir karena lawan keluar/terputus (lihat exit di config.js).
//
// Fakta pertandingan (facts) yang dipakai evaluateMatch / isRewardable:
//   players:      [{ id, userId, isBot, isOut, left, hasAccount, lastDailyBonus }]
//                 id = kunci hasil (id pemain di game, atau userId bila game memakai userId)
//   winnerId:     id pemenang, null bila tidak ada
//   ranking:      id dari peringkat 1 ke bawah (Ludo); tanpa ranking, pemenang di urutan pertama
//   reason:       alasan selesai (endReason / terminationReason / finishReason)
//   steps:        jumlah langkah (catur: langkah; ular tangga: langkah lemparan)
//   turns:        jumlah giliran (ular tangga)
//   draw:         true bila seri
//   botMatch:     true bila match melibatkan bot (catur)
//   allowBotMatch: true bila match dari bot matchmaking Ludo
//   today:        tanggal WIB (YYYY-MM-DD) untuk bonus harian Ludo
'use strict';

const { GAMES } = require('./config');

// Bot = flag isBot atau userId berawalan 'bot_' (id bot tidak pernah dipakai akun manusia)
const isBotPlayer = p => !!p && (p.isBot === true || String(p.userId || '').startsWith('bot_'));

// Syarat dasar pemberian poin (dipertahankan untuk pemanggil lama; lihat quiz.test.js)
function canAwardPoints(players, { endReason = null, allowBotMatch = false } = {}) {
  if (!Array.isArray(players)) return false;
  if (endReason === 'forfeit') return false;
  const humans = players.filter(p => p && !isBotPlayer(p)).length;
  if (allowBotMatch) return players.length >= 2 && humans >= 1;
  return humans >= 2;
}

function getRule(game) {
  const rule = GAMES[game];
  if (!rule) throw new Error(`modules/rewards: game tidak dikenal: ${game}`);
  return rule;
}

// Hadiah menurut peringkat. Jumlah pemain dibatasi 2..4; peringkat di luar tabel memakai batas terdekat.
function placementPoints(table, playerCount, rank) {
  const row = table[Math.min(Math.max(playerCount, 2), 4)];
  return row[Math.min(Math.max(rank, 0), row.length - 1)];
}

// Pertandingan berakhir karena pemain keluar DAN belum cukup langkah/giliran menurut config.
function isEarlyExit(game, facts = {}) {
  const { exit } = getRule(game);
  if (!exit.reasons.includes(facts.reason)) return false;
  const limits = [['minSteps', facts.steps], ['minTurns', facts.turns]].filter(([key]) => exit[key] !== undefined);
  if (limits.length === 0) return true;
  return limits.every(([key, value]) => Number(value || 0) < exit[key]);
}

function botRuleOk(rule, facts) {
  const players = Array.isArray(facts.players) ? facts.players : [];
  switch (rule.botOpponent) {
    case 'matchmaking':
      return canAwardPoints(players, { allowBotMatch: Boolean(facts.allowBotMatch) });
    case 'min-humans':
      return canAwardPoints(players);
    case 'none':
      return !facts.botMatch;
    default:
      throw new Error(`modules/rewards: botOpponent tidak dikenal: ${rule.botOpponent}`);
  }
}

// Apakah pertandingan ini memenuhi syarat hadiah sama sekali (sebelum menghitung jumlahnya)
function isRewardable(game, facts = {}) {
  const rule = getRule(game);
  if (isEarlyExit(game, facts)) return false;
  return botRuleOk(rule, facts);
}

// Ludo: hadiah menurut peringkat + bonus harian. Pemain tanpa akun atau bot tidak dapat entri.
function placementAwards(rule, facts) {
  const players = Array.isArray(facts.players) ? facts.players : [];
  const order = facts.ranking || [facts.winnerId, ...players.map(p => p.id).filter(id => id !== facts.winnerId)];
  const awards = {};
  for (const p of players) {
    if (p.isBot || !p.hasAccount) continue;
    const points = p.left ? 0 : placementPoints(rule.placement, players.length, order.indexOf(p.id));
    const dailyBonus = !p.isOut && !p.left && p.lastDailyBonus !== facts.today ? rule.dailyBonus : 0;
    awards[p.id] = { points, dailyBonus };
  }
  return awards;
}

// Quiz, catur, dan ular tangga: hadiah untuk pemenang; catur juga punya hadiah seri.
function winnerAwards(rule, facts) {
  const players = Array.isArray(facts.players) ? facts.players : [];
  const awards = {};
  if (facts.winnerId) {
    const winner = players.find(p => p.id === facts.winnerId);
    const winnerIsBot = isBotPlayer(winner || { userId: facts.winnerId });
    if (!(rule.winnerMustBeHuman && winnerIsBot)) {
      awards[facts.winnerId] = { points: rule.win };
      return awards;
    }
  }
  if (rule.draw && facts.draw && facts.steps >= rule.draw.minSteps) {
    for (const p of players) {
      if (p.id && !isBotPlayer(p)) awards[p.id] = { points: rule.draw.amount };
    }
  }
  return awards;
}

// Hasil hadiah pertandingan: { awards: { [id]: { points, dailyBonus? } } }. Kosong bila tidak memenuhi syarat.
// Pemanggil yang mencatat Coins (awardUserPoints atau recordMatchResult) yang mengubah saldo.
function evaluateMatch(game, facts = {}) {
  const rule = getRule(game);
  if (!isRewardable(game, facts)) return { awards: {} };
  const awards = rule.kind === 'placement' ? placementAwards(rule, facts) : winnerAwards(rule, facts);
  return { awards };
}

module.exports = {
  canAwardPoints,
  isBotPlayer,
  getRule,
  placementPoints,
  isEarlyExit,
  isRewardable,
  evaluateMatch
};
