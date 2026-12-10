// API publik modul users: satu-satunya pintu bagi kode di luar modules/users/.
// Pemeriksaan identitas (requireUser, requireAdmin, withKing) dipakai modul lain lewat sini.
'use strict';

const session = require('./session');

module.exports = {
  requireUser: session.requireUser,
  requireAdmin: session.requireAdmin,
  withKing: session.withKing,
  // Route dimuat saat dipanggil, bukan saat index ini dimuat
  registerUsersRoutes: api => require('./routes').registerUsersRoutes(api)
};
