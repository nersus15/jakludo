'use strict';

const express = require('express');
const { registerAdminOverviewRoutes } = require('./overview');
const { registerAdminUserRoutes } = require('./users');
const { registerAdminRoomRoutes } = require('./rooms');
const { registerAdminFinanceRoutes } = require('./finance');
const { registerAdminEmailQueueRoutes } = require('./emailQueue');
const { registerAdminWeeklyRewardsRoutes } = require('./weeklyRewards');
const { registerAdminEchoRoutes } = require('./echo');

function registerAdminRoutes(api) {
  const router = express.Router();

  registerAdminOverviewRoutes(router);
  registerAdminUserRoutes(router);
  registerAdminRoomRoutes(router);
  registerAdminFinanceRoutes(router);
  registerAdminEmailQueueRoutes(router);
  registerAdminWeeklyRewardsRoutes(router);
  registerAdminEchoRoutes(router);

  api.use(router);
}

module.exports = { registerAdminRoutes };
