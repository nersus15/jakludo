'use strict';

// Seeder & CLI resmi kampanye Weekly Rewards periode 2 Desember 2026 – 9 Desember 2026 (WIB)
// serta pemicu Email Blast ke seluruh pemain terdaftar.
//
// Penggunaan CLI:
//   node server/weeklyRewards/seeder.js                     # Seed/aktifkan kampanye 2–9 Des 2026 saja
//   node server/weeklyRewards/seeder.js --dry-run           # Pratinjau email blast & jumlah penerima
//   node server/weeklyRewards/seeder.js --test-email=a@b.c  # Kirim 1 email uji coba
//   node server/weeklyRewards/seeder.js --blast             # Seed + kirim email blast ke semua pemain

const { loadDotEnv } = require('../core/config/env');
const coreDb = require('../core/db');
// Muat .env sebelum modul mana pun membaca process.env (DATA_DIR dihitung saat require).
loadDotEnv();
const { createDefaultCampaignConfig } = require('./defaults');
const weeklyRewardsStore = require('./store');

const DEC_2026_CAMPAIGN_ID = 'camp_weekly_dec_2026';
const DEC_2026_START_AT = '2026-12-02T00:00:00+07:00';
const DEC_2026_END_AT = '2026-12-09T23:59:59+07:00';
const DEC_2026_NAME = 'PlayGo Weekly Rewards · Edisi 2–9 Desember 2026';
const DEC_2026_DESCRIPTION =
  'Putar Daily Roulette setiap hari, tuntaskan Login Streak 7 hari (2–9 Desember 2026), dan buka Weekly Mystery Box berhadiah Coins, Diamonds & Skin JakLudo.';

async function seedWeeklyRewardsDec2026Campaign({
  adminUser = { id: 'seeder', username: 'seeder' },
  deactivateDefault = true
} = {}) {
  const existing = weeklyRewardsStore.getCampaignById(DEC_2026_CAMPAIGN_ID);
  if (existing) {
    if (deactivateDefault) {
      const defCamp = weeklyRewardsStore.getCampaignById('camp_weekly_default');
      if (defCamp && defCamp.manualStatus === 'active') {
        await weeklyRewardsStore.setCampaignManualStatus('camp_weekly_default', 'ended', adminUser);
      }
    }
    return { created: false, campaign: existing };
  }

  const baseConfig = createDefaultCampaignConfig();
  baseConfig.eventName = DEC_2026_NAME;
  baseConfig.eventDescription = DEC_2026_DESCRIPTION;

  await weeklyRewardsStore.createCampaign(
    {
      id: DEC_2026_CAMPAIGN_ID,
      name: DEC_2026_NAME,
      description: DEC_2026_DESCRIPTION,
      timezone: 'Asia/Jakarta',
      startAt: DEC_2026_START_AT,
      endAt: DEC_2026_END_AT,
      dailyResetTime: '00:00',
      weeklyStartDay: 3, // Rabu (2 Desember 2026)
      weeklyEndDay: 2,   // Selasa/Rabu (9 Desember 2026)
      recurringEnabled: false,
      recurringConfig: { periodLabel: '2 Desember 2026 – 9 Desember 2026' },
      allowOverlapClaims: false,
      draftConfig: baseConfig
    },
    adminUser
  );

  const pub = await weeklyRewardsStore.publishCampaign(
    DEC_2026_CAMPAIGN_ID,
    {
      notes: 'Seeder kampanye resmi periode 2–9 Desember 2026 (WIB)',
      activateStatus: 'active'
    },
    adminUser
  );

  if (deactivateDefault) {
    const defCamp = weeklyRewardsStore.getCampaignById('camp_weekly_default');
    if (defCamp && defCamp.manualStatus === 'active') {
      await weeklyRewardsStore.setCampaignManualStatus('camp_weekly_default', 'ended', adminUser);
    }
  }

  return { created: true, campaign: pub.campaign, version: pub.version };
}

async function runCli() {
  if (process.env.NODE_ENV !== 'test') {
    loadDotEnv();
  }
  const args = process.argv.slice(2);
  const dryRun = args.includes('--dry-run');
  const shouldBlast = args.includes('--blast');
  const testArg = args.find(a => a.startsWith('--test-email='));
  const testEmail = testArg ? testArg.slice('--test-email='.length).trim() : '';

  const db = require('../db');
  const emailQueue = require('../email/queue');
  const emailNotifications = require('../email/notifications');

  await db.init(process.env.NODE_ENV === 'test' ? { env: {} } : {});

  const seeded = await seedWeeklyRewardsDec2026Campaign();
  console.log(
    `[SEEDER] Kampanye ${seeded.campaign.id} (${seeded.created ? 'dibuat & dipublikasikan' : 'sudah ada'}) | status efektif: ${seeded.campaign.effectiveStatus} | periode: ${DEC_2026_START_AT} s/d ${DEC_2026_END_AT}`
  );

  if (dryRun || testEmail || shouldBlast) {
    const blastRes = await emailNotifications.enqueueWeeklyRewardsBlast({
      campaign: seeded.campaign,
      triggeredBy: 'cli_seeder',
      dryRun,
      testEmail
    });
    console.log('[EMAIL BLAST]', JSON.stringify({ ...blastRes, preview: blastRes.preview ? { subject: blastRes.preview.subject } : undefined }, null, 2));

    if (!dryRun && (blastRes.enqueued || 0) > 0) {
      emailQueue.startWorker();
      await emailQueue.processDue();
      await new Promise(resolve => setTimeout(resolve, 1200));
    }
  }

  await coreDb.close();
}

if (require.main === module) {
  runCli().catch(err => {
    console.error('[SEEDER FATAL]', err);
    process.exit(1);
  });
}

module.exports = {
  DEC_2026_CAMPAIGN_ID,
  DEC_2026_START_AT,
  DEC_2026_END_AT,
  DEC_2026_NAME,
  DEC_2026_DESCRIPTION,
  seedWeeklyRewardsDec2026Campaign
};
