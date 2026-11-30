'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'playgo-email-test-'));
process.env.JAKLUDO_DATA_DIR = dataDir;
process.env.NODE_ENV = 'test';
process.env.EMAIL_DRIVER = 'memory';
process.env.EMAIL_QUEUE_POLL_MS = '40';
process.env.EMAIL_QUEUE_BASE_BACKOFF_MS = '25';

const db = require('../db');
const templates = require('./templates');
const transport = require('./transport');
const emailQueue = require('./queue');
const emailNotifications = require('./notifications');

test.after(() => {
  emailQueue.resetForTests();
  fs.rmSync(dataDir, { recursive: true, force: true });
});

test('template friend_request dan friend_accepted merender logo PlayGo, tombol redirect platform, dan escaping XSS aman', () => {
  const reqTpl = templates.renderEmail('friend_request', {
    requesterName: '<script>alert(1)</script>',
    requesterUsername: 'hacker"x',
    recipientName: 'Budi & Ani'
  });
  assert.ok(reqTpl.subject.includes('ingin berteman'));
  assert.ok(!reqTpl.html.includes('<script>'));
  assert.ok(reqTpl.html.includes('&lt;script&gt;alert(1)&lt;/script&gt;'));
  assert.ok(reqTpl.html.includes('Budi &amp; Ani'));
  assert.ok(reqTpl.html.includes('https://playgo.devgate.my.id/playgo-logo.jpg'));
  assert.ok(reqTpl.html.includes('href="https://playgo.devgate.my.id"'));
  assert.ok(reqTpl.html.includes('Buka PlayGo &amp; Lihat Permintaan'));
  assert.ok(reqTpl.text.includes('<script>alert(1)</script>'));
  assert.ok(reqTpl.text.includes('https://playgo.devgate.my.id'));

  const accTpl = templates.renderEmail('friend_accepted', {
    accepterName: 'Sari',
    accepterUsername: 'sari_ok',
    recipientName: 'Andi'
  });
  assert.ok(accTpl.subject.includes('menerima permintaan pertemananmu'));
  assert.ok(accTpl.html.includes('sari_ok'));
  assert.ok(accTpl.html.includes('https://playgo.devgate.my.id/playgo-logo.jpg'));
  assert.ok(accTpl.html.includes('href="https://playgo.devgate.my.id"'));
  assert.ok(accTpl.html.includes('Main Bareng di PlayGo'));
  assert.ok(accTpl.text.includes('Andi'));
  assert.ok(accTpl.text.includes('https://playgo.devgate.my.id'));
});

test('enqueue, dedupe, pengiriman memory driver, dan retry exponential backoff saat gagal sementara', async () => {
  emailQueue.resetForTests();

  // Skipped jika email invalid / kosong
  const skipped = emailQueue.enqueue({
    type: 'friend_request',
    toEmail: 'bukan-email',
    payload: { requesterName: 'A', requesterUsername: 'a', recipientName: 'B' }
  });
  assert.equal(skipped.skipped, true);

  let failCount = 0;
  transport.setMemoryBehavior(() => {
    failCount++;
    if (failCount <= 2) {
      throw new Error('Koneksi SMTP putus sementara');
    }
  });

  const first = emailQueue.enqueue({
    type: 'friend_request',
    toEmail: 'budi@playgo.test',
    toUserId: 'u_budi',
    toName: 'Budi',
    dedupeKey: 'fr:u_ali:u_budi',
    maxAttempts: 4,
    payload: {
      requesterName: 'Ali',
      requesterUsername: 'ali',
      recipientName: 'Budi'
    }
  });
  assert.equal(first.enqueued, true);

  // Dedupe ketika status masih pending
  const dup = emailQueue.enqueue({
    type: 'friend_request',
    toEmail: 'budi@playgo.test',
    dedupeKey: 'fr:u_ali:u_budi',
    payload: { requesterName: 'Ali', requesterUsername: 'ali', recipientName: 'Budi' }
  });
  assert.equal(dup.deduped, true);
  assert.equal(dup.job.id, first.job.id);

  emailQueue.startWorker();
  const idle = await emailQueue.waitUntilIdle(2500);
  assert.equal(idle, true);

  const detail = emailQueue.getJob(first.job.id);
  assert.equal(detail.status, 'sent');
  assert.equal(detail.attempts, 3);
  assert.equal(detail.lastError, null);
  assert.equal(transport.memoryOutbox.length, 1);
  assert.equal(transport.memoryOutbox[0].to, 'budi@playgo.test');
});

