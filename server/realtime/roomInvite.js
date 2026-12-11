// Event room:invite: undangan ke room Ludo, Quiz, Catur, Ular Tangga, atau Echo. Ditaruh di platform
// karena menyentuh semua game. Urutan prioritas room dan pesan error dipertahankan seperti semula.
const ludo = require('../modules/ludo');
const social = require('../modules/social/store');
const quizEngine = require('../modules/quiz/engine');
const chessEngine = require('../modules/chess/engine');
const snakesEngine = require('../modules/snakes/engine');
const echoRaceEngine = require('../modules/echo/raceEngine');
const { on } = require('../core/realtime/handlers');

function register(_io, socket) {
  const currentRoom = () => ludo.rooms.get(socket.data.room);

  // Undang teman atau sesama anggota grup ke dalam room tempat pengirim berada
  on(socket, 'room:invite', ({ userId: targetUserId }, cb) => {
    const reply = payload => { if (typeof cb === 'function') cb(payload); };
    const r = currentRoom();
    const qr = !r && socket.data.quizRoom ? quizEngine.quizRooms.get(socket.data.quizRoom) : null;
    const cr = !r && !qr && socket.data.chessRoom ? chessEngine.chessRooms.get(socket.data.chessRoom) : null;
    const sr = !r && !qr && !cr && socket.data.snakesRoom ? snakesEngine.snakesRooms.get(socket.data.snakesRoom) : null;
    const er = !r && !qr && !cr && !sr && socket.data.echoRaceRoom ? echoRaceEngine.raceRooms.get(socket.data.echoRaceRoom) : null;

    if (!r && !qr && !cr && !sr && !er) {
      return reply({ ok: false, error: 'Room tidak tersedia atau permainan sudah dimulai.' });
    }

    if (er) {
      if (er.phase !== 'lobby') {
        return reply({ ok: false, error: 'Balapan Mobil Echo sudah dimulai.' });
      }
      if (er.players.length >= 2) {
        return reply({ ok: false, error: 'Room Balap Mobil sudah penuh (maksimal 2 pemain).' });
      }
      const mePlayer = er.players.find(p => !p.isBot && (p.socketId === socket.id || p.userId === socket.data.userId));
      const senderUserId = socket.data.userId || mePlayer?.userId;
      if (!senderUserId) return reply({ ok: false, error: 'Silakan login terlebih dahulu.' });
      if (!targetUserId || targetUserId === senderUserId) return reply({ ok: false, error: 'Target undangan tidak valid.' });
      if (er.players.some(p => p.userId === targetUserId)) {
        return reply({ ok: false, error: 'Pemain tersebut sudah berada di dalam room.' });
      }
      if (!social.areFriends(senderUserId, targetUserId)) {
        return reply({ ok: false, error: 'Kamu hanya dapat mengundang pemain yang sudah menjadi teman.' });
      }
      if (!social.isUserOnline(targetUserId)) {
        return reply({ ok: false, error: 'Teman sedang offline.' });
      }
      social.emitToUser(targetUserId, 'room:invite', {
        code: er.code,
        gameType: 'echo_race',
        from: social.userSummary(senderUserId),
        group: null
      });
      return reply({ ok: true });
    }

    if (sr) {
      if (sr.status !== 'waiting') {
        return reply({ ok: false, error: 'Pertandingan Ular Tangga sudah dimulai.' });
      }
      if (sr.players.length >= (sr.maxPlayers || 2)) {
        return reply({ ok: false, error: 'Room Ular Tangga sudah penuh.' });
      }
      const mePlayer = sr.players.find(p => p.player_type === 'human' && (p.socketId === socket.id || p.user_id === socket.data.userId));
      const senderUserId = socket.data.userId || mePlayer?.user_id;
      if (!senderUserId) return reply({ ok: false, error: 'Silakan login terlebih dahulu.' });
      if (!targetUserId || targetUserId === senderUserId) return reply({ ok: false, error: 'Target undangan tidak valid.' });
      if (sr.players.some(p => p.user_id === targetUserId)) {
        return reply({ ok: false, error: 'Pemain tersebut sudah berada di dalam room.' });
      }
      if (sr.groupId) {
        if (!social.isGroupMember(sr.groupId, targetUserId)) {
          return reply({ ok: false, error: 'Hanya anggota grup yang dapat diundang ke match grup ini.' });
        }
      } else if (!social.areFriends(senderUserId, targetUserId)) {
        return reply({ ok: false, error: 'Kamu hanya dapat mengundang pemain yang sudah menjadi teman.' });
      }
      if (!social.isUserOnline(targetUserId)) {
        return reply({ ok: false, error: 'Teman sedang offline.' });
      }
      social.emitToUser(targetUserId, 'room:invite', {
        code: sr.code,
        gameType: 'snakes',
        from: social.userSummary(senderUserId),
        group: sr.groupId ? social.getGroupBasic(sr.groupId) : null
      });
      return reply({ ok: true });
    }

    if (cr) {
      if (cr.phase !== 'lobby') {
        return reply({ ok: false, error: 'Pertandingan Chess Master sudah dimulai.' });
      }
      if (cr.players.length >= 2) {
        return reply({ ok: false, error: 'Room Chess Master sudah penuh (maksimal 2 pemain).' });
      }
      const mePlayer = cr.players.find(p => p.socketId === socket.id || p.userId === socket.data.userId);
      const senderUserId = socket.data.userId || mePlayer?.userId;
      if (!senderUserId) return reply({ ok: false, error: 'Silakan login terlebih dahulu.' });
      if (!targetUserId || targetUserId === senderUserId) return reply({ ok: false, error: 'Target undangan tidak valid.' });
      if (cr.players.some(p => p.userId === targetUserId)) {
        return reply({ ok: false, error: 'Pemain tersebut sudah berada di dalam room.' });
      }
      if (cr.groupId) {
        if (!social.isGroupMember(cr.groupId, targetUserId)) {
          return reply({ ok: false, error: 'Hanya anggota grup yang dapat diundang ke match grup ini.' });
        }
      } else if (!social.areFriends(senderUserId, targetUserId)) {
        return reply({ ok: false, error: 'Kamu hanya dapat mengundang pemain yang sudah menjadi teman.' });
      }
      if (!social.isUserOnline(targetUserId)) {
        return reply({ ok: false, error: 'Teman sedang offline.' });
      }
      social.emitToUser(targetUserId, 'room:invite', {
        code: cr.code,
        gameType: 'chess',
        from: social.userSummary(senderUserId),
        group: cr.groupId ? social.getGroupBasic(cr.groupId) : null
      });
      return reply({ ok: true });
    }

    if (qr) {
      if (qr.phase !== 'lobby') {
        return reply({ ok: false, error: 'Pertandingan Monster Quiz Battle sudah dimulai.' });
      }
      if (qr.players.length >= 3) {
        return reply({ ok: false, error: 'Room Monster Quiz sudah penuh (maksimal 3 pemain).' });
      }
      const mePlayer = qr.players.find(p => p.socketId === socket.id || p.userId === socket.data.userId);
      const senderUserId = socket.data.userId || mePlayer?.userId;
      if (!senderUserId) return reply({ ok: false, error: 'Silakan login terlebih dahulu.' });
      if (!targetUserId || targetUserId === senderUserId) return reply({ ok: false, error: 'Target undangan tidak valid.' });
      if (qr.players.some(p => p.userId === targetUserId)) {
        return reply({ ok: false, error: 'Pemain tersebut sudah berada di dalam room.' });
      }
      if (qr.groupId) {
        if (!social.isGroupMember(qr.groupId, targetUserId)) {
          return reply({ ok: false, error: 'Hanya anggota grup yang dapat diundang ke match grup ini.' });
        }
      } else if (!social.areFriends(senderUserId, targetUserId)) {
        return reply({ ok: false, error: 'Kamu hanya dapat mengundang pemain yang sudah menjadi teman.' });
      }
      if (!social.isUserOnline(targetUserId)) {
        return reply({ ok: false, error: 'Teman sedang offline.' });
      }
      social.emitToUser(targetUserId, 'room:invite', {
        code: qr.code,
        gameType: 'quiz',
        from: social.userSummary(senderUserId),
        group: qr.groupId ? social.getGroupBasic(qr.groupId) : null
      });
      return reply({ ok: true });
    }

    if (r.started) return reply({ ok: false, error: 'Room tidak tersedia atau permainan sudah dimulai.' });
    if (r.players.length >= 4) return reply({ ok: false, error: 'Room sudah penuh.' });

    const mePlayer = r.players.find(p => p.id === socket.id);
    const senderUserId = socket.data.userId || mePlayer?.userId;
    if (!senderUserId) return reply({ ok: false, error: 'Silakan login terlebih dahulu.' });
    if (!targetUserId || targetUserId === senderUserId) return reply({ ok: false, error: 'Target undangan tidak valid.' });

    if (r.players.some(p => p.userId === targetUserId)) {
      return reply({ ok: false, error: 'Pemain tersebut sudah berada di dalam room.' });
    }

    if (r.groupId) {
      if (!social.isGroupMember(r.groupId, targetUserId)) {
        return reply({ ok: false, error: 'Hanya anggota grup yang dapat diundang ke match grup ini.' });
      }
    } else if (!social.areFriends(senderUserId, targetUserId)) {
      return reply({ ok: false, error: 'Kamu hanya dapat mengundang pemain yang sudah menjadi teman.' });
    }

    if (!social.isUserOnline(targetUserId)) {
      return reply({ ok: false, error: 'Teman sedang offline.' });
    }

    social.emitToUser(targetUserId, 'room:invite', {
      code: r.code,
      gameType: 'ludo',
      from: social.userSummary(senderUserId),
      group: r.groupId ? social.getGroupBasic(r.groupId) : null
    });
    reply({ ok: true });
  });
}

module.exports = { register };
