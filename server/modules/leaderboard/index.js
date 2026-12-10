// API publik modul leaderboard: route HTTP dan event socket leaderboard:get.
'use strict';

module.exports = {
  registerLeaderboardRoutes: api => require('./routes').registerLeaderboardRoutes(api),
  registerSocket: (io, socket) => require('./socket').register(io, socket)
};
