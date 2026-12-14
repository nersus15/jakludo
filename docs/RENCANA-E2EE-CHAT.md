# Rencana Enkripsi End-to-End Chat PlayGo

Status: tahap 1 (kunci user dan DM teks) selesai. Tahap 2 dan 3 belum. Dibuat 14 Des 2026.

## Keputusan

| No | Keputusan |
|---|---|
| K1 | Yang dienkripsi isi chat (teks, lalu media). Database tidak dienkripsi utuh. |
| K2 | Enkripsi sederhana: tanpa ratchet atau rotasi kunci per pesan. Cukup Web Crypto bawaan browser, tanpa library. |
| K3 | Kunci per user (username), bukan per perangkat. Login di perangkat mana pun langsung bisa membaca chat. |
| K4 | Tanpa PIN. Kunci dibuka dengan **password login**. |
| K5 | Pemain tanpa password (login Google yang belum membuat password) memakai mode kunci server. |
| K6 | Link undangan room tidak dienkripsi. Pesan sistem grup dan kartu match juga tidak. |
| K7 | Pesan lama tetap plaintext. Hanya pesan baru yang terenkripsi. |
| K8 | Urutan: chat pribadi (DM) teks, lalu grup teks, lalu media. |

## Model ancaman

| Pihak | Bisa membaca chat? |
|---|---|
| Orang yang mendapat dump DB, backup, atau isi MinIO | Tidak (mode password). Untuk mode server, tidak bila kunci server tidak ikut bocor. |
| Admin yang membuka DB atau panel admin | Tidak (mode password). Ya untuk mode server bila ia punya kunci server. |
| Admin yang mengubah kode server | Ya. Password dikirim ke server saat login dan JS klien disajikan server, jadi server yang dikuasai bisa menangkap password atau kunci. Ini batas semua E2EE di web dan kita terima. |
| Admin yang membuat akun dengan password awal (`/api/admin/register-basic`) | Ya, sampai pemain mengganti password. |

## Kriptografi

Semua memakai Web Crypto (`crypto.subtle`), yang juga tersedia di Node 24 sehingga kode yang sama bisa dites di server.

- **Pasangan kunci user:** ECDH P-256. Public key disimpan terbuka (format SPKI, base64).
- **Pembungkus private key (mode password):** PBKDF2-SHA256, 600.000 iterasi, salt acak 16 byte dari password, menghasilkan kunci AES-GCM 256. Private key (PKCS8) dienkripsi dengan kunci itu. Salt dan jumlah iterasi disimpan agar bisa dinaikkan nanti.
- **Pembungkus private key (mode server):** AES-GCM dengan kunci server `CHAT_SERVER_KEY` (env). Bila env kosong, server membuat kunci sekali di `server/data/chat-server.key`.
- **Kunci DM:** ECDH(private saya, public teman), lalu HKDF-SHA256 dengan salt `pair_key` dan info `playgo-dm-v1`, menghasilkan kunci AES-GCM 256. Kedua sisi menghitung kunci yang sama tanpa pertukaran apa pun.
- **Kunci grup:** kunci AES-GCM 256 acak per versi grup. Dibungkus untuk tiap anggota memakai ECDH(private pembagi, public anggota) + HKDF info `playgo-group-wrap-v1`.
- **Pesan:** IV acak 12 byte per pesan. Yang dienkripsi adalah JSON `{ text }`; nanti media menambah metadatanya di sini.

Tidak ada forward secrecy: bila private key user bocor, semua pesan lama user itu ikut terbaca. Sesuai K2.

## Siklus kunci user

