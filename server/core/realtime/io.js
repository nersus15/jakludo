// Instance Socket.IO bersama untuk server PlayGo. Handler event tiap domain ada di socket.js masing-masing
// (lewat register); realtime/socket.js hanya menyusunnya. File ini hanya membuat server dengan opsi yang sama.
const { Server } = require('socket.io');

function createIo(server, { corsOrigin = null } = {}) {
  return new Server(server, {
    maxHttpBufferSize: 16 * 1024,
    // Lebih toleran terhadap jeda jaringan HP / tunnel: koneksi baru dianggap putus
    // setelah tidak ada balasan ping selama pingInterval + pingTimeout (25 + 30 detik).
    pingInterval: 25000,
    pingTimeout: 30000,
    ...(corsOrigin ? { cors: { origin: corsOrigin } } : {})
  });
}

module.exports = { createIo };
