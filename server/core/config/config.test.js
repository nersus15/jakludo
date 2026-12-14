// Tes modul config terpusat: default dan parsing tiap kunci, kesetaraan dengan default docker-compose lama,
// dan larangan membaca process.env di luar modul config.
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

const config = require('./index');
const { createConfig, DEFINITIONS, DEFAULT_DATA_DIR } = config;

// Default efektif dengan env kosong, dibaca lewat jalur terstruktur yang dipakai kode.
const EXPECTED_DEFAULTS = [
  [c => c.runtime.nodeEnv, ''],
  [c => c.runtime.isTest, false],
  [c => c.runtime.isProduction, false],
  [c => c.server.port, 5172],
  [c => c.server.trustProxy, null],
  [c => c.server.corsOrigin, null],
  [c => c.server.ffmpegPath, ''],
  [c => c.app.publicUrl, ''],
  [c => c.app.appUrl, ''],
  [c => c.app.baseUrl, ''],
  [c => c.paths.dataDir, DEFAULT_DATA_DIR],
  [c => c.db.url, ''],
  [c => c.db.sslMode, ''],
  [c => c.db.poolMax, 10],
  [c => c.db.poolConfig, null],
  [c => c.admin.usernames, ['admin']],
  [c => c.admin.quizUsernames, ['admin']],
  [c => c.admin.quizKey, ''],
  [c => c.admin.basicRegisterUser, ''],
  [c => c.admin.basicRegisterPass, ''],
  [c => c.auth.requireEmailVerification, true],
  [c => c.auth.rateLimits.register, 30],
  [c => c.auth.rateLimits.googleAuth, 30],
  [c => c.auth.rateLimits.basicRegister, 60],
  [c => c.auth.rateLimits.availability, 120],
  [c => c.auth.rateLimits.verifyEmail, 30],
  [c => c.auth.rateLimits.resendVerify, 10],
  [c => c.chat.serverKey, ''],
  [c => c.rooms.restoreMaxAgeMs, 30 * 60 * 1000],
  [c => c.rooms.failedSnapshotMaxAgeMs, 7 * 24 * 60 * 60 * 1000],
  [c => c.ludo.matchmakingTimeoutMs, 12000],
  [c => c.snakes.humanSearchTimeoutSeconds, 15],
  [c => c.snakes.botFallbackEnabled, true],
  [c => c.snakes.maxPlayers, 4],
  [c => c.snakes.queueExpirySeconds, 60],
  [c => c.snakes.turnTimeoutSeconds, 30],
  [c => c.snakes.botDelayMinMs, 2000],
  [c => c.snakes.botDelayMaxMs, 2800],
  [c => c.snakes.disconnectGraceMs, 60000],
  [c => c.snakes.lobbyExpireMs, 300000],
  [c => c.chess.disconnectGraceMs, 60000],
  [c => c.chess.lobbyExpireMs, 300000],
  [c => c.chess.eloKFactor, 32],
  [c => c.shop.monthlyItemPurchaseLimit, 10],
  [c => c.s3.presignTtlSec, 600],
  [c => c.s3.settings, null],
  [c => c.google.clientId, ''],
  [c => c.google.clientSecret, ''],
  [c => c.recaptcha.siteKey, ''],
  [c => c.recaptcha.secretKey, ''],
  [c => c.recaptcha.minScore, 0.5],
  [c => c.recaptcha.isConfigured, false],
  [c => c.payments.gateway, 'midtrans'],
  [c => c.payments.midtrans.serverKey, ''],
  [c => c.payments.midtrans.clientKey, ''],
  [c => c.payments.midtrans.merchantId, ''],
  [c => c.payments.midtrans.isProduction, false],
  [c => c.payments.midtrans.simulation, false],
  [c => c.payments.midtrans.liveTest, false],
  [c => c.payments.duitku.merchantCode, ''],
  [c => c.payments.duitku.apiKey, ''],
  [c => c.payments.duitku.isProduction, false],
  [c => c.payments.duitku.callbackUrl, ''],
  [c => c.payments.duitku.returnUrl, ''],
  [c => c.payments.duitku.liveTest, false],
  [c => c.payments.doku.clientId, ''],
  [c => c.payments.doku.secretKey, ''],
  [c => c.payments.doku.merchantCode, ''],
  [c => c.payments.doku.isProduction, false],
  [c => c.payments.doku.callbackUrl, ''],
  [c => c.payments.doku.returnUrl, ''],
  [c => c.payments.doku.liveTest, false],
  [c => c.email.driver, ''],
  [c => c.email.from, ''],
  [c => c.email.fromName, 'PlayGo'],
  [c => c.email.replyTo, ''],
  [c => c.email.allowRealInTest, false],
  [c => c.email.unsubscribeSecret, ''],
  [c => c.email.smtp.host, ''],
  [c => c.email.smtp.port, 587],
  [c => c.email.smtp.secure, null],
  [c => c.email.smtp.user, ''],
  [c => c.email.smtp.pass, ''],
  [c => c.email.queue.pollMs, 3000],
  [c => c.email.queue.concurrency, 2],
  [c => c.email.queue.maxAttempts, 5],
  [c => c.email.queue.baseBackoffMs, 15000],
  [c => c.testing.skipRateLimit, false]
];

