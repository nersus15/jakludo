// REST API: autentikasi, leaderboard, room aktif, dan toko item.
const crypto = require('crypto');
const express = require('express');
const db = require('../db');
const items = require('../items');
const inventory = require('../game/inventory');
const store = require('../game/store');
const { createLimiter } = require('../core/lib/limiter');
const { verifyGoogleIdToken, exchangeGoogleAuthCode } = require('../lib/googleAuth');
const { loadDotEnv, reloadDotEnvIfChanged } = require('../core/config/env');
const { registerSocialRoutes } = require('../social/routes');
const { registerQuizRoutes } = require('../quiz/routes');
const { registerChessRoutes } = require('../chess/routes');
const { registerSnakesRoutes } = require('../snakes/routes');
const { registerEconomyRoutes } = require('../economy/routes');
const { registerWeeklyRewardsRoutes } = require('../weeklyRewards/routes');
const { registerEchoRoutes } = require('../echo/routes');
const { registerFeedbackRoutes } = require('../feedback/routes');
const { registerAdminRoutes } = require('../admin/routes');
const { recordAdminAudit } = require('../admin/middleware');
const quizEngine = require('../quiz/engine');
const social = require('../social/store');
const paymentGateway = require('../lib/paymentGateway');
const economy = require('../economy/store');
const recaptcha = require('../core/lib/recaptcha');
const emailUnsubscribe = require('../email/unsubscribe');
const emailNotifications = require('../email/notifications');
const { renderOrganicAvatarSvg } = require('../game/organicBots');

const loginLimiter = createLimiter({ windowMs: 10 * 60 * 1000, max: 20 });
const registerLimiter = createLimiter({ windowMs: 60 * 60 * 1000, max: Number(process.env.REGISTER_RATE_LIMIT || 30) });
const googleAuthLimiter = createLimiter({ windowMs: 10 * 60 * 1000, max: Number(process.env.GOOGLE_AUTH_RATE_LIMIT || 30) });
const basicRegisterLimiter = createLimiter({ windowMs: 10 * 60 * 1000, max: Number(process.env.BASIC_REGISTER_RATE_LIMIT || 60) });
const availabilityLimiter = createLimiter({ windowMs: 10 * 60 * 1000, max: Number(process.env.AVAILABILITY_RATE_LIMIT || 120) });
const verifyEmailLimiter = createLimiter({ windowMs: 15 * 60 * 1000, max: Number(process.env.VERIFY_EMAIL_RATE_LIMIT || 30) });
const resendVerifyLimiter = createLimiter({ windowMs: 15 * 60 * 1000, max: Number(process.env.RESEND_VERIFY_RATE_LIMIT || 10) });

function resolvePublicUrl(req) {
  if (process.env.PUBLIC_URL) {
    return String(process.env.PUBLIC_URL).replace(/\/+$/, '');
  }
  const host = String(req.get('host') || '').trim();
  if (/^(?:localhost|127\.0\.0\.1)(?::\d{1,5})?$/i.test(host)) {
    const proto = req.protocol === 'https' ? 'https' : 'http';
    return `${proto}://${host}`;
  }
  return undefined;
}

function safeEqualString(a, b) {
  const hashA = crypto.createHash('sha256').update(String(a || ''), 'utf8').digest();
  const hashB = crypto.createHash('sha256').update(String(b || ''), 'utf8').digest();
  return crypto.timingSafeEqual(hashA, hashB);
}

function verifyBasicAuthRegister(req, res) {
  if (process.env.NODE_ENV !== 'test') {
    reloadDotEnvIfChanged();
  }
  const expectedUser = String(process.env.BASIC_AUTH_REGISTER_USER || '').trim();
  const expectedPass = String(process.env.BASIC_AUTH_REGISTER_PASS || '');

  if (!expectedUser || !expectedPass) {
    res.status(503).json({
      success: false,
      error: 'Basic Auth Admin Register API (POST /api/admin/register-basic) belum dikonfigurasi. Set BASIC_AUTH_REGISTER_USER dan BASIC_AUTH_REGISTER_PASS di .env.'
    });
    return null;
  }

  const unauthorized = () => {
    res.setHeader('WWW-Authenticate', 'Basic realm="PlayGo Admin Register API"');
    res.status(401).json({ success: false, error: 'Autentikasi Basic Auth tidak valid.' });
    return null;
  };

  const rawAuth = String(req.headers.authorization || '').trim();
  const match = /^Basic\s+(.+)$/i.exec(rawAuth);
  if (!match) return unauthorized();

  let decoded = '';
  try {
    decoded = Buffer.from(match[1].trim(), 'base64').toString('utf8');
  } catch {
    return unauthorized();
  }

  const colonIdx = decoded.indexOf(':');
  if (colonIdx === -1) return unauthorized();

  const providedUser = decoded.slice(0, colonIdx);
  const providedPass = decoded.slice(colonIdx + 1);

  if (!safeEqualString(providedUser, expectedUser) || !safeEqualString(providedPass, expectedPass)) {
    return unauthorized();
  }

  return { authenticatedUser: expectedUser };
}

