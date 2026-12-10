// Pembaca state untuk tes karakterisasi PostgreSQL (server/db.pg.test.js).
// collectReads dipakai dua kali: di proses tes (sebelum "restart") dan di proses baru yang memuat
// ulang db.js dari PostgreSQL. Hasil keduanya harus identik. Jalankan langsung sebagai proses baru:
//   JAKLUDO_PG_READ_OUT=<file-output> node server/db.pg.reader.test.js   (ctx JSON lewat stdin)
'use strict';

const fs = require('fs');

function referralsWithoutId(info) {
  if (!info) return null;
  return { ...info, history: info.history.map(({ id, ...rest }) => rest) };
}

// Hanya nilai deterministik yang dibaca. Urutan daftar dinormalisasi agar tie di ranking tidak membuat flaky.
async function collectReads(db, economy, ctx) {
  const users = {};
  for (const id of ctx.userIds) {
    const u = db.findUserById(id);
    users[id] = u
      ? {
          user: db.sanitizeUser(u),
          items: db.getUserItems(id),
          monthly: db.getMonthlyPurchases(id),
          // Id referral dikecualikan: id di memori dan di DB berbeda untuk referral saat registrasi (BUG,
          // dikunci di db.pg.test.js). Yang dibandingkan hanya isi lainnya.
          referrals: referralsWithoutId(db.getReferralInfo(id)),
          sessions: db.countUserSessions(id),
          diamonds: economy.getDiamondBalanceSync(id),
          transactions: economy.listUserTransactions(id).length,
          orders: db.listUserTopupOrders(id)
        }
      : null;
  }

  const tokens = {};
  for (const token of ctx.tokens) {
    tokens[token.slice(0, 8)] = Boolean(db.getUserByToken(token));
  }

  const orders = {};
  for (const orderId of ctx.orderIds) {
    const o = await db.getTopupOrder(orderId);
    orders[orderId] = o ? { status: o.status, diamonds: o.diamonds, grossAmount: o.grossAmount, userId: o.userId } : null;
  }

  const byUserId = (a, b) => (a.userId < b.userId ? -1 : a.userId > b.userId ? 1 : 0);
  const leaderboardMemory = db
    .getLeaderboard()
    .map(e => ({ userId: e.userId, wins: e.wins, points: e.points, matchesPlayed: e.matchesPlayed }))
    .sort(byUserId);
  const leaderboardDb = (await db.queryGlobalLeaderboard())
    .map(e => ({ userId: e.userId, wins: e.wins, points: e.points, matchesPlayed: e.matchesPlayed }))
    .sort(byUserId);

  const rooms = db
    .loadRooms()
    .map(r => ({ code: r.code, state: r.state }))
    .sort((a, b) => (a.code < b.code ? -1 : a.code > b.code ? 1 : 0));

  return {
    engine: db.getStatus().engine,
    users,
    tokens,
    orders,
    leaderboardMemory,
    leaderboardDb,
    rooms,
    shopItems: (await db.queryShopItems()).map(i => ({ id: i.id, price: i.price, kind: i.kind, protects: i.protects })),
    diamondPackages: (await db.queryDiamondPackages()).map(p => ({ id: p.id, diamonds: p.diamonds, price: p.price }))
  };
}

module.exports = { collectReads };

if (require.main === module && process.env.JAKLUDO_PG_READ_OUT) {
  const outFile = process.env.JAKLUDO_PG_READ_OUT;
  const ctx = JSON.parse(fs.readFileSync(0, 'utf8'));
  (async () => {
    const db = require('./db');
    const economy = require('./economy/store');
    await db.init({ env: { DATABASE_URL: process.env.JAKLUDO_TEST_DATABASE_URL } });
    const reads = await collectReads(db, economy, ctx);
    fs.writeFileSync(outFile, JSON.stringify(reads));
    await db.close();
    process.exit(0);
  })().catch(err => {
    console.error('[db.pg.reader]', err);
    process.exit(1);
  });
}