test('default tiap kunci dengan env kosong', () => {
  const cfg = createConfig({});
  for (const [read, expected] of EXPECTED_DEFAULTS) {
    assert.deepEqual(read(cfg), expected, `default salah untuk ${read.toString()}`);
  }
});

test('string kosong di env diperlakukan seperti tidak diset (sama dengan ${VAR:-default} di compose lama)', () => {
  const blank = Object.fromEntries(DEFINITIONS.map(def => [def.key, '']));
  const cfg = createConfig(blank);
  // Kecuali saklar yang dari dulu dibaca apa adanya (flag 'true'/'1'), semua default harus sama dengan env kosong
  for (const [read, expected] of EXPECTED_DEFAULTS) {
    assert.deepEqual(read(cfg), expected, `nilai kosong salah untuk ${read.toString()}`);
  }
});

test('parsing tiap kunci dari env', () => {
  const cfg = createConfig({
    NODE_ENV: 'production',
    PORT: '8080',
    TRUST_PROXY: '2',
    CORS_ORIGIN: 'https://a.test, https://b.test',
    PUBLIC_URL: 'https://play.test///',
    APP_URL: 'https://app.test',
    JAKLUDO_DATA_DIR: '/tmp/jakludo-data',
    FFMPEG_PATH: '/usr/bin/ffmpeg',
    ADMIN_USERNAMES: ' Alice, bob ,,',
    QUIZ_ADMIN_USERNAMES: 'quizzer',
    QUIZ_ADMIN_KEY: 'qk',
    BASIC_AUTH_REGISTER_USER: '  root  ',
    BASIC_AUTH_REGISTER_PASS: ' pw ',
    REGISTER_RATE_LIMIT: '5',
    GOOGLE_AUTH_RATE_LIMIT: '6',
    BASIC_REGISTER_RATE_LIMIT: '7',
    AVAILABILITY_RATE_LIMIT: '8',
    VERIFY_EMAIL_RATE_LIMIT: '9',
    RESEND_VERIFY_RATE_LIMIT: '11',
    REQUIRE_EMAIL_VERIFICATION: ' FALSE ',
    CHAT_SERVER_KEY: '  abc=  ',
    ROOM_RESTORE_MAX_AGE_MS: '1000',
    ROOM_FAILED_SNAPSHOT_MAX_AGE_MS: '-1',
    LUDO_MATCHMAKING_TIMEOUT_MS: '0',
    SNAKES_HUMAN_SEARCH_TIMEOUT: '3',
    SNAKES_BOT_FALLBACK_ENABLED: 'false',
    SNAKES_MAX_PLAYERS: '2',
    SNAKES_QUEUE_EXPIRY: '4',
    SNAKES_TURN_TIMEOUT: '5',
    SNAKES_BOT_DELAY_MIN_MS: '6',
    SNAKES_BOT_DELAY_MAX_MS: '7',
    SNAKES_DISCONNECT_GRACE_MS: '8',
    SNAKES_LOBBY_EXPIRE_MS: '9',
    CHESS_DISCONNECT_GRACE_MS: '10',
    CHESS_LOBBY_EXPIRE_MS: '11',
    CHESS_ELO_K_FACTOR: '16',
    MONTHLY_ITEM_PURCHASE_LIMIT: '0',
    S3_PRESIGN_TTL_SEC: '60',
    GOOGLE_CLIENT_ID: 'gid',
    GOOGLE_CLIENT_SECRET: 'gsecret',
    RECAPTCHA_SITE_KEY: ' site ',
    RECAPTCHA_SECRET_KEY: ' secret ',
    RECAPTCHA_MIN_SCORE: 'abc',
    PAYMENT_GATEWAY: ' DuitKu ',
    MIDTRANS_SERVER_KEY: '"SB-Mid-server-x"',
    MIDTRANS_CLIENT_KEY: "'SB-Mid-client-x'",
    MIDTRANS_MERCHANT_ID: ' M1 ',
    MIDTRANS_IS_PRODUCTION: '1',
    MIDTRANS_SIMULATION: 'true',
    MIDTRANS_LIVE_TEST: '1',
    DUITKU_MERCHANT_CODE: 'D1',
    DUITKU_API_KEY: 'dk',
    DUITKU_IS_PRODUCTION: 'true',
    DUITKU_CALLBACK_URL: 'https://cb.test',
    DUITKU_RETURN_URL: 'https://ret.test',
    DUITKU_LIVE_TEST: '1',
    DOKU_MERCHANT_CODE: ' MC ',
    DOKU_API_KEY: ' legacy ',
    DOKU_IS_PRODUCTION: 'yes',
    DOKU_CALLBACK_URL: ' https://dcb.test ',
    DOKU_RETURN_URL: ' https://dret.test ',
    EMAIL_DRIVER: ' SMTP ',
    EMAIL_FROM: ' a@b.test ',
    EMAIL_FROM_NAME: 'Tim',
    EMAIL_REPLY_TO: ' r@b.test ',
    SESSION_SECRET: ' sess ',
    SMTP_HOST: 'smtp.test',
    SMTP_PORT: '465',
    SMTP_SECURE: 'no',
    SMTP_USER: 'u',
    SMTP_PASS: 'p',
    EMAIL_QUEUE_POLL_MS: '19',
    EMAIL_QUEUE_CONCURRENCY: '50',
    EMAIL_QUEUE_MAX_ATTEMPTS: '2.7',
    EMAIL_QUEUE_BASE_BACKOFF_MS: '100'
  });

  assert.equal(cfg.runtime.isProduction, true);
  assert.equal(cfg.server.port, '8080');
  assert.equal(cfg.server.trustProxy, 2);
  assert.equal(createConfig({ TRUST_PROXY: 'loopback' }).server.trustProxy, 'loopback');
  assert.equal(createConfig({ TRUST_PROXY: '0' }).server.trustProxy, null);
  assert.deepEqual(cfg.server.corsOrigin, ['https://a.test', 'https://b.test']);
  assert.equal(cfg.server.ffmpegPath, '/usr/bin/ffmpeg');
  assert.equal(cfg.app.publicUrl, 'https://play.test///');
  assert.equal(cfg.app.baseUrl, 'https://play.test');
  assert.equal(createConfig({ APP_URL: ' https://app.test/ ' }).app.baseUrl, 'https://app.test');
  assert.equal(cfg.paths.dataDir, '/tmp/jakludo-data');
  assert.deepEqual(cfg.admin.usernames, ['Alice', 'bob']);
  assert.deepEqual(createConfig({ ADMIN_USERNAMES: ',' }).admin.usernames, []);
  assert.deepEqual(cfg.admin.quizUsernames, ['quizzer']);
  assert.equal(cfg.admin.quizKey, 'qk');
  assert.equal(cfg.admin.basicRegisterUser, 'root');
  assert.equal(cfg.admin.basicRegisterPass, ' pw ');
  assert.deepEqual(
    Object.values({ ...cfg.auth.rateLimits }),
    [5, 6, 7, 8, 9, 11]
  );
  assert.equal(cfg.auth.requireEmailVerification, false);
  assert.equal(createConfig({ REQUIRE_EMAIL_VERIFICATION: 'true', NODE_ENV: 'test' }).auth.requireEmailVerification, true);
  assert.equal(createConfig({ REQUIRE_EMAIL_VERIFICATION: 'maybe', NODE_ENV: 'test' }).auth.requireEmailVerification, false);
  assert.equal(cfg.chat.serverKey, 'abc=');
  assert.equal(cfg.rooms.restoreMaxAgeMs, 1000);
  assert.equal(cfg.rooms.failedSnapshotMaxAgeMs, 7 * 24 * 60 * 60 * 1000, 'negatif memakai default');
  assert.equal(createConfig({ ROOM_RESTORE_MAX_AGE_MS: '0' }).rooms.restoreMaxAgeMs, 0);
  assert.equal(createConfig({ ROOM_RESTORE_MAX_AGE_MS: '  ' }).rooms.restoreMaxAgeMs, 30 * 60 * 1000);
  assert.equal(cfg.ludo.matchmakingTimeoutMs, 12000, '0 memakai default seperti Number(x) || 12000');
  assert.deepEqual(
    [
      cfg.snakes.humanSearchTimeoutSeconds, cfg.snakes.botFallbackEnabled, cfg.snakes.maxPlayers,
      cfg.snakes.queueExpirySeconds, cfg.snakes.turnTimeoutSeconds, cfg.snakes.botDelayMinMs,
      cfg.snakes.botDelayMaxMs, cfg.snakes.disconnectGraceMs, cfg.snakes.lobbyExpireMs
    ],
    [3, false, 2, 4, 5, 6, 7, 8, 9]
  );
  assert.equal(createConfig({ SNAKES_BOT_FALLBACK_ENABLED: 'FALSE' }).snakes.botFallbackEnabled, true, 'hanya "false" persis yang mematikan');
  assert.deepEqual([cfg.chess.disconnectGraceMs, cfg.chess.lobbyExpireMs, cfg.chess.eloKFactor], [10, 11, 16]);
  assert.equal(cfg.shop.monthlyItemPurchaseLimit, 10, '0 memakai default');
  assert.equal(createConfig({ MONTHLY_ITEM_PURCHASE_LIMIT: '-5' }).shop.monthlyItemPurchaseLimit, 1);
  assert.equal(cfg.s3.presignTtlSec, 60);
  assert.equal(cfg.google.clientId, 'gid');
  assert.equal(cfg.google.clientSecret, 'gsecret');
  assert.equal(cfg.recaptcha.siteKey, 'site');
  assert.equal(cfg.recaptcha.secretKey, 'secret');
  assert.equal(cfg.recaptcha.minScore, 0.5, 'NaN memakai default');
  assert.equal(createConfig({ RECAPTCHA_MIN_SCORE: '0.7' }).recaptcha.minScore, 0.7);
  assert.equal(cfg.recaptcha.isConfigured, true);
  assert.equal(cfg.payments.gateway, 'duitku');
  assert.equal(createConfig({ PAYMENT_GATEWAY: 'doku' }).payments.gateway, 'doku');
  assert.equal(createConfig({ PAYMENT_GATEWAY: 'stripe' }).payments.gateway, 'midtrans');
  assert.equal(cfg.payments.midtrans.serverKey, 'SB-Mid-server-x');
  assert.equal(cfg.payments.midtrans.clientKey, 'SB-Mid-client-x');
  assert.equal(cfg.payments.midtrans.merchantId, 'M1');
  assert.equal(cfg.payments.midtrans.isProduction, true);
  assert.equal(cfg.payments.midtrans.simulation, true);
  assert.equal(cfg.payments.midtrans.liveTest, true);
  assert.equal(createConfig({ MIDTRANS_IS_PRODUCTION: 'TRUE' }).payments.midtrans.isProduction, false);
  assert.deepEqual(
    { ...cfg.payments.duitku },
    { merchantCode: 'D1', apiKey: 'dk', isProduction: true, callbackUrl: 'https://cb.test', returnUrl: 'https://ret.test', liveTest: true }
  );
  assert.equal(cfg.payments.doku.clientId, 'MC', 'DOKU_CLIENT_ID kosong memakai DOKU_MERCHANT_CODE');
  assert.equal(cfg.payments.doku.secretKey, 'legacy', 'DOKU_SECRET_KEY kosong memakai DOKU_API_KEY');
  assert.equal(cfg.payments.doku.merchantCode, 'MC');
  assert.equal(cfg.payments.doku.isProduction, false, "hanya 'true'/'1'");
  assert.equal(cfg.payments.doku.callbackUrl, 'https://dcb.test');
  assert.equal(cfg.payments.doku.returnUrl, 'https://dret.test');
  assert.equal(createConfig({ DOKU_CLIENT_ID: 'CID' }).payments.doku.merchantCode, 'CID');
  assert.equal(cfg.email.driver, 'smtp');
  assert.equal(cfg.email.from, 'a@b.test');
  assert.equal(cfg.email.fromName, 'Tim');
  assert.equal(cfg.email.replyTo, 'r@b.test');
  assert.equal(cfg.email.unsubscribeSecret, 'sess', 'SESSION_SECRET dipakai bila EMAIL_UNSUBSCRIBE_SECRET kosong');
  assert.equal(createConfig({ SMTP_PASS: 'p' }).email.unsubscribeSecret, 'p');
  assert.equal(createConfig({ EMAIL_UNSUBSCRIBE_SECRET: 'u', SMTP_PASS: 'p' }).email.unsubscribeSecret, 'u');
  assert.deepEqual({ ...cfg.email.smtp }, { host: 'smtp.test', port: 465, secure: false, user: 'u', pass: 'p' });
  assert.equal(createConfig({ SMTP_SECURE: 'YES' }).email.smtp.secure, true);
  assert.equal(cfg.email.queue.pollMs, 3000, 'di bawah 20 memakai default');
  assert.equal(createConfig({ NODE_ENV: 'test' }).email.queue.pollMs, 150);
  assert.equal(createConfig({ EMAIL_QUEUE_POLL_MS: '20' }).email.queue.pollMs, 20);
  assert.equal(cfg.email.queue.concurrency, 10, 'dibatasi 10');
  assert.equal(cfg.email.queue.maxAttempts, 2);
  assert.equal(cfg.email.queue.baseBackoffMs, 100);
  assert.equal(createConfig({ NODE_ENV: 'test' }).email.queue.baseBackoffMs, 30);
});