test('error permanen masuk failed, lalu admin resendJob manual mengirim ulang setelah transport pulih', async () => {
  emailQueue.resetForTests();

  transport.setMemoryBehavior(() => {
    const err = new Error('550 Mailbox unavailable');
    err.permanent = true;
    throw err;
  });

  const enq = emailQueue.enqueue({
    type: 'friend_accepted',
    toEmail: 'ali@playgo.test',
    toUserId: 'u_ali',
    toName: 'Ali',
    maxAttempts: 5,
    payload: {
      accepterName: 'Budi',
      accepterUsername: 'budi',
      recipientName: 'Ali'
    }
  });
  assert.equal(enq.enqueued, true);

  emailQueue.startWorker();
  await emailQueue.waitUntilIdle(1500);

  const failedJob = emailQueue.getJob(enq.job.id);
  assert.equal(failedJob.status, 'failed');
  assert.equal(failedJob.attempts, 1, 'error permanen langsung berhenti tanpa retry');
  assert.ok(failedJob.lastError.includes('550 Mailbox unavailable'));

  // Pulihkan transport, lalu admin kirim ulang manual
  transport.setMemoryBehavior(null);
  const resendRes = await emailQueue.resendJob(enq.job.id, { adminUsername: 'superadmin', immediate: true });
  assert.equal(resendRes.ok, true);
  assert.equal(resendRes.sent, true);
  assert.equal(resendRes.job.status, 'sent');
  assert.equal(resendRes.job.attempts, 1);
  assert.ok(resendRes.job.history.some(h => h.event === 'manual_resend' && h.by === 'superadmin'));
  assert.equal(transport.memoryOutbox.length, 1);
  assert.equal(transport.memoryOutbox[0].to, 'ali@playgo.test');
});

test('resendAllFailed, cancelJob, deleteJob, dan kontrol pause/resume worker', async () => {
  emailQueue.resetForTests();
  emailQueue.pauseWorker();
  emailQueue.startWorker();

  transport.setMemoryBehavior(() => {
    const err = new Error('554 Rejected');
    err.permanent = true;
    throw err;
  });

  const a = emailQueue.enqueue({
    type: 'friend_request',
    toEmail: 'satu@playgo.test',
    payload: { requesterName: 'X', requesterUsername: 'x', recipientName: 'Satu' }
  });
  const b = emailQueue.enqueue({
    type: 'friend_request',
    toEmail: 'dua@playgo.test',
    payload: { requesterName: 'Y', requesterUsername: 'y', recipientName: 'Dua' }
  });

  // Karena worker paused, antrean masih pending
  await new Promise(r => setTimeout(r, 80));
  assert.equal(emailQueue.getJob(a.job.id).status, 'pending');

  // Cancel salah satu job pending
  const cancelled = emailQueue.cancelJob(b.job.id, { adminUsername: 'admin1', reason: 'Salah tujuan' });
  assert.equal(cancelled.ok, true);
  assert.equal(cancelled.job.status, 'cancelled');

  // Proses manual job A -> gagal permanen
  await emailQueue.processDue();
  assert.equal(emailQueue.getJob(a.job.id).status, 'failed');

  // Pulihkan transport dan resendAllFailed + resume worker
  transport.setMemoryBehavior(null);
  const bulk = emailQueue.resendAllFailed({ adminUsername: 'admin1' });
  assert.equal(bulk.count, 1);
  assert.deepEqual(bulk.ids, [a.job.id]);

  emailQueue.resumeWorker();
  await emailQueue.waitUntilIdle(1500);
  assert.equal(emailQueue.getJob(a.job.id).status, 'sent');

  // Hapus job B yang dibatalkan
  const del = emailQueue.deleteJob(b.job.id);
  assert.equal(del.ok, true);
  assert.equal(emailQueue.getJob(b.job.id), null);
});

