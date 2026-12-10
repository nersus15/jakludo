'use strict';

const express = require('express');
const { registerAdminOverviewRoutes } = require('./overview');
const { registerAdminMetricsRoutes } = require('./metrics');
const { registerAdminUserRoutes } = require('./users');
const { registerAdminRoomRoutes } = require('./rooms');
const { registerAdminFinanceRoutes } = require('./finance');
const { registerAdminEmailQueueRoutes } = require('./emailQueue');
const { registerAdminWeeklyRewardsRoutes } = require('./weeklyRewards');
const { registerAdminEchoRoutes } = require('./echo');
const { registerAdminFeedbackRoutes } = require('./feedback');

function registerAdminRoutes(api) {
  const router = express.Router();

  registerAdminOverviewRoutes(router);
  registerAdminMetricsRoutes(router);
  registerAdminUserRoutes(router);
  registerAdminRoomRoutes(router);
  registerAdminFinanceRoutes(router);
  registerAdminEmailQueueRoutes(router);
  registerAdminWeeklyRewardsRoutes(router);
  registerAdminEchoRoutes(router);
  registerAdminFeedbackRoutes(router);

  api.use(router);
}

module.exports = { registerAdminRoutes };