test('saklar khusus tes', () => {
  assert.equal(createConfig({ NODE_ENV: 'test' }).testing.skipRateLimit, true);
  assert.equal(createConfig({ NODE_ENV: 'test', ENABLE_RATE_LIMIT_IN_TEST: '1' }).testing.skipRateLimit, false);
  assert.equal(createConfig({ NODE_ENV: 'production' }).testing.skipRateLimit, false);
  assert.equal(createConfig({ NODE_ENV: 'test' }).auth.requireEmailVerification, false);
  assert.equal(createConfig({ ALLOW_REAL_EMAIL_IN_TEST: '1' }).email.allowRealInTest, true);
});

test('getter membaca env saat diakses: perubahan env (hot-reload .env, tes) langsung terlihat', () => {
  const env = {};
  const cfg = createConfig(env);
  assert.equal(cfg.payments.gateway, 'midtrans');
  env.PAYMENT_GATEWAY = 'doku';
  assert.equal(cfg.payments.gateway, 'doku');
  delete env.PAYMENT_GATEWAY;
  assert.equal(cfg.payments.gateway, 'midtrans');

  // Objek default membaca process.env
  const prev = process.env.REGISTER_RATE_LIMIT;
  try {
    process.env.REGISTER_RATE_LIMIT = '77';
    assert.equal(config.auth.rateLimits.register, 77);
  } finally {
    if (prev === undefined) delete process.env.REGISTER_RATE_LIMIT;
    else process.env.REGISTER_RATE_LIMIT = prev;
  }
});

