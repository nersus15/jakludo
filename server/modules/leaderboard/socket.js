// Event socket leaderboard:get. Dipasang realtime/socket.js lewat index.js modul leaderboard.
const db = require('../../db');
const { on } = require('../../core/realtime/handlers');

function register(_io, socket) {
  on(socket, 'leaderboard:get', () => socket.emit('leaderboard:update', db.getLeaderboard()));
}

module.exports = { register };
