// Snapshot room: tabel rooms dan cache room di memori. Dipakai semua game lewat saveRoom/loadRooms.
'use strict';

const core = require('../db');

const rooms = new Map(); // code -> { code, state, updatedAt }

function saveRoom(code, roomState) {
  if (core.isClosed()) return;
  const now = Date.now();
  rooms.set(code, { code, state: roomState, updatedAt: now });
  core.persistLocalFallback();
  core.execPg(
    `INSERT INTO rooms (code, state, updated_at) VALUES ($1, $2::jsonb, $3)
     ON CONFLICT (code) DO UPDATE SET state = EXCLUDED.state, updated_at = EXCLUDED.updated_at`,
    [code, JSON.stringify(roomState), now]
  );
}

function deleteRoom(code) {
  if (core.isClosed()) return;
  rooms.delete(code);
  core.persistLocalFallback();
  core.execPg('DELETE FROM rooms WHERE code = $1', [code]);
}

function loadRooms() {
  const result = [];
  for (const row of rooms.values()) {
    try {
      const parsed = typeof row.state === 'string' ? JSON.parse(row.state) : row.state;
      result.push({ code: row.code, state: JSON.parse(JSON.stringify(parsed)), updatedAt: row.updatedAt });
    } catch (err) {
      console.error(`[DB] Snapshot room ${row.code} rusak, dilewati:`, err.message);
      deleteRoom(row.code);
    }
  }
  return result;
}

// Dipakai impor state lokal (SQLite / JSON lama) di bootstrap/state.js
function putRoomInState(code, row) {
  rooms.set(code, row);
}

function countRooms() {
  return rooms.size;
}

const stateSlice = {
  name: 'rooms',
  dump: () => ({ rooms: Array.from(rooms.values()) }),
  load: dump => {
    for (const r of dump.rooms || []) rooms.set(r.code, r);
  },
  fetch: activePool => activePool.query('SELECT code, state, updated_at FROM rooms'),
  apply: res => {
    rooms.clear();
    for (const r of res.rows) {
      const parsed = typeof r.state === 'string' ? JSON.parse(r.state) : r.state;
      rooms.set(r.code, { code: r.code, state: parsed, updatedAt: Number(r.updated_at) });
    }
  }
};

module.exports = { saveRoom, deleteRoom, loadRooms, putRoomInState, countRooms, stateSlice };