test('S3: default compose lama (bucket jakludo, region us-east-1, path style, TTL 600) dan alias MINIO_*', () => {
  const s3 = createConfig({ S3_ENDPOINT: 'minio:9000/', S3_ACCESS_KEY: 'ak', S3_SECRET_KEY: 'sk' }).s3.settings;
  assert.deepEqual(s3, {
    endpoint: 'http://minio:9000',
    publicEndpoint: 'http://minio:9000',
    accessKeyId: 'ak',
    secretAccessKey: 'sk',
    bucket: 'jakludo',
    region: 'us-east-1',
    forcePathStyle: true
  });
  const legacy = createConfig({
    MINIO_ENDPOINT: 'https://s3.test',
    MINIO_PUBLIC_ENDPOINT: 'https://cdn.test/',
    MINIO_ROOT_USER: 'root',
    MINIO_ROOT_PASSWORD: 'rootpw',
    MINIO_BUCKET: 'media',
    S3_FORCE_PATH_STYLE: 'FALSE'
  }).s3.settings;
  assert.equal(legacy.endpoint, 'https://s3.test');
  assert.equal(legacy.publicEndpoint, 'https://cdn.test');
  assert.equal(legacy.accessKeyId, 'root');
  assert.equal(legacy.secretAccessKey, 'rootpw');
  assert.equal(legacy.bucket, 'media');
  assert.equal(legacy.forcePathStyle, false);
});

