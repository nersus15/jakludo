// Satu-satunya pintu config untuk klien (aplikasi pemain dan admin).
// Nilainya dikirim server saat runtime, bukan saat build Vite, jadi satu build bisa dipakai di semua lingkungan:
// 1. window.__PLAYGO_CONFIG__ yang disisipkan server ke index.html (tanpa request tambahan);
// 2. fallback GET /api/config, mis. saat `npm run dev` (Vite menyajikan index.html sendiri) atau di admin.html.
// Server hanya mengirim allowlist kunci publik (lihat server/core/config); jangan menaruh rahasia di sini.

const GLOBAL_NAME = '__PLAYGO_CONFIG__';

const DEFAULT_CONFIG = Object.freeze({
  publicUrl: '',
  recaptcha: Object.freeze({ enabled: false, siteKey: '' }),
  google: Object.freeze({ enabled: false, clientId: '' }),
  payments: Object.freeze({
    gateway: 'midtrans',
    midtrans: Object.freeze({ clientKey: '', isProduction: false }),
    duitku: Object.freeze({ isProduction: false }),
    doku: Object.freeze({ isProduction: false })
  })
});

// Gabungkan dengan default supaya pemakai selalu menerima bentuk yang lengkap
function normalize(raw) {
  const cfg = raw && typeof raw === 'object' ? raw : {};
  const payments = cfg.payments || {};
  return {
    publicUrl: String(cfg.publicUrl || ''),
    recaptcha: {
      enabled: Boolean(cfg.recaptcha?.enabled),
      siteKey: String(cfg.recaptcha?.siteKey || '')
    },
    google: {
      enabled: Boolean(cfg.google?.enabled),
      clientId: String(cfg.google?.clientId || '')
    },
    payments: {
      gateway: String(payments.gateway || DEFAULT_CONFIG.payments.gateway),
      midtrans: {
        clientKey: String(payments.midtrans?.clientKey || ''),
        isProduction: Boolean(payments.midtrans?.isProduction)
      },
      duitku: { isProduction: Boolean(payments.duitku?.isProduction) },
      doku: { isProduction: Boolean(payments.doku?.isProduction) }
    }
  };
}

function readInjected() {
  if (typeof window === 'undefined') return null;
  const injected = window[GLOBAL_NAME];
  return injected && typeof injected === 'object' ? normalize(injected) : null;
}

let current = readInjected();
let pending = null;

// Config yang sudah diketahui saat ini (sinkron). Default bila belum ada sisipan maupun hasil fetch.
export function getConfig() {
  return current || normalize(DEFAULT_CONFIG);
}

// Ambil config dari server. Tanpa `refresh`, nilai sisipan atau hasil fetch sebelumnya dipakai ulang.
// `refresh: true` selalu bertanya ke server, mis. saat modal login dibuka, supaya perubahan .env di server
// (hot-reload) langsung terlihat seperti endpoint config lama.
export function loadConfig({ refresh = false } = {}) {
  if (current && !refresh) return Promise.resolve(current);
  if (pending) return pending;
  pending = fetch('/api/config', { headers: { Accept: 'application/json' } })
    .then(res => (res.ok ? res.json() : null))
    .then(data => {
      if (data?.success && data.config) current = normalize(data.config);
      return getConfig();
    })
    .catch(() => getConfig())
    .finally(() => {
      pending = null;
    });
  return pending;
}
