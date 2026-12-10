// REST API: penyusun route. Setiap modul mendaftarkan route-nya sendiri lewat index.js.
// Urutan pemanggilan di bawah harus tetap sama seperti sebelum dipecah (lihat server/contract.test.js).
// Helper user dan recordAdminAudit diberikan sebagai argumen, supaya modul shop dan payments tidak
// mengimpor modules/users dan domain tidak mengimpor admin.

const express = require('express');
const { recordAdminAudit } = require('../admin/middleware');
const auth = require('../modules/auth');
const users = require('../modules/users');
const leaderboard = require('../modules/leaderboard');
const shop = require('../modules/shop');
const payments = require('../modules/payments');
const { registerActiveRoomsRoutes } = require('./activeRooms');
const { registerSocialRoutes } = require('../social/routes');
const social = require('../social/store');
const { registerQuizRoutes } = require('../quiz/routes');
const { registerChessRoutes } = require('../chess/routes');
const { registerSnakesRoutes } = require('../snakes/routes');
const { registerEconomyRoutes } = require('../economy/routes');
const { registerWeeklyRewardsRoutes } = require('../weeklyRewards/routes');
const { registerEchoRoutes } = require('../echo/routes');
const { registerFeedbackRoutes } = require('../feedback/routes');
const { registerAdminRoutes } = require('../admin/routes');
const { registerEmailRoutes } = require('../email/routes');

function createApiRouter() {
  const api = express.Router();

  auth.registerAuthRoutes(api, { recordAdminAudit });
  users.registerUsersRoutes(api);
  registerActiveRoomsRoutes(api);
  leaderboard.registerLeaderboardRoutes(api, { users, social });
  shop.registerShopRoutes(api, { users });
  payments.registerPaymentsRoutes(api, { users });
  registerSocialRoutes(api);
  registerQuizRoutes(api);
  registerChessRoutes(api);
  registerSnakesRoutes(api);
  registerEconomyRoutes(api);
  registerWeeklyRewardsRoutes(api);
  registerEchoRoutes(api);
  registerFeedbackRoutes(api);
  registerAdminRoutes(api);
  registerEmailRoutes(api);

  api.use((req, res) => res.status(404).json({ success: false, error: 'Endpoint tidak ditemukan.' }));

  return api;
}

module.exports = { createApiRouter };