// Implementasi getPoolConfig sebelum config terpusat, dipakai sebagai pembanding.
function legacyPoolConfig(env) {
  const connectionString = String(env.DATABASE_URL || '').trim();
  const host = env.PGHOST || '';
  const database = env.PGDATABASE || env.POSTGRES_DB || '';
  const hasPgVars = Boolean(connectionString || host || env.PGUSER || env.POSTGRES_USER);
  if (!hasPgVars) return null;
  const sslMode = String(env.PGSSLMODE || '').toLowerCase();
  const ssl = sslMode === 'require' || sslMode === 'verify-full' ? { rejectUnauthorized: sslMode === 'verify-full' } : undefined;
  let connParams;
  if (host) {
    connParams = {
      host,
      port: Number(env.PGPORT || 5432),
      user: env.PGUSER || env.POSTGRES_USER || 'jakludo',
      password: env.PGPASSWORD ?? env.POSTGRES_PASSWORD ?? '',
      database: database || 'jakludo'
    };
  } else if (connectionString) {
    connParams = config.parseDatabaseUrl(connectionString) || { connectionString };
  } else {
    connParams = {
      host: '127.0.0.1',
      port: Number(env.PGPORT || env.POSTGRES_PORT || 5432),
      user: env.PGUSER || env.POSTGRES_USER || 'jakludo',
      password: env.PGPASSWORD ?? env.POSTGRES_PASSWORD ?? '',
      database: database || 'jakludo'
    };
  }
  return { ...connParams, max: Number(env.PGPOOL_MAX || 10), idleTimeoutMillis: 30_000, connectionTimeoutMillis: 10_000, ...(ssl ? { ssl } : {}) };
}