1. **Pemain lama dan pemain Google:** server membuat pasangan kunci mode server untuk user yang belum punya kunci (malas, saat pertama dibutuhkan). Jadi pengirim selalu punya public key tujuan dan tidak pernah perlu mengirim plaintext.
2. **Login dengan password:** klien mengambil kunci. Bila masih mode server, klien membungkus ulang dengan password dan menyimpannya sebagai mode password; salinan mode server dihapus. Bila mode password, klien membuka dengan password.
3. **Setelah dibuka:** private key diimpor ulang sebagai CryptoKey non-extractable dan disimpan di IndexedDB per userId, supaya reload halaman tidak meminta password. Logout menghapusnya.
4. **IndexedDB kosong tapi sesi masih aktif** (data browser dihapus, perangkat lain dengan token lama): tampilkan "Masukkan password untuk membuka chat".
5. **Ganti password di profil:** klien sudah punya password lama dan baru, jadi membungkus ulang kunci dan mengirim blob baru di request yang sama dengan perubahan password. Server menyimpan keduanya dalam satu transaksi.
6. **Pemain Google membuat password pertama kali:** sama dengan poin 5; mode berubah dari server ke password.
7. **Admin mereset password:** kunci lama tidak bisa dibuka. Saat login berikutnya klien menawarkan "Buat kunci chat baru? Pesan lama tidak bisa dibaca lagi". Kunci baru mendapat `key_version` berikutnya. Panel admin menampilkan peringatan ini sebelum reset.

Belum ada alur lupa password untuk pemain. Bila nanti dibuat, konsekuensinya sama dengan poin 7.

## Skema database (migrasi baru)

```sql
CREATE TABLE user_chat_keys (
  user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  key_version INTEGER NOT NULL DEFAULT 1,
  mode TEXT NOT NULL CHECK (mode IN ('password', 'server')),
  public_key TEXT NOT NULL,
  wrapped_private_key TEXT NOT NULL,
  wrap_iv TEXT NOT NULL,
  kdf_salt TEXT,            -- hanya mode password
  kdf_iterations INTEGER,   -- hanya mode password
  updated_at BIGINT NOT NULL
);

CREATE TABLE group_chat_keys (
  group_id TEXT NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
  version INTEGER NOT NULL,
  member_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  distributor_id TEXT NOT NULL,
  distributor_key_version INTEGER NOT NULL,
  wrapped_key TEXT NOT NULL,
  wrap_iv TEXT NOT NULL,
  created_at BIGINT NOT NULL,
  PRIMARY KEY (group_id, version, member_id)
);
ALTER TABLE groups ADD COLUMN chat_key_version INTEGER NOT NULL DEFAULT 0;

-- Pesan: enc 0 = plaintext (pesan lama, undangan room, sistem), 1 = terenkripsi.
ALTER TABLE direct_messages ADD COLUMN enc SMALLINT NOT NULL DEFAULT 0;
ALTER TABLE direct_messages ADD COLUMN enc_iv TEXT;
ALTER TABLE direct_messages ADD COLUMN sender_key_version INTEGER;
ALTER TABLE direct_messages ADD COLUMN recipient_key_version INTEGER;
ALTER TABLE group_messages ADD COLUMN enc SMALLINT NOT NULL DEFAULT 0;
ALTER TABLE group_messages ADD COLUMN enc_iv TEXT;
ALTER TABLE group_messages ADD COLUMN group_key_version INTEGER;
```

Ciphertext disimpan di kolom `text` yang sudah ada (base64) supaya alur simpan, paginasi, dan reply tidak berubah.

## API

| Endpoint | Fungsi |
|---|---|
| `GET /api/chat-keys/me` | Kunci saya. Mode password: blob terbungkus + salt. Mode server: private key yang sudah dibuka server (lewat TLS). |
| `PUT /api/chat-keys/me` | Simpan kunci baru atau bungkus ulang, dengan `expectedVersion` agar tidak tertimpa dari dua perangkat. |
| `GET /api/chat-keys?userIds=` | Public key teman atau sesama anggota grup saja. |
| `GET /api/groups/:id/chat-keys` | Kunci grup yang dibungkus untuk saya (semua versi yang saya punya). |
| `POST /api/groups/:id/chat-keys` | Bagikan kunci versi tertentu ke anggota yang belum punya, atau buat versi baru (`expectedVersion`). |
| `PATCH /api/auth/profile` | Bila password berubah, wajib menyertakan blob kunci baru. |
| `POST .../messages` | Menerima `{ enc: 1, ciphertext, iv, keyVersion }`. Server hanya memeriksa ukuran dan format base64, tidak membaca isi. |

Event socket `dm:message` dan pesan grup ikut membawa `enc`, `encIv`, dan versi kunci. `server/contract/socket-events.json` diperbarui.

## Kunci grup