test('notifyFriendRequest dan notifyFriendAccepted membaca data user di db dan aman saat tanpa email', async () => {
  emailQueue.resetForTests();

  const uReq = await db.registerUser({
    username: 'req_mail_1',
    email: 'req1@playgo.test',
    password: 'Password#123',
    name: 'Requester One'
  });
  const uTgt = await db.registerUser({
    username: 'tgt_mail_1',
    email: 'tgt1@playgo.test',
    password: 'Password#123',
    name: 'Target One'
  });

  const fr = emailNotifications.notifyFriendRequest({
    requesterId: uReq.user.id,
    targetUserId: uTgt.user.id
  });
  assert.equal(fr.enqueued, true);
  assert.equal(fr.job.toEmail, 'tgt1@playgo.test');
  assert.equal(fr.job.type, 'friend_request');
  assert.equal(fr.job.payload.platformUrl, 'https://playgo.devgate.my.id');
  assert.equal(fr.job.payload.logoUrl, 'https://playgo.devgate.my.id/playgo-logo.jpg');

  const fa = emailNotifications.notifyFriendAccepted({
    accepterId: uTgt.user.id,
    requesterId: uReq.user.id
  });
  assert.equal(fa.enqueued, true);
  assert.equal(fa.job.toEmail, 'req1@playgo.test');
  assert.equal(fa.job.type, 'friend_accepted');
  assert.equal(fa.job.payload.platformUrl, 'https://playgo.devgate.my.id');
  assert.equal(fa.job.payload.logoUrl, 'https://playgo.devgate.my.id/playgo-logo.jpg');

  // Jika user tujuan tidak punya email (mis. akun bot/lama), harus skip tanpa error
  const skip = emailNotifications.notifyFriendRequest({
    requesterId: uReq.user.id,
    targetUserId: 'bot_quiz_budi'
  });
  assert.equal(skip.skipped, true);
});

test('backfillPendingFriendRequests mengantrekan request lama yang pending saja & idempoten tanpa spam ulang', async () => {
  const socialStore = require('../social/store');
  emailQueue.resetForTests();

  const uA = await db.registerUser({
    username: 'bf_sender',
    email: 'bf_sender@playgo.test',
    password: 'Password#123',
    name: 'Backfill Sender'
  });
  const uB = await db.registerUser({
    username: 'bf_target_pending',
    email: 'bf_target@playgo.test',
    password: 'Password#123',
    name: 'Backfill Target'
  });
  const uC = await db.registerUser({
    username: 'bf_accepted_user',
    email: 'bf_accepted@playgo.test',
    password: 'Password#123',
    name: 'Backfill Accepted'
  });

  // Buat dua request pertemanan sebelum sistem email berjalan (simulasi existing friendships sebelum fitur ada)
  socialStore.requestFriend(uA.user.id, uB.user.username);
  socialStore.requestFriend(uA.user.id, uC.user.username);
  socialStore.acceptFriend(uC.user.id, uA.user.id);

  // Bersihkan seluruh antrean & outbox seolah fitur antrean email baru diaktifkan belakangan
  emailQueue.resetForTests();

  // Panggil backfill -> hanya uA -> uB (status pending) yang masuk antrean; uA -> uC (accepted) diabaikan
  const res1 = await emailNotifications.backfillPendingFriendRequests({ triggeredBy: 'test_startup' });
  assert.equal(res1.enqueued, 1);
  assert.equal(res1.totalPending >= 1, true);

  emailQueue.startWorker();
  await emailQueue.waitUntilIdle(1500);
  assert.equal(transport.memoryOutbox.length, 1);
  assert.equal(transport.memoryOutbox[0].to, 'bf_target@playgo.test');

  // Restart / panggil backfill lagi -> idempoten, tidak boleh kirim ulang walaupun > 60 detik atau job failed/cancelled
  const res2 = await emailNotifications.backfillPendingFriendRequests({ triggeredBy: 'test_restart' });
  assert.equal(res2.enqueued, 0);
  assert.ok(res2.alreadyQueued >= 1);
  assert.equal(transport.memoryOutbox.length, 1);

  // Bila job tersebut sempat gagal lalu dipanggil backfill lagi, tetap tidak menggandakan job (pakai manual resend di CMS)
  socialStore.acceptFriend(uB.user.id, uA.user.id);
  const uD = await db.registerUser({
    username: 'bf_failed_target',
    email: 'bf_failed@playgo.test',
    password: 'Password#123',
    name: 'Backfill Failed Target'
  });
  socialStore.requestFriend(uA.user.id, uD.user.username);
  emailQueue.resetForTests();
  transport.setMemoryBehavior(() => {
    const err = new Error('550 Hard bounce');
    err.permanent = true;
    throw err;
  });
  const resFailed = await emailNotifications.backfillPendingFriendRequests({ triggeredBy: 'test_failed_1' });
  assert.equal(resFailed.enqueued, 1);
  emailQueue.startWorker();
  await emailQueue.waitUntilIdle(1500);
  assert.equal(emailQueue.getJob(resFailed.ids[0]).status, 'failed');

  transport.setMemoryBehavior(null);
  const resAfterFail = await emailNotifications.backfillPendingFriendRequests({ triggeredBy: 'test_failed_2' });
  assert.equal(resAfterFail.enqueued, 0, 'request yang job-nya failed tidak boleh diduplikasi backfill');
});

