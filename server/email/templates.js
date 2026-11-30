'use strict';

// Template email transaksional PlayGo. Semua nilai dinamis wajib di-escape (nama/username
// berasal dari input pengguna) agar tidak ada HTML injection di kotak masuk penerima.

const escapeHtml = value =>
  String(value ?? '').replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch]);

function publicBaseUrl() {
  const raw = String(process.env.PUBLIC_URL || process.env.APP_URL || '').trim().replace(/\/+$/, '');
  return /^https?:\/\//i.test(raw) ? raw : '';
}

function layout({ preheader, heading, bodyHtml, ctaLabel, ctaUrl }) {
  const cta = ctaUrl
    ? `<tr><td align="center" style="padding:8px 0 24px">
         <a href="${escapeHtml(ctaUrl)}" style="display:inline-block;background:#7c3aed;color:#ffffff;text-decoration:none;font-weight:700;padding:12px 28px;border-radius:10px;font-size:15px">${escapeHtml(ctaLabel)}</a>
       </td></tr>`
    : '';
  return `<!doctype html>
<html lang="id">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escapeHtml(heading)}</title></head>
<body style="margin:0;padding:0;background:#f4f4f7;font-family:-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;color:#1f2937">
  <span style="display:none;max-height:0;overflow:hidden;opacity:0">${escapeHtml(preheader)}</span>
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f4f4f7;padding:24px 12px">
    <tr><td align="center">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;background:#ffffff;border-radius:16px;overflow:hidden">
        <tr><td style="background:linear-gradient(135deg,#7c3aed,#2563eb);padding:20px 28px;color:#ffffff;font-size:20px;font-weight:800">Play<span style="color:#fde68a">Go</span></td></tr>
        <tr><td style="padding:28px 28px 8px">
          <h1 style="margin:0 0 12px;font-size:20px;line-height:1.35">${escapeHtml(heading)}</h1>
          ${bodyHtml}
        </td></tr>
        ${cta}
        <tr><td style="padding:16px 28px 24px;border-top:1px solid #eef0f3;font-size:12px;color:#6b7280;line-height:1.5">
          Email ini dikirim otomatis oleh PlayGo karena ada aktivitas pertemanan di akunmu. Abaikan email ini jika kamu tidak mengenal pengirimnya.
        </td></tr>
      </table>
    </td></tr>
  </table>
</body>
</html>`;
}

function displayName(name, username) {
  const n = String(name || '').trim();
  const u = String(username || '').trim();
  if (n && u) return `${n} (@${u})`;
  return n || (u ? `@${u}` : 'Pemain PlayGo');
}

const TEMPLATES = {
  // Dikirim ke pengguna yang ditambahkan sebagai teman
  friend_request(payload) {
    const from = displayName(payload.requesterName, payload.requesterUsername);
    const greet = String(payload.recipientName || '').trim() || 'Pemain PlayGo';
    const base = publicBaseUrl();
    const subject = `${String(payload.requesterName || payload.requesterUsername || 'Seseorang').slice(0, 60)} ingin berteman denganmu di PlayGo`;
    const bodyHtml = `
      <p style="margin:0 0 12px;font-size:15px;line-height:1.6">Hai ${escapeHtml(greet)},</p>
      <p style="margin:0 0 12px;font-size:15px;line-height:1.6"><strong>${escapeHtml(from)}</strong> mengirimkan permintaan pertemanan kepadamu.</p>
      <p style="margin:0 0 16px;font-size:15px;line-height:1.6">Buka PlayGo untuk menerima permintaan ini, lalu ajak main JakLudo, Chess Master, Ular Tangga, atau Monster Quiz bareng!</p>`;
    const text = [
      `Hai ${greet},`,
      '',
      `${from} mengirimkan permintaan pertemanan kepadamu di PlayGo.`,
      'Buka PlayGo untuk menerima permintaan ini.',
      base ? `\n${base}/` : ''
    ].join('\n');
    return {
      subject,
      html: layout({ preheader: `${from} ingin berteman denganmu`, heading: 'Permintaan pertemanan baru', bodyHtml, ctaLabel: 'Lihat Permintaan', ctaUrl: base ? `${base}/` : '' }),
      text
    };
  },

  // Dikirim ke pengguna yang dulu mengirim permintaan, saat permintaannya diterima
  friend_accepted(payload) {
    const by = displayName(payload.accepterName, payload.accepterUsername);
    const greet = String(payload.recipientName || '').trim() || 'Pemain PlayGo';
    const base = publicBaseUrl();
    const subject = `${String(payload.accepterName || payload.accepterUsername || 'Temanmu').slice(0, 60)} menerima permintaan pertemananmu`;
    const bodyHtml = `
      <p style="margin:0 0 12px;font-size:15px;line-height:1.6">Hai ${escapeHtml(greet)},</p>
      <p style="margin:0 0 12px;font-size:15px;line-height:1.6">Kabar baik! <strong>${escapeHtml(by)}</strong> telah menerima permintaan pertemananmu.</p>
      <p style="margin:0 0 16px;font-size:15px;line-height:1.6">Sekarang kalian bisa saling chat dan saling mengundang ke room permainan.</p>`;
    const text = [
      `Hai ${greet},`,
      '',
      `${by} telah menerima permintaan pertemananmu di PlayGo.`,
      'Sekarang kalian bisa saling chat dan mengundang ke room permainan.',
      base ? `\n${base}/` : ''
    ].join('\n');
    return {
      subject,
      html: layout({ preheader: `${by} sekarang temanmu`, heading: 'Permintaan pertemanan diterima 🎉', bodyHtml, ctaLabel: 'Buka PlayGo', ctaUrl: base ? `${base}/` : '' }),
      text
    };
  }
};

const EMAIL_TYPES = Object.freeze(Object.keys(TEMPLATES));

function renderEmail(type, payload = {}) {
  const tpl = TEMPLATES[type];
  if (!tpl) throw new Error(`Template email "${type}" tidak dikenal.`);
  return tpl(payload || {});
}

module.exports = { renderEmail, EMAIL_TYPES, escapeHtml };
