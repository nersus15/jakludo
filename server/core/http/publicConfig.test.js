// Tes config publik untuk klien: allowlist tanpa rahasia, escape untuk <script>, GET /api/config,
// dan sisipan window.__PLAYGO_CONFIG__ di index.html.
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const express = require('express');

const { createConfig, getPublicConfig, DEFINITIONS, PUBLIC_KEYS, SECRET_KEYS } = require('../config');
const { serializeForScript, injectPublicConfig, registerPublicConfigRoute } = require('./publicConfig');
const { registerSsrRoutes } = require('./seo');

test('config publik hanya berisi allowlist dan tidak pernah memuat rahasia', () => {
  for (const def of DEFINITIONS) {
    assert.ok(!(def.secret && def.public), `${def.key} tidak boleh rahasia sekaligus publik`);
  }
  assert.deepEqual(
    [...PUBLIC_KEYS].sort(),
    [
      'DOKU_IS_PRODUCTION',
      'DUITKU_IS_PRODUCTION',
      'GOOGLE_CLIENT_ID',
      'MIDTRANS_CLIENT_KEY',
      'MIDTRANS_IS_PRODUCTION',
      'PAYMENT_GATEWAY',
      'PUBLIC_URL',
      'RECAPTCHA_SITE_KEY'
    ]
  );
  for (const key of [
    'DATABASE_URL', 'PGPASSWORD', 'POSTGRES_PASSWORD', 'SESSION_SECRET', 'CHAT_SERVER_KEY', 'SMTP_PASS',
    'MIDTRANS_SERVER_KEY', 'DUITKU_API_KEY', 'DOKU_SECRET_KEY', 'RECAPTCHA_SECRET_KEY', 'GOOGLE_CLIENT_SECRET',
    'S3_SECRET_KEY', 'S3_ACCESS_KEY', 'QUIZ_ADMIN_KEY', 'BASIC_AUTH_REGISTER_PASS', 'EMAIL_UNSUBSCRIBE_SECRET'
  ]) {
    assert.ok(SECRET_KEYS.includes(key), `${key} harus ditandai rahasia`);
  }

  // Isi semua kunci dengan nilai unik; tidak satu pun nilai rahasia boleh muncul di config publik
  const env = Object.fromEntries(DEFINITIONS.map(def => [def.key, `sentinel-${def.key.toLowerCase()}`]));
  env.PAYMENT_GATEWAY = 'doku';
  const publicConfig = getPublicConfig(createConfig(env));
  const serialized = JSON.stringify(publicConfig);
  for (const key of SECRET_KEYS) {
    assert.ok(!serialized.includes(env[key]), `nilai ${key} bocor ke config publik`);
  }
  for (const def of DEFINITIONS.filter(d => !d.public)) {
    assert.ok(!serialized.includes(env[def.key]), `kunci non-publik ${def.key} ikut ke config publik`);
  }
  assert.deepEqual(publicConfig, {
    publicUrl: 'sentinel-public_url',
    recaptcha: { enabled: true, siteKey: 'sentinel-recaptcha_site_key' },
    google: { enabled: true, clientId: 'sentinel-google_client_id' },
    payments: {
      gateway: 'doku',
      midtrans: { clientKey: 'sentinel-midtrans_client_key', isProduction: false },
      duitku: { isProduction: false },
      doku: { isProduction: false }
    }
  });
});

test('serializeForScript aman untuk konteks <script>', () => {
  const out = serializeForScript({ a: '</script><script>alert(1)</script>', b: 'x & y', c: '\u2028\u2029' });
  assert.ok(!out.includes('<'));
  assert.ok(!out.includes('>'));
  assert.ok(!out.includes('&'));
  assert.ok(!out.includes('\u2028') && !out.includes('\u2029'));
  assert.deepEqual(JSON.parse(out), { a: '</script><script>alert(1)</script>', b: 'x & y', c: '\u2028\u2029' });
  assert.equal(injectPublicConfig('<p>tanpa head</p>', {}), '<p>tanpa head</p>');
});

function listen(app) {
  return new Promise(resolve => {
    const server = http.createServer(app).listen(0, '127.0.0.1', () => resolve(server));
  });
}

test('GET /api/config dan index.html membawa config publik yang sama, tanpa rahasia', async t => {
  const keys = ['RECAPTCHA_SITE_KEY', 'RECAPTCHA_SECRET_KEY', 'GOOGLE_CLIENT_ID', 'MIDTRANS_SERVER_KEY', 'PUBLIC_URL'];
  const prev = Object.fromEntries(keys.map(k => [k, process.env[k]]));
  const dist = fs.mkdtempSync(path.join(os.tmpdir(), 'jakludo-config-dist-'));
  t.after(() => {
    for (const k of keys) {
      if (prev[k] === undefined) delete process.env[k];
      else process.env[k] = prev[k];
    }
    fs.rmSync(dist, { recursive: true, force: true });
  });
  process.env.RECAPTCHA_SITE_KEY = 'site-</script>';
  process.env.RECAPTCHA_SECRET_KEY = 'very-secret-recaptcha';
  process.env.GOOGLE_CLIENT_ID = 'gid.apps';
  process.env.MIDTRANS_SERVER_KEY = 'very-secret-midtrans';
  process.env.PUBLIC_URL = 'https://play.test/';
  fs.writeFileSync(path.join(dist, 'index.html'), '<!doctype html><html lang="en"><head><title>x</title></head><body></body></html>');

  const app = express();
  const api = express.Router();
  registerPublicConfigRoute(api);
  app.use('/api', api);
  registerSsrRoutes(app, { dist });
  const server = await listen(app);
  t.after(() => server.close());
  const base = `http://127.0.0.1:${server.address().port}`;

  const res = await fetch(`${base}/api/config`);
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.success, true);
  assert.deepEqual(body.config, getPublicConfig());
  assert.equal(body.config.recaptcha.siteKey, 'site-</script>');
  assert.equal(body.config.publicUrl, 'https://play.test');

  const html = await (await fetch(`${base}/`)).text();
  const match = html.match(/<script>window\.__PLAYGO_CONFIG__=(.*?);<\/script>\n<\/head>/);
  assert.ok(match, 'config publik disisipkan sebelum </head>');
  assert.deepEqual(JSON.parse(match[1]), body.config);
  assert.ok(!html.includes('site-</script>'), 'nilai di-escape untuk konteks <script>');
  for (const secret of ['very-secret-recaptcha', 'very-secret-midtrans']) {
    assert.ok(!html.includes(secret));
    assert.ok(!JSON.stringify(body).includes(secret));
  }
});
