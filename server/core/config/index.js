// Satu-satunya pintu config server. Semua env dan default-nya didefinisikan di tabel DEFINITIONS di bawah;
// kode lain membaca lewat objek `config` (mis. config.db.poolConfig, config.payments.gateway), bukan process.env.
//
// Nilai dibaca ulang dari env setiap kali diakses (getter), jadi:
// - hot-reload .env lewat core/config/env.js (reloadDotEnvIfChanged / loadDotEnv(true)) langsung terlihat;
// - tes yang mengubah process.env di tengah jalan tetap valid.
// Modul yang menyimpan nilai sebagai konstanta saat require (mis. DATA_DIR) tetap membacanya sekali, seperti sebelumnya.
//
// Kunci ber-`public: true` adalah satu-satunya yang boleh dikirim ke klien (lihat getPublicConfig).
// Kunci ber-`secret: true` tidak boleh pernah ikut ke klien maupun ke log.
'use strict';

const path = require('path');

const DEFAULT_DATA_DIR = path.join(__dirname, '..', '..', 'data');

const isBlank = raw => raw === undefined || raw === null || raw === '';

// Parser per tipe. Semantik sengaja disamakan dengan kode lama: kosong atau tidak diset memakai default.
const PARSERS = {
  // Teks apa adanya
  string: (raw, def) => (isBlank(raw) ? def : String(raw)),
  // Teks dengan spasi di ujung dibuang
  trimmed: (raw, def) => (isBlank(raw) ? def : String(raw).trim()),
  // Nilai Kunci dari .env yang mungkin masih berkutip ("abc" atau 'abc')
  unquoted: (raw, def) => (isBlank(raw) ? def : String(raw).trim().replace(/^['"]|['"]$/g, '')),
  // Number(raw || default): string non-angka menjadi NaN seperti sebelumnya
  number: (raw, def) => (isBlank(raw) ? def : Number(raw)),
  // Benar hanya untuk 'true' atau '1'
  flag: raw => raw === 'true' || raw === '1',
  // Daftar dipisah koma, tiap item di-trim, item kosong dibuang
  list: (raw, def) =>
    String(isBlank(raw) ? def : raw)
      .split(',')
      .map(s => s.trim())
      .filter(Boolean)
};

// Angka milidetik >= 0; kosong, negatif atau tidak valid memakai default
const nonNegativeMs = (raw, def) => {
  if (raw === undefined || String(raw).trim() === '') return def;
  const value = Number(raw);
  return Number.isFinite(value) && value >= 0 ? value : def;
};

// Boolean opsional: true/false bila diisi dengan nilai yang dikenal, null bila kosong (pemakai yang memilih default)
const optionalBool = raw => {
  const flag = String(raw ?? '').trim().toLowerCase();
  if (flag === '0' || flag === 'false') return false;
  if (flag === '1' || flag === 'true') return true;
  return null;
};

// Tabel definisi env. Kolom:
//   key       nama env
//   type      string | trimmed | unquoted | number | flag | list | custom
//   default   default efektif (null = tidak ada)
//   secret    rahasia: jangan pernah dikirim ke klien atau dicetak
//   public    boleh dikirim ke klien lewat getPublicConfig
//   parse     parser khusus bila type 'custom'
//   doc       keterangan singkat
const DEFINITIONS = [
  // Runtime & HTTP
  { key: 'NODE_ENV', type: 'string', default: '', doc: "Mode proses: 'production', 'development', atau 'test'" },
  { key: 'PORT', type: 'string', default: 5172, doc: 'Port HTTP & Socket.IO' },
  { key: 'TRUST_PROXY', type: 'string', default: '0', doc: 'Isi 1 (atau jumlah hop/daftar subnet) bila di belakang reverse proxy' },
  { key: 'CORS_ORIGIN', type: 'string', default: '', doc: 'Origin CORS dipisah koma; kosong = CORS tidak dibuka' },
  { key: 'PUBLIC_URL', type: 'string', default: '', public: true, doc: 'URL publik situs tanpa garis miring di akhir' },
  { key: 'APP_URL', type: 'string', default: '', doc: 'Alias lama PUBLIC_URL untuk email dan URL kembali pembayaran' },
  { key: 'JAKLUDO_DATA_DIR', type: 'string', default: DEFAULT_DATA_DIR, doc: 'Folder data runtime (default server/data)' },
  { key: 'FFMPEG_PATH', type: 'string', default: '', doc: 'Path ffmpeg khusus; kosong = cari otomatis' },

  // Database PostgreSQL
  { key: 'DATABASE_URL', type: 'string', default: '', secret: true, doc: 'URL koneksi PostgreSQL; diabaikan bila PGHOST diisi' },
  { key: 'PGHOST', type: 'string', default: '', doc: 'Host PostgreSQL; di Docker Compose diisi "postgres"' },
  { key: 'PGPORT', type: 'string', default: '', doc: 'Port PostgreSQL (default 5432)' },
  { key: 'PGUSER', type: 'string', default: '', doc: 'User PostgreSQL; kosong = POSTGRES_USER' },
  { key: 'PGPASSWORD', type: 'string', default: null, secret: true, doc: 'Password PostgreSQL; tidak diset = POSTGRES_PASSWORD' },
  { key: 'PGDATABASE', type: 'string', default: '', doc: 'Nama database; kosong = POSTGRES_DB' },
  { key: 'PGSSLMODE', type: 'string', default: '', doc: "'require' atau 'verify-full' untuk TLS" },
  { key: 'PGPOOL_MAX', type: 'number', default: 10, doc: 'Ukuran maksimum pool koneksi' },
  { key: 'POSTGRES_USER', type: 'string', default: 'jakludo', doc: 'User container postgres' },
  { key: 'POSTGRES_PASSWORD', type: 'string', default: 'jakludo_secret', secret: true, doc: 'Password container postgres (ganti di production)' },
  { key: 'POSTGRES_DB', type: 'string', default: 'jakludo', doc: 'Nama database container postgres' },
  { key: 'POSTGRES_PORT', type: 'string', default: '', doc: 'Port postgres di host (compose memetakan ke 5433)' },

  // Admin & akses khusus
  { key: 'ADMIN_USERNAMES', type: 'list', default: 'admin', doc: 'Username admin aplikasi, dipisah koma' },
  { key: 'QUIZ_ADMIN_USERNAMES', type: 'list', default: 'admin', doc: 'Username admin bank soal quiz, dipisah koma' },
  { key: 'QUIZ_ADMIN_KEY', type: 'string', default: '', secret: true, doc: 'Kunci header X-Quiz-Admin-Key' },
  { key: 'BASIC_AUTH_REGISTER_USER', type: 'trimmed', default: '', doc: 'Basic Auth POST /api/admin/register-basic' },
  { key: 'BASIC_AUTH_REGISTER_PASS', type: 'string', default: '', secret: true, doc: 'Basic Auth POST /api/admin/register-basic' },
  { key: 'SESSION_SECRET', type: 'string', default: '', secret: true, doc: 'Cadangan kunci tanda tangan unsubscribe' },
  { key: 'CHAT_SERVER_KEY', type: 'trimmed', default: '', secret: true, doc: 'Kunci chat E2EE mode server (32 byte base64)' },

  // Rate limit auth
  { key: 'REGISTER_RATE_LIMIT', type: 'number', default: 30, doc: 'Registrasi per IP per jam' },
  { key: 'GOOGLE_AUTH_RATE_LIMIT', type: 'number', default: 30, doc: 'Login Google per IP per 10 menit' },
  { key: 'BASIC_REGISTER_RATE_LIMIT', type: 'number', default: 60, doc: 'register-basic per IP per 10 menit' },
  { key: 'AVAILABILITY_RATE_LIMIT', type: 'number', default: 120, doc: 'Cek username/email per IP per 10 menit' },
  { key: 'VERIFY_EMAIL_RATE_LIMIT', type: 'number', default: 30, doc: 'Verifikasi email per IP per 15 menit' },
  { key: 'RESEND_VERIFY_RATE_LIMIT', type: 'number', default: 10, doc: 'Kirim ulang verifikasi per IP per 15 menit' },
  { key: 'REQUIRE_EMAIL_VERIFICATION', type: 'custom', default: null, parse: optionalBool, doc: 'Wajib verifikasi email; kosong = aktif kecuali NODE_ENV=test' },

  // Room & game
  { key: 'ROOM_RESTORE_MAX_AGE_MS', type: 'custom', default: 30 * 60 * 1000, parse: nonNegativeMs, doc: 'Umur maksimum snapshot room yang dipulihkan' },
  { key: 'ROOM_FAILED_SNAPSHOT_MAX_AGE_MS', type: 'custom', default: 7 * 24 * 60 * 60 * 1000, parse: nonNegativeMs, doc: 'Umur snapshot gagal sebelum dihapus sweep' },
  { key: 'LUDO_MATCHMAKING_TIMEOUT_MS', type: 'custom', default: 12000, parse: (raw, def) => Number(raw) || def, doc: 'Batas tunggu matchmaking Ludo' },
  { key: 'SNAKES_HUMAN_SEARCH_TIMEOUT', type: 'number', default: 15, doc: 'Detik mencari lawan manusia Ular Tangga' },
  {
    key: 'SNAKES_BOT_FALLBACK_ENABLED',
    type: 'custom',
    default: true,
    parse: raw => raw !== 'false',
    doc: "Isi 'false' untuk mematikan bot pengganti"
  },
  { key: 'SNAKES_MAX_PLAYERS', type: 'number', default: 4, doc: 'Pemain maksimum Ular Tangga' },
  { key: 'SNAKES_QUEUE_EXPIRY', type: 'number', default: 60, doc: 'Detik antrean matchmaking kedaluwarsa' },
  { key: 'SNAKES_TURN_TIMEOUT', type: 'number', default: 30, doc: 'Detik per giliran' },
  { key: 'SNAKES_BOT_DELAY_MIN_MS', type: 'number', default: 2000, doc: 'Jeda aksi bot minimum' },
  { key: 'SNAKES_BOT_DELAY_MAX_MS', type: 'number', default: 2800, doc: 'Jeda aksi bot maksimum' },
  { key: 'SNAKES_DISCONNECT_GRACE_MS', type: 'number', default: 60000, doc: 'Tenggang pemain terputus' },
  { key: 'SNAKES_LOBBY_EXPIRE_MS', type: 'number', default: 5 * 60 * 1000, doc: 'Lobby kosong kedaluwarsa' },
  { key: 'CHESS_DISCONNECT_GRACE_MS', type: 'number', default: 60000, doc: 'Tenggang pemain catur terputus' },
  { key: 'CHESS_LOBBY_EXPIRE_MS', type: 'number', default: 5 * 60 * 1000, doc: 'Lobby catur kedaluwarsa' },
  { key: 'CHESS_ELO_K_FACTOR', type: 'number', default: 32, doc: 'K-factor Elo catur' },
  {
    key: 'MONTHLY_ITEM_PURCHASE_LIMIT',
    type: 'custom',
    default: 10,
    parse: (raw, def) => Math.max(1, Number(raw) || def),
    doc: 'Batas pembelian tiap item toko per pemain per bulan'
  },

  // Object storage S3 / MinIO (alias MINIO_* didukung untuk kompatibilitas)
  { key: 'S3_ENDPOINT', type: 'string', default: '', doc: 'Endpoint S3/MinIO internal' },
  { key: 'S3_PUBLIC_ENDPOINT', type: 'string', default: '', doc: 'Endpoint yang diakses browser; kosong = S3_ENDPOINT' },
  { key: 'S3_ACCESS_KEY', type: 'string', default: '', secret: true, doc: 'Access key S3' },
  { key: 'S3_SECRET_KEY', type: 'string', default: '', secret: true, doc: 'Secret key S3' },
  { key: 'S3_BUCKET', type: 'string', default: '', doc: 'Nama bucket (default jakludo)' },
  { key: 'S3_REGION', type: 'string', default: 'us-east-1', doc: 'Region S3' },
  {
    key: 'S3_FORCE_PATH_STYLE',
    type: 'custom',
    default: true,
    parse: raw => String(raw ?? 'true').toLowerCase() !== 'false',
    doc: "Isi 'false' untuk virtual-hosted style"
  },
  { key: 'S3_PRESIGN_TTL_SEC', type: 'number', default: 600, doc: 'Umur presigned URL (detik)' },
  { key: 'MINIO_ENDPOINT', type: 'string', default: '', doc: 'Alias lama S3_ENDPOINT' },
  { key: 'MINIO_PUBLIC_ENDPOINT', type: 'string', default: '', doc: 'Alias lama S3_PUBLIC_ENDPOINT' },
  { key: 'MINIO_ACCESS_KEY', type: 'string', default: '', secret: true, doc: 'Alias lama S3_ACCESS_KEY' },
  { key: 'MINIO_ROOT_USER', type: 'string', default: '', secret: true, doc: 'Alias lama S3_ACCESS_KEY' },
  { key: 'MINIO_SECRET_KEY', type: 'string', default: '', secret: true, doc: 'Alias lama S3_SECRET_KEY' },
  { key: 'MINIO_ROOT_PASSWORD', type: 'string', default: '', secret: true, doc: 'Alias lama S3_SECRET_KEY' },
  { key: 'MINIO_BUCKET', type: 'string', default: '', doc: 'Alias lama S3_BUCKET' },

  // Google Sign-In & reCAPTCHA
  { key: 'GOOGLE_CLIENT_ID', type: 'string', default: '', public: true, doc: 'OAuth Client ID (publik)' },
  { key: 'GOOGLE_CLIENT_SECRET', type: 'string', default: '', secret: true, doc: 'OAuth Client Secret' },
  { key: 'RECAPTCHA_SITE_KEY', type: 'trimmed', default: '', public: true, doc: 'reCAPTCHA v3 site key (publik)' },
  { key: 'RECAPTCHA_SECRET_KEY', type: 'trimmed', default: '', secret: true, doc: 'reCAPTCHA v3 secret key' },
  {
    key: 'RECAPTCHA_MIN_SCORE',
    type: 'custom',
    default: 0.5,
    parse: (raw, def) => {
      const value = Number(isBlank(raw) ? def : raw);
      return Number.isNaN(value) ? def : value;
    },
    doc: 'Skor minimum reCAPTCHA (0.0-1.0)'
  },

  // Payment gateway
  { key: 'PAYMENT_GATEWAY', type: 'string', default: 'midtrans', public: true, doc: "'midtrans', 'doku', atau 'duitku'" },
  { key: 'MIDTRANS_SERVER_KEY', type: 'unquoted', default: '', secret: true, doc: 'Midtrans Server Key' },
  { key: 'MIDTRANS_CLIENT_KEY', type: 'unquoted', default: '', public: true, doc: 'Midtrans Client Key (publik, untuk Snap)' },
  { key: 'MIDTRANS_MERCHANT_ID', type: 'unquoted', default: '', doc: 'Midtrans Merchant ID' },
  { key: 'MIDTRANS_IS_PRODUCTION', type: 'flag', default: false, public: true, doc: "'true' atau '1' untuk production" },
  { key: 'DUITKU_MERCHANT_CODE', type: 'string', default: '', doc: 'Duitku Merchant Code' },
  { key: 'DUITKU_API_KEY', type: 'string', default: '', secret: true, doc: 'Duitku API Key' },
  { key: 'DUITKU_IS_PRODUCTION', type: 'flag', default: false, public: true, doc: "'true' atau '1' untuk production" },
  { key: 'DUITKU_CALLBACK_URL', type: 'string', default: '', doc: 'URL callback Duitku' },
  { key: 'DUITKU_RETURN_URL', type: 'string', default: '', doc: 'URL kembali Duitku' },
  { key: 'DOKU_CLIENT_ID', type: 'string', default: '', doc: 'DOKU Client ID' },
  { key: 'DOKU_MERCHANT_CODE', type: 'string', default: '', doc: 'DOKU Merchant Code' },
  { key: 'DOKU_SECRET_KEY', type: 'string', default: '', secret: true, doc: 'DOKU Secret Key' },
  { key: 'DOKU_API_KEY', type: 'string', default: '', secret: true, doc: 'Alias lama DOKU_SECRET_KEY' },
  { key: 'DOKU_IS_PRODUCTION', type: 'flag', default: false, public: true, doc: "'true' atau '1' untuk production" },
  { key: 'DOKU_CALLBACK_URL', type: 'string', default: '', doc: 'URL callback DOKU' },
  { key: 'DOKU_RETURN_URL', type: 'string', default: '', doc: 'URL kembali DOKU' },

  // Email
  { key: 'EMAIL_DRIVER', type: 'custom', default: '', parse: raw => String(raw || '').trim().toLowerCase(), doc: "'smtp' | 'log' | 'memory' | 'disabled'; kosong = otomatis" },
  { key: 'EMAIL_FROM', type: 'trimmed', default: '', doc: 'Alamat pengirim, mis. "PlayGo" <noreply@domain>' },
  { key: 'EMAIL_FROM_NAME', type: 'string', default: 'PlayGo', doc: 'Nama pengirim bila EMAIL_FROM hanya alamat' },
  { key: 'EMAIL_REPLY_TO', type: 'trimmed', default: '', doc: 'Alamat Reply-To' },
  { key: 'EMAIL_UNSUBSCRIBE_SECRET', type: 'string', default: '', secret: true, doc: 'Kunci tanda tangan tautan unsubscribe' },
  { key: 'SMTP_HOST', type: 'string', default: '', doc: 'Host SMTP' },
  { key: 'SMTP_PORT', type: 'custom', default: 587, parse: (raw, def) => Number(raw) || def, doc: 'Port SMTP' },
  {
    key: 'SMTP_SECURE',
    type: 'custom',
    default: null,
    parse: raw => (raw ? ['1', 'true', 'yes'].includes(String(raw).toLowerCase()) : null),
    doc: 'TLS langsung; kosong = otomatis (port 465)'
  },
  { key: 'SMTP_USER', type: 'string', default: '', doc: 'User SMTP' },
  { key: 'SMTP_PASS', type: 'string', default: '', secret: true, doc: 'Password SMTP' },
  { key: 'EMAIL_QUEUE_POLL_MS', type: 'custom', default: null, parse: raw => Number(raw), doc: 'Interval polling antrean (>= 20; default 3000, test 150)' },
  { key: 'EMAIL_QUEUE_CONCURRENCY', type: 'custom', default: 2, parse: raw => Number(raw), doc: 'Pengiriman paralel (1-10)' },
  { key: 'EMAIL_QUEUE_MAX_ATTEMPTS', type: 'custom', default: 5, parse: raw => Number(raw), doc: 'Percobaan maksimum (1-20)' },
  { key: 'EMAIL_QUEUE_BASE_BACKOFF_MS', type: 'custom', default: null, parse: raw => Number(raw), doc: 'Backoff dasar (>= 10; default 15000, test 30)' },

  // Saklar khusus tes otomatis
  { key: 'ENABLE_RATE_LIMIT_IN_TEST', type: 'custom', default: false, parse: raw => raw === '1', doc: "Tes: '1' menyalakan rate limit" },
  { key: 'ALLOW_REAL_EMAIL_IN_TEST', type: 'custom', default: false, parse: raw => raw === '1', doc: "Tes: '1' memakai driver email sungguhan" },
  { key: 'MIDTRANS_LIVE_TEST', type: 'custom', default: false, parse: raw => raw === '1', doc: "Tes: '1' memanggil Midtrans sungguhan" },
  { key: 'DUITKU_LIVE_TEST', type: 'custom', default: false, parse: raw => raw === '1', doc: "Tes: '1' memanggil Duitku sungguhan" },
  { key: 'DOKU_LIVE_TEST', type: 'custom', default: false, parse: raw => raw === '1', doc: "Tes: '1' memanggil DOKU sungguhan" },
  { key: 'MIDTRANS_SIMULATION', type: 'custom', default: false, parse: raw => raw === 'true', doc: "'true' memakai Snap tiruan tanpa memanggil Midtrans" }
];

const DEFINITION_BY_KEY = new Map(DEFINITIONS.map(def => [def.key, def]));

// Default efektif sebuah kunci dari tabel definisi
function defaultOf(key) {
  const def = DEFINITION_BY_KEY.get(key);
  if (!def) throw new Error(`[CONFIG] Kunci env tidak terdaftar: ${key}`);
  return def.default;
}

function readKey(env, key) {
  const def = DEFINITION_BY_KEY.get(key);
  if (!def) throw new Error(`[CONFIG] Kunci env tidak terdaftar: ${key}`);
  const raw = env[key];
  const parse = def.type === 'custom' ? def.parse : PARSERS[def.type];
  return parse(raw, def.default);
}

// Bangun konfigurasi pool PostgreSQL. Urutan prioritas sama dengan sebelumnya:
// PGHOST (parameter terpisah, dipakai Docker Compose) > DATABASE_URL > PGUSER/POSTGRES_USER ke 127.0.0.1.
function parseDatabaseUrl(rawUrl) {
  const clean = String(rawUrl || '').trim();
  // Aman walaupun password mengandung @, #, !, :, /, % yang membuat `new URL()` gagal
  const match = clean.match(/^postgres(?:ql)?:\/\/([^:]+):(.+)@([^@/:]+)(?::(\d+))?\/([^?#]+)(?:\?(.*))?$/i);
  if (!match) return null;
  const [, rawUser, rawPassword, host, portStr, rawDb] = match;
  const safeDecode = str => {
    try {
      return decodeURIComponent(str);
    } catch {
      return str;
    }
  };
  return {
    host,
    port: Number(portStr || 5432),
    user: safeDecode(rawUser),
    password: safeDecode(rawPassword),
    database: safeDecode(rawDb)
  };
}

function buildPoolConfig(env) {
  const get = key => readKey(env, key);
  const connectionString = String(get('DATABASE_URL')).trim();
  const host = get('PGHOST');
  // Nilai mentah (tanpa default) untuk menentukan apakah PostgreSQL dikonfigurasi sama sekali
  const rawUser = env.PGUSER || env.POSTGRES_USER || '';
  const database = get('PGDATABASE') || env.POSTGRES_DB || '';
  const hasPgVars = Boolean(connectionString || host || rawUser);
  if (!hasPgVars) return null;

  const sslMode = String(get('PGSSLMODE')).toLowerCase();
  const ssl = sslMode === 'require' || sslMode === 'verify-full'
    ? { rejectUnauthorized: sslMode === 'verify-full' }
    : undefined;

  let connParams;
  if (host) {
    // Jalur Docker Compose: default kredensial mengikuti container postgres (POSTGRES_USER/PASSWORD/DB),
    // sama seperti dulu ketika compose mengisi PGUSER/PGPASSWORD/PGDATABASE dari POSTGRES_* beserta default-nya.
    connParams = {
      host,
      port: Number(get('PGPORT') || 5432),
      user: rawUser || get('POSTGRES_USER'),
      // PGPASSWORD kosong dianggap tidak diset, seperti ${POSTGRES_PASSWORD:-jakludo_secret} di compose lama
      password: env.PGPASSWORD || get('POSTGRES_PASSWORD'),
      database: database || get('POSTGRES_DB')
    };
  } else if (connectionString) {
    connParams = parseDatabaseUrl(connectionString) || { connectionString };
  } else {
    connParams = {
      host: '127.0.0.1',
      port: Number(get('PGPORT') || get('POSTGRES_PORT') || 5432),
      user: rawUser || 'jakludo',
      password: env.PGPASSWORD ?? env.POSTGRES_PASSWORD ?? '',
      database: database || 'jakludo'
    };
  }

  return {
    ...connParams,
    max: get('PGPOOL_MAX'),
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 10_000,
    ...(ssl ? { ssl } : {})
  };
}

function normalizeEndpoint(raw) {
  const clean = String(raw || '').trim();
  if (!clean) return '';
  if (/^https?:\/\//i.test(clean)) return clean.replace(/\/+$/, '');
  return `http://${clean.replace(/\/+$/, '')}`;
}

function buildS3Settings(env) {
  const get = key => readKey(env, key);
  const endpoint = normalizeEndpoint(get('S3_ENDPOINT') || get('MINIO_ENDPOINT'));
  const publicEndpoint = normalizeEndpoint(get('S3_PUBLIC_ENDPOINT') || get('MINIO_PUBLIC_ENDPOINT')) || endpoint;
  const accessKeyId = String(get('S3_ACCESS_KEY') || get('MINIO_ACCESS_KEY') || get('MINIO_ROOT_USER')).trim();
  const secretAccessKey = String(get('S3_SECRET_KEY') || get('MINIO_SECRET_KEY') || get('MINIO_ROOT_PASSWORD')).trim();
  const bucket = String(get('S3_BUCKET') || get('MINIO_BUCKET') || 'jakludo').trim();
  const region = String(get('S3_REGION')).trim();
  const forcePathStyle = get('S3_FORCE_PATH_STYLE');
  if (!endpoint || !accessKeyId || !secretAccessKey || !bucket) return null;
  return { endpoint, publicEndpoint, accessKeyId, secretAccessKey, bucket, region, forcePathStyle };
}

function normalizeGateway(raw) {
  const name = String(raw || 'midtrans').trim().toLowerCase();
  if (name === 'duitku') return 'duitku';
  if (name === 'doku') return 'doku';
  return 'midtrans';
}

// Membuat objek config terstruktur di atas sebuah objek env (default process.env).
// Setiap properti adalah getter, jadi perubahan env langsung terlihat.
function createConfig(env = process.env) {
  const get = key => readKey(env, key);
  const isTest = () => get('NODE_ENV') === 'test';

  return {
    get: key => get(key),
    runtime: {
      get nodeEnv() { return get('NODE_ENV'); },
      get isTest() { return isTest(); },
      get isProduction() { return get('NODE_ENV') === 'production'; }
    },
    server: {
      get port() { return get('PORT'); },
      // Nilai untuk app.set('trust proxy'); null = tidak dipasang
      get trustProxy() {
        const raw = get('TRUST_PROXY');
        if (!raw || raw === '0') return null;
        return Number(raw) || raw;
      },
      // Daftar origin CORS; null = CORS tidak dibuka
      get corsOrigin() {
        const raw = get('CORS_ORIGIN');
        return raw ? raw.split(',').map(s => s.trim()) : null;
      },
      get ffmpegPath() { return get('FFMPEG_PATH'); }
    },
    app: {
      get publicUrl() { return get('PUBLIC_URL'); },
      get appUrl() { return get('APP_URL'); },
      // PUBLIC_URL atau APP_URL, di-trim dan tanpa garis miring di akhir; '' bila keduanya kosong
      get baseUrl() { return String(get('PUBLIC_URL') || get('APP_URL')).trim().replace(/\/+$/, ''); }
    },
    paths: {
      get dataDir() { return get('JAKLUDO_DATA_DIR'); }
    },
    db: {
      get url() { return get('DATABASE_URL'); },
      get sslMode() { return get('PGSSLMODE'); },
      get poolMax() { return get('PGPOOL_MAX'); },
      // Konfigurasi pg.Pool, atau null bila PostgreSQL tidak dikonfigurasi (mode state lokal)
      get poolConfig() { return buildPoolConfig(env); }
    },
    admin: {
      get usernames() { return get('ADMIN_USERNAMES'); },
      get quizUsernames() { return get('QUIZ_ADMIN_USERNAMES'); },
      get quizKey() { return get('QUIZ_ADMIN_KEY'); },
      get basicRegisterUser() { return get('BASIC_AUTH_REGISTER_USER'); },
      get basicRegisterPass() { return get('BASIC_AUTH_REGISTER_PASS'); }
    },
    auth: {
      get requireEmailVerification() {
        const flag = get('REQUIRE_EMAIL_VERIFICATION');
        return flag === null ? !isTest() : flag;
      },
      rateLimits: {
        get register() { return get('REGISTER_RATE_LIMIT'); },
        get googleAuth() { return get('GOOGLE_AUTH_RATE_LIMIT'); },
        get basicRegister() { return get('BASIC_REGISTER_RATE_LIMIT'); },
        get availability() { return get('AVAILABILITY_RATE_LIMIT'); },
        get verifyEmail() { return get('VERIFY_EMAIL_RATE_LIMIT'); },
        get resendVerify() { return get('RESEND_VERIFY_RATE_LIMIT'); }
      }
    },
    chat: {
      get serverKey() { return get('CHAT_SERVER_KEY'); }
    },
    rooms: {
      get restoreMaxAgeMs() { return get('ROOM_RESTORE_MAX_AGE_MS'); },
      get failedSnapshotMaxAgeMs() { return get('ROOM_FAILED_SNAPSHOT_MAX_AGE_MS'); }
    },
    ludo: {
      get matchmakingTimeoutMs() { return get('LUDO_MATCHMAKING_TIMEOUT_MS'); }
    },
    snakes: {
      get humanSearchTimeoutSeconds() { return get('SNAKES_HUMAN_SEARCH_TIMEOUT'); },
      get botFallbackEnabled() { return get('SNAKES_BOT_FALLBACK_ENABLED'); },
      get maxPlayers() { return get('SNAKES_MAX_PLAYERS'); },
      get queueExpirySeconds() { return get('SNAKES_QUEUE_EXPIRY'); },
      get turnTimeoutSeconds() { return get('SNAKES_TURN_TIMEOUT'); },
      get botDelayMinMs() { return get('SNAKES_BOT_DELAY_MIN_MS'); },
      get botDelayMaxMs() { return get('SNAKES_BOT_DELAY_MAX_MS'); },
      get disconnectGraceMs() { return get('SNAKES_DISCONNECT_GRACE_MS'); },
      get lobbyExpireMs() { return get('SNAKES_LOBBY_EXPIRE_MS'); }
    },
    chess: {
      get disconnectGraceMs() { return get('CHESS_DISCONNECT_GRACE_MS'); },
      get lobbyExpireMs() { return get('CHESS_LOBBY_EXPIRE_MS'); },
      get eloKFactor() { return get('CHESS_ELO_K_FACTOR'); }
    },
    shop: {
      get monthlyItemPurchaseLimit() { return get('MONTHLY_ITEM_PURCHASE_LIMIT'); }
    },
    s3: {
      get presignTtlSec() { return get('S3_PRESIGN_TTL_SEC'); },
      // Setelan klien S3, atau null bila endpoint/kredensial belum lengkap
      get settings() { return buildS3Settings(env); }
    },
    google: {
      get clientId() { return get('GOOGLE_CLIENT_ID'); },
      get clientSecret() { return get('GOOGLE_CLIENT_SECRET'); }
    },
    recaptcha: {
      get siteKey() { return get('RECAPTCHA_SITE_KEY'); },
      get secretKey() { return get('RECAPTCHA_SECRET_KEY'); },
      get minScore() { return get('RECAPTCHA_MIN_SCORE'); },
      get isConfigured() { return Boolean(get('RECAPTCHA_SECRET_KEY')); }
    },
    payments: {
      // Nama gateway aktif yang sudah dinormalisasi: 'midtrans' | 'doku' | 'duitku'
      get gateway() { return normalizeGateway(get('PAYMENT_GATEWAY')); },
      midtrans: {
        get serverKey() { return get('MIDTRANS_SERVER_KEY'); },
        get clientKey() { return get('MIDTRANS_CLIENT_KEY'); },
        get merchantId() { return get('MIDTRANS_MERCHANT_ID'); },
        get isProduction() { return get('MIDTRANS_IS_PRODUCTION'); },
        get simulation() { return get('MIDTRANS_SIMULATION'); },
        get liveTest() { return get('MIDTRANS_LIVE_TEST'); }
      },
      duitku: {
        get merchantCode() { return get('DUITKU_MERCHANT_CODE'); },
        get apiKey() { return get('DUITKU_API_KEY'); },
        get isProduction() { return get('DUITKU_IS_PRODUCTION'); },
        get callbackUrl() { return get('DUITKU_CALLBACK_URL'); },
        get returnUrl() { return get('DUITKU_RETURN_URL'); },
        get liveTest() { return get('DUITKU_LIVE_TEST'); }
      },
      doku: {
        get clientId() { return String(get('DOKU_CLIENT_ID') || get('DOKU_MERCHANT_CODE')).trim(); },
        get secretKey() { return String(get('DOKU_SECRET_KEY') || get('DOKU_API_KEY')).trim(); },
        get merchantCode() { return String(get('DOKU_MERCHANT_CODE') || this.clientId).trim(); },
        get isProduction() { return get('DOKU_IS_PRODUCTION'); },
        get callbackUrl() { return String(get('DOKU_CALLBACK_URL')).trim(); },
        get returnUrl() { return String(get('DOKU_RETURN_URL')).trim(); },
        get liveTest() { return get('DOKU_LIVE_TEST'); }
      }
    },
    email: {
      get driver() { return get('EMAIL_DRIVER'); },
      get from() { return get('EMAIL_FROM'); },
      get fromName() { return get('EMAIL_FROM_NAME'); },
      get replyTo() { return get('EMAIL_REPLY_TO'); },
      get allowRealInTest() { return get('ALLOW_REAL_EMAIL_IN_TEST'); },
      // Kunci tanda tangan unsubscribe: EMAIL_UNSUBSCRIBE_SECRET > SESSION_SECRET > SMTP_PASS
      get unsubscribeSecret() {
        return String(get('EMAIL_UNSUBSCRIBE_SECRET') || get('SESSION_SECRET') || get('SMTP_PASS')).trim();
      },
      smtp: {
        get host() { return get('SMTP_HOST'); },
        get port() { return get('SMTP_PORT'); },
        // true/false bila SMTP_SECURE diisi; null = ikut port (465)
        get secure() { return get('SMTP_SECURE'); },
        get user() { return get('SMTP_USER'); },
        get pass() { return get('SMTP_PASS'); }
      },
      queue: {
        get pollMs() {
          const n = get('EMAIL_QUEUE_POLL_MS');
          if (Number.isFinite(n) && n >= 20) return n;
          return isTest() ? 150 : 3000;
        },
        get concurrency() {
          const n = get('EMAIL_QUEUE_CONCURRENCY');
          return Number.isFinite(n) && n >= 1 ? Math.min(10, Math.floor(n)) : 2;
        },
        get maxAttempts() {
          const n = get('EMAIL_QUEUE_MAX_ATTEMPTS');
          return Number.isFinite(n) && n >= 1 ? Math.min(20, Math.floor(n)) : 5;
        },
        get baseBackoffMs() {
          const n = get('EMAIL_QUEUE_BASE_BACKOFF_MS');
          if (Number.isFinite(n) && n >= 10) return n;
          return isTest() ? 30 : 15000;
        }
      }
    },
    testing: {
      // Rate limit dimatikan saat NODE_ENV=test kecuali ENABLE_RATE_LIMIT_IN_TEST=1
      get skipRateLimit() { return isTest() && !get('ENABLE_RATE_LIMIT_IN_TEST'); }
    }
  };
}

const PUBLIC_KEYS = DEFINITIONS.filter(def => def.public).map(def => def.key);
const SECRET_KEYS = DEFINITIONS.filter(def => def.secret).map(def => def.key);

// Config yang boleh dikirim ke klien. Hanya dibangun dari allowlist kunci `public: true`;
// satu-satunya nilai turunan dari rahasia adalah boolean recaptcha.enabled (sudah publik lewat endpoint lama).
function getPublicConfig(cfg = config) {
  const siteKey = cfg.recaptcha.siteKey;
  const clientId = cfg.google.clientId;
  return {
    publicUrl: String(cfg.app.publicUrl).replace(/\/+$/, ''),
    recaptcha: { enabled: cfg.recaptcha.isConfigured && Boolean(siteKey), siteKey },
    google: { enabled: Boolean(clientId), clientId },
    payments: {
      gateway: cfg.payments.gateway,
      midtrans: { clientKey: cfg.payments.midtrans.clientKey, isProduction: cfg.payments.midtrans.isProduction },
      duitku: { isProduction: cfg.payments.duitku.isProduction },
      doku: { isProduction: cfg.payments.doku.isProduction }
    }
  };
}

const config = createConfig(process.env);

module.exports = config;
module.exports.config = config;
module.exports.createConfig = createConfig;
module.exports.getPublicConfig = getPublicConfig;
module.exports.parseDatabaseUrl = parseDatabaseUrl;
module.exports.DEFINITIONS = DEFINITIONS;
module.exports.defaultOf = defaultOf;
module.exports.PUBLIC_KEYS = PUBLIC_KEYS;
module.exports.SECRET_KEYS = SECRET_KEYS;
module.exports.DEFAULT_DATA_DIR = DEFAULT_DATA_DIR;
