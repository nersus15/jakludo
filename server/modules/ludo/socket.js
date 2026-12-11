// Event socket Ludo (room:* dan game:*). Dipasang lewat modules/ludo/index.js (registerSocket).
// Disconnect tidak dipasang di sini: realtime/socket.js memanggil handleDeparture secara eksplisit.
// Berkas internal dipanggil lewat objeknya (store.x, lobby.x, engine.x) agar pembungkus tetap terpanggil.
const authApi = () => require('../auth');
const social = require('../../social/store');
const events = require('../../core/events');
const { on } = require('../../core/realtime/handlers');
const { chatLimiter, reactionLimiter } = require('../../core/realtime/limiters');
const { createLimiter } = require('../../core/lib/limiter');
const { EMOJIS, MAX_CHATS } = require('../../core/config/chat');
const store = require('./store');
const lobby = require('./lobby');
const engine = require('./engine');

const ludoActionLimiter = createLimiter({ windowMs: 3000, max: 25 });
const ludoPlayLimiter = createLimiter({ windowMs: 3000, max: 35 });

// Target eliminasi: format baru { target: { playerId, pawnIdx } }, format lama { targetPlayerId, targetPawnIdx }
function readTarget(payload) {
  if (payload.target && typeof payload.target === 'object') return payload.target;
  return { playerId: payload.targetPlayerId, pawnIdx: payload.targetPawnIdx };
}

