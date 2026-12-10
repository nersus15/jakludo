// API publik modul auth: satu-satunya pintu bagi kode di luar modules/auth/.
'use strict';

// Route dimuat saat modul ini dimuat (bukan lazy), karena limiter dibuat di top-level routes.js
// dan harus dibaca pada waktu yang sama seperti sebelum dipecah.
const routes = require('./routes');

module.exports = { registerAuthRoutes: routes.registerAuthRoutes };