test('transport menormalkan header anti-spam & resendJob me-refresh template terbaru', async () => {
  emailQueue.resetForTests();
  const prevFrom = process.env.EMAIL_FROM;
  const prevSmtpUser = process.env.SMTP_USER;
  const prevReplyTo = process.env.EMAIL_REPLY_TO;
  process.env.EMAIL_FROM = 'noreply@devgate.my.id';
  process.env.SMTP_USER = 'noreply@devgate.my.id';
  delete process.env.EMAIL_REPLY_TO;

  try {
    transport.setMemoryBehavior(() => {
      const err = new Error('550 Temporary block');
      err.permanent = true;
      throw err;
    });

    const enq = emailQueue.enqueue({
      type: 'friend_request',
      toEmail: 'uji@playgo.test',
      payload: {
        requesterName: 'Andi',
        requesterUsername: 'andi_ok',
        recipientName: 'Budi'
      }
    });
    assert.equal(enq.enqueued, true);

    emailQueue.startWorker();
    await emailQueue.waitUntilIdle(1500);
    assert.equal(emailQueue.getJob(enq.job.id).status, 'failed');

    // Simulasikan konten job lama tanpa logo sebelum resend manual
    transport.setMemoryBehavior(null);
    const resendRes = await emailQueue.resendJob(enq.job.id, { adminUsername: 'idan', immediate: true });
    assert.equal(resendRes.ok, true);
    assert.equal(resendRes.sent, true);
    assert.equal(resendRes.job.payload.logoUrl, 'https://playgo.devgate.my.id/playgo-logo.jpg');
    assert.equal(resendRes.job.payload.platformUrl, 'https://playgo.devgate.my.id');
    assert.ok(resendRes.job.html.includes('https://playgo.devgate.my.id/playgo-logo.jpg'));

    const sentMail = transport.memoryOutbox[transport.memoryOutbox.length - 1];
    assert.equal(sentMail.from, '"PlayGo" <noreply@devgate.my.id>');
    assert.equal(sentMail.replyTo, '"PlayGo" <noreply@devgate.my.id>');
    assert.ok(sentMail.messageId.endsWith('@devgate.my.id>'));
    assert.equal(sentMail.envelope.from, 'noreply@devgate.my.id');
    assert.equal(sentMail.envelope.to, 'uji@playgo.test');
    assert.equal(sentMail.headers['Auto-Submitted'], 'auto-generated');
    assert.equal(sentMail.headers['X-Auto-Response-Suppress'], 'OOF, AutoReply');
    assert.equal(sentMail.headers['X-Entity-Ref-ID'], enq.job.id);
  } finally {
    if (prevFrom === undefined) delete process.env.EMAIL_FROM;
    else process.env.EMAIL_FROM = prevFrom;
    if (prevSmtpUser === undefined) delete process.env.SMTP_USER;
    else process.env.SMTP_USER = prevSmtpUser;
    if (prevReplyTo === undefined) delete process.env.EMAIL_REPLY_TO;
    else process.env.EMAIL_REPLY_TO = prevReplyTo;
  }
});