// Env container jakludo menurut docker-compose.yml lama: env_file .env lalu blok environment dengan ${VAR:-default}.
function legacyComposeEnv(dotenv) {
  const pick = (key, def) => (dotenv[key] ? dotenv[key] : def);
  const user = pick('POSTGRES_USER', 'jakludo');
  const password = pick('POSTGRES_PASSWORD', 'jakludo_secret');
  const db = pick('POSTGRES_DB', 'jakludo');
  return {
    ...dotenv,
    NODE_ENV: 'production',
    PORT: '5172',
    TRUST_PROXY: pick('TRUST_PROXY', '0'),
    PGHOST: pick('PGHOST', 'postgres'),
    PGPORT: pick('PGPORT', '5432'),
    PGUSER: user,
    PGPASSWORD: password,
    PGDATABASE: db,
    PGSSLMODE: pick('PGSSLMODE', ''),
    S3_ENDPOINT: pick('S3_ENDPOINT', ''),
    S3_PUBLIC_ENDPOINT: pick('S3_PUBLIC_ENDPOINT', ''),
    S3_ACCESS_KEY: pick('S3_ACCESS_KEY', ''),
    S3_SECRET_KEY: pick('S3_SECRET_KEY', ''),
    S3_BUCKET: pick('S3_BUCKET', 'jakludo'),
    S3_REGION: pick('S3_REGION', 'us-east-1'),
    S3_FORCE_PATH_STYLE: pick('S3_FORCE_PATH_STYLE', 'true'),
    S3_PRESIGN_TTL_SEC: pick('S3_PRESIGN_TTL_SEC', '600'),
    DATABASE_URL: pick('DATABASE_URL', `postgresql://${user}:${password}@postgres:5432/${db}`),
    GOOGLE_CLIENT_ID: pick('GOOGLE_CLIENT_ID', ''),
    GOOGLE_CLIENT_SECRET: pick('GOOGLE_CLIENT_SECRET', ''),
    PAYMENT_GATEWAY: pick('PAYMENT_GATEWAY', 'midtrans'),
    MIDTRANS_SERVER_KEY: pick('MIDTRANS_SERVER_KEY', ''),
    MIDTRANS_CLIENT_KEY: pick('MIDTRANS_CLIENT_KEY', ''),
    MIDTRANS_MERCHANT_ID: pick('MIDTRANS_MERCHANT_ID', ''),
    MIDTRANS_IS_PRODUCTION: pick('MIDTRANS_IS_PRODUCTION', 'false'),
    DUITKU_MERCHANT_CODE: pick('DUITKU_MERCHANT_CODE', ''),
    DUITKU_API_KEY: pick('DUITKU_API_KEY', ''),
    DUITKU_IS_PRODUCTION: pick('DUITKU_IS_PRODUCTION', '0'),
    DUITKU_CALLBACK_URL: pick('DUITKU_CALLBACK_URL', ''),
    RECAPTCHA_SITE_KEY: pick('RECAPTCHA_SITE_KEY', ''),
    RECAPTCHA_SECRET_KEY: pick('RECAPTCHA_SECRET_KEY', ''),
    RECAPTCHA_MIN_SCORE: pick('RECAPTCHA_MIN_SCORE', '0.5')
  };
}

