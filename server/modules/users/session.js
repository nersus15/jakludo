// Identitas pemain dari token sesi dan pengecekan admin. Diekspor lewat index.js modul users.

const db = require('../../db');
const leaderboard = require('../leaderboard');
const { bearerToken } = require('../../core/http/routeHelpers');

const withKing = user => ({ ...user, isLudoKing: leaderboard.checkIsLudoKing(user.id) });

function requireUser(req, res, message = 'Silakan login terlebih dahulu.') {
  const user = db.getUserByToken(bearerToken(req) || String(req.body?.token || ''));
  if (!user) res.status(401).json({ success: false, error: message });
  return user;
}

// Admin sesuai role akun (kolom users.role atau username di ADMIN_USERNAMES, lihat db.isUserAdmin)
function requireAdmin(req, res) {
  const user = requireUser(req, res);
  if (!user) return null;
  if (!db.isUserAdmin(user)) {
    res.status(403).json({ success: false, error: 'Akses ditolak: khusus admin.' });
    return null;
  }
  return user;
}

module.exports = { requireUser, requireAdmin, withKing };
