// SEMENTARA: daftar nama yang diekspor db.js (82 nama unik, Jalur A langkah 6).
// Selama pemecahan, fasad db.js harus tetap mengekspor semua nama ini tanpa kehilangan satu pun.
// Fungsi baru dilarang masuk db.js (rencana), jadi daftar ini sengaja dibuat persis.
// Hapus file ini bersama fasad db.js setelah jumlah pemanggil mencapai 0.
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

const EXPECTED_EXPORTS = [
  'DATA_DIR', 'DB_FILE', 'MONTHLY_ITEM_PURCHASE_LIMIT', 'REFERRAL_REWARD_COINS',
  'adjustUserPoints', 'adjustUserPointsInState', 'adminCancelTopupOrder', 'adminCreateUser',
  'adminDeleteUser', 'adminUpdateUser', 'awardUserPoints', 'cancelTopupOrder',
  'checkIsLudoKing', 'claimReferral', 'close', 'completeTopupOrder',
  'consumeUserItem', 'countUserSessions', 'createTopupOrder', 'deductUserPoints',
  'deleteRoom', 'deleteSession', 'ensureGlobalLeaderboardRow', 'execPg',
  'execPgTransaction', 'findUserByEmail', 'findUserByGoogleId', 'findUserById',
  'findUserByReferralCode', 'findUserByUsername', 'flush', 'getCoinPackageById',
  'getDiamondPackageById', 'getLeaderboard', 'getMonthlyPurchases', 'getPool',
  'getReferralInfo', 'getShopItemById', 'getStatus', 'getTopupOrder',
  'getUserById', 'getUserByToken', 'getUserByUsername', 'getUserItems',
  'getUserPoints', 'hashPassword', 'init', 'isEmailVerificationRequired',
  'isUserAdmin', 'issueNewEmailVerificationToken', 'listAllTopupOrders', 'listAllUsers',
  'listUserTopupOrders', 'loadRooms', 'loginOrRegisterGoogleUser', 'loginUser',
  'maskEmail', 'pruneExpiredSessions', 'purchaseItem', 'queryCoinPackages',
  'queryDiamondPackages', 'queryGlobalLeaderboard', 'queryShopItems', 'rankPoints',
  'recordMatchResult', 'registerUser', 'revokeUserSessions', 'sanitizeUser',
  'saveRoom', 'setAdminPermissionsInState', 'setUserItemQuantities', 'setUserPoints',
  'setUserRole', 'syncUserRoleInState', 'updateUserAvatar', 'updateUserEmail',
  'updateUserProfile', 'validateEmail', 'validatePassword', 'validateUsername',
  'verifyPassword', 'verifyUserEmailByToken',
];

// db.js membaca JAKLUDO_DATA_DIR saat dimuat, jadi harus diarahkan ke folder sementara sebelum require.
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'jakludo-exports-'));
process.env.JAKLUDO_DATA_DIR = dataDir;
process.env.NODE_ENV = 'test';
delete process.env.DATABASE_URL;
for (const key of Object.keys(process.env)) if (key.startsWith('PG')) delete process.env[key];

test.after(() => fs.rmSync(dataDir, { recursive: true, force: true }));

test('fasad db.js mengekspor tepat 82 nama unik seperti daftar sementara', () => {
  const db = require('./db');
  assert.equal(new Set(EXPECTED_EXPORTS).size, 82);
  const actual = Object.keys(db).sort();
  assert.deepEqual(actual, [...EXPECTED_EXPORTS].sort(),
    'Nama ekspor db.js berubah. Selama transisi jangan menghapus nama; fungsi baru dilarang masuk db.js.');
  for (const name of EXPECTED_EXPORTS) {
    assert.notEqual(db[name], undefined, `ekspor ${name} bernilai undefined`);
  }
});