// Env container jakludo menurut docker-compose.yml baru: env_file .env, lalu hanya NODE_ENV, PORT, dan PGHOST.
function newComposeEnv(dotenv) {
  return { ...dotenv, NODE_ENV: 'production', PORT: '5172', PGHOST: dotenv.PGHOST || 'postgres' };
}

const DOTENV_CASES = [
  {},
  { POSTGRES_USER: 'jakludo', POSTGRES_PASSWORD: 'ganti_password_kuat_ini', POSTGRES_DB: 'jakludo', POSTGRES_PORT: '5433' },
  { POSTGRES_PASSWORD: '', POSTGRES_USER: '' },
  { POSTGRES_PASSWORD: 'P@ss#w0rd!', DATABASE_URL: 'postgresql://x:y@db.example:5432/other', PGSSLMODE: 'require' },
  { PGPORT: '6543', POSTGRES_DB: 'custom' },
  {
    S3_ENDPOINT: 'http://minio:9000',
    S3_ACCESS_KEY: 'ak',
    S3_SECRET_KEY: 'sk',
    S3_BUCKET: '',
    S3_FORCE_PATH_STYLE: '',
    RECAPTCHA_SECRET_KEY: 'rs',
    RECAPTCHA_SITE_KEY: 'rk',
    RECAPTCHA_MIN_SCORE: '',
    PAYMENT_GATEWAY: '',
    TRUST_PROXY: '',
    MIDTRANS_IS_PRODUCTION: '',
    DUITKU_IS_PRODUCTION: ''
  }
];

