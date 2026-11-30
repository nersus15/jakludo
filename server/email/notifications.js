'use strict';

// Penghubung event sosial (permintaan pertemanan & penerimaan pertemanan) ke antrean email.
// Kegagalan di sini tidak boleh memblokir operasi utama pertemanan di aplikasi.

const db = require('../db');
const emailQueue = require('./queue');
const templates = require('./templates');

function notifyFriendRequest({
  requesterId,
  targetUserId,
  createdAt = null,
  dedupePermanent = false,
  source = 'realtime'
}) {
  try {
    const requester = db.findUserById(requesterId);
    const target = db.findUserById(targetUserId);
    if (!requester || !target || !target.email) {
      return { skipped: true, reason: !target?.email ? 'target_no_email' : 'user_not_found' };
    }
    const platformUrl = templates.publicBaseUrl();
    const logoUrl = templates.resolveLogoUrl({}, platformUrl);
    const ts = Number(createdAt);
    const dedupeKey = Number.isFinite(ts) && ts > 0
      ? `friend_request:${requester.id}:${target.id}:${ts}`
      : `friend_request:${requester.id}:${target.id}`;
    return emailQueue.enqueue({
      type: 'friend_request',
      toEmail: target.email,
      toUserId: target.id,
      toName: target.name || target.username || '',
      dedupeKey,
      dedupePermanent,
      payload: {
        requesterId: requester.id,
        requesterName: requester.name || requester.username || 'Pemain',
        requesterUsername: requester.username || '',
        recipientName: target.name || target.username || 'Pemain',
        recipientUsername: target.username || '',
        platformUrl,
        logoUrl,
        source
      }
    });
  } catch (err) {
    console.error('[EMAIL NOTIFY friend_request]', err.message);
    return { error: err.message };
  }
}

function notifyFriendAccepted({ accepterId, requesterId }) {
  try {
    const accepter = db.findUserById(accepterId);
    const requester = db.findUserById(requesterId);
    if (!accepter || !requester || !requester.email) {
      return { skipped: true, reason: !requester?.email ? 'requester_no_email' : 'user_not_found' };
    }
    const platformUrl = templates.publicBaseUrl();
    const logoUrl = templates.resolveLogoUrl({}, platformUrl);
    return emailQueue.enqueue({
      type: 'friend_accepted',
      toEmail: requester.email,
      toUserId: requester.id,
      toName: requester.name || requester.username || '',
      dedupeKey: `friend_accepted:${requester.id}:${accepter.id}`,
      payload: {
        accepterId: accepter.id,
        accepterName: accepter.name || accepter.username || 'Temanmu',
        accepterUsername: accepter.username || '',
        recipientName: requester.name || requester.username || 'Pemain',
        recipientUsername: requester.username || '',
        platformUrl,
        logoUrl
      }
    });
  } catch (err) {
    console.error('[EMAIL NOTIFY friend_accepted]', err.message);
    return { error: err.message };
  }
}

// Antrekan notifikasi email untuk permintaan pertemanan berstatus 'pending' yang sudah ada (existing).
// Idempoten: memakai dedupe_key permanen (legacy & exact timestamp) agar tidak mengirim ulang dua kali
// saat server restart maupun ketika dipicu lagi oleh admin.
async function backfillPendingFriendRequests({ triggeredBy = 'startup' } = {}) {
  const socialStore = require('../social/store');
  const pending = socialStore.listAllPendingFriendRequests();
  const existingKeys = await emailQueue.loadExistingDedupeKeys('friend_request');

  let enqueued = 0;
  let alreadyQueued = 0;
  let skippedNoEmail = 0;
  const ids = [];

  for (const item of pending) {
    const legacyKey = `friend_request:${item.requesterId}:${item.targetUserId}`;
    const exactKey = item.createdAt > 0
      ? `friend_request:${item.requesterId}:${item.targetUserId}:${item.createdAt}`
      : legacyKey;

    if (existingKeys.has(legacyKey) || existingKeys.has(exactKey)) {
      alreadyQueued++;
      continue;
    }

    const res = notifyFriendRequest({
      requesterId: item.requesterId,
      targetUserId: item.targetUserId,
      createdAt: item.createdAt,
      dedupePermanent: true,
      source: 'backfill'
    });

    if (res?.enqueued && res.job) {
      enqueued++;
      ids.push(res.job.id);
      existingKeys.add(exactKey);
    } else if (res?.deduped) {
      alreadyQueued++;
      existingKeys.add(exactKey);
    } else if (res?.skipped) {
      skippedNoEmail++;
    }
  }

  if (enqueued > 0) {
    console.log(`[EMAIL BACKFILL] ${enqueued} permintaan pertemanan lama masuk antrean email (pemicu: ${triggeredBy}).`);
  }

  return {
    totalPending: pending.length,
    enqueued,
    alreadyQueued,
    skippedNoEmail,
    ids
  };
}

module.exports = {
  notifyFriendRequest,
  notifyFriendAccepted,
  backfillPendingFriendRequests
};