function register(io, socket) {
  const currentRoom = () => store.rooms.get(socket.data.room);

  on(socket, 'room:create', payload => {
    if (!ludoActionLimiter(socket.id)) return socket.emit('room:error', 'Terlalu banyak permintaan. Coba lagi sebentar.');
    lobby.createRoom(socket, payload);
  });
  on(socket, 'room:join', payload => {
    if (!ludoActionLimiter(socket.id)) return socket.emit('room:error', 'Terlalu banyak permintaan. Coba lagi sebentar.');
    lobby.joinRoom(socket, payload.code, payload);
  });

  // Perbarui foto profil/nama pemain di dalam room secara realtime setelah ganti avatar
  on(socket, 'room:sync_profile', ({ token }) => {
    const r = currentRoom();
    if (!r) return;
    const user = typeof token === 'string' ? authApi().getUserByToken(token) : null;
    if (!user) return;
    const player = r.players.find(p => !p.isBot && p.userId === user.id);
    if (!player) return;
    player.avatar = user.avatar || '🎲';
    player.name = user.name || player.name;
    store.emitRoom(r);
  });

  // Cek apakah user memiliki room yang masih aktif (butuh sessionId rahasia atau token)
  on(socket, 'room:check_active', ({ code, sessionId, token }, callback) => {
    if (!callback) return;
    const r = code ? store.rooms.get(String(code).toUpperCase()) : null;
    if (!r) return callback({ active: false });

    const user = typeof token === 'string' ? authApi().getUserByToken(token) : null;
    const player = r.players.find(p =>
      !p.isBot && ((typeof sessionId === 'string' && sessionId && p.sessionId === sessionId) || (user && p.userId === user.id))
    );
    if (!player) return callback({ active: false });
    callback({ active: true, started: r.started, isOut: !!player.isOut, winner: r.winner, code: r.code });
  });

  on(socket, 'room:update_settings', payload => {
    if (!ludoActionLimiter(socket.id)) return;
    lobby.updateSettings(currentRoom(), socket.id, payload);
  });
  on(socket, 'room:add_bot', () => {
    if (!ludoActionLimiter(socket.id)) return;
    socket.emit('room:error', 'Penambahan bot manual tidak tersedia. Undang teman atau gunakan Cari Pemain Acak.');
  });
  on(socket, 'room:remove_bot', () => {
    if (!ludoActionLimiter(socket.id)) return;
    socket.emit('room:error', 'Penambahan bot manual tidak tersedia. Undang teman atau gunakan Cari Pemain Acak.');
  });
  on(socket, 'room:find_random', (payload, cb) => {
    if (!ludoActionLimiter(socket.id)) {
      const err = 'Terlalu banyak permintaan. Coba lagi sebentar.';
      if (typeof cb === 'function') return cb({ ok: false, error: err });
      return socket.emit('room:error', err);
    }
    const res = lobby.findRandomPlayers(currentRoom(), socket.id, payload);
    if (typeof cb === 'function') cb(res);
    else if (!res.ok) socket.emit('room:error', res.error);
  });
  on(socket, 'room:cancel_random', () => {
    if (!ludoActionLimiter(socket.id)) return;
    lobby.cancelRandomMatch(currentRoom(), socket.id);
  });
  on(socket, 'room:invite_friends', (_payload, cb) => {
    const reply = data => { if (typeof cb === 'function') cb(data); };
    if (!ludoActionLimiter(socket.id)) {
      return reply({ ok: false, error: 'Terlalu banyak permintaan. Coba lagi sebentar.' });
    }
    const r = currentRoom();
    if (!r || r.started) return reply({ ok: false, error: 'Room tidak tersedia atau permainan sudah dimulai.' });
    if (r.players.length >= 4) return reply({ ok: false, error: 'Room sudah penuh.' });

    const mePlayer = r.players.find(p => p.id === socket.id);
    const senderUserId = socket.data.userId || mePlayer?.userId;
    if (!senderUserId) {
      return reply({ ok: false, error: 'Silakan login terlebih dahulu untuk mengundang teman.' });
    }

    const alreadyInRoom = new Set(r.players.map(p => p.userId).filter(Boolean));
    let pool = [];
    if (r.groupId) {
      const detail = social.getGroupDetail(r.groupId, senderUserId);
      if (!detail || detail.error) {
        return reply({ ok: false, error: 'Gagal memuat daftar anggota grup.' });
      }
      pool = detail.members || [];
    } else {
      pool = social.listFriendSummaries(senderUserId).friends || [];
    }

    const targets = pool
      .filter(u => u?.userId && u.userId !== senderUserId && !alreadyInRoom.has(u.userId) && social.isUserOnline(u.userId))
      .slice(0, 15);
    const fromSummary = social.userSummary(senderUserId);
    const groupBasic = r.groupId ? social.getGroupBasic(r.groupId) : null;

    for (const target of targets) {
      social.emitToUser(target.userId, 'room:invite', {
        code: r.code,
        gameType: 'ludo',
        from: fromSummary,
        group: groupBasic
      });
    }
    reply({ ok: true, invitedCount: targets.length, invitedNames: targets.map(t => t.name) });
  });

  on(socket, 'game:start', () => {
    if (!ludoActionLimiter(socket.id)) return;
    const r = currentRoom();
    if (!r || r.host !== socket.id || r.started || r.players.length < 2) return;
    engine.startGame(r);
    r.message = `Permainan dimulai! Giliran ${r.players[0].name}.`;
    store.addHistory(r, '🎲 Permainan dimulai!');
    store.emitRoom(r);
    engine.triggerTurn(r);
  });

  on(socket, 'game:restart', () => {
    if (!ludoActionLimiter(socket.id)) return;
    const r = currentRoom();
    if (!r || r.host !== socket.id || !r.started || !r.winner) return;
    const error = engine.restartGame(r);
    if (error) return socket.emit('room:error', error);
    r.message = `Permainan baru dimulai! Giliran ${r.players[0].name}.`;
    store.addHistory(r, '🔄 Permainan di-reset.');
    store.emitRoom(r);
    engine.triggerTurn(r);
  });

  on(socket, 'game:roll', () => {
    if (!ludoPlayLimiter(socket.id)) return;
    const r = currentRoom();
    if (r) engine.handleRoll(r, socket.id);
  });

  on(socket, 'game:move', ({ pawn }) => {
    if (!ludoPlayLimiter(socket.id)) return;
    const r = currentRoom();
    if (r) engine.handleMove(r, socket.id, pawn);
  });

  on(socket, 'game:shield_decision', payload => {
    if (!ludoPlayLimiter(socket.id)) return;
    engine.decideShield(socket, currentRoom(), { use: payload?.use === true });
  });

  // Satu event untuk semua item aktif: { itemId, target }
  on(socket, 'game:use_item', ({ itemId, target }) => {
    if (!ludoPlayLimiter(socket.id)) return;
    engine.useItem(socket, currentRoom(), { itemId, target });
  });
  on(socket, 'game:use_skin_skill', payload => {
    if (!ludoPlayLimiter(socket.id)) return;
    engine.useSkinSkill(socket, currentRoom(), { skill: payload?.skill });
  });
  // Kompatibilitas klien lama yang masih terbuka saat deploy. Hapus setelah semua klien diperbarui.
  on(socket, 'game:use_force_return', payload => {
    if (!ludoPlayLimiter(socket.id)) return;
    engine.useItem(socket, currentRoom(), { itemId: 'forceReturn', target: readTarget(payload) });
  });

  on(socket, 'game:reaction', ({ emoji }) => {
    const r = currentRoom();
    if (!r || !EMOJIS.includes(emoji) || !reactionLimiter(socket.id)) return;
    const player = r.players.find(p => p.id === socket.id);
    if (!player) return;
    const reactionPayload = {
      id: Date.now() + Math.random(),
      playerId: socket.id,
      playerName: player.name,
      color: player.color,
      emoji
    };
    io.to(r.code).emit('room:reaction', reactionPayload);
    events.emit('spectator:reaction', { game: 'ludo', code: r.code, reaction: reactionPayload });
  });

  on(socket, 'room:chat', ({ text, replyToId }) => {
    const r = currentRoom();
    const player = r?.players.find(p => p.id === socket.id);
    if (!player) return;

    const cleanText = String(text || '').trim().slice(0, 140);
    if (!cleanText) return;
    if (!chatLimiter(socket.id)) {
      return socket.emit('room:error', 'Terlalu cepat mengirim pesan. Tunggu sebentar.');
    }

    let replyTo = null;
    if (replyToId !== undefined && replyToId !== null && replyToId !== '') {
      const target = r.chats.find(c => String(c.id) === String(replyToId));
      if (target) {
        replyTo = {
          id: target.id,
          senderId: target.senderId,
          senderName: target.senderName,
          senderColor: target.senderColor,
          text: String(target.text || '').slice(0, 90)
        };
      }
    }

    const chatMsg = {
      id: Date.now() + Math.random(),
      senderId: player.id,
      senderName: player.name,
      senderAvatar: player.avatar || '🎲',
      senderColor: player.color,
      text: cleanText,
      replyTo,
      time: new Date().toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' })
    };
    r.chats.push(chatMsg);
    if (r.chats.length > MAX_CHATS) r.chats.shift();
    io.to(r.code).emit('room:chat_message', chatMsg);
    events.emit('spectator:chat', { game: 'ludo', code: r.code, message: chatMsg });
    store.markRoomDirty(r);
  });

  on(socket, 'room:leave', ({ code }) => {
    const roomCode = String(code || socket.data.room || '').toUpperCase();
    const r = store.rooms.get(roomCode);
    if (r) lobby.handleDeparture(socket, r, { intentional: true });
    socket.leave(roomCode);
    delete socket.data.room;
  });
}

module.exports = { register };
