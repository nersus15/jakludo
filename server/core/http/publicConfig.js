// Config publik untuk klien: endpoint GET /api/config dan sisipan window.__PLAYGO_CONFIG__ di index.html.
// Isinya hanya allowlist dari core/config (getPublicConfig); rahasia tidak pernah lewat sini.
// Dikirim saat runtime, bukan saat build Vite, supaya satu image bisa dipakai di semua lingkungan.
'use strict';

const { getPublicConfig } = require('../config');
const { reloadDotEnvIfChanged } = require('../config/env');

const GLOBAL_NAME = '__PLAYGO_CONFIG__';

// JSON yang aman disisipkan di dalam <script>: '<', '>', '&', dan pemisah baris Unicode di-escape
// supaya nilai seperti "</script>" tidak bisa menutup tag.
function serializeForScript(value) {
  return JSON.stringify(value)
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/&/g, '\\u0026')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
}

function buildConfigScript(publicConfig = getPublicConfig()) {
  return `<script>window.${GLOBAL_NAME}=${serializeForScript(publicConfig)};</script>`;
}

// Sisipkan config sebelum </head>. HTML tanpa </head> dikembalikan apa adanya (klien akan fetch /api/config).
function injectPublicConfig(html, publicConfig) {
  const index = html.indexOf('</head>');
  if (index === -1) return html;
  if (!publicConfig) reloadDotEnvIfChanged();
  return `${html.slice(0, index)}${buildConfigScript(publicConfig)}\n${html.slice(index)}`;
}

function registerPublicConfigRoute(api) {
  api.get('/config', (req, res) => {
    reloadDotEnvIfChanged();
    res.setHeader('Cache-Control', 'no-cache');
    res.json({ success: true, config: getPublicConfig() });
  });
}

module.exports = { GLOBAL_NAME, serializeForScript, buildConfigScript, injectPublicConfig, registerPublicConfigRoute };
