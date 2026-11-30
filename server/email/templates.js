'use strict';

// Template email transaksional PlayGo. Semua nilai dinamis wajib di-escape (nama/username
// berasal dari input pengguna) agar tidak ada HTML injection di kotak masuk penerima.

const DEFAULT_PUBLIC_URL = 'https://playgo.devgate.my.id';
const DEFAULT_LOGO_PATH = '/playgo-logo.jpg';

const escapeHtml = value =>
  String(value ?? '').replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch]);

function publicBaseUrl(override = '') {
  const custom = String(override || '').trim().replace(/\/+$/, '');
  if (/^https?:\/\//i.test(custom)) return custom;
  const raw = String(process.env.PUBLIC_URL || process.env.APP_URL || '').trim().replace(/\/+$/, '');
  return /^https?:\/\//i.test(raw) ? raw : DEFAULT_PUBLIC_URL;
}

function resolveLogoUrl(payload = {}, base = publicBaseUrl(payload?.platformUrl)) {
  const customLogo = String(payload?.logoUrl || '').trim();
  if (/^https?:\/\//i.test(customLogo)) return customLogo;
  return `${base}${DEFAULT_LOGO_PATH}`;
}

function sanitizeSubjectPart(value, maxLen = 60) {
  return String(value || '')
    .replace(/[\r\n]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLen);
}

function initials(name, username) {
  const source = String(name || username || '').trim();
  const cleaned = source.replace(/[^a-zA-Z0-9\s]/g, ' ').trim();
  if (!cleaned) return 'PG';
  const words = cleaned.split(/\s+/).filter(Boolean);
  if (words.length >= 2) {
    return `${words[0][0]}${words[1][0]}`.toUpperCase();
  }
  return words[0].slice(0, 2).toUpperCase();
}

function playerCardHtml({ avatarText, display, username, statusLabel }) {
  return `
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:18px 0 20px;background:#f8faff;border:1px solid #dbe4ff;border-radius:14px">
      <tr>
        <td style="padding:16px 18px">
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
            <tr>
              <td width="56" valign="middle" style="width:56px;padding-right:14px">
                <div style="width:48px;height:48px;line-height:48px;text-align:center;border-radius:24px;background-color:#2563eb;background:linear-gradient(135deg,#2563eb 0%,#4f46e5 100%);color:#ffffff;font-size:17px;font-weight:800;letter-spacing:0.5px">${escapeHtml(avatarText)}</div>
              </td>
              <td valign="middle">
                <div style="font-size:16px;font-weight:700;color:#0f172a;line-height:1.3">${escapeHtml(display)}</div>
                ${username ? `<div style="margin-top:2px;font-size:13px;color:#475569">@${escapeHtml(username)}</div>` : ''}
                <div style="margin-top:6px;display:inline-block;padding:3px 10px;border-radius:999px;background:#e0e7ff;color:#1e40af;font-size:11px;font-weight:700">${escapeHtml(statusLabel)}</div>
              </td>
            </tr>
          </table>
        </td>
      </tr>
    </table>`;
}

function gameHighlightsHtml() {
  const games = ['JakLudo', 'Chess Master', 'Ular Tangga', 'Monster Quiz'];
  const pills = games
    .map(
      name =>
        `<span style="display:inline-block;margin:4px 4px 0 0;padding:5px 11px;border-radius:999px;background:#f1f5f9;border:1px solid #e2e8f0;color:#334155;font-size:12px;font-weight:600">${escapeHtml(name)}</span>`
    )
    .join('');
  return `
    <div style="margin:20px 0 6px;padding-top:16px;border-top:1px dashed #e2e8f0">
      <div style="font-size:12px;font-weight:700;color:#64748b;text-transform:uppercase;letter-spacing:0.6px;margin-bottom:6px">Pilihan Game di PlayGo</div>
      <div>${pills}</div>
    </div>`;
}

function layout({ preheader, badge, heading, bodyHtml, ctaLabel, ctaUrl, logoUrl, platformUrl }) {
  const safePlatformUrl = platformUrl || DEFAULT_PUBLIC_URL;
  const safeCtaUrl = ctaUrl || safePlatformUrl;
  const safeLogoUrl = logoUrl || `${safePlatformUrl}${DEFAULT_LOGO_PATH}`;

  return `<!DOCTYPE html>
<html lang="id" xmlns="http://www.w3.org/1999/xhtml">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width,initial-scale=1">
  <meta name="color-scheme" content="light">
  <meta name="supported-color-schemes" content="light">
  <title>${escapeHtml(heading)}</title>
</head>
<body style="margin:0;padding:0;background-color:#eef2ff;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#1e293b;-webkit-font-smoothing:antialiased">
  <div style="display:none;max-height:0;max-width:0;opacity:0;overflow:hidden;mso-hide:all;font-size:1px;line-height:1px;color:#eef2ff">${escapeHtml(preheader)}&zwnj;&nbsp;&zwnj;&nbsp;&zwnj;&nbsp;&zwnj;&nbsp;&zwnj;&nbsp;&zwnj;&nbsp;&zwnj;&nbsp;&zwnj;&nbsp;</div>
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background-color:#eef2ff;padding:28px 12px">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background-color:#ffffff;border-radius:20px;border:1px solid #dde3f4;overflow:hidden;box-shadow:0 12px 30px rgba(30,58,138,0.08)">
          <tr>
            <td align="center" style="background-color:#1d4ed8;background:linear-gradient(135deg,#1e3a8a 0%,#2563eb 52%,#4f46e5 100%);padding:26px 24px 24px;text-align:center">
              <table role="presentation" cellpadding="0" cellspacing="0" align="center" style="margin:0 auto 14px">
                <tr>
                  <td align="center" style="background-color:#ffffff;border-radius:16px;padding:10px 18px;box-shadow:0 6px 18px rgba(15,23,42,0.18)">
                    <a href="${escapeHtml(safePlatformUrl)}" target="_blank" rel="noopener noreferrer" style="text-decoration:none">
                      <img src="${escapeHtml(safeLogoUrl)}" alt="PlayGo" width="156" height="104" style="display:block;width:156px;max-width:100%;height:auto;border:0;outline:none;text-decoration:none;border-radius:10px">
                    </a>
                  </td>
                </tr>
              </table>
              ${badge ? `<div style="display:inline-block;padding:4px 12px;border-radius:999px;background:rgba(255,255,255,0.18);border:1px solid rgba(255,255,255,0.28);color:#e0e7ff;font-size:11px;font-weight:700;letter-spacing:0.8px;text-transform:uppercase;margin-bottom:10px">${escapeHtml(badge)}</div>` : ''}
              <h1 style="margin:0;font-size:22px;line-height:1.3;font-weight:800;color:#ffffff">${escapeHtml(heading)}</h1>
            </td>
          </tr>
          <tr>
            <td style="padding:28px 28px 12px">
              ${bodyHtml}
            </td>
          </tr>
          <tr>
            <td align="center" style="padding:10px 28px 24px">
              <table role="presentation" cellpadding="0" cellspacing="0" align="center">
                <tr>
                  <td align="center" style="border-radius:12px;background-color:#2563eb;background:linear-gradient(135deg,#2563eb 0%,#4f46e5 100%)">
                    <a href="${escapeHtml(safeCtaUrl)}" target="_blank" rel="noopener noreferrer" style="display:inline-block;padding:14px 32px;font-size:15px;font-weight:700;color:#ffffff;text-decoration:none;border-radius:12px">${escapeHtml(ctaLabel)}</a>
                  </td>
                </tr>
              </table>
              <div style="margin-top:12px;font-size:12px;color:#64748b;line-height:1.5">
                Atau buka langsung melalui tautan berikut:<br>
                <a href="${escapeHtml(safeCtaUrl)}" target="_blank" rel="noopener noreferrer" style="color:#2563eb;text-decoration:underline;word-break:break-all">${escapeHtml(safeCtaUrl)}</a>
              </div>
            </td>
          </tr>
          <tr>
            <td style="padding:18px 28px 24px;background-color:#f8fafc;border-top:1px solid #e2e8f0;font-size:12px;color:#64748b;line-height:1.6">
              Email ini dikirim otomatis oleh sistem PlayGo karena ada aktivitas pertemanan pada akunmu. Jika kamu tidak mengenal pengirim atau tidak merasa melakukan aktivitas ini, silakan abaikan email ini atau tolak permintaannya di aplikasi.<br>
              <span style="display:inline-block;margin-top:6px"><a href="${escapeHtml(safePlatformUrl)}" target="_blank" rel="noopener noreferrer" style="color:#2563eb;font-weight:600;text-decoration:none">PlayGo Platform</a> &bull; ${escapeHtml(safePlatformUrl)}</span>
            </td>
          </tr>
        </table>
      </td>
    </tr>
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
    const reqName = String(payload.requesterName || '').trim();
    const reqUsername = String(payload.requesterUsername || '').trim();
    const from = displayName(reqName, reqUsername);
    const greet = String(payload.recipientName || '').trim() || 'Pemain PlayGo';
    const platformUrl = publicBaseUrl(payload.platformUrl);
    const logoUrl = resolveLogoUrl(payload, platformUrl);
    const shortName = sanitizeSubjectPart(reqName || reqUsername || 'Seseorang', 60) || 'Seseorang';
    const subject = `${shortName} ingin berteman denganmu di PlayGo`;

    const card = playerCardHtml({
      avatarText: initials(reqName, reqUsername),
      display: reqName || (reqUsername ? `@${reqUsername}` : 'Pemain PlayGo'),
      username: reqUsername,
      statusLabel: 'Menunggu persetujuanmu'
    });

    const bodyHtml = `
      <p style="margin:0 0 12px;font-size:15px;line-height:1.6;color:#1e293b">Hai <strong>${escapeHtml(greet)}</strong>,</p>
      <p style="margin:0 0 6px;font-size:15px;line-height:1.6;color:#334155"><strong>${escapeHtml(from)}</strong> baru saja mengirimkan permintaan pertemanan kepadamu di PlayGo.</p>
      ${card}
      <p style="margin:0 0 8px;font-size:15px;line-height:1.6;color:#334155">Klik tombol di bawah untuk menuju platform PlayGo dan menerima permintaan pertemanan ini agar kalian bisa langsung mabar bareng.</p>
      ${gameHighlightsHtml()}`;

    const text = [
      `Hai ${greet},`,
      '',
      `${from} mengirimkan permintaan pertemanan kepadamu di PlayGo.`,
      'Buka PlayGo untuk menerima permintaan ini dan langsung main bareng:',
      platformUrl,
      '',
      'Pilihan Game di PlayGo: JakLudo, Chess Master, Ular Tangga, Monster Quiz.',
      '',
      '---',
      'Email ini dikirim otomatis oleh PlayGo karena ada aktivitas pertemanan di akunmu.',
      'Abaikan email ini atau tolak permintaannya jika kamu tidak mengenal pengirim.'
    ].join('\n');

    return {
      subject,
      html: layout({
        preheader: `${from} ingin berteman denganmu di PlayGo`,
        badge: 'Notifikasi Pertemanan',
        heading: 'Permintaan Pertemanan Baru',
        bodyHtml,
        ctaLabel: 'Buka PlayGo & Lihat Permintaan',
        ctaUrl: platformUrl,
        logoUrl,
        platformUrl
      }),
      text
    };
  },

  // Dikirim ke pengguna yang dulu mengirim permintaan, saat permintaannya diterima
  friend_accepted(payload) {
    const accName = String(payload.accepterName || '').trim();
    const accUsername = String(payload.accepterUsername || '').trim();
    const by = displayName(accName, accUsername);
    const greet = String(payload.recipientName || '').trim() || 'Pemain PlayGo';
    const platformUrl = publicBaseUrl(payload.platformUrl);
    const logoUrl = resolveLogoUrl(payload, platformUrl);
    const shortName = sanitizeSubjectPart(accName || accUsername || 'Temanmu', 60) || 'Temanmu';
    const subject = `${shortName} menerima permintaan pertemananmu di PlayGo`;

    const card = playerCardHtml({
      avatarText: initials(accName, accUsername),
      display: accName || (accUsername ? `@${accUsername}` : 'Teman PlayGo'),
      username: accUsername,
      statusLabel: 'Sekarang berteman'
    });

    const bodyHtml = `
      <p style="margin:0 0 12px;font-size:15px;line-height:1.6;color:#1e293b">Hai <strong>${escapeHtml(greet)}</strong>,</p>
      <p style="margin:0 0 6px;font-size:15px;line-height:1.6;color:#334155">Kabar baik! <strong>${escapeHtml(by)}</strong> telah menerima permintaan pertemananmu di PlayGo.</p>
      ${card}
      <p style="margin:0 0 8px;font-size:15px;line-height:1.6;color:#334155">Sekarang kalian sudah terhubung, bisa saling chat, dan mengundang satu sama lain ke room permainan.</p>
      ${gameHighlightsHtml()}`;

    const text = [
      `Hai ${greet},`,
      '',
      `Kabar baik! ${by} telah menerima permintaan pertemananmu di PlayGo.`,
      'Sekarang kalian bisa saling chat dan mengundang ke room permainan lewat PlayGo:',
      platformUrl,
      '',
      'Pilihan Game di PlayGo: JakLudo, Chess Master, Ular Tangga, Monster Quiz.',
      '',
      '---',
      'Email ini dikirim otomatis oleh PlayGo karena ada aktivitas pertemanan di akunmu.'
    ].join('\n');

    return {
      subject,
      html: layout({
        preheader: `${by} sekarang menjadi temanmu di PlayGo`,
        badge: 'Pertemanan Diterima',
        heading: 'Permintaan Pertemanan Diterima',
        bodyHtml,
        ctaLabel: 'Main Bareng di PlayGo',
        ctaUrl: platformUrl,
        logoUrl,
        platformUrl
      }),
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

module.exports = {
  renderEmail,
  EMAIL_TYPES,
  escapeHtml,
  publicBaseUrl,
  resolveLogoUrl,
  DEFAULT_PUBLIC_URL,
  DEFAULT_LOGO_PATH
};