function bearerToken(req) {
  return String(req.headers.authorization || '').replace(/^Bearer\s+/i, '').trim();
}

const asyncRoute = fn => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

const withKing = user => ({ ...user, isLudoKing: db.checkIsLudoKing(user.id) });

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

// Stok item pemain di cache server berubah: samakan juga ke room Ludo & kuis yang sedang berjalan
function syncUserItemsToRooms(userId) {
  const owned = db.getUserItems(userId);
  for (const r of store.rooms.values()) {
    const playerInRoom = r.players.find(p => p.userId === userId);
    if (playerInRoom) {
      inventory.loadOwned(playerInRoom, owned);
      store.emitRoom(r);
    }
  }
  quizEngine.syncUserInventory(userId);
}

function createApiRouter() {
  const api = express.Router();

  // Cek ketersediaan username dan/atau email sebelum registrasi manual (real-time + pra-submit)
  api.get('/auth/check-availability', (req, res) => {
    if (!(process.env.NODE_ENV === 'test' && process.env.ENABLE_RATE_LIMIT_IN_TEST !== '1')) {
      if (!availabilityLimiter(req.ip)) {
        return res.status(429).json({ success: false, error: 'Terlalu banyak permintaan pemeriksaan akun. Coba lagi sebentar.' });
      }
    }

    const rawUsername = req.query?.username;
    const rawEmail = req.query?.email;
    const hasUsername = rawUsername !== undefined && rawUsername !== null && String(rawUsername).trim() !== '';
    const hasEmail = rawEmail !== undefined && rawEmail !== null && String(rawEmail).trim() !== '';

    if (!hasUsername && !hasEmail) {
      return res.status(400).json({ success: false, error: 'Parameter username atau email wajib diisi.' });
    }

    const payload = { success: true };

    if (hasUsername) {
      const check = db.validateUsername(String(rawUsername));
      if (!check.valid) {
        payload.username = { valid: false, available: false, message: check.message };
      } else if (db.findUserByUsername(check.cleanUsername)) {
        payload.username = { valid: true, available: false, message: 'Username sudah digunakan, silakan pilih username lain.' };
      } else {
        payload.username = { valid: true, available: true, message: 'Username tersedia.' };
      }
    }

    if (hasEmail) {
      const check = db.validateEmail(String(rawEmail));
      if (!check.valid) {
        payload.email = { valid: false, available: false, message: check.message };
      } else if (db.findUserByEmail(check.cleanEmail)) {
        payload.email = { valid: true, available: false, message: 'Email sudah terdaftar, silakan gunakan email lain.' };
      } else {
        payload.email = { valid: true, available: true, message: 'Email tersedia.' };
      }
    }

    res.json(payload);
  });

  api.post('/auth/register', asyncRoute(async (req, res) => {
    if (!registerLimiter(req.ip)) {
      return res.status(429).json({ success: false, error: 'Terlalu banyak pendaftaran dari jaringan ini. Coba lagi nanti.' });
    }
    const { username, email, password, name, recaptchaToken, referralCode } = req.body || {};

    const captchaRes = await recaptcha.verifyRecaptchaToken({
      token: recaptchaToken,
      expectedAction: 'register',
      remoteIp: req.ip
    });
    if (!captchaRes.success) {
      return res.status(400).json({ success: false, error: captchaRes.error });
    }

    const result = await db.registerUser({ username, email, password, name, referralCode });
    if (result.error) return res.status(400).json({ success: false, error: result.error });

    if (result.requiresEmailVerification) {
      emailNotifications.sendAccountVerificationEmail({
        user: result.user,
        verificationToken: result.verificationToken,
        platformUrl: resolvePublicUrl(req)
      });
      return res.json({
        success: true,
        requiresEmailVerification: true,
        email: result.user.email,
        maskedEmail: db.maskEmail(result.user.email),
        message:
          'Akun berhasil dibuat! Kami telah mengirim tautan verifikasi ke email kamu. Silakan buka kotak masuk email untuk mengaktifkan akun PlayGo.',
        user: withKing(result.user)
      });
    }

    res.json({ success: true, user: withKing(result.user), token: result.token });
  }));

  // Endpoint registrasi akun ADMIN langsung dari Postman/API klien menggunakan HTTP Basic Auth (tanpa reCAPTCHA)
  api.post('/admin/register-basic', asyncRoute(async (req, res) => {
    if (!(process.env.NODE_ENV === 'test' && process.env.ENABLE_RATE_LIMIT_IN_TEST !== '1')) {
      if (!basicRegisterLimiter(req.ip)) {
        return res.status(429).json({ success: false, error: 'Terlalu banyak permintaan ke register API. Coba lagi sebentar.' });
      }
    }

    const authInfo = verifyBasicAuthRegister(req, res);
    if (!authInfo) return;

    const { username, password, name, email, points, coins, diamonds } = req.body || {};

    const initialCoins = points !== undefined && points !== '' && points !== null ? points : coins;
    const initialDiamonds = diamonds !== undefined && diamonds !== '' && diamonds !== null ? Number(diamonds) : 0;
    if (!Number.isInteger(initialDiamonds) || initialDiamonds < 0 || initialDiamonds > 10000000) {
      return res.status(400).json({ success: false, error: 'Saldo Diamonds awal harus bilangan bulat >= 0.' });
    }

    // Endpoint ini khusus untuk membuat akun admin; role selalu dipaksa 'admin'.
    const created = await db.adminCreateUser({
      username,
      password,
      name,
      email: email || null,
      role: 'admin',
      points: initialCoins
    });
    if (created.error) {
      return res.status(created.status || 400).json({ success: false, error: created.error });
    }

    if (initialDiamonds > 0) {
      await economy.adminAdjustDiamonds({
        targetUserId: created.user.id,
        amount: initialDiamonds,
        reason: 'Saldo awal akun admin via Basic Auth Register API (Postman)',
        txType: 'ADMIN_ADJUSTMENT',
        adminUser: { id: null, username: authInfo.authenticatedUser }
      });
    }

    const freshUser = db.sanitizeUser(db.findUserById(created.user.id));

    recordAdminAudit({
      adminUser: { id: null, username: `basic:${authInfo.authenticatedUser}` },
      action: 'ADMIN_REGISTER_BASIC_API',
      targetType: 'user',
      targetId: freshUser.id,
      summary: `Registrasi akun admin @${freshUser.username} via Basic Auth API (role: ${freshUser.role}, coins: ${freshUser.points}, diamonds: ${freshUser.diamonds})`
    });

    res.status(201).json({
      success: true,
      message: 'Akun admin berhasil didaftarkan.',
      user: withKing(freshUser)
    });
  }));

  api.post('/auth/login', asyncRoute(async (req, res) => {
    const { username, password, recaptchaToken } = req.body || {};
    if (!loginLimiter(`${req.ip}:${String(username || '').toLowerCase()}`)) {
      return res.status(429).json({ success: false, error: 'Terlalu banyak percobaan login. Coba lagi dalam 10 menit.' });
    }

    const captchaRes = await recaptcha.verifyRecaptchaToken({
      token: recaptchaToken,
      expectedAction: 'login',
      remoteIp: req.ip
    });
    if (!captchaRes.success) {
      return res.status(400).json({ success: false, error: captchaRes.error });
    }

    const result = await db.loginUser({ username, password });
    if (result.error) {
      if (result.requiresEmailVerification) {
        return res.status(403).json({
          success: false,
          code: result.code || 'EMAIL_NOT_VERIFIED',
          requiresEmailVerification: true,
          email: result.email,
          maskedEmail: result.maskedEmail,
          error: result.error
        });
      }
      return res.status(400).json({ success: false, error: result.error });
    }
    res.json({ success: true, user: withKing(result.user), token: result.token });
  }));

  // Redirect aman dari link email tanpa mutasi token pada request GET (aman terhadap prefetch/scanner email)
  api.get('/auth/verify-email', (req, res) => {
    const token = String(req.query?.token || '').trim();
    if (!token) {
      return res.redirect('/');
    }
    return res.redirect(`/?verify_email=${encodeURIComponent(token)}`);
  });

  api.post('/auth/verify-email', asyncRoute(async (req, res) => {
    if (!(process.env.NODE_ENV === 'test' && process.env.ENABLE_RATE_LIMIT_IN_TEST !== '1')) {
      if (!verifyEmailLimiter(req.ip)) {
        return res.status(429).json({ success: false, error: 'Terlalu banyak percobaan verifikasi. Coba lagi sebentar.' });
      }
    }
    const result = await db.verifyUserEmailByToken(req.body?.token);
    if (result.error) {
      return res.status(400).json({
        success: false,
        code: result.code,
        error: result.error,
        email: result.email,
        maskedEmail: result.maskedEmail
      });
    }
    return res.json({
      success: true,
      message: result.alreadyVerified
        ? 'Email akun sudah terverifikasi sebelumnya. Selamat bermain di PlayGo!'
        : 'Email berhasil diverifikasi! Selamat datang di PlayGo.',
      user: withKing(result.user),
      token: result.token
    });
  }));

  api.post('/auth/resend-verification', asyncRoute(async (req, res) => {
    if (!(process.env.NODE_ENV === 'test' && process.env.ENABLE_RATE_LIMIT_IN_TEST !== '1')) {
      if (!resendVerifyLimiter(req.ip)) {
        return res.status(429).json({ success: false, error: 'Terlalu banyak permintaan kirim ulang verifikasi. Coba lagi sebentar.' });
      }
    }
    const identifier = req.body?.email || req.body?.identifier || req.body?.username;
    const result = await db.issueNewEmailVerificationToken(identifier);
    if (result.error) {
      return res.status(400).json({ success: false, error: result.error });
    }
    if (result.cooldown) {
      return res.status(429).json({
        success: false,
        error: `Tunggu ${result.retryAfterSeconds} detik sebelum mengirim ulang email verifikasi.`,
        retryAfterSeconds: result.retryAfterSeconds
      });
    }
    if (result.alreadyVerified) {
      return res.json({
        success: true,
        alreadyVerified: true,
        message: 'Email akun ini sudah terverifikasi. Silakan langsung masuk.'
      });
    }
    if (result.notFound) {
      return res.json({
        success: true,
        message: 'Jika email terdaftar dan belum diverifikasi, tautan verifikasi baru telah dikirim.'
      });
    }

    emailNotifications.sendAccountVerificationEmail({
      user: result.user,
      verificationToken: result.verificationToken,
      platformUrl: resolvePublicUrl(req)
    });
    return res.json({
      success: true,
      maskedEmail: result.maskedEmail,
      cooldownSeconds: 60,
      message: 'Tautan verifikasi baru telah dikirim ke email kamu. Silakan cek kotak masuk atau folder Spam.'
    });
  }));

  api.get('/auth/recaptcha/config', (req, res) => {
    loadDotEnv(true);
    const config = recaptcha.getRecaptchaConfig();
    res.json({
      success: true,
      enabled: config.isConfigured && Boolean(config.siteKey),
      siteKey: config.siteKey
    });
  });

  api.get('/auth/google/config', (req, res) => {
    loadDotEnv(true);
    const clientId = process.env.GOOGLE_CLIENT_ID || '';
    res.json({
      success: true,
      enabled: Boolean(clientId),
      clientId
    });
  });

  api.post('/auth/google', asyncRoute(async (req, res) => {
    if (!googleAuthLimiter(req.ip)) {
      return res.status(429).json({ success: false, error: 'Terlalu banyak percobaan login Google. Coba lagi nanti.' });
    }
    loadDotEnv(true);
    const { credential, code, redirectUri, testUser, referralCode } = req.body || {};

    let googleProfile;
    if (testUser && process.env.NODE_ENV === 'test') {
      googleProfile = testUser;
    } else if (code) {
      const verified = await exchangeGoogleAuthCode(code, redirectUri);
      if (verified.error) {
        return res.status(401).json({ success: false, error: verified.error });
      }
      googleProfile = verified;
    } else {
      if (!credential || typeof credential !== 'string') {
        return res.status(400).json({ success: false, error: 'Kredensial token atau kode Google wajib disertakan.' });
      }
      const verified = await verifyGoogleIdToken(credential);
      if (verified.error) {
        return res.status(401).json({ success: false, error: verified.error });
      }
      googleProfile = verified;
    }

    const result = await db.loginOrRegisterGoogleUser({
      googleId: googleProfile.googleId,
      email: googleProfile.email,
      name: googleProfile.name,
      avatar: googleProfile.picture,
      referralCode
    });

    if (result.error) {
      return res.status(400).json({ success: false, error: result.error });
    }

    res.json({
      success: true,
      user: withKing(result.user),
      token: result.token,
      isNewUser: Boolean(result.isNewUser)
    });
  }));

  api.post('/auth/logout', (req, res) => {
    db.deleteSession(bearerToken(req));
    res.json({ success: true });
  });

  api.get('/auth/me', (req, res) => {
    const user = requireUser(req, res, 'Unauthorized / Sesi telah kedaluwarsa.');
    if (!user) return;
    res.json({ success: true, user: withKing(db.sanitizeUser(user)) });
  });

  // Cek validitas kode referral
  api.get('/referral/check/:code', (req, res) => {
    const code = String(req.params.code || '').trim().toUpperCase();
    if (!code) return res.status(400).json({ success: false, valid: false, error: 'Kode referral kosong.' });
    const referrer = db.findUserByReferralCode(code);
    if (!referrer) {
      return res.json({ success: false, valid: false, error: 'Kode referral tidak ditemukan.' });
    }
    return res.json({
      success: true,
      valid: true,
      referrer: {
        username: referrer.username,
        name: referrer.name,
        avatar: referrer.avatar
      }
    });
  });

  // Informasi dan riwayat referral pengguna yang sedang login
  api.get('/referral/info', (req, res) => {
    const user = requireUser(req, res, 'Silakan login terlebih dahulu.');
    if (!user) return;
    const info = db.getReferralInfo(user.id);
    if (!info) return res.status(404).json({ success: false, error: 'Data referral tidak ditemukan.' });
    res.json({ success: true, ...info });
  });

  // Klaim/hubungkan kode referral saat user pertama kali login dan masuk ke platform
  api.post('/referral/claim', asyncRoute(async (req, res) => {
    const user = requireUser(req, res, 'Silakan login terlebih dahulu untuk mengklaim kode referral.');
    if (!user) return;
    const { referralCode } = req.body || {};
    const result = await db.claimReferral({ userId: user.id, referralCode });
    if (result.error) {
      return res.status(400).json({ success: false, error: result.error });
    }
    return res.json({
      success: true,
      message: result.message,
      user: withKing(result.user),
      referrer: result.referrer
    });
  }));

  const handleUpdateProfile = asyncRoute(async (req, res) => {
    const user = requireUser(req, res);
    if (!user) return;
    const { name, username, email, currentPassword, newPassword } = req.body || {};
    const result = await db.updateUserProfile(user.id, { name, username, email, currentPassword, newPassword });
    if (result.error) return res.status(400).json({ success: false, error: result.error });

    if (result.user?.name) {
      for (const room of store.rooms.values()) {
        const player = room.players.find(p => p.userId === user.id);
        if (player) player.name = result.user.name;
      }
    }

    res.json({ success: true, user: withKing(result.user) });
  });

  api.put('/auth/profile', handleUpdateProfile);
  api.patch('/auth/profile', handleUpdateProfile);
  api.post('/auth/profile', handleUpdateProfile);

  // Avatar SVG deterministik untuk pemain acak organik
  api.get('/avatars/ava/:seed.svg', (req, res) => {
    const raw = String(req.params.seed || '');
    if (!/^[a-zA-Z0-9._-]{1,40}$/.test(raw)) {
      return res.status(404).end();
    }
    res.set('Content-Type', 'image/svg+xml; charset=utf-8');
    res.set('Cache-Control', 'public, max-age=86400, immutable');
    res.set('X-Content-Type-Options', 'nosniff');
    res.send(renderOrganicAvatarSvg(raw));
  });

  // Room yang masih aktif milik user (dibuat atau diikuti, termasuk yang sudah OUT agar tetap bisa menonton)
  api.get('/rooms/active', (req, res) => {
    const user = requireUser(req, res);
    if (!user) return;

    const list = [];
    for (const r of store.rooms.values()) {
      if (r.winner) continue;
      const me = r.players.find(p => p.userId === user.id);
      if (!me) continue;
      list.push({
        code: r.code,
        started: r.started,
        isCreator: r.creatorUserId === user.id,
        isOut: Boolean(me.isOut),
        myColor: me.color,
        players: r.players.map(p => ({
          name: p.name,
          color: p.color,
          isBot: p.organicBot ? false : !!p.isBot,
          connected: !!p.isBot || !!p.connected,
          isOut: !!p.isOut
        })),
        updatedAt: r.updatedAt || 0
      });
    }
    list.sort((a, b) => b.updatedAt - a.updatedAt);
    res.json({ success: true, rooms: list });
  });

  api.get('/leaderboard', asyncRoute(async (req, res) => {
    const groupId = typeof req.query.groupId === 'string' && req.query.groupId.trim()
      ? req.query.groupId.trim()
      : null;

    if (groupId) {
      const user = requireUser(req, res);
      if (!user) return;
      const result = await social.getGroupLeaderboard(groupId, user.id);
      if (result.error) return res.status(result.status || 400).json({ success: false, error: result.error });
      return res.json({ success: true, groupId, leaderboard: result.leaderboard, ludoKing: null });
    }

    const leaderboard = await db.queryGlobalLeaderboard();
    const ludoKing = leaderboard[0] && leaderboard[0].isLudoKing ? leaderboard[0] : null;
    res.json({ success: true, leaderboard, ludoKing });
  }));

  // Katalog toko dibaca dari database (shop_items)
  api.get('/shop/items', asyncRoute(async (req, res) => {
    const catalog = await db.queryShopItems();
    res.json({ success: true, items: catalog });
  }));

  api.post('/shop/buy', asyncRoute(async (req, res) => {
    const user = requireUser(req, res, 'Silakan login terlebih dahulu untuk berbelanja.');
    if (!user) return;

    const itemId = req.body?.itemId || req.body?.itemType;
    if (!itemId) return res.status(400).json({ success: false, error: 'ID item toko wajib disertakan.' });

    // Harga dan validasi item diproses langsung di database
    const result = await db.purchaseItem({ userId: user.id, itemId });
    if (result.error) return res.status(400).json({ success: false, error: result.error });

    // Sinkronkan stok jika user sedang berada di room aktif
    syncUserItemsToRooms(user.id);

    res.json({
      success: true,
      message: `Berhasil membeli ${result.item.name}!`,
      item: result.item,
      user: withKing(result.user)
    });
  }));

  // ==========================================
  // ADMIN: KOREKSI STOK ITEM & COINS PEMAIN
  // Ubah lewat endpoint ini, bukan langsung di database: server menyimpan stok & Coins di cache,
  // jadi perubahan langsung di database baru terbaca setelah server restart.
  // ==========================================

  const findTargetUser = (req, res) => {
    const target = db.getUserByUsername(String(req.params.username || '').replace(/^@/, ''));
    if (!target) res.status(404).json({ success: false, error: 'Pemain tidak ditemukan.' });
    return target;
  };
  const itemsAndCoins = target => ({
    username: target.username,
    coins: db.sanitizeUser(target).points ?? 0,
    items: db.getUserItems(target.id)
  });

  api.get('/admin/users/:username/items', (req, res) => {
    if (!requireAdmin(req, res)) return;
    const target = findTargetUser(req, res);
    if (!target) return;
    res.json({ success: true, ...itemsAndCoins(target) });
  });

  // Body: { items?: { [itemId]: jumlah }, coins?: jumlah }. Nilai = jumlah akhir (bukan tambahan);
  // jumlah 0 menghapus item. Room yang sedang berjalan langsung memakai stok baru.
  api.patch('/admin/users/:username/items', asyncRoute(async (req, res) => {
    const admin = requireAdmin(req, res);
    if (!admin) return;
    const target = findTargetUser(req, res);
    if (!target) return;

    const isCount = v => Number.isInteger(v) && v >= 0 && v <= 100000;
    const body = req.body || {};
    const quantities = body.items && typeof body.items === 'object' ? body.items : {};
    for (const [itemId, qty] of Object.entries(quantities)) {
      if (!items.get(itemId)) return res.status(400).json({ success: false, error: `Item ${itemId} tidak dikenal.` });
      if (!isCount(qty)) return res.status(400).json({ success: false, error: `Jumlah ${itemId} harus bilangan bulat >= 0.` });
    }
    if (body.coins !== undefined && !isCount(body.coins)) {
      return res.status(400).json({ success: false, error: 'Coins harus bilangan bulat >= 0.' });
    }
    if (!Object.keys(quantities).length && body.coins === undefined) {
      return res.status(400).json({ success: false, error: 'Isi items dan/atau coins.' });
    }

    if (Object.keys(quantities).length) {
      await db.setUserItemQuantities(target.id, quantities);
      syncUserItemsToRooms(target.id);
    }
    if (body.coins !== undefined) await db.setUserPoints(target.id, body.coins);

    console.log(`[admin] ${admin.username} mengubah @${target.username}: ${JSON.stringify({ items: quantities, coins: body.coins })}`);
    res.json({ success: true, ...itemsAndCoins(target) });
  }));

  // ==========================================
  // TOPUP COINS (MULTI-GATEWAY: DOKU / DUITKU)
  // ==========================================

  api.get('/topup/config', asyncRoute(async (req, res) => {
    const config = paymentGateway.getActiveConfig();
    const packages = await db.queryDiamondPackages();
    res.json({
      success: true,
      gateway: config.gateway,
      mode: config.gateway === 'midtrans' ? 'snap' : 'direct_api',
      packages,
      paymentMethods: paymentGateway.getPaymentMethodsCatalog(config.gateway),
      merchantCode: config.merchantCode || config.clientId || '',
      clientKey: config.clientKey || '',
      snapJsUrl: config.snapJsUrl || null,
      isProduction: config.isProduction,
      isConfigured: config.isConfigured
    });
  }));

  // Buat transaksi pembayaran via gateway aktif (Midtrans Snap / DOKU / Duitku sesuai .env)
  api.post(['/topup/create', '/topup/charge'], asyncRoute(async (req, res) => {
    const user = requireUser(req, res, 'Silakan login terlebih dahulu untuk melakukan topup Coins.');
    if (!user) return;

    const { packageId, paymentMethod } = req.body || {};
    const activeGateway = paymentGateway.getActiveGatewayName();
    const selectedMethod = String(paymentMethod || (activeGateway === 'midtrans' ? 'snap' : 'qris')).trim() || 'snap';
    // Ambil detail paket resmi langsung dari database PostgreSQL
    const pkg = await db.getDiamondPackageById(packageId);
    if (!pkg) {
      return res.status(400).json({ success: false, error: 'Paket Coins tidak valid atau sudah tidak aktif.' });
    }

    const orderId = `TOPUP-${Date.now()}-${Math.random().toString(36).substring(2, 7).toUpperCase()}`;

    try {
      const host = req.get('host') || '';
      const gwRes = await paymentGateway.createInvoice({
        gateway: activeGateway,
        orderId,
        pkg,
        user,
        host,
        callbackPath: '/api/topup/notification',
        paymentMethod: selectedMethod
      });

      await db.createTopupOrder({
        orderId,
        userId: user.id,
        packageId: pkg.id,
        diamonds: pkg.diamonds,
        grossAmount: pkg.price,
        snapToken: gwRes.snapToken || gwRes.reference,
        paymentType: gwRes.paymentMethod || selectedMethod,
        paymentDetails: gwRes
      });

      res.json({
        success: true,
        gateway: gwRes.gateway || activeGateway,
        mode: gwRes.mode || null,
        orderId,
        package: pkg,
        reference: gwRes.reference,
        snapToken: gwRes.snapToken || null,
        clientKey: gwRes.clientKey || null,
        snapJsUrl: gwRes.snapJsUrl || null,
        isProduction: Boolean(gwRes.isProduction),
        paymentUrl: gwRes.paymentUrl,
        vaNumber: gwRes.vaNumber || null,
        qrString: gwRes.qrString || null,
        qrCodeUrl: gwRes.qrCodeUrl || null,
        deeplinkUrl: gwRes.deeplinkUrl || null,
        actions: gwRes.actions || null,
        paymentMethod: gwRes.paymentMethod || selectedMethod,
        paymentMethodName: gwRes.paymentMethodName || null,
        paymentCategory: gwRes.paymentCategory || null,
        bank: gwRes.bank || null,
        payment: gwRes,
        isSimulation: gwRes.isSimulation || false
      });
    } catch (err) {
      console.error('[TOPUP GATEWAY ERROR]', err.message);
      res.status(err.status || 500).json({ success: false, error: err.message || 'Gagal memproses pembayaran.' });
    }
  }));

  // Ambil detail pembayaran order yang sedang aktif
  api.get('/topup/order/:orderId', asyncRoute(async (req, res) => {
    const user = requireUser(req, res);
    if (!user) return;

    const order = await db.getTopupOrder(req.params.orderId);
    if (!order || order.userId !== user.id) {
      return res.status(404).json({ success: false, error: 'Order tidak ditemukan.' });
    }
    res.json({ success: true, order });
  }));

  // Fallback GET jika browser user diarahkan ke URL notifikasi (Back to Merchant)
  api.get('/topup/notification', (req, res) => {
    const targetUrl = process.env.PUBLIC_URL || process.env.APP_URL || '/';
    return res.redirect(302, targetUrl);
  });

  // Webhook notifikasi Payment Gateway (DOKU / Duitku Callback URL)
  api.post('/topup/notification', asyncRoute(async (req, res) => {
    const notif = req.body || {};
    const headers = {
      ...(req.headers || {}),
      'x-resolved-target': String(req.originalUrl || '/api/topup/notification').split('?')[0]
    };
    const preNormalized = paymentGateway.normalizeCallback(notif, headers);
    const orderId = preNormalized.merchantOrderId;

    if (!orderId) {
      return res.status(400).send('Bad Parameter: missing merchantOrderId');
    }

    // Delegasikan callback order Diamonds (PGD_*) ke economy store jika Callback URL diarahkan ke endpoint ini
    if (orderId.startsWith('PGD_')) {
      const result = await economy.handleDuitkuDiamondCallback(notif, headers);
      if (result.httpStatus && result.httpStatus >= 400) {
        return res.status(result.httpStatus).send(result.error || 'Bad Callback');
      }
      return res.status(200).send('OK');
    }

    const order = await db.getTopupOrder(orderId);
    if (!order) {
      console.warn('[PAYMENT NOTIFICATION] Order not found:', orderId);
      return res.status(404).send('Bad Parameter: order not found');
    }

    const orderGateway = order.paymentDetails?.gateway || preNormalized.gateway;
    const normalized = paymentGateway.normalizeCallback(notif, headers, orderGateway);
    const isValid = paymentGateway.verifyCallback(notif, headers, orderGateway);
    if (!isValid) {
      console.warn(`[${String(orderGateway).toUpperCase()} NOTIFICATION] Invalid signature for order`, orderId);
      return res.status(400).send('Bad Signature');
    }

    const resultCode = String(normalized.resultCode || '');
    if (order.status === 'cancelled') {
      return res.status(200).send('OK');
    }
    if (resultCode === '00') {
      const paidAmount = Number(normalized.amount);
      if (!Number.isFinite(paidAmount) || paidAmount <= 0 || paidAmount !== Number(order.grossAmount)) {
        console.warn(`[${String(orderGateway).toUpperCase()} NOTIFICATION] Amount mismatch for order`, orderId, 'expected', order.grossAmount, 'got', normalized.amount);
        return res.status(400).send('Bad Parameter: amount mismatch');
      }
      const paymentMethod = normalized.paymentMethod || orderGateway || 'doku';
      await db.completeTopupOrder(orderId, paymentMethod);
      console.log(`[${String(orderGateway).toUpperCase()} NOTIFICATION] Order completed successfully:`, orderId);
    }

    // Gateway callback standar mengharapkan balasan HTTP 200 dengan text "OK"
    res.status(200).send('OK');
  }));

  // Riwayat & pembatalan order top-up Coins milik pemain
  api.get('/topup/history', asyncRoute(async (req, res) => {
    const user = requireUser(req, res);
    if (!user) return;
    const limit = Number(req.query?.limit || 30);
    res.json({
      success: true,
      orders: db.listUserTopupOrders(user.id, limit)
    });
  }));

  api.post('/topup/cancel', asyncRoute(async (req, res) => {
    const user = requireUser(req, res);
    if (!user) return;
    const orderId = String(req.body?.orderId || '').trim();
    const result = await db.cancelTopupOrder(orderId, user.id);
    if (result.error) {
      return res.status(result.status || 400).json({ success: false, error: result.error });
    }
    res.json({ success: true, order: result.order });
  }));

  // Verifikasi status order oleh client (polling berkala selama pembayaran aktif)
  api.post('/topup/verify', asyncRoute(async (req, res) => {
    const user = requireUser(req, res);
    if (!user) return;

    const { orderId } = req.body || {};
    if (!orderId) {
      return res.status(400).json({ success: false, error: 'Order ID wajib diisi.' });
    }

    const order = await db.getTopupOrder(orderId);
    if (!order || order.userId !== user.id) {
      return res.status(404).json({ success: false, error: 'Order topup tidak ditemukan.' });
    }

    if (order.status === 'success') {
      const freshUser = db.sanitizeUser(db.getUserById(user.id));
      return res.json({ success: true, status: 'success', user: withKing(freshUser), diamonds: order.diamonds, coins: order.diamonds });
    }
    if (order.status !== 'pending') {
      return res.json({ success: true, status: order.status, message: `Pesanan top-up berstatus ${order.status}.` });
    }

    // Coba polling status ke Payment Gateway Status API secara realtime
    try {
      const orderGateway = order.paymentDetails?.gateway || paymentGateway.getActiveGatewayName();
      const gwStatus = await paymentGateway.checkStatus(orderId, orderGateway);
      if (gwStatus) {
        const isGwSuccess =
          gwStatus.statusCode === '00' ||
          gwStatus.status === '00' ||
          gwStatus.resultCode === '00';

        if (isGwSuccess) {
          if (gwStatus.amount !== undefined && gwStatus.amount !== null && String(gwStatus.amount).trim() !== '') {
            const gwAmount = Number(gwStatus.amount);
            if (!Number.isFinite(gwAmount) || gwAmount <= 0 || gwAmount !== Number(order.grossAmount)) {
              console.warn('[TOPUP VERIFY GATEWAY AMOUNT MISMATCH]', orderId, 'expected', order.grossAmount, 'got', gwStatus.amount);
              return res.status(400).json({ success: false, error: 'Nominal pembayaran tidak sesuai dengan pesanan.' });
            }
          }
          const completed = await db.completeTopupOrder(orderId, orderGateway);
          return res.json({
            success: true,
            status: 'success',
            user: withKing(completed.user),
            diamonds: order.diamonds,
            coins: order.diamonds
          });
        }
      }
    } catch (err) {
      console.warn('[TOPUP VERIFY GATEWAY STATUS ERROR]', err.message);
    }

    res.json({ success: true, status: order.status, message: 'Transaksi masih menunggu pembayaran.' });
  }));

  // Simulasi pembayaran (HANYA aktif pada mode pengujian internal NODE_ENV === 'test')
  api.post('/topup/simulate', asyncRoute(async (req, res) => {
    if (process.env.NODE_ENV !== 'test') {
      return res.status(403).json({ success: false, error: 'Simulasi pembayaran dinonaktifkan di environment ini.' });
    }

    const user = requireUser(req, res);
    if (!user) return;

    const { orderId } = req.body || {};
    if (!orderId) {
      return res.status(400).json({ success: false, error: 'Order ID wajib diisi.' });
    }

    const order = await db.getTopupOrder(orderId);
    if (!order || order.userId !== user.id) {
      return res.status(404).json({ success: false, error: 'Order topup tidak ditemukan.' });
    }

    const result = await db.completeTopupOrder(orderId, 'simulated');
    if (result.error) {
      return res.status(400).json({ success: false, error: result.error });
    }

    res.json({
      success: true,
      message: `Topup berhasil! +${order.diamonds} Coins telah ditambahkan ke akunmu.`,
      order: result.order,
      diamondsAwarded: order.diamonds,
      coinsAwarded: order.diamonds,
      user: withKing(result.user)
    });
  }));

  registerSocialRoutes(api);
  registerQuizRoutes(api);
  registerChessRoutes(api);
  registerSnakesRoutes(api);
  registerEconomyRoutes(api);
  registerWeeklyRewardsRoutes(api);
  registerEchoRoutes(api);
  registerFeedbackRoutes(api);
  registerAdminRoutes(api);

  // RFC 8058 One-Click Unsubscribe untuk email informasi/event PlayGo
  api.all('/email/unsubscribe', asyncRoute(async (req, res) => {
    const email = String(req.query?.email || req.body?.email || '').trim().toLowerCase();
    const sig = String(req.query?.sig || req.body?.sig || '').trim().toLowerCase();
    const escapeText = str =>
      String(str || '').replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch]);

    if (!email || !emailUnsubscribe.verifyUnsubscribeSignature(email, sig)) {
      if (req.headers.accept?.includes('application/json') || req.method === 'POST') {
        return res.status(400).json({ success: false, error: 'Tautan berhenti berlangganan tidak valid.' });
      }
      return res
        .status(400)
        .type('html')
        .send('<!DOCTYPE html><html lang="id"><body style="font-family:sans-serif;padding:32px;text-align:center"><h2>Tautan tidak valid</h2><p>Permintaan berhenti berlangganan tidak dapat diverifikasi.</p></body></html>');
    }

    await emailUnsubscribe.recordOptOut(email, req.method === 'POST' ? 'rfc8058_one_click' : 'link_click');
    if (req.method === 'POST' || req.headers.accept?.includes('application/json')) {
      return res.json({ success: true, email, optedOut: true });
    }
    return res
      .status(200)
      .type('html')
      .send(
        `<!DOCTYPE html><html lang="id"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Berhenti Berlangganan · PlayGo</title></head><body style="margin:0;padding:36px 16px;background:#f4efe6;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;color:#231f1b"><div style="max-width:480px;margin:0 auto;background:#ffffff;border:1px solid #e2d9c8;border-radius:14px;padding:28px;text-align:center"><h2 style="margin:0 0 10px">Berhasil Berhenti Berlangganan</h2><p style="margin:0 0 18px;font-size:14px;line-height:1.6;color:#4a423a">Alamat email <strong>${escapeText(email)}</strong> tidak akan lagi menerima email informasi event dari PlayGo.</p><a href="https://playgo.devgate.my.id" style="display:inline-block;padding:10px 20px;border-radius:8px;background:#ea580c;color:#ffffff;text-decoration:none;font-weight:700;font-size:14px">Kembali ke PlayGo</a></div></body></html>`
      );
  }));

  api.use((req, res) => res.status(404).json({ success: false, error: 'Endpoint tidak ditemukan.' }));

  return api;
}

module.exports = { createApiRouter };
