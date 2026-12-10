// Event leaderboard:get. Ditaruh di realtime/ sampai modul leaderboard ada.
const db = require('../db');
const { on } = require('../core/realtime/handlers');

function register(_io, socket) {
  on(socket, 'leaderboard:get', () => socket.emit('leaderboard:update', db.getLeaderboard()));
}

module.exports = { register };