- Grup baru: pembuat grup membuat versi 1 dan membungkusnya untuk semua anggota.
- **Anggota masuk:** anggota online yang memegang kunci terbaru membungkusnya untuk anggota baru secara otomatis saat membuka grup. Anggota baru tidak bisa membaca pesan dari versi sebelum ia masuk.
- **Anggota keluar atau dikeluarkan:** server menandai grup perlu rotasi. Pengirim berikutnya membuat versi baru untuk anggota yang tersisa sebelum mengirim.
- **Belum ada yang online untuk membagikan kunci:** anggota baru boleh membuat versi baru sendiri lewat `expectedVersion`. Bila bentrok, server menolak dan klien mengambil versi terbaru.
- Pesan sistem dan kartu match tetap plaintext (K6).

## Yang berubah di fitur lain

| Fitur | Perubahan |
|---|---|
| Link undangan room (`shareRoomToChat`) | Tetap dari server, `enc = 0`. |
| Preview pesan terakhir di daftar chat | Server mengirim ciphertext, klien mendekripsi. |
| Kompresi gambar (sharp) dan voice note (ffmpeg) | Tahap 3: pindah ke browser (canvas ke WebP, MediaRecorder Opus). File terenkripsi diunggah apa adanya ke MinIO. |
| Notifikasi atau email berisi isi pesan | Dicek saat implementasi; bila ada, diganti menjadi "Ada pesan baru". |
| Moderasi admin | Tidak bisa membaca chat terenkripsi. |
| Pesan dengan versi kunci yang sudah hilang | Ditampilkan "Pesan tidak bisa dibuka (kunci lama)". |

## Beban server

Enkripsi dan dekripsi terjadi di browser. Server menambah dua tabel kecil dan beberapa endpoint; ukuran pesan naik sekitar 28 byte plus overhead base64. Setelah tahap 3, CPU server justru turun karena kompresi media pindah ke browser.

## Tahapan

1. **Kunci user + DM teks.** Migrasi, `user_chat_keys`, endpoint kunci, alur login dan ganti password, enkripsi DM, peringatan reset password di admin.
2. **Grup teks.** `group_chat_keys`, distribusi dan rotasi kunci.
3. **Media.** Kompresi di browser, enkripsi file sebelum diunggah.

Tes tiap tahap: modul kripto diuji di Node (Web Crypto yang sama), alur kunci dan rotasi grup diuji lewat integration test, dan alur UI dengan harness Chromium headless.

## Catatan implementasi

### Tahap 1: kunci user dan DM teks (selesai)

Keputusan tambahan yang diambil saat implementasi:

