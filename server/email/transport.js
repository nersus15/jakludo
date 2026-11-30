'use strict';

// Driver pengiriman email. Dipilih lewat EMAIL_DRIVER:
//   smtp     -> SMTP via nodemailer (SMTP_HOST, SMTP_PORT, SMTP_SECURE, SMTP_USER, SMTP_PASS)
//   log      -> hanya mencetak ke console (default development tanpa SMTP)
//   memory   -> disimpan di memori (default NODE_ENV=test, untuk pengujian)
//   disabled -> selalu gagal permanen (default production tanpa SMTP; admin bisa kirim ulang setelah dikonfigurasi)

const memoryOutbox = [];
let memoryBehavior = null; // (message) => void | throws, khusus test
let smtpTransporter = null;
let smtpSignature = '';

function getDriverName() {
  const raw = String(process.env.EMAIL_DRIVER || '').trim().toLowerCase();
  if (process.env.NODE_ENV === 'test' && process.env.ALLOW_REAL_EMAIL_IN_TEST !== '1') {
    if (raw === 'log' || raw === 'disabled') return raw;
    return 'memory';
  }
  if (['smtp', 'log', 'memory', 'disabled'].includes(raw)) return raw;
  if (process.env.SMTP_HOST) return 'smtp';
  if (process.env.NODE_ENV === 'production') return 'disabled';
  return 'log';
}

function getFromAddress() {
  return String(process.env.EMAIL_FROM || '').trim() || '"PlayGo" <no-reply@playgo.local>';
}

function permanentError(message) {
  const err = new Error(message);
  err.permanent = true;
  return err;
}

function getSmtpTransporter() {
  let nodemailer;
  try {
    nodemailer = require('nodemailer');
  } catch {
    throw permanentError('Paket "nodemailer" belum terpasang. Jalankan: npm install nodemailer');
  }
  const port = Number(process.env.SMTP_PORT) || 587;
  const secure = process.env.SMTP_SECURE ? ['1', 'true', 'yes'].includes(String(process.env.SMTP_SECURE).toLowerCase()) : port === 465;
  const signature = [process.env.SMTP_HOST, port, secure, process.env.SMTP_USER].join('|');
  if (!process.env.SMTP_HOST) throw permanentError('SMTP_HOST belum dikonfigurasi.');
  if (!smtpTransporter || smtpSignature !== signature) {
    smtpTransporter = nodemailer.createTransport({
      host: process.env.SMTP_HOST,
      port,
      secure,
      pool: true,
      maxConnections: 3,
      auth: process.env.SMTP_USER ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS || '' } : undefined,
      connectionTimeout: 15000,
      greetingTimeout: 10000,
      socketTimeout: 20000
    });
    smtpSignature = signature;
  }
  return smtpTransporter;
}

async function send(message) {
  const driver = getDriverName();
  const mail = { from: getFromAddress(), ...message };

  if (driver === 'disabled') {
    throw permanentError('Pengiriman email belum dikonfigurasi (set EMAIL_DRIVER=smtp dan SMTP_HOST). Kirim ulang setelah konfigurasi siap.');
  }

  if (driver === 'memory') {
    if (memoryBehavior) memoryBehavior(mail);
    const messageId = `<mem-${Date.now()}-${memoryOutbox.length}@playgo.test>`;
    memoryOutbox.push({ ...mail, messageId, sentAt: Date.now() });
    return { provider: 'memory', messageId };
  }

  if (driver === 'log') {
    console.log(`[EMAIL:log] To: ${mail.to} | Subject: ${mail.subject}\n${mail.text}`);
    return { provider: 'log', messageId: `<log-${Date.now()}@playgo.local>` };
  }

  try {
    const info = await getSmtpTransporter().sendMail(mail);
    return { provider: 'smtp', messageId: info?.messageId || null };
  } catch (err) {
    if (err.permanent) throw err;
    // 5xx dari server SMTP = penolakan permanen (alamat tidak ada, auth ditolak, dll.); selain itu bisa dicoba lagi
    const code = Number(err.responseCode) || 0;
    const wrapped = new Error(`${err.code ? `[${err.code}] ` : ''}${err.response || err.message}`);
    wrapped.permanent = code >= 500 && code < 600;
    throw wrapped;
  }
}

function describe() {
  const driver = getDriverName();
  return {
    driver,
    from: getFromAddress(),
    smtpHost: driver === 'smtp' ? String(process.env.SMTP_HOST || '') : null,
    configured: driver === 'smtp' || driver === 'memory' || driver === 'log'
  };
}

module.exports = {
  send,
  describe,
  getDriverName,
  // Hook pengujian
  memoryOutbox,
  setMemoryBehavior(fn) {
    memoryBehavior = typeof fn === 'function' ? fn : null;
  }
};
