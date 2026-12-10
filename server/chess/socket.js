// Event socket Chess Master (chess:*). Dipasang oleh realtime/socket.js.
const chessEngine = require('./engine');
const chessStore = require('./store');
const ludo = require('../modules/ludo');
const { on, allowAction } = require('../core/realtime/handlers');
const { chatLimiter, reactionLimiter } = require('../core/realtime/limiters');
const { createLimiter } = require('../core/lib/limiter');

const chessActionLimiter = createLimiter({ windowMs: 3000, max: 12 });
const chessPlayLimiter = createLimiter({ windowMs: 3000, max: 25 });

function register(_io, socket) {
  // ==========================================
  // CHESS MASTER SOCKET EVENTS
  // ==========================================

  on(socket, 'chess:matchmaking:join', (payload, cb) => {
    if (!allowAction(chessActionLimiter, socket, cb)) return;
    const res = chessEngine.joinMatchmaking(socket, payload, ludo.rooms);
    if (cb) cb(res);
  });

  on(socket, 'chess:matchmaking:leave', (payload, cb) => {
    if (!allowAction(chessPlayLimiter, socket, cb)) return;
    const res = chessEngine.leaveMatchmaking(socket, payload);
    if (cb) cb(res);
  });

  on(socket, 'chess:room:create', (payload, cb) => {
    if (!allowAction(chessActionLimiter, socket, cb)) return;
    const res = chessEngine.createRoom(socket, payload, ludo.rooms);
    if (cb) cb(res);
  });

  on(socket, 'chess:room:join', (payload, cb) => {
    if (!allowAction(chessActionLimiter, socket, cb)) return;
    const res = chessEngine.joinRoom(socket, payload);
    if (cb) cb(res);
  });

  on(socket, 'chess:room:config', (payload, cb) => {
    if (!allowAction(chessPlayLimiter, socket, cb)) return;
    const res = chessEngine.configureRoom(socket, payload);
    if (cb) cb(res);
  });

  on(socket, 'chess:player:ready', (payload, cb) => {
    if (!allowAction(chessPlayLimiter, socket, cb)) return;
    const res = chessEngine.setPlayerReady(socket, payload);
    if (cb) cb(res);
  });

  on(socket, 'chess:move', (payload, cb) => {
    if (!allowAction(chessPlayLimiter, socket, cb)) return;
    const res = chessEngine.submitMove(socket, payload);
    if (cb) cb(res);
  });

  on(socket, 'chess:hint:use', (payload, cb) => {
    if (!allowAction(chessActionLimiter, socket, cb)) return;
    chessEngine
      .useHint(socket, payload)
      .then(res => cb && cb(res))
      .catch(err => {
        console.error('[chess hint]', err);
        if (cb) cb({ ok: false, error: 'Gagal menganalisis posisi. Coba lagi.' });
      });
  });

  on(socket, 'chess:draw:offer', (payload, cb) => {
    if (!allowAction(chessPlayLimiter, socket, cb)) return;
    const res = chessEngine.offerDraw(socket, payload);
    if (cb) cb(res);
  });

  on(socket, 'chess:draw:accept', (payload, cb) => {
    if (!allowAction(chessPlayLimiter, socket, cb)) return;
    const res = chessEngine.acceptDraw(socket, payload);
    if (cb) cb(res);
  });

  on(socket, 'chess:draw:decline', (payload, cb) => {
    if (!allowAction(chessPlayLimiter, socket, cb)) return;
    const res = chessEngine.declineDraw(socket, payload);
    if (cb) cb(res);
  });

  on(socket, 'chess:resign', (payload, cb) => {
    if (!allowAction(chessPlayLimiter, socket, cb)) return;
    const res = chessEngine.resignMatch(socket, payload);
    if (cb) cb(res);
  });

  on(socket, 'chess:rematch', (payload, cb) => {
    if (!allowAction(chessPlayLimiter, socket, cb)) return;
    const res = chessEngine.requestRematch(socket, payload);
    if (cb) cb(res);
  });

  on(socket, 'chess:room:leave', (payload, cb) => {
    const res = chessEngine.leaveRoom(socket, payload);
    if (cb) cb(res);
  });

  on(socket, 'chess:bot:play', (payload, cb) => {
    if (!allowAction(chessPlayLimiter, socket, cb)) return;
    const res = chessEngine.playVsBot(socket, payload, ludo.rooms);
    if (cb) cb(res);
  });

  on(socket, 'chess:chat', (payload, cb) => {
    if (!chatLimiter(socket.id)) {
      if (cb) cb({ ok: false, error: 'Terlalu cepat mengirim pesan. Tunggu sebentar.' });
      return;
    }
    const res = chessEngine.sendChat(socket, payload);
    if (cb) cb(res);
  });

  on(socket, 'chess:reaction', (payload, cb) => {
    if (!reactionLimiter(socket.id)) {
      if (cb) cb({ ok: false, error: 'Terlalu cepat mengirim reaksi.' });
      return;
    }
    const res = chessEngine.sendReaction(socket, payload);
    if (cb) cb(res);
  });

  on(socket, 'chess:leaderboard:get', (payload, cb) => {
    if (!allowAction(chessPlayLimiter, socket, cb)) return;
    const lb = chessStore.getChessLeaderboard(payload || {});
    socket.emit('chess:leaderboard:update', lb);
    if (cb) cb({ ok: true, leaderboard: lb });
  });
}

module.exports = { register };