- **Migrasi dipecah.** `042_chat_keys_dm.sql` hanya membuat `user_chat_keys` dan kolom `enc` di `direct_messages`. Tabel grup (`group_chat_keys`, `groups.chat_key_version`, dan kolom `group_messages`) menjadi migrasi 043 di tahap 2.
- **Mode `lost` ditambahkan** ke `CHECK` pada `user_chat_keys.mode` (dokumen hanya menyebut `password` dan `server`). Reset password admin mengubah baris mode `password` menjadi `lost`, menaikkan `key_version`, dan mengosongkan public key. Mode ini dipakai untuk "kunci lama" dan membuat pengiriman DM ke user tersebut ditolak sampai ia membuat kunci baru.
- **Teks DM dari pemain wajib terenkripsi** (`enc: 1`). Permintaan tanpa `enc` ditolak 400. Ini menjalankan "hanya pesan baru yang terenkripsi". Pesan yang dibuat server (link undangan room) memakai `sendDirectServerTextMessage` dan tetap `enc = 0` (K6).
- **Bentuk request DM:** `{ enc: 1, ciphertext, iv, keyVersion, recipientKeyVersion, replyToId? }`. Dokumen menyebut `keyVersion` saja. Server memeriksa keduanya: versi pengirim harus versi kunci saat ini, dan versi penerima harus cocok dengan kunci penerima saat ini. Jika tidak, 409 dan klien memuat ulang kunci. Batas ciphertext 8.192 karakter base64.
- **Snippet balasan dan pratinjau `lastMessage` berisi ciphertext utuh** beserta `enc` dan `encIv`. Klien yang membukanya. Server tidak pernah memotong ciphertext (`slice(0, 1000)` hanya untuk plaintext).
- **Ganti password wajib membawa `chatKey`** (public key, blob, `kdfSalt`, `kdfIterations`, `expectedVersion`) dalam satu request. Tanpa itu, 400. Konflik versi atau public key yang berubah menghasilkan 409, dan transaksi dibatalkan, sehingga password tidak ikut berubah.
- **Penulisan kunci bersyarat.** `INSERT ... ON CONFLICT DO UPDATE ... WHERE key_version = $expected AND (mode = 'lost' OR public_key = $pk)`, jadi konflik dua perangkat diputuskan di DB dan tidak perlu `SELECT ... FOR UPDATE`.
- **Kunci mode server dibuat malas** di `GET /api/chat-keys/me` dan `GET /api/chat-keys?userIds=`. Pembuatan memakai `INSERT ... ON CONFLICT DO NOTHING` lalu membaca ulang baris dari DB, sehingga pembuat paralel tidak menghasilkan dua kunci berbeda.
- **`GET /api/chat-keys/me` memakai `Cache-Control: no-store`** karena mode server mengirim private key polos (lewat TLS).
- **Kunci server:** `CHAT_SERVER_KEY` (32 byte base64), atau `data/chat-server.key` yang dibuat sekali dengan `flag: 'wx'` (mode 0600). Didokumentasikan di `.env.example`.
- **Kunci publik hanya untuk diri sendiri dan teman.** Grup menyusul di tahap 2.
- **Notifikasi browser** memakai teks yang sudah dibuka. Server tidak mengirim notifikasi atau email berisi isi DM, jadi tidak ada kebocoran lewat jalur itu.
- **Reset admin di UI:** form reset password menampilkan peringatan dan checkbox konfirmasi wajib sebelum tombol simpan aktif. Peringatan memakai kelas `adm-chat-reset-warning`.
- **Password dipakai sekali.** `startChatKeys({ password })` dipanggil dari AuthModal dan tidak ditunggu, jadi login tidak tertahan oleh PBKDF2 (600.000 iterasi). Password tidak disimpan di mana pun.
- **Pembaca restart PostgreSQL** (`db.pg.reader.test.js`) membandingkan baris kunci lewat `getRow` (tanpa membuat kunci baru). Dengan begitu hidrasi `user_chat_keys` ikut diuji.

Verifikasi tahap 1:

- `npm test`: 470 pass, 0 fail, 57 skip (skip = tes PostgreSQL saat `npm test`, dijalankan lewat `test:pg`).
- `npm run test:pg`: semua suite pass (termasuk `chat.test.js` mode PostgreSQL dan restart).
- `npm run build`: pass.
- Unit test kripto (`server/modules/social/chatCrypto.test.js`) menguji modul klien yang sama, termasuk kunci server buatan Node.
- Catatan: satu kali `npm test` di awal (sebelum perubahan apa pun) melaporkan 3 fail; dua proses ulang berikutnya hijau. Tidak diselidiki lebih jauh.

- Sesi kunci (`chatKeySession.mjs`) diuji di `server/modules/social/chatKeySession.test.js` terhadap server sungguhan: login membuka kunci dan mengubah mode server ke password, DM dua arah, sesi terkunci, password salah, reset admin lalu kunci baru dan pesan lama tidak terbuka, ganti password, dan logout.
- Browser (Chromium headless, lewat CDP): Web Crypto dan modul kripto berjalan di browser. CryptoKey non-extractable tersimpan di IndexedDB, bisa dibaca lagi dan dipakai untuk enkripsi, dan tidak bisa diekspor. Bungkus dan buka private key dengan PBKDF2 600.000 iterasi memakan sekitar 0,4 detik di browser ini.

Belum diverifikasi:

- Komponen React di browser nyata (banner buka kunci di FriendsModal, form ganti password, form reset admin) belum dijalankan. Penyimpanan IndexedDB di jalur `chatKeySession` (readLocal, writeLocal) belum diuji end-to-end karena tes Node tidak punya IndexedDB.
- Tes browser ini tidak dimasukkan ke repo. Harness kecil memakai server statis di luar repo.
