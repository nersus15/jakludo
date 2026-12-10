// Penyusun event Socket.IO: init global, log koneksi, ping, pemasangan handler tiap domain lewat
// register(io, socket), dan penanganan disconnect. Handler event tiap domain ada di socket.js modulnya.
const { logConnection } = require('../core/realtime/handlers');
const ludo = require('../modules/ludo');
const social = require('../social/store');
const quizEngine = require('../quiz/engine');
const chessEngine = require('../chess/engine');
const snakesEngine = require('../snakes/engine');
const echoRaceEngine = require('../echo/raceEngine');
const adminSpectator = require('../admin/spectator');
const feedbackStore = require('../feedback/store');
const quizSocket = require('../quiz/socket');
const chessSocket = require('../chess/socket');
const snakesSocket = require('../snakes/socket');
const echoSocket = require('../echo/socket');
const adminSocket = require('../admin/socket');
const socialSocket = require('../social/socket');
const roomInviteSocket = require('./roomInvite');
const leaderboardSocket = require('../modules/leaderboard');

// Info room Ludo untuk log koneksi. Core tidak boleh mengimpor game, jadi info ini diberikan lewat argumen.
function ludoRoomOf(socket) {
  const r = ludo.rooms.get(socket.data.room);
  if (!r) return null;
  return { code: r.code, player: r.players.find(p => p.id === socket.id) };
}

function registerSocketHandlers(io) {
  echoRaceEngine.init(io);
  feedbackStore.init(io);
  io.on('connection', socket => {
    const connectedAt = Date.now();
    logConnection(socket, 'connect', '', ludoRoomOf);
    socket.conn.once('upgrade', () => logConnection(socket, 'upgrade', '', ludoRoomOf));

    // Heartbeat Ping/Pong untuk mengukur latensi
    socket.on('network:ping', (clientTimestamp, callback) => {
      if (typeof callback === 'function') callback(clientTimestamp);
    });

    ludo.registerSocket(io, socket);
    socialSocket.register(io, socket);
    roomInviteSocket.register(io, socket);
    leaderboardSocket.registerSocket(io, socket);
    quizSocket.register(io, socket, { getLudoRooms: () => ludo.rooms });
    chessSocket.register(io, socket);
    snakesSocket.register(io, socket);
    echoSocket.register(io, socket);
    adminSocket.register(io, socket);

    // Urutan penanganan disconnect ditulis eksplisit di sini (dijaga contract.test.js).
    // Domain tidak memasang listener 'disconnect' sendiri.
    socket.on('disconnect', reason => {
      logConnection(socket, 'disconnect', ` reason="${reason}" after=${Math.round((Date.now() - connectedAt) / 1000)}s`, ludoRoomOf);
      adminSpectator.handleWatchLeave(socket);
      social.detachSocket(socket);
      try {
        quizEngine.handleDisconnect(socket);
      } catch (err) {
        console.error('[quiz disconnect]', err);
      }
      try {
        chessEngine.handleDisconnect(socket);
      } catch (err) {
        console.error('[chess disconnect]', err);
      }
      try {
        snakesEngine.handleDisconnect(socket);
      } catch (err) {
        console.error('[snakes disconnect]', err);
      }
      try {
        echoRaceEngine.handleDisconnect(socket);
      } catch (err) {
        console.error('[echo race disconnect]', err);
      }
      try {
        const r = ludo.rooms.get(socket.data.room);
        if (r) ludo.handleDeparture(socket, r, { intentional: false });
      } catch (err) {
        console.error('[socket disconnect]', err);
      }
    });
  });
}

module.exports = { registerSocketHandlers };
