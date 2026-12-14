// Fixture kunci chat E2EE untuk tes: payload seperti yang dikirim klien. Isi terbungkus acak, karena server
// hanya memeriksa bentuk (panjang dan base64), tidak membuka kunci. Dipakai tes users dan tes chat.
'use strict';

const crypto = require('crypto');

function randomPublicKeyB64() {
  const { publicKey } = crypto.generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
  return publicKey.export({ type: 'spki', format: 'der' }).toString('base64');
}

// Payload kunci mode password. publicKey wajib sama dengan kunci yang sudah tersimpan (kecuali setelah reset).
function clientKeyPayload({ publicKey, expectedVersion = 1, wrappedBytes = 160, iterations = 600000 } = {}) {
  return {
    publicKey: publicKey || randomPublicKeyB64(),
    wrappedPrivateKey: crypto.randomBytes(wrappedBytes).toString('base64'),
    wrapIv: crypto.randomBytes(12).toString('base64'),
    kdfSalt: crypto.randomBytes(16).toString('base64'),
    kdfIterations: iterations,
    expectedVersion
  };
}

// Payload ganti password untuk user yang sudah punya kunci: membaca kunci sekarang lalu membungkus ulang.
async function rewrapPayloadFor(baseUrl, token, { wrappedBytes = 160 } = {}) {
  const res = await fetch(`${baseUrl}/api/chat-keys/me`, { headers: { Authorization: `Bearer ${token}` } });
  const body = await res.json();
  if (!res.ok || !body.success) throw new Error(`GET /api/chat-keys/me gagal: ${res.status}`);
  return clientKeyPayload({ publicKey: body.publicKey, expectedVersion: body.keyVersion, wrappedBytes });
}

// Ciphertext pesan acak dengan bentuk valid (IV 12 byte, isi >= 17 byte).
function randomCiphertext(bytes = 48) {
  return {
    ciphertext: crypto.randomBytes(bytes).toString('base64'),
    iv: crypto.randomBytes(12).toString('base64')
  };
}

// Body POST /api/friends/:id/messages untuk teks terenkripsi. getJson(route) mengembalikan JSON dari GET.
async function encryptedDmText(getJson, toId, fields = {}) {
  const mine = await getJson('/api/chat-keys/me');
  const theirs = await getJson(`/api/chat-keys?userIds=${toId}`);
  const { ciphertext, iv } = randomCiphertext();
  return {
    ciphertext,
    body: {
      enc: 1,
      ciphertext,
      iv,
      keyVersion: mine.keyVersion,
      recipientKeyVersion: theirs.keys[0].keyVersion,
      ...fields
    }
  };
}

module.exports = { clientKeyPayload, rewrapPayloadFor, randomCiphertext, randomPublicKeyB64, encryptedDmText };
