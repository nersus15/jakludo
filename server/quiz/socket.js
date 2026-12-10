// Event socket Monster Quiz Battle (quiz:*). Dipasang oleh realtime/socket.js.
const quizEngine = require('./engine');
const quizStore = require('./store');
const { on, allowAction } = require('../core/realtime/handlers');
const { chatLimiter, reactionLimiter } = require('../core/realtime/limiters');
const { createLimiter } = require('../core/lib/limiter');

const quizActionLimiter = createLimiter({ windowMs: 3000, max: 12 });
// Aksi selama bermain (jawab, siap, hint, pilih monster, dll.). Pemain normal hanya 1–3 aksi per ronde
// 15 detik; batas ini cukup longgar untuk itu tapi memotong spam event dari klien nakal.
const quizPlayLimiter = createLimiter({ windowMs: 3000, max: 15 });

// getLudoRooms dikirim realtime/socket.js (map room Ludo, dipakai untuk cek kode room yang bentrok)
function register(_io, socket, { getLudoRooms } = {}) {
  if (typeof getLudoRooms !== 'function') {
    throw new Error('quiz/socket: getLudoRooms wajib dikirim oleh realtime/socket.js');
  }
  // ==========================================
  // MONSTER QUIZ BATTLE SOCKET EVENTS
  // ==========================================

  on(socket, 'quiz:room:create', (payload, cb) => {
    if (!allowAction(quizActionLimiter, socket, cb)) return;
    const res = quizEngine.createRoom(socket, payload, getLudoRooms());
    if (cb) cb(res);
  });

  on(socket, 'quiz:room:join', (payload, cb) => {
    if (!allowAction(quizActionLimiter, socket, cb)) return;
    const res = quizEngine.joinRoom(socket, payload);
    if (cb) cb(res);
  });

  on(socket, 'quiz:matchmaking:join', (payload, cb) => {
    if (!allowAction(quizActionLimiter, socket, cb)) return;
    const res = quizEngine.joinMatchmaking(socket, payload, getLudoRooms());
    if (cb) cb(res);
  });

  on(socket, 'quiz:matchmaking:leave', (payload, cb) => {
    if (!allowAction(quizPlayLimiter, socket, cb)) return;
    const res = quizEngine.leaveMatchmaking(socket, payload);
    if (cb) cb(res);
  });

  on(socket, 'quiz:monster:select', (payload, cb) => {
    if (!allowAction(quizPlayLimiter, socket, cb)) return;
    const res = quizEngine.selectMonster(socket, payload);
    if (cb) cb(res);
  });

  on(socket, 'quiz:player:ready', (payload, cb) => {
    if (!allowAction(quizPlayLimiter, socket, cb)) return;
    const res = quizEngine.setPlayerReady(socket, payload);
    if (cb) cb(res);
  });

  on(socket, 'quiz:answer:submit', (payload, cb) => {
    if (!allowAction(quizPlayLimiter, socket, cb)) return;
    const res = quizEngine.submitAnswer(socket, payload);
    if (cb) cb(res);
  });

  on(socket, 'quiz:hint:use', (payload, cb) => {
    if (!allowAction(quizPlayLimiter, socket, cb)) return;
    const res = quizEngine.useHint(socket, payload);
    if (cb) cb(res);
  });

  on(socket, 'quiz:room:leave', (payload, cb) => {
    const res = quizEngine.leaveRoom(socket, payload);
    if (cb) cb(res);
  });

  on(socket, 'quiz:chat', (payload, cb) => {
    if (!chatLimiter(socket.id)) {
      if (cb) cb({ ok: false, error: 'Terlalu cepat mengirim pesan. Tunggu sebentar.' });
      return;
    }
    const res = quizEngine.sendChat(socket, payload);
    if (cb) cb(res);
  });

  on(socket, 'quiz:reaction', (payload, cb) => {
    if (!reactionLimiter(socket.id)) {
      if (cb) cb({ ok: false, error: 'Terlalu cepat mengirim reaksi.' });
      return;
    }
    const res = quizEngine.sendReaction(socket, payload);
    if (cb) cb(res);
  });

  on(socket, 'quiz:leaderboard:get', (_, cb) => {
    if (!allowAction(quizPlayLimiter, socket, cb)) return;
    const lb = quizStore.getQuizLeaderboard();
    socket.emit('quiz:leaderboard:update', lb);
    if (cb) cb({ ok: true, leaderboard: lb });
  });
}

module.exports = { register };