test('container Docker: nilai efektif config dengan compose baru sama dengan compose lama', () => {
  for (const dotenv of DOTENV_CASES) {
    const before = legacyComposeEnv(dotenv);
    const after = createConfig(newComposeEnv(dotenv));
    const label = JSON.stringify(dotenv);

    // Koneksi DB tetap ke service postgres di jaringan internal, dengan kredensial default compose lama
    assert.deepEqual(after.db.poolConfig, legacyPoolConfig(before), `poolConfig berbeda untuk ${label}`);
    assert.equal(after.db.poolConfig.host, 'postgres');

    // Kunci lain dibandingkan lewat config yang sama di atas env compose lama
    const legacy = createConfig(before);
    for (const [read] of EXPECTED_DEFAULTS) {
      if (read.toString().includes('db.')) continue;
      assert.deepEqual(read(after), read(legacy), `${read.toString()} berbeda untuk ${label}`);
    }
  }
});

test('di luar Docker: poolConfig sama dengan implementasi lama', () => {
  const cases = [
    {},
    { DATABASE_URL: 'postgresql://jakludo:P@ss#w0rd!123:456@postgres:5432/jakludo' },
    { DATABASE_URL: 'not-a-url' },
    { PGHOST: 'localhost', PGUSER: 'me', PGPASSWORD: 'pw', PGDATABASE: 'db', PGPOOL_MAX: '3' },
    { POSTGRES_USER: 'jakludo', POSTGRES_PASSWORD: 'x', POSTGRES_PORT: '5433' },
    { POSTGRES_USER: 'jakludo' },
    { PGUSER: 'me', PGSSLMODE: 'verify-full' }
  ];
  for (const env of cases) {
    assert.deepEqual(createConfig(env).db.poolConfig, legacyPoolConfig(env), JSON.stringify(env));
  }
  // Satu-satunya perbedaan yang disengaja: PGHOST diisi tanpa password memakai default container postgres,
  // seperti yang dulu dilakukan compose (PGPASSWORD=${POSTGRES_PASSWORD:-jakludo_secret}).
  assert.equal(createConfig({ PGHOST: 'postgres' }).db.poolConfig.password, 'jakludo_secret');
});

// Daftar file non-tes yang masih boleh menyentuh process.env, beserta alasannya.
const PROCESS_ENV_ALLOWLIST = new Map([
  ['core/config/index.js', 'modul config itu sendiri'],
  ['core/config/env.js', 'pemuat .env menulis ke process.env'],
  ['core/db/backup.js', 'meneruskan env proses ke pg_dump (child process)'],
  ['run-tests.cjs', 'runner tes menyusun env proses anak'],
  ['run-pg-tests.cjs', 'runner tes Postgres menyusun env proses anak'],
  ['testing/helpers.js', 'helper tes']
]);

test('hanya modul config yang membaca process.env di kode server non-tes', () => {
  const serverDir = path.join(__dirname, '..', '..');
  const offenders = [];
  const walk = dir => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (entry.name === 'node_modules' || entry.name === 'data') continue;
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        walk(full);
        continue;
      }
      if (!/\.(c?js)$/.test(entry.name) || entry.name.endsWith('.test.js')) continue;
      const rel = path.relative(serverDir, full).split(path.sep).join('/');
      if (PROCESS_ENV_ALLOWLIST.has(rel)) continue;
      const lines = fs.readFileSync(full, 'utf8').split('\n');
      lines.forEach((line, i) => {
        if (/^\s*\/\//.test(line)) return;
        if (/process\.env\b/.test(line)) offenders.push(`${rel}:${i + 1}: ${line.trim()}`);
      });
    }
  };
  walk(serverDir);
  assert.deepEqual(offenders, [], 'baca env lewat server/core/config, bukan process.env');
});
