'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const {
  MOODS,
  HUNGER_THRESHOLD,
  THIRST_THRESHOLD,
  HUNGER_DECAY_MINUTES,
  THIRST_DECAY_MINUTES,
  HAPPINESS_DECAY_MINUTES,
  CARE_COOLDOWN_SECONDS,
  CARE_ITEMS,
  AFFECTION_MILESTONES,
  EVOLUTION_STAGES,
  DEFAULT_SETTINGS,
  DEFAULT_SPECIES,
  DEFAULT_LOCATIONS,
  DEFAULT_ITEMS,
  DEFAULT_RECIPES,
  DEFAULT_MEMORY_TEMPLATES,
  DEFAULT_HABITATS,
  DEFAULT_SHOP_ITEMS,
  DEFAULT_REWARDS,
  xpRequiredForLevel,
  resolveMilestoneForAffection,
  resolveEvolutionProgress,
  generateEchoDialogue,
  generateCareDialogue
} = require('./defaults');

const DATA_DIR = process.env.JAKLUDO_DATA_DIR || path.join(__dirname, '..', 'data');
const LOCAL_ECHO_FILE = path.join(DATA_DIR, 'echo-state.json');

const coreDb = require('../core/db');
const leaderboard = require('../modules/leaderboard');

function getDb() {
  return require('../db');
}

function getPool() {
  return typeof coreDb.getPool === 'function' ? coreDb.getPool() : null;
}

function getEconomyStore() {
  return require('../economy/store');
}

function cloneJson(value) {
  return JSON.parse(JSON.stringify(value));
}

function makeError(status, message, extra = {}) {
  const err = new Error(message);
  err.status = status;
  Object.assign(err, extra);
  return err;
}

const userLocks = new Map();
function withUserLock(userId, fn) {
  const key = `echo:${userId}`;
  const prev = userLocks.get(key) || Promise.resolve();
  const next = prev.catch(() => {}).then(() => fn());
  const marker = next.catch(() => {});
  userLocks.set(key, marker);
  marker.finally(() => {
    if (userLocks.get(key) === marker) userLocks.delete(key);
  });
  return next;
}

// Format WIB (UTC+7) YYYY-MM-DD dan ISO week YYYY-Www untuk hadiah harian/mingguan berbasis waktu server
function getWibDateKey(nowMs = Date.now()) {
  const wib = new Date(nowMs + 7 * 3600 * 1000);
  return wib.toISOString().slice(0, 10);
}

function getWibWeekKey(nowMs = Date.now()) {
  const wib = new Date(nowMs + 7 * 3600 * 1000);
  const d = new Date(Date.UTC(wib.getUTCFullYear(), wib.getUTCMonth(), wib.getUTCDate()));
  const dayNum = d.getUTCDay() || 7;
  d.setUTCDate(d.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
  const weekNo = Math.ceil(((d - yearStart) / 86400000 + 1) / 7);
  return `${d.getUTCFullYear()}-W${String(weekNo).padStart(2, '0')}`;
}

const state = {
  settings: cloneJson(DEFAULT_SETTINGS),
  species: new Map(),
  locations: new Map(),
  items: new Map(),
  recipes: new Map(),
  memoryTemplates: new Map(),
  habitats: new Map(),
  shopItems: new Map(),
  rewards: new Map(),

  players: new Map(),         // userId -> player row
  companions: new Map(),      // companionId -> companion row
  relationships: new Map(),   // `${companionId}|${milestoneKey}` -> relationship row
  explorations: new Map(),    // explorationId -> exploration row
  explorationsByIdem: new Map(),
  memories: new Map(),        // memoryId -> memory row
  inventory: new Map(),       // userId -> Map<itemId, quantity>
  unlocks: new Map(),         // userId -> Map<shopItemId, unlockRow>
  customizations: new Map(),  // userId -> customization row
  purchases: [],              // purchase rows
  purchasesByIdem: new Map(),
  interactions: [],           // interaction log rows
  rewardClaims: [],           // reward claim rows
  rewardClaimsByIdem: new Map()
};

function seedCatalogs() {
  if (state.species.size === 0) {
    for (const s of DEFAULT_SPECIES) state.species.set(s.id, cloneJson(s));
  }
  if (state.locations.size === 0) {
    for (const loc of DEFAULT_LOCATIONS) state.locations.set(loc.id, cloneJson(loc));
  }
  if (state.items.size === 0) {
    for (const it of DEFAULT_ITEMS) state.items.set(it.id, cloneJson(it));
  }
  if (state.recipes.size === 0) {
    for (const r of DEFAULT_RECIPES) state.recipes.set(r.id, cloneJson(r));
  }
  if (state.memoryTemplates.size === 0) {
    for (const m of DEFAULT_MEMORY_TEMPLATES) state.memoryTemplates.set(m.id, cloneJson(m));
  }
  if (state.habitats.size === 0) {
    for (const h of DEFAULT_HABITATS) state.habitats.set(h.id, cloneJson(h));
  }
  if (state.shopItems.size === 0) {
    for (const si of DEFAULT_SHOP_ITEMS) state.shopItems.set(si.id, cloneJson(si));
  }
  if (state.rewards.size === 0) {
    for (const rw of DEFAULT_REWARDS) state.rewards.set(rw.id, cloneJson(rw));
  }
}

function persistLocalFallback() {
  if (getPool()) return;
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    const invDump = {};
    for (const [uid, m] of state.inventory.entries()) {
      invDump[uid] = Object.fromEntries(m.entries());
    }
    const unlockDump = {};
    for (const [uid, m] of state.unlocks.entries()) {
      unlockDump[uid] = Array.from(m.values());
    }
    const dump = {
      settings: state.settings,
      species: Array.from(state.species.values()),
      locations: Array.from(state.locations.values()),
      items: Array.from(state.items.values()),
      recipes: Array.from(state.recipes.values()),
      memoryTemplates: Array.from(state.memoryTemplates.values()),
      habitats: Array.from(state.habitats.values()),
      shopItems: Array.from(state.shopItems.values()),
      rewards: Array.from(state.rewards.values()),
      players: Array.from(state.players.values()),
      companions: Array.from(state.companions.values()),
      relationships: Array.from(state.relationships.values()),
      explorations: Array.from(state.explorations.values()),
      memories: Array.from(state.memories.values()),
      inventory: invDump,
      unlocks: unlockDump,
      customizations: Array.from(state.customizations.values()),
      purchases: state.purchases,
      interactions: state.interactions.slice(-500),
      rewardClaims: state.rewardClaims
    };
    fs.writeFileSync(LOCAL_ECHO_FILE, JSON.stringify(dump));
  } catch (err) {
    console.warn('[ECHO LOCAL PERSIST]', err.message);
  }
}

function clearRuntimeMaps() {
  state.settings = cloneJson(DEFAULT_SETTINGS);
  state.species.clear();
  state.locations.clear();
  state.items.clear();
  state.recipes.clear();
  state.memoryTemplates.clear();
  state.habitats.clear();
  state.shopItems.clear();
  state.rewards.clear();
  state.players.clear();
  state.companions.clear();
  state.relationships.clear();
  state.explorations.clear();
  state.explorationsByIdem.clear();
  state.memories.clear();
  state.inventory.clear();
  state.unlocks.clear();
  state.customizations.clear();
  state.purchases = [];
  state.purchasesByIdem.clear();
  state.interactions = [];
  state.rewardClaims = [];
  state.rewardClaimsByIdem.clear();
}

function bootstrapLocalState() {
  clearRuntimeMaps();
  if (fs.existsSync(LOCAL_ECHO_FILE)) {
    try {
      const dump = JSON.parse(fs.readFileSync(LOCAL_ECHO_FILE, 'utf8'));
      if (dump.settings) state.settings = { ...cloneJson(DEFAULT_SETTINGS), ...dump.settings };
      for (const s of dump.species || []) state.species.set(s.id, s);
      for (const loc of dump.locations || []) state.locations.set(loc.id, loc);
      for (const it of dump.items || []) state.items.set(it.id, it);
      for (const r of dump.recipes || []) state.recipes.set(r.id, r);
      for (const m of dump.memoryTemplates || []) state.memoryTemplates.set(m.id, m);
      for (const h of dump.habitats || []) state.habitats.set(h.id, h);
      for (const si of dump.shopItems || []) state.shopItems.set(si.id, si);
      for (const rw of dump.rewards || []) state.rewards.set(rw.id, rw);
      for (const p of dump.players || []) state.players.set(p.userId, p);
      for (const c of dump.companions || []) state.companions.set(c.id, c);
      for (const rel of dump.relationships || []) state.relationships.set(`${rel.companionId}|${rel.milestoneKey}`, rel);
      for (const ex of dump.explorations || []) {
        state.explorations.set(ex.id, ex);
        if (ex.idempotencyKey) state.explorationsByIdem.set(ex.idempotencyKey, ex);
      }
      for (const mem of dump.memories || []) state.memories.set(mem.id, mem);
      for (const [uid, invObj] of Object.entries(dump.inventory || {})) {
        const m = new Map();
        for (const [iid, qty] of Object.entries(invObj || {})) m.set(iid, Number(qty || 0));
        state.inventory.set(uid, m);
      }
      for (const [uid, list] of Object.entries(dump.unlocks || {})) {
        const m = new Map();
        for (const u of list || []) m.set(u.shopItemId, u);
        state.unlocks.set(uid, m);
      }
      for (const cu of dump.customizations || []) state.customizations.set(cu.userId, cu);
      for (const pur of dump.purchases || []) {
        state.purchases.push(pur);
        if (pur.idempotencyKey) state.purchasesByIdem.set(pur.idempotencyKey, pur);
      }
      state.interactions = dump.interactions || [];
      for (const rc of dump.rewardClaims || []) {
        state.rewardClaims.push(rc);
        if (rc.idempotencyKey) state.rewardClaimsByIdem.set(rc.idempotencyKey, rc);
      }
    } catch (err) {
      console.warn('[ECHO BOOTSTRAP]', err.message);
    }
  }
  seedCatalogs();
}

bootstrapLocalState();

function resetForTests() {
  clearRuntimeMaps();
  seedCatalogs();
}

async function execPg(query, params = []) {
  const pool = getPool();
  if (!pool) return null;
  return pool.query(query, params);
}

async function hydrateFromPostgres() {
  const pool = getPool();
  if (!pool) return;
  try {
    clearRuntimeMaps();
    const setRes = await pool.query('SELECT * FROM echo_game_settings WHERE id = 1');
    if (setRes.rows[0]) {
      const r = setRes.rows[0];
      state.settings = {
        enabled: Boolean(r.enabled),
        xpMultiplier: Number(r.xp_multiplier || 1),
        affectionMultiplier: Number(r.affection_multiplier || 1),
        maxActiveExplorations: Number(r.max_active_explorations || 1),
        talkCooldownSeconds: Number(r.talk_cooldown_seconds ?? 20),
        playCooldownSeconds: Number(r.play_cooldown_seconds ?? 60),
        walkCooldownSeconds: Number(r.walk_cooldown_seconds ?? 120),
        observeCooldownSeconds: Number(r.observe_cooldown_seconds ?? 15),
        giftCoinsCost: Number(r.gift_coins_cost ?? 100),
        seasonalEventActive: Boolean(r.seasonal_event_active),
        seasonalEventName: r.seasonal_event_name || 'Winter Lantern Memories',
        updatedAt: r.updated_at ? new Date(r.updated_at).toISOString() : new Date().toISOString(),
        updatedBy: r.updated_by || null
      };
    }

    const spRes = await pool.query('SELECT * FROM echo_species ORDER BY sort_order ASC, id ASC');
    for (const r of spRes.rows) {
      state.species.set(r.id, {
        id: r.id,
        name: r.name,
        title: r.title,
        personality: r.personality,
        element: r.element,
        rarity: r.rarity,
        description: r.description,
        lore: r.lore,
        discoveryLocationId: r.discovery_location_id || null,
        discoveryHint: r.discovery_hint || '',
        discoveryCondition: r.discovery_condition || {},
        isStarter: Boolean(r.is_starter),
        accentColor: r.accent_color || '#A78BFA',
        illustrationKey: r.illustration_key || r.id,
        customImageUrl: r.custom_image_url || '',
        isActive: Boolean(r.is_active),
        deletedAt: r.deleted_at ? new Date(r.deleted_at).toISOString() : null,
        sortOrder: Number(r.sort_order || 0)
      });
    }

    const locRes = await pool.query('SELECT * FROM echo_locations ORDER BY sort_order ASC, id ASC');
    for (const r of locRes.rows) {
      state.locations.set(r.id, {
        id: r.id,
        name: r.name,
        description: r.description,
        themeKey: r.theme_key,
        costCoins: Number(r.cost_coins),
        durationSeconds: Number(r.duration_seconds),
        minLevel: Number(r.min_level),
        minAffection: Number(r.min_affection),
        rewardCoinsMin: Number(r.reward_coins_min),
        rewardCoinsMax: Number(r.reward_coins_max),
        rewardXp: Number(r.reward_xp),
        rewardAffection: Number(r.reward_affection),
        rewardPool: Array.isArray(r.reward_pool) ? r.reward_pool : [],
        memoryTemplateId: r.memory_template_id || null,
        discoverableSpeciesId: r.discoverable_species_id || null,
        discoveryChance: Number(r.discovery_chance || 0),
        isActive: Boolean(r.is_active),
        deletedAt: r.deleted_at ? new Date(r.deleted_at).toISOString() : null,
        sortOrder: Number(r.sort_order || 0)
      });
    }

    const itemRes = await pool.query('SELECT * FROM echo_items ORDER BY sort_order ASC, id ASC');
    for (const r of itemRes.rows) {
      state.items.set(r.id, {
        id: r.id,
        name: r.name,
        description: r.description,
        category: r.category,
        rarity: r.rarity,
        iconKey: r.icon_key,
        affectionBonus: Number(r.affection_bonus),
        xpBonus: Number(r.xp_bonus),
        sellCoins: Number(r.sell_coins),
        isGiftable: Boolean(r.is_giftable),
        isActive: Boolean(r.is_active),
        sortOrder: Number(r.sort_order || 0)
      });
    }

    const recRes = await pool.query('SELECT * FROM echo_crafting_recipes ORDER BY sort_order ASC, id ASC');
    for (const r of recRes.rows) {
      state.recipes.set(r.id, {
        id: r.id,
        name: r.name,
        description: r.description,
        resultType: r.result_type,
        resultId: r.result_id,
        resultQuantity: Number(r.result_quantity),
        minLevel: Number(r.min_level),
        ingredients: Array.isArray(r.ingredients) ? r.ingredients : [],
        isActive: Boolean(r.is_active),
        sortOrder: Number(r.sort_order || 0)
      });
    }

    const tplRes = await pool.query('SELECT * FROM echo_memory_templates ORDER BY sort_order ASC, id ASC');
    for (const r of tplRes.rows) {
      state.memoryTemplates.set(r.id, {
        id: r.id,
        title: r.title,
        description: r.description,
        category: r.category,
        rarity: r.rarity,
        triggerType: r.trigger_type,
        triggerRef: r.trigger_ref || null,
        relatedLocationId: r.related_location_id || null,
        artKey: r.art_key,
        customImageUrl: r.custom_image_url || '',
        isSeasonal: Boolean(r.is_seasonal),
        isActive: Boolean(r.is_active),
        sortOrder: Number(r.sort_order || 0)
      });
    }

    const habRes = await pool.query('SELECT * FROM echo_habitats ORDER BY sort_order ASC, id ASC');
    for (const r of habRes.rows) {
      state.habitats.set(r.id, {
        id: r.id,
        name: r.name,
        description: r.description,
        themeKey: r.theme_key,
        isDefault: Boolean(r.is_default),
        isActive: Boolean(r.is_active),
        sortOrder: Number(r.sort_order || 0)
      });
    }

    const shopRes = await pool.query('SELECT * FROM echo_shop_items ORDER BY sort_order ASC, id ASC');
    for (const r of shopRes.rows) {
      state.shopItems.set(r.id, {
        id: r.id,
        name: r.name,
        description: r.description,
        category: r.category,
        subSlot: r.sub_slot,
        currency: r.currency,
        price: Number(r.price),
        rarity: r.rarity,
        previewKey: r.preview_key,
        customImageUrl: r.custom_image_url || '',
        metadata: r.metadata || {},
        isFeatured: Boolean(r.is_featured),
        isActive: Boolean(r.is_active),
        sortOrder: Number(r.sort_order || 0)
      });
    }

    const rwRes = await pool.query('SELECT * FROM echo_daily_rewards ORDER BY sort_order ASC, id ASC');
    for (const r of rwRes.rows) {
      state.rewards.set(r.id, {
        id: r.id,
        rewardScope: r.reward_scope,
        dayIndex: Number(r.day_index),
        title: r.title,
        description: r.description,
        rewardType: r.reward_type,
        rewardRef: r.reward_ref || null,
        quantity: Number(r.quantity),
        isActive: Boolean(r.is_active),
        sortOrder: Number(r.sort_order || 0)
      });
    }

    const plRes = await pool.query('SELECT * FROM echo_players');
    for (const r of plRes.rows) {
      state.players.set(r.user_id, {
        userId: r.user_id,
        onboarded: Boolean(r.onboarded),
        primaryCompanionId: r.primary_companion_id || null,
        soundEnabled: Boolean(r.sound_enabled),
        animationsEnabled: Boolean(r.animations_enabled),
        lastActiveDate: r.last_active_date || null,
        dailyStreak: Number(r.daily_streak || 0),
        totalExplorations: Number(r.total_explorations || 0),
        totalMemories: Number(r.total_memories || 0),
        createdAt: new Date(r.created_at).toISOString(),
        updatedAt: new Date(r.updated_at).toISOString()
      });
    }

    const cmpRes = await pool.query('SELECT * FROM echo_player_companions');
    for (const r of cmpRes.rows) {
      state.companions.set(r.id, {
        id: r.id,
        userId: r.user_id,
        speciesId: r.species_id,
        name: r.name,
        isPrimary: Boolean(r.is_primary),
        level: Number(r.level),
        xp: Number(r.xp),
        affection: Number(r.affection),
        milestoneKey: r.milestone_key,
        energy: Number(r.energy),
        maxEnergy: Number(r.max_energy),
        hunger: Number(r.hunger ?? 70),
        thirst: Number(r.thirst ?? 75),
        happiness: Number(r.happiness ?? 75),
        evolutionStage: Number(r.evolution_stage || 1),
        mood: r.mood,
        equippedOutfitId: r.equipped_outfit_id || null,
        equippedAccessoryId: r.equipped_accessory_id || null,
        equippedAnimationId: r.equipped_animation_id || null,
        discoverySource: r.discovery_source || 'onboarding',
        lastEnergyAt: r.last_energy_at ? new Date(r.last_energy_at).toISOString() : new Date().toISOString(),
        lastHungerAt: r.last_hunger_at ? new Date(r.last_hunger_at).toISOString() : new Date().toISOString(),
        lastThirstAt: r.last_thirst_at ? new Date(r.last_thirst_at).toISOString() : new Date().toISOString(),
        lastHappinessAt: r.last_happiness_at ? new Date(r.last_happiness_at).toISOString() : new Date().toISOString(),
        lastFeedAt: r.last_feed_at ? new Date(r.last_feed_at).toISOString() : null,
        lastDrinkAt: r.last_drink_at ? new Date(r.last_drink_at).toISOString() : null,
        lastEvolvedAt: r.last_evolved_at ? new Date(r.last_evolved_at).toISOString() : null,
        lastTalkAt: r.last_talk_at ? new Date(r.last_talk_at).toISOString() : null,
        lastPlayAt: r.last_play_at ? new Date(r.last_play_at).toISOString() : null,
        lastWalkAt: r.last_walk_at ? new Date(r.last_walk_at).toISOString() : null,
        lastObserveAt: r.last_observe_at ? new Date(r.last_observe_at).toISOString() : null,
        lastGiftAt: r.last_gift_at ? new Date(r.last_gift_at).toISOString() : null,
        discoveredAt: new Date(r.discovered_at).toISOString(),
        createdAt: new Date(r.created_at).toISOString(),
        updatedAt: new Date(r.updated_at).toISOString()
      });
    }

    const relRes = await pool.query('SELECT * FROM echo_companion_relationships');
    for (const r of relRes.rows) {
      state.relationships.set(`${r.companion_id}|${r.milestone_key}`, {
        id: r.id,
        userId: r.user_id,
        companionId: r.companion_id,
        milestoneKey: r.milestone_key,
        milestoneLabel: r.milestone_label,
        affectionAtUnlock: Number(r.affection_at_unlock || 0),
        unlockedAt: new Date(r.unlocked_at).toISOString()
      });
    }

    const expRes = await pool.query('SELECT * FROM echo_explorations ORDER BY created_at DESC LIMIT 2000');
    for (const r of expRes.rows) {
      const ex = {
        id: r.id,
        userId: r.user_id,
        companionId: r.companion_id,
        locationId: r.location_id,
        costCoins: Number(r.cost_coins),
        status: r.status,
        startedAt: new Date(r.started_at).toISOString(),
        endsAt: new Date(r.ends_at).toISOString(),
        claimedAt: r.claimed_at ? new Date(r.claimed_at).toISOString() : null,
        rewardsGranted: r.rewards_granted || {},
        memoryId: r.memory_id || null,
        idempotencyKey: r.idempotency_key || null,
        createdAt: new Date(r.created_at).toISOString()
      };
      state.explorations.set(ex.id, ex);
      if (ex.idempotencyKey) state.explorationsByIdem.set(ex.idempotencyKey, ex);
    }

    const memRes = await pool.query('SELECT * FROM echo_memories ORDER BY created_at DESC');
    for (const r of memRes.rows) {
      state.memories.set(r.id, {
        id: r.id,
        userId: r.user_id,
        companionId: r.companion_id || null,
        speciesId: r.species_id || null,
        templateId: r.template_id || null,
        locationId: r.location_id || null,
        title: r.title,
        description: r.description,
        category: r.category,
        rarity: r.rarity,
        artKey: r.art_key,
        isFavorite: Boolean(r.is_favorite),
        metadata: r.metadata || {},
        createdAt: new Date(r.created_at).toISOString()
      });
    }

    const invRes = await pool.query('SELECT * FROM echo_player_inventory');
    for (const r of invRes.rows) {
      if (!state.inventory.has(r.user_id)) state.inventory.set(r.user_id, new Map());
      state.inventory.get(r.user_id).set(r.item_id, Number(r.quantity || 0));
    }

    const unlRes = await pool.query('SELECT * FROM echo_player_unlocks');
    for (const r of unlRes.rows) {
      if (!state.unlocks.has(r.user_id)) state.unlocks.set(r.user_id, new Map());
      state.unlocks.get(r.user_id).set(r.shop_item_id, {
        userId: r.user_id,
        shopItemId: r.shop_item_id,
        source: r.source,
        unlockedAt: new Date(r.unlocked_at).toISOString()
      });
    }

    const cuRes = await pool.query('SELECT * FROM echo_player_customizations');
    for (const r of cuRes.rows) {
      state.customizations.set(r.user_id, {
        userId: r.user_id,
        habitatId: r.habitat_id || 'cozy_garden',
        backgroundItemId: r.background_item_id || null,
        furnitureItemId: r.furniture_item_id || null,
        plantItemId: r.plant_item_id || null,
        decorationItemId: r.decoration_item_id || null,
        lightingItemId: r.lighting_item_id || null,
        weatherItemId: r.weather_item_id || null,
        memoryThemeId: r.memory_theme_id || null,
        memoryFrameId: r.memory_frame_id || null,
        updatedAt: new Date(r.updated_at).toISOString()
      });
    }

    const purRes = await pool.query('SELECT * FROM echo_purchases ORDER BY created_at DESC LIMIT 2000');
    for (const r of purRes.rows) {
      const p = {
        id: r.id,
        userId: r.user_id,
        shopItemId: r.shop_item_id,
        currency: r.currency,
        amount: Number(r.amount),
        walletTxId: r.wallet_tx_id || null,
        idempotencyKey: r.idempotency_key || null,
        createdAt: new Date(r.created_at).toISOString()
      };
      state.purchases.push(p);
      if (p.idempotencyKey) state.purchasesByIdem.set(p.idempotencyKey, p);
    }

    const intRes = await pool.query('SELECT * FROM echo_interactions ORDER BY created_at DESC LIMIT 500');
    state.interactions = intRes.rows
      .map(r => ({
        id: r.id,
        userId: r.user_id,
        companionId: r.companion_id,
        actionType: r.action_type,
        xpGained: Number(r.xp_gained || 0),
        affectionGained: Number(r.affection_gained || 0),
        coinsSpent: Number(r.coins_spent || 0),
        metadata: r.metadata || {},
        createdAt: new Date(r.created_at).toISOString()
      }))
      .reverse();

    const rcRes = await pool.query('SELECT * FROM echo_reward_claims ORDER BY claimed_at DESC LIMIT 2000');
    for (const r of rcRes.rows) {
      const rc = {
        id: r.id,
        userId: r.user_id,
        rewardId: r.reward_id,
        rewardScope: r.reward_scope,
        periodKey: r.period_key,
        rewardsGranted: r.rewards_granted || {},
        idempotencyKey: r.idempotency_key || null,
        claimedAt: new Date(r.claimed_at).toISOString()
      };
      state.rewardClaims.push(rc);
      if (rc.idempotencyKey) state.rewardClaimsByIdem.set(rc.idempotencyKey, rc);
    }

    seedCatalogs();
  } catch (err) {
    console.error('[ECHO HYDRATE ERROR]', err);
    seedCatalogs();
  }
}

function assertEchoEnabled() {
  if (!state.settings.enabled) {
    throw makeError(503, 'Game ECHO sedang dalam pemeliharaan sementara oleh admin.');
  }
}

function getWalletSummary(userId) {
  const db = getDb();
  const eco = getEconomyStore();
  const user = db.findUserById(userId);
  return {
    coins: leaderboard.getUserPoints(userId),
    diamonds: eco.getDiamondBalanceSync(userId),
    user: user ? db.sanitizeUser(user) : null
  };
}

function getOrCreatePlayerSync(userId, nowMs = Date.now()) {
  let player = state.players.get(userId);
  if (!player) {
    const nowIso = new Date(nowMs).toISOString();
    player = {
      userId,
      onboarded: false,
      primaryCompanionId: null,
      soundEnabled: true,
      animationsEnabled: true,
      lastActiveDate: getWibDateKey(nowMs),
      dailyStreak: 0,
      totalExplorations: 0,
      totalMemories: 0,
      createdAt: nowIso,
      updatedAt: nowIso
    };
    state.players.set(userId, player);
  }
  return player;
}

function getOrCreateCustomizationSync(userId, nowMs = Date.now()) {
  let cu = state.customizations.get(userId);
  if (!cu) {
    cu = {
      userId,
      habitatId: 'cozy_garden',
      backgroundItemId: null,
      furnitureItemId: null,
      plantItemId: null,
      decorationItemId: null,
      lightingItemId: null,
      weatherItemId: null,
      memoryThemeId: null,
      memoryFrameId: null,
      updatedAt: new Date(nowMs).toISOString()
    };
    state.customizations.set(userId, cu);
  }
  return cu;
}

function getUserCompanions(userId) {
  return Array.from(state.companions.values())
    .filter(c => c.userId === userId)
    .sort((a, b) => Number(b.isPrimary) - Number(a.isPrimary) || a.discoveredAt.localeCompare(b.discoveredAt));
}

function computeRegeneratedEnergy(comp, nowMs = Date.now()) {
  const maxE = Number(comp.maxEnergy || 100);
  const curE = Number(comp.energy ?? 100);
  if (curE >= maxE) return maxE;
  const lastMs = comp.lastEnergyAt ? new Date(comp.lastEnergyAt).getTime() : nowMs;
  const elapsedMinutes = Math.max(0, Math.floor((nowMs - lastMs) / 60000));
  return Math.min(maxE, curE + elapsedMinutes * 2);
}

function computeCurrentHunger(comp, nowMs = Date.now()) {
  const cur = Number(comp.hunger ?? 70);
  const lastMs = comp.lastHungerAt ? new Date(comp.lastHungerAt).getTime() : nowMs;
  const elapsedMinutes = Math.max(0, (nowMs - lastMs) / 60000);
  return Math.max(0, Math.min(100, cur - Math.floor(elapsedMinutes / HUNGER_DECAY_MINUTES)));
}

function computeCurrentThirst(comp, nowMs = Date.now()) {
  const cur = Number(comp.thirst ?? 75);
  const lastMs = comp.lastThirstAt ? new Date(comp.lastThirstAt).getTime() : nowMs;
  const elapsedMinutes = Math.max(0, (nowMs - lastMs) / 60000);
  return Math.max(0, Math.min(100, cur - Math.floor(elapsedMinutes / THIRST_DECAY_MINUTES)));
}

function computeCurrentHappiness(comp, nowMs = Date.now()) {
  const cur = Number(comp.happiness ?? 75);
  const lastMs = comp.lastHappinessAt ? new Date(comp.lastHappinessAt).getTime() : nowMs;
  const elapsedMinutes = Math.max(0, (nowMs - lastMs) / 60000);
  return Math.max(20, Math.min(100, cur - Math.floor(elapsedMinutes / HAPPINESS_DECAY_MINUTES)));
}

function formatCompanion(comp, nowMs = Date.now()) {
  if (!comp) return null;
  const sp = state.species.get(comp.speciesId) || DEFAULT_SPECIES[0];
  const energy = computeRegeneratedEnergy(comp, nowMs);
  const hunger = computeCurrentHunger(comp, nowMs);
  const thirst = computeCurrentThirst(comp, nowMs);
  const happiness = computeCurrentHappiness(comp, nowMs);
  const isHungry = hunger <= HUNGER_THRESHOLD;
  const isThirsty = thirst <= THIRST_THRESHOLD;
  const effectiveMood = isHungry || isThirsty ? 'sad' : comp.mood === 'sad' ? 'calm' : comp.mood;
  const xpNeeded = xpRequiredForLevel(comp.level);
  const ms = resolveMilestoneForAffection(comp.affection);
  const evoInfo = resolveEvolutionProgress(comp, nowMs);
  const relList = Array.from(state.relationships.values())
    .filter(r => r.companionId === comp.id)
    .sort((a, b) => a.unlockedAt.localeCompare(b.unlockedAt));

  return {
    ...comp,
    energy,
    hunger,
    thirst,
    happiness,
    isHungry,
    isThirsty,
    mood: effectiveMood,
    ...evoInfo,
    xpToNextLevel: xpNeeded,
    xpProgressPct: Math.min(100, Math.round((Number(comp.xp || 0) / xpNeeded) * 100)),
    species: sp,
    milestone: ms.current,
    nextMilestone: ms.next,
    affectionProgressPct: ms.next
      ? Math.min(
          100,
          Math.round(
            ((Number(comp.affection || 0) - ms.current.minAffection) /
              Math.max(1, ms.next.minAffection - ms.current.minAffection)) *
              100
          )
        )
      : 100,
    relationships: relList,
    cooldowns: buildCooldownStatus(comp, nowMs)
  };
}

function buildCooldownStatus(comp, nowMs = Date.now()) {
  const cfg = state.settings;
  const check = (iso, cdSec) => {
    if (!iso || !cdSec) return 0;
    const rem = Math.ceil((new Date(iso).getTime() + cdSec * 1000 - nowMs) / 1000);
    return Math.max(0, rem);
  };
  return {
    talk: check(comp.lastTalkAt, cfg.talkCooldownSeconds),
    play: check(comp.lastPlayAt, cfg.playCooldownSeconds),
    walk: check(comp.lastWalkAt, cfg.walkCooldownSeconds),
    observe: check(comp.lastObserveAt, cfg.observeCooldownSeconds),
    feed: check(comp.lastFeedAt, CARE_COOLDOWN_SECONDS),
    drink: check(comp.lastDrinkAt, CARE_COOLDOWN_SECONDS)
  };
}

function getPrimaryCompanionOrThrow(userId) {
  const player = state.players.get(userId);
  if (!player || !player.onboarded || !player.primaryCompanionId) {
    throw makeError(400, 'Selesaikan pengenalan ECHO terlebih dahulu sebelum beraktivitas.');
  }
  const comp = state.companions.get(player.primaryCompanionId);
  if (!comp || comp.userId !== userId) {
    throw makeError(404, 'Echo utama tidak ditemukan.');
  }
  return { player, comp };
}

async function savePlayerRow(player) {
  state.players.set(player.userId, player);
  await execPg(
    `INSERT INTO echo_players
       (user_id, onboarded, primary_companion_id, sound_enabled, animations_enabled, last_active_date, daily_streak, total_explorations, total_memories, created_at, updated_at)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)
     ON CONFLICT (user_id) DO UPDATE SET
       onboarded = EXCLUDED.onboarded,
       primary_companion_id = EXCLUDED.primary_companion_id,
       sound_enabled = EXCLUDED.sound_enabled,
       animations_enabled = EXCLUDED.animations_enabled,
       last_active_date = EXCLUDED.last_active_date,
       daily_streak = EXCLUDED.daily_streak,
       total_explorations = EXCLUDED.total_explorations,
       total_memories = EXCLUDED.total_memories,
       updated_at = EXCLUDED.updated_at`,
    [
      player.userId,
      player.onboarded,
      player.primaryCompanionId,
      player.soundEnabled,
      player.animationsEnabled,
      player.lastActiveDate,
      player.dailyStreak,
      player.totalExplorations,
      player.totalMemories,
      player.createdAt,
      player.updatedAt
    ]
  );
}

async function saveCompanionRow(comp) {
  state.companions.set(comp.id, comp);
  const hunger = Number(comp.hunger ?? 70);
  const thirst = Number(comp.thirst ?? 75);
  const happiness = Number(comp.happiness ?? 75);
  const evolutionStage = Math.max(1, Math.min(5, Number(comp.evolutionStage || 1)));
  const lastHungerAt = comp.lastHungerAt || comp.updatedAt;
  const lastThirstAt = comp.lastThirstAt || comp.updatedAt;
  const lastHappinessAt = comp.lastHappinessAt || comp.updatedAt;
  const lastFeedAt = comp.lastFeedAt || null;
  const lastDrinkAt = comp.lastDrinkAt || null;
  const lastEvolvedAt = comp.lastEvolvedAt || null;
  await execPg(
    `INSERT INTO echo_player_companions
       (id, user_id, species_id, name, is_primary, level, xp, affection, milestone_key, energy, max_energy, hunger, thirst, happiness, evolution_stage, mood, equipped_outfit_id, equipped_accessory_id, equipped_animation_id, discovery_source, last_energy_at, last_hunger_at, last_thirst_at, last_happiness_at, last_feed_at, last_drink_at, last_evolved_at, last_talk_at, last_play_at, last_walk_at, last_observe_at, last_gift_at, discovered_at, created_at, updated_at)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,$25,$26,$27,$28,$29,$30,$31,$32,$33,$34,$35)
     ON CONFLICT (user_id, species_id) DO UPDATE SET
       name = EXCLUDED.name,
       is_primary = EXCLUDED.is_primary,
       level = EXCLUDED.level,
       xp = EXCLUDED.xp,
       affection = EXCLUDED.affection,
       milestone_key = EXCLUDED.milestone_key,
       energy = EXCLUDED.energy,
       hunger = EXCLUDED.hunger,
       thirst = EXCLUDED.thirst,
       happiness = EXCLUDED.happiness,
       evolution_stage = EXCLUDED.evolution_stage,
       mood = EXCLUDED.mood,
       equipped_outfit_id = EXCLUDED.equipped_outfit_id,
       equipped_accessory_id = EXCLUDED.equipped_accessory_id,
       equipped_animation_id = EXCLUDED.equipped_animation_id,
       last_energy_at = EXCLUDED.last_energy_at,
       last_hunger_at = EXCLUDED.last_hunger_at,
       last_thirst_at = EXCLUDED.last_thirst_at,
       last_happiness_at = EXCLUDED.last_happiness_at,
       last_feed_at = EXCLUDED.last_feed_at,
       last_drink_at = EXCLUDED.last_drink_at,
       last_evolved_at = EXCLUDED.last_evolved_at,
       last_talk_at = EXCLUDED.last_talk_at,
       last_play_at = EXCLUDED.last_play_at,
       last_walk_at = EXCLUDED.last_walk_at,
       last_observe_at = EXCLUDED.last_observe_at,
       last_gift_at = EXCLUDED.last_gift_at,
       updated_at = EXCLUDED.updated_at`,
    [
      comp.id,
      comp.userId,
      comp.speciesId,
      comp.name,
      comp.isPrimary,
      comp.level,
      comp.xp,
      comp.affection,
      comp.milestoneKey,
      comp.energy,
      comp.maxEnergy,
      hunger,
      thirst,
      happiness,
      evolutionStage,
      comp.mood,
      comp.equippedOutfitId,
      comp.equippedAccessoryId,
      comp.equippedAnimationId,
      comp.discoverySource,
      comp.lastEnergyAt,
      lastHungerAt,
      lastThirstAt,
      lastHappinessAt,
      lastFeedAt,
      lastDrinkAt,
      lastEvolvedAt,
      comp.lastTalkAt,
      comp.lastPlayAt,
      comp.lastWalkAt,
      comp.lastObserveAt,
      comp.lastGiftAt,
      comp.discoveredAt,
      comp.createdAt,
      comp.updatedAt
    ]
  );
}

async function addInventoryQty(userId, itemId, delta, nowMs = Date.now()) {
  const qty = Math.trunc(Number(delta));
  if (!qty) return 0;
  if (!state.inventory.has(userId)) state.inventory.set(userId, new Map());
  const userInv = state.inventory.get(userId);
  const current = Number(userInv.get(itemId) || 0);
  const next = current + qty;
  if (next < 0) {
    throw makeError(400, `Jumlah item ${itemId} tidak mencukupi (dimiliki: ${current}).`);
  }
  userInv.set(itemId, next);
  const nowIso = new Date(nowMs).toISOString();
  await execPg(
    `INSERT INTO echo_player_inventory (user_id, item_id, quantity, updated_at)
     VALUES ($1, $2, $3, $4)
     ON CONFLICT (user_id, item_id) DO UPDATE SET
       quantity = echo_player_inventory.quantity + $5,
       updated_at = $4`,
    [userId, itemId, next, nowIso, qty]
  );
  return next;
}

async function grantShopUnlock(userId, shopItemId, source = 'shop', nowMs = Date.now()) {
  if (!state.unlocks.has(userId)) state.unlocks.set(userId, new Map());
  const userUnlocks = state.unlocks.get(userId);
  if (userUnlocks.has(shopItemId)) return false;
  const nowIso = new Date(nowMs).toISOString();
  const row = { userId, shopItemId, source, unlockedAt: nowIso };
  userUnlocks.set(shopItemId, row);
  await execPg(
    `INSERT INTO echo_player_unlocks (user_id, shop_item_id, source, unlocked_at)
     VALUES ($1, $2, $3, $4) ON CONFLICT DO NOTHING`,
    [userId, shopItemId, source, nowIso]
  );
  return true;
}

async function unlockMemoryByTemplate({ userId, templateId, companionId = null, speciesId = null, locationId = null, metadata = {}, nowMs = Date.now() }) {
  const tpl = state.memoryTemplates.get(templateId);
  if (!tpl || !tpl.isActive) return null;

  const existing = Array.from(state.memories.values()).find(m => m.userId === userId && m.templateId === templateId);
  if (existing) return null; // Sudah pernah terbuka untuk user ini (persistent event memory)

  const mem = {
    id: `emem_${crypto.randomUUID()}`,
    userId,
    companionId,
    speciesId,
    templateId: tpl.id,
    locationId: locationId || tpl.relatedLocationId || null,
    title: tpl.title,
    description: tpl.description,
    category: tpl.category,
    rarity: tpl.rarity,
    artKey: tpl.artKey,
    isFavorite: false,
    metadata,
    createdAt: new Date(nowMs).toISOString()
  };
  state.memories.set(mem.id, mem);
  const player = getOrCreatePlayerSync(userId, nowMs);
  player.totalMemories = Array.from(state.memories.values()).filter(m => m.userId === userId).length;
  player.updatedAt = mem.createdAt;

  await execPg(
    `INSERT INTO echo_memories
       (id, user_id, companion_id, species_id, template_id, location_id, title, description, category, rarity, art_key, is_favorite, metadata, created_at)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)
     ON CONFLICT (user_id, template_id) DO NOTHING`,
    [
      mem.id,
      mem.userId,
      mem.companionId,
      mem.speciesId,
      mem.templateId,
      mem.locationId,
      mem.title,
      mem.description,
      mem.category,
      mem.rarity,
      mem.artKey,
      false,
      JSON.stringify(mem.metadata || {}),
      mem.createdAt
    ]
  );
  await savePlayerRow(player);
  return mem;
}

async function applyProgressAndMilestones({ userId, comp, rawXp = 0, rawAffection = 0, nextMood = null, nowMs = Date.now() }) {
  const xpGain = Math.max(0, Math.round(rawXp * Number(state.settings.xpMultiplier || 1)));
  const affGain = Math.max(0, Math.round(rawAffection * Number(state.settings.affectionMultiplier || 1)));

  const prevLevel = Number(comp.level || 1);
  let level = prevLevel;
  let xp = Number(comp.xp || 0) + xpGain;
  let levelRewardsCoins = 0;

  while (xp >= xpRequiredForLevel(level)) {
    xp -= xpRequiredForLevel(level);
    level += 1;
    levelRewardsCoins += 25 + level * 10;
  }

  const affection = Number(comp.affection || 0) + affGain;
  const msInfo = resolveMilestoneForAffection(affection);

  comp.level = level;
  comp.xp = xp;
  comp.affection = affection;
  comp.milestoneKey = msInfo.current.key;
  if (nextMood && MOODS.includes(nextMood)) comp.mood = nextMood;
  comp.updatedAt = new Date(nowMs).toISOString();

  if (levelRewardsCoins > 0) {
    await leaderboard.adjustUserPoints(userId, levelRewardsCoins);
  }

  const unlockedMilestones = [];
  const unlockedMemories = [];

  for (const m of AFFECTION_MILESTONES) {
    if (affection >= m.minAffection && !state.relationships.has(`${comp.id}|${m.key}`)) {
      const rel = {
        id: `erel_${crypto.randomUUID()}`,
        userId,
        companionId: comp.id,
        milestoneKey: m.key,
        milestoneLabel: m.label,
        affectionAtUnlock: affection,
        unlockedAt: new Date(nowMs).toISOString()
      };
      state.relationships.set(`${comp.id}|${m.key}`, rel);
      await execPg(
        `INSERT INTO echo_companion_relationships
           (id, user_id, companion_id, milestone_key, milestone_label, affection_at_unlock, unlocked_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7) ON CONFLICT (companion_id, milestone_key) DO NOTHING`,
        [rel.id, userId, comp.id, m.key, m.label, affection, rel.unlockedAt]
      );
      if (m.rewardCoins > 0) {
        await leaderboard.adjustUserPoints(userId, m.rewardCoins);
      }
      if (m.memoryTemplateId) {
        const mem = await unlockMemoryByTemplate({
          userId,
          templateId: m.memoryTemplateId,
          companionId: comp.id,
          speciesId: comp.speciesId,
          metadata: { milestoneKey: m.key, milestoneLabel: m.label },
          nowMs
        });
        if (mem) unlockedMemories.push(mem);
      }
      unlockedMilestones.push(m);
    }
  }

  await saveCompanionRow(comp);
  return {
    xpGained: xpGain,
    affectionGained: affGain,
    leveledUp: level > prevLevel,
    newLevel: level,
    levelRewardsCoins,
    unlockedMilestones,
    unlockedMemories
  };
}

// ==========================================
// 1. PROFILE & ONBOARDING
// ==========================================

function getProfile(userId, nowMs = Date.now()) {
  assertEchoEnabled();
  const db = getDb();
  const user = db.findUserById(userId);
  if (!user) throw makeError(404, 'Pengguna tidak ditemukan.');

  const player = getOrCreatePlayerSync(userId, nowMs);
  const companions = getUserCompanions(userId).map(c => formatCompanion(c, nowMs));
  const primaryCompanion = companions.find(c => c.id === player.primaryCompanionId) || companions[0] || null;
  const starterSpecies = Array.from(state.species.values())
    .filter(s => s.isActive && !s.deletedAt && s.isStarter)
    .sort((a, b) => a.sortOrder - b.sortOrder);

  return {
    player,
    companion: primaryCompanion,
    companionsCount: companions.length,
    starterSpecies,
    settings: state.settings,
    careItems: CARE_ITEMS,
    evolutionStages: EVOLUTION_STAGES,
    customization: getOrCreateCustomizationSync(userId, nowMs),
    activeExploration: getActiveExploration(userId, nowMs).active,
    wallet: getWalletSummary(userId)
  };
}

async function completeOnboarding({ userId, speciesId = 'lumi', companionName = '', nowMs = Date.now() }) {
  assertEchoEnabled();
  const db = getDb();
  const user = db.findUserById(userId);
  if (!user) throw makeError(404, 'Pengguna tidak ditemukan.');

  return withUserLock(userId, async () => {
    const player = getOrCreatePlayerSync(userId, nowMs);
    if (player.onboarded && player.primaryCompanionId) {
      return {
        alreadyOnboarded: true,
        ...getProfile(userId, nowMs)
      };
    }

    const sp = state.species.get(String(speciesId || 'lumi').trim());
    if (!sp || !sp.isActive || sp.deletedAt || !sp.isStarter) {
      throw makeError(400, 'Pilih spesies Echo awal yang tersedia (Lumi atau Momo).');
    }

    const cleanName = String(companionName || '').trim().replace(/\s+/g, ' ');
    if (cleanName.length < 2 || cleanName.length > 24) {
      throw makeError(400, 'Nama Echo harus terdiri dari 2 sampai 24 karakter.');
    }

    const nowIso = new Date(nowMs).toISOString();
    const compId = `ecmp_${crypto.randomUUID()}`;
    const companion = {
      id: compId,
      userId,
      speciesId: sp.id,
      name: cleanName,
      isPrimary: true,
      level: 1,
      xp: 0,
      affection: 10,
      milestoneKey: 'stranger',
      energy: 100,
      maxEnergy: 100,
      hunger: 65,
      thirst: 70,
      happiness: 80,
      evolutionStage: 1,
      mood: 'excited',
      equippedOutfitId: null,
      equippedAccessoryId: null,
      equippedAnimationId: null,
      discoverySource: 'onboarding',
      lastEnergyAt: nowIso,
      lastHungerAt: nowIso,
      lastThirstAt: nowIso,
      lastHappinessAt: nowIso,
      lastFeedAt: null,
      lastDrinkAt: null,
      lastEvolvedAt: null,
      lastTalkAt: null,
      lastPlayAt: null,
      lastWalkAt: null,
      lastObserveAt: null,
      lastGiftAt: null,
      discoveredAt: nowIso,
      createdAt: nowIso,
      updatedAt: nowIso
    };

    player.onboarded = true;
    player.primaryCompanionId = compId;
    player.lastActiveDate = getWibDateKey(nowMs);
    player.dailyStreak = 1;
    player.updatedAt = nowIso;

    await saveCompanionRow(companion);
    await savePlayerRow(player);

    const relId = `erel_${crypto.randomUUID()}`;
    const rel = {
      id: relId,
      userId,
      companionId: compId,
      milestoneKey: 'stranger',
      milestoneLabel: 'Stranger',
      affectionAtUnlock: 10,
      unlockedAt: nowIso
    };
    state.relationships.set(`${compId}|stranger`, rel);
    await execPg(
      `INSERT INTO echo_companion_relationships (id, user_id, companion_id, milestone_key, milestone_label, affection_at_unlock, unlocked_at)
       VALUES ($1,$2,$3,'stranger','Stranger',10,$4) ON CONFLICT DO NOTHING`,
      [relId, userId, compId, nowIso]
    );

    const cu = getOrCreateCustomizationSync(userId, nowMs);
    await execPg(
      `INSERT INTO echo_player_customizations (user_id, habitat_id, updated_at)
       VALUES ($1, $2, $3) ON CONFLICT DO NOTHING`,
      [userId, cu.habitatId, nowIso]
    );

    // Hadiah awal ramah pemula (tidak berlebihan)
    await addInventoryQty(userId, 'forest_leaf', 2, nowMs);
    await addInventoryQty(userId, 'basic_gift_box', 1, nowMs);

    const firstMemory = await unlockMemoryByTemplate({
      userId,
      templateId: 'mem_first_meeting',
      companionId: compId,
      speciesId: sp.id,
      metadata: { companionName: cleanName },
      nowMs
    });

    persistLocalFallback();

    return {
      alreadyOnboarded: false,
      firstMemory,
      dialogue: `Halo! Aku ${cleanName}. Terima kasih sudah menemuiku di dunia ECHO.`,
      ...getProfile(userId, nowMs)
    };
  });
}

function getCompanion(userId, nowMs = Date.now()) {
  assertEchoEnabled();
  const { comp } = getPrimaryCompanionOrThrow(userId);
  return formatCompanion(comp, nowMs);
}

// ==========================================
// 2. DAILY INTERACTIONS & GIFTS
// ==========================================

async function recordInteractionLog({ userId, companionId, actionType, xpGained, affectionGained, coinsSpent = 0, metadata = {}, nowMs = Date.now() }) {
  const row = {
    id: `eint_${crypto.randomUUID()}`,
    userId,
    companionId,
    actionType,
    xpGained,
    affectionGained,
    coinsSpent,
    metadata,
    createdAt: new Date(nowMs).toISOString()
  };
  state.interactions.push(row);
  if (state.interactions.length > 1000) state.interactions.shift();
  await execPg(
    `INSERT INTO echo_interactions (id, user_id, companion_id, action_type, xp_gained, affection_gained, coins_spent, metadata, created_at)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
    [row.id, userId, companionId, actionType, xpGained, affectionGained, coinsSpent, JSON.stringify(metadata), row.createdAt]
  );
  return row;
}

async function interactWithCompanion({ userId, actionType, miniGameScore = 0, nowMs = Date.now() }) {
  assertEchoEnabled();
  const action = String(actionType || '').trim().toLowerCase();
  if (!['talk', 'play', 'walk', 'observe'].includes(action)) {
    throw makeError(400, 'Tipe interaksi tidak valid (gunakan talk, play, walk, atau observe).');
  }

  return withUserLock(userId, async () => {
    const { comp } = getPrimaryCompanionOrThrow(userId);
    const sp = state.species.get(comp.speciesId) || DEFAULT_SPECIES[0];
    const cooldowns = buildCooldownStatus(comp, nowMs);
    if (cooldowns[action] > 0) {
      throw makeError(429, `${comp.name} masih menikmati momen barusan. Coba lagi dalam ${cooldowns[action]} detik.`, {
        cooldownSeconds: cooldowns[action]
      });
    }

    const energy = computeRegeneratedEnergy(comp, nowMs);
    const curHunger = computeCurrentHunger(comp, nowMs);
    const curThirst = computeCurrentThirst(comp, nowMs);
    const curHappiness = computeCurrentHappiness(comp, nowMs);
    const nowIso = new Date(nowMs).toISOString();
    comp.energy = energy;
    comp.lastEnergyAt = nowIso;

    let rawXp = 0;
    let rawAff = 0;
    let nextMood = comp.mood;
    let hungerDrain = 0;
    let thirstDrain = 0;
    let happinessBoost = 4;

    if (action === 'talk') {
      rawXp = 8;
      rawAff = 5;
      hungerDrain = 3;
      thirstDrain = 2;
      happinessBoost = 6;
      nextMood = 'happy';
      comp.lastTalkAt = nowIso;
    } else if (action === 'play') {
      const scoreBonus = Math.min(8, Math.max(0, Math.floor(Number(miniGameScore || 0) / 3)));
      rawXp = 14 + scoreBonus;
      rawAff = 9 + Math.floor(scoreBonus / 2);
      comp.energy = Math.max(10, energy - 5);
      hungerDrain = 8;
      thirstDrain = 8;
      happinessBoost = Math.min(35, 14 + Math.min(21, Math.round(Math.max(0, Number(miniGameScore || 0)) * 1.5)));
      nextMood = 'excited';
      comp.lastPlayAt = nowIso;
    } else if (action === 'walk') {
      rawXp = 16;
      rawAff = 10;
      comp.energy = Math.max(10, energy - 6);
      hungerDrain = 10;
      thirstDrain = 10;
      happinessBoost = 8;
      nextMood = 'calm';
      comp.lastWalkAt = nowIso;
    } else if (action === 'observe') {
      rawXp = 6;
      rawAff = 4;
      hungerDrain = 2;
      thirstDrain = 2;
      happinessBoost = 4;
      nextMood = 'curious';
      comp.lastObserveAt = nowIso;
    }

    comp.hunger = Math.max(0, curHunger - hungerDrain);
    comp.thirst = Math.max(0, curThirst - thirstDrain);
    comp.happiness = Math.min(100, curHappiness + happinessBoost);
    comp.lastHungerAt = nowIso;
    comp.lastThirstAt = nowIso;
    comp.lastHappinessAt = nowIso;
    const happinessGained = comp.happiness - curHappiness;
    if (comp.hunger <= HUNGER_THRESHOLD || comp.thirst <= THIRST_THRESHOLD) {
      nextMood = 'sad';
    }

    const progress = await applyProgressAndMilestones({
      userId,
      comp,
      rawXp,
      rawAff,
      nextMood,
      nowMs
    });

    // Event-driven Friendship memory setelah interaksi
    const userInteractionCount = state.interactions.filter(i => i.userId === userId).length + 1;
    if ((action === 'talk' || action === 'play' || action === 'walk') && userInteractionCount >= 3) {
      const mem = await unlockMemoryByTemplate({
        userId,
        templateId: 'mem_quiet_afternoon',
        companionId: comp.id,
        speciesId: comp.speciesId,
        metadata: { viaAction: action },
        nowMs
      });
      if (mem) progress.unlockedMemories.push(mem);
    }

    await recordInteractionLog({
      userId,
      companionId: comp.id,
      actionType: action,
      xpGained: progress.xpGained,
      affectionGained: progress.affectionGained,
      metadata: {
        miniGameScore: action === 'play' ? Number(miniGameScore || 0) : 0,
        happinessGained
      },
      nowMs
    });

    persistLocalFallback();
    const dialogue = generateEchoDialogue(sp, comp.mood, action, comp.milestoneKey, comp.name);

    return {
      actionType: action,
      dialogue,
      happinessGained,
      companion: formatCompanion(comp, nowMs),
      progress,
      unlockedMemories: progress.unlockedMemories,
      wallet: getWalletSummary(userId)
    };
  });
}

async function giveGift({ userId, itemId = null, useCoinsGift = false, idempotencyKey = null, nowMs = Date.now() }) {
  assertEchoEnabled();

  return withUserLock(userId, async () => {
    const { comp } = getPrimaryCompanionOrThrow(userId);
    const sp = state.species.get(comp.speciesId) || DEFAULT_SPECIES[0];

    let rawAff = 15;
    let rawXp = 15;
    let coinsSpent = 0;
    let giftName = 'Warm Ribbon Gift';

    if (useCoinsGift) {
      const cost = Number(state.settings.giftCoinsCost || 100);
      const debit = await leaderboard.adjustUserPoints(userId, -cost);
      if (debit?.error) {
        throw makeError(debit.status || 400, debit.error);
      }
      coinsSpent = cost;
      rawAff = 18;
      rawXp = 16;
    } else {
      const cleanItemId = String(itemId || '').trim();
      const itemMeta = state.items.get(cleanItemId);
      if (!itemMeta || !itemMeta.isActive || !itemMeta.isGiftable) {
        throw makeError(400, 'Item ini tidak dapat diberikan sebagai hadiah untuk Echo.');
      }
      await addInventoryQty(userId, cleanItemId, -1, nowMs);
      rawAff = Number(itemMeta.affectionBonus || 12);
      rawXp = Number(itemMeta.xpBonus || 12);
      giftName = itemMeta.name;
    }

    const curHappiness = computeCurrentHappiness(comp, nowMs);
    comp.happiness = Math.min(100, curHappiness + 12);
    comp.lastHappinessAt = new Date(nowMs).toISOString();
    comp.lastGiftAt = comp.lastHappinessAt;
    const progress = await applyProgressAndMilestones({
      userId,
      comp,
      rawXp,
      rawAff,
      nextMood: 'happy',
      nowMs
    });

    await recordInteractionLog({
      userId,
      companionId: comp.id,
      actionType: 'gift',
      xpGained: progress.xpGained,
      affectionGained: progress.affectionGained,
      coinsSpent,
      metadata: { itemId: useCoinsGift ? 'coins_gift' : itemId, giftName, idempotencyKey },
      nowMs
    });

    persistLocalFallback();
    const dialogue = generateEchoDialogue(sp, comp.mood, 'gift', comp.milestoneKey, comp.name);

    return {
      giftName,
      coinsSpent,
      dialogue,
      companion: formatCompanion(comp, nowMs),
      progress,
      unlockedMemories: progress.unlockedMemories,
      inventory: getInventory(userId).items,
      wallet: getWalletSummary(userId)
    };
  });
}

async function careForCompanion({ userId, itemId, nowMs = Date.now() }) {
  assertEchoEnabled();
  const cleanId = String(itemId || '').trim().toLowerCase();
  const item = CARE_ITEMS.find(c => c.id === cleanId);
  if (!item) {
    throw makeError(400, 'Pilih makanan atau minuman yang tersedia (daging, nasi, sayur, atau minum).');
  }

  return withUserLock(userId, async () => {
    const { comp } = getPrimaryCompanionOrThrow(userId);
    const sp = state.species.get(comp.speciesId) || DEFAULT_SPECIES[0];
    const cooldowns = buildCooldownStatus(comp, nowMs);
    const cdKey = item.type === 'drink' ? 'drink' : 'feed';
    if (cooldowns[cdKey] > 0) {
      throw makeError(429, `${comp.name} masih menikmati sajian tadi. Tunggu ${cooldowns[cdKey]} detik ya.`, {
        cooldownSeconds: cooldowns[cdKey]
      });
    }

    const nowIso = new Date(nowMs).toISOString();
    const curHunger = computeCurrentHunger(comp, nowMs);
    const curThirst = computeCurrentThirst(comp, nowMs);
    const curEnergy = computeRegeneratedEnergy(comp, nowMs);
    const curHappiness = computeCurrentHappiness(comp, nowMs);

    const nextHunger = Math.min(100, curHunger + Number(item.hungerRestore || 0));
    const nextThirst = Math.min(100, curThirst + Number(item.thirstRestore || 0));
    const nextEnergy = Math.min(Number(comp.maxEnergy || 100), curEnergy + Number(item.energyRestore || 0));

    const hungerDelta = nextHunger - curHunger;
    const thirstDelta = nextThirst - curThirst;
    const alreadyFull = (item.type === 'food' && curHunger >= 100) || (item.type === 'drink' && curThirst >= 100);

    comp.hunger = nextHunger;
    comp.thirst = nextThirst;
    comp.energy = nextEnergy;
    comp.happiness = alreadyFull ? curHappiness : Math.min(100, curHappiness + 6);
    comp.lastHungerAt = nowIso;
    comp.lastThirstAt = nowIso;
    comp.lastEnergyAt = nowIso;
    comp.lastHappinessAt = nowIso;
    if (item.type === 'drink') {
      comp.lastDrinkAt = nowIso;
    } else {
      comp.lastFeedAt = nowIso;
    }

    let nextMood = 'happy';
    if (nextHunger <= HUNGER_THRESHOLD || nextThirst <= THIRST_THRESHOLD) {
      nextMood = 'sad';
    } else if (nextHunger >= 85 && nextThirst >= 80) {
      nextMood = 'excited';
    }

    const rawXp = alreadyFull ? 0 : Number(item.xp || 0);
    const rawAff = alreadyFull ? 0 : Number(item.affection || 0);
    const progress = await applyProgressAndMilestones({
      userId,
      comp,
      rawXp,
      rawAff,
      nextMood,
      nowMs
    });

    await recordInteractionLog({
      userId,
      companionId: comp.id,
      actionType: item.type === 'drink' ? 'drink' : 'feed',
      xpGained: progress.xpGained,
      affectionGained: progress.affectionGained,
      metadata: {
        careItemId: item.id,
        careItemName: item.name,
        hungerDelta,
        thirstDelta,
        alreadyFull
      },
      nowMs
    });

    persistLocalFallback();
    const dialogue = generateCareDialogue(sp, item, comp.name, alreadyFull);

    return {
      careItem: item,
      alreadyFull,
      hungerDelta,
      thirstDelta,
      dialogue,
      companion: formatCompanion(comp, nowMs),
      progress,
      unlockedMemories: progress.unlockedMemories,
      wallet: getWalletSummary(userId)
    };
  });
}

async function evolveCompanion({ userId, nowMs = Date.now() }) {
  assertEchoEnabled();

  return withUserLock(userId, async () => {
    const { comp } = getPrimaryCompanionOrThrow(userId);
    const evo = resolveEvolutionProgress(comp, nowMs);

    if (!evo.nextEvolution) {
      throw makeError(400, `${comp.name} sudah mencapai tahap evolusi puncak (${evo.evolution.name})!`);
    }
    if (evo.ageDays < evo.nextEvolution.minDays) {
      throw makeError(
        400,
        `${comp.name} butuh ${evo.daysUntilNextEvolution} hari lagi (Bulan ke-${evo.nextEvolution.minMonths}) untuk berevolusi menjadi ${evo.nextEvolution.name}.`,
        { remainingDays: evo.daysUntilNextEvolution }
      );
    }

    const fromStage = evo.evolutionStage;
    const nextStage = evo.nextEvolution;
    const nowIso = new Date(nowMs).toISOString();

    comp.evolutionStage = nextStage.stage;
    comp.lastEvolvedAt = nowIso;
    comp.energy = Number(comp.maxEnergy || 100);
    comp.lastEnergyAt = nowIso;
    comp.mood = 'excited';

    const rewardCoins = Number(nextStage.rewardCoins || 0);
    if (rewardCoins > 0) {
      await leaderboard.adjustUserPoints(userId, rewardCoins);
    }

    const progress = await applyProgressAndMilestones({
      userId,
      comp,
      rawXp: Number(nextStage.rewardXp || 0),
      rawAff: 20,
      nextMood: 'excited',
      nowMs
    });

    const mem = await unlockMemoryByTemplate({
      userId,
      templateId: 'mem_first_evolution',
      companionId: comp.id,
      speciesId: comp.speciesId,
      metadata: { stage: nextStage.stage, stageName: nextStage.name },
      nowMs
    });
    if (mem) progress.unlockedMemories.push(mem);

    await recordInteractionLog({
      userId,
      companionId: comp.id,
      actionType: 'evolve',
      xpGained: progress.xpGained,
      affectionGained: progress.affectionGained,
      metadata: {
        fromStage,
        toStage: nextStage.stage,
        stageName: nextStage.name,
        rewardCoins
      },
      nowMs
    });

    persistLocalFallback();

    return {
      evolvedTo: nextStage,
      rewardCoins,
      dialogue: `Cahaya hangat menyelimuti ${comp.name}! Kini ${comp.name} telah berevolusi menjadi ${nextStage.name}!`,
      companion: formatCompanion(comp, nowMs),
      progress,
      unlockedMemories: progress.unlockedMemories,
      wallet: getWalletSummary(userId)
    };
  });
}

// ==========================================
// 3. EXPLORATION SYSTEM (Server-Authoritative Timers)
// ==========================================

function listLocations(userId, nowMs = Date.now()) {
  assertEchoEnabled();
  const { comp } = getPrimaryCompanionOrThrow(userId);
  const formatted = formatCompanion(comp, nowMs);

  return Array.from(state.locations.values())
    .filter(l => l.isActive && !l.deletedAt)
    .sort((a, b) => a.sortOrder - b.sortOrder)
    .map(loc => {
      const levelOk = formatted.level >= Number(loc.minLevel || 1);
      const affectionOk = formatted.affection >= Number(loc.minAffection || 0);
      const sp = loc.discoverableSpeciesId ? state.species.get(loc.discoverableSpeciesId) : null;
      return {
        ...loc,
        unlocked: levelOk && affectionOk,
        missingLevel: levelOk ? 0 : Number(loc.minLevel) - formatted.level,
        missingAffection: affectionOk ? 0 : Number(loc.minAffection) - formatted.affection,
        discoverableSpecies: sp ? { id: sp.id, name: sp.name, rarity: sp.rarity } : null
      };
    });
}

function enrichExploration(ex, nowMs = Date.now()) {
  if (!ex) return null;
  const loc = state.locations.get(ex.locationId) || null;
  const endsMs = new Date(ex.endsAt).getTime();
  const startedMs = new Date(ex.startedAt).getTime();
  const remainingSeconds = ex.status === 'ACTIVE' ? Math.max(0, Math.ceil((endsMs - nowMs) / 1000)) : 0;
  const totalSeconds = Math.max(1, Math.round((endsMs - startedMs) / 1000));
  const elapsedSeconds = Math.max(0, Math.min(totalSeconds, Math.round((nowMs - startedMs) / 1000)));
  return {
    ...ex,
    location: loc,
    remainingSeconds,
    progressPct: ex.status === 'CLAIMED' ? 100 : Math.min(100, Math.round((elapsedSeconds / totalSeconds) * 100)),
    canClaim: ex.status === 'ACTIVE' && nowMs >= endsMs
  };
}

function getActiveExploration(userId, nowMs = Date.now()) {
  assertEchoEnabled();
  const active = Array.from(state.explorations.values())
    .filter(e => e.userId === userId && e.status === 'ACTIVE')
    .sort((a, b) => a.endsAt.localeCompare(b.endsAt))
    .map(e => enrichExploration(e, nowMs));
  const recent = Array.from(state.explorations.values())
    .filter(e => e.userId === userId && e.status === 'CLAIMED')
    .sort((a, b) => (b.claimedAt || b.createdAt).localeCompare(a.claimedAt || a.createdAt))
    .slice(0, 8)
    .map(e => enrichExploration(e, nowMs));

  return {
    active: active[0] || null,
    activeList: active,
    recent
  };
}

async function startExploration({ userId, locationId, idempotencyKey = null, nowMs = Date.now() }) {
  assertEchoEnabled();

  return withUserLock(userId, async () => {
    const cleanKey = idempotencyKey ? `eexp_start:${userId}:${String(idempotencyKey).slice(0, 90)}` : null;
    if (cleanKey && state.explorationsByIdem.has(cleanKey)) {
      const existing = state.explorationsByIdem.get(cleanKey);
      return {
        idempotentReplay: true,
        exploration: enrichExploration(existing, nowMs),
        wallet: getWalletSummary(userId)
      };
    }

    const { comp } = getPrimaryCompanionOrThrow(userId);
    const loc = state.locations.get(String(locationId || '').trim());
    if (!loc || !loc.isActive || loc.deletedAt) {
      throw makeError(404, 'Lokasi eksplorasi tidak ditemukan atau sedang nonaktif.');
    }

    if (comp.level < Number(loc.minLevel || 1)) {
      throw makeError(400, `${loc.name} terbuka pada Level ${loc.minLevel} (Level Echo kamu: ${comp.level}).`);
    }
    if (comp.affection < Number(loc.minAffection || 0)) {
      throw makeError(400, `${loc.name} membutuhkan Affection ${loc.minAffection} (saat ini: ${comp.affection}).`);
    }

    const currentActive = Array.from(state.explorations.values()).filter(e => e.userId === userId && e.status === 'ACTIVE');
    const maxConcurrent = Number(state.settings.maxActiveExplorations || 1);
    if (currentActive.length >= maxConcurrent) {
      throw makeError(409, 'Masih ada eksplorasi yang sedang berlangsung. Selesaikan atau klaim terlebih dahulu.');
    }

    const cost = Math.max(0, Number(loc.costCoins || 0));
    if (cost > 0) {
      const debit = await leaderboard.adjustUserPoints(userId, -cost);
      if (debit?.error) {
        throw makeError(debit.status || 400, debit.error);
      }
    }

    const startIso = new Date(nowMs).toISOString();
    const endsIso = new Date(nowMs + Number(loc.durationSeconds || 300) * 1000).toISOString();
    const exploration = {
      id: `eexp_${crypto.randomUUID()}`,
      userId,
      companionId: comp.id,
      locationId: loc.id,
      costCoins: cost,
      status: 'ACTIVE',
      startedAt: startIso,
      endsAt: endsIso,
      claimedAt: null,
      rewardsGranted: {},
      memoryId: null,
      idempotencyKey: cleanKey,
      createdAt: startIso
    };

    state.explorations.set(exploration.id, exploration);
    if (cleanKey) state.explorationsByIdem.set(cleanKey, exploration);

    comp.hunger = Math.max(0, computeCurrentHunger(comp, nowMs) - 12);
    comp.thirst = Math.max(0, computeCurrentThirst(comp, nowMs) - 10);
    comp.lastHungerAt = startIso;
    comp.lastThirstAt = startIso;
    comp.mood = comp.hunger <= HUNGER_THRESHOLD || comp.thirst <= THIRST_THRESHOLD ? 'sad' : 'curious';
    comp.updatedAt = startIso;
    await saveCompanionRow(comp);

    await execPg(
      `INSERT INTO echo_explorations
         (id, user_id, companion_id, location_id, cost_coins, status, started_at, ends_at, rewards_granted, idempotency_key, created_at)
       VALUES ($1,$2,$3,$4,$5,'ACTIVE',$6,$7,'{}'::jsonb,$8,$9)`,
      [exploration.id, userId, comp.id, loc.id, cost, startIso, endsIso, cleanKey, startIso]
    );

    persistLocalFallback();

    return {
      idempotentReplay: false,
      exploration: enrichExploration(exploration, nowMs),
      companion: formatCompanion(comp, nowMs),
      wallet: getWalletSummary(userId)
    };
  });
}

async function claimExploration({ userId, explorationId, idempotencyKey = null, nowMs = Date.now() }) {
  assertEchoEnabled();

  return withUserLock(userId, async () => {
    const exploration = state.explorations.get(String(explorationId || '').trim());
    if (!exploration) {
      throw makeError(404, 'Catatan eksplorasi tidak ditemukan.');
    }
    if (exploration.userId !== userId) {
      throw makeError(403, 'Akses ditolak: eksplorasi ini bukan milik akunmu.');
    }

    if (exploration.status === 'CLAIMED') {
      if (idempotencyKey && exploration.rewardsGranted?.claimKey === idempotencyKey) {
        return {
          idempotentReplay: true,
          exploration: enrichExploration(exploration, nowMs),
          rewards: exploration.rewardsGranted,
          wallet: getWalletSummary(userId)
        };
      }
      throw makeError(409, 'Hadiah eksplorasi ini sudah diklaim.');
    }

    if (exploration.status !== 'ACTIVE') {
      throw makeError(400, 'Eksplorasi ini sudah tidak aktif.');
    }

    const endsMs = new Date(exploration.endsAt).getTime();
    if (nowMs < endsMs) {
      const remainingSeconds = Math.ceil((endsMs - nowMs) / 1000);
      throw makeError(400, `Eksplorasi masih berlangsung (${remainingSeconds} detik tersisa).`, {
        remainingSeconds
      });
    }

    const loc = state.locations.get(exploration.locationId);
    if (!loc) throw makeError(404, 'Data lokasi eksplorasi tidak ditemukan.');
    const comp = state.companions.get(exploration.companionId) || getPrimaryCompanionOrThrow(userId).comp;

    // Roll hadiah di server
    const coinsMin = Number(loc.rewardCoinsMin || 50);
    const coinsMax = Math.max(coinsMin, Number(loc.rewardCoinsMax || 100));
    const coinsAwarded = coinsMin + Math.floor(Math.random() * (coinsMax - coinsMin + 1));

    const pool = Array.isArray(loc.rewardPool) ? loc.rewardPool : [];
    const itemsAwarded = [];
    const rolls = 2;
    for (let i = 0; i < rolls; i++) {
      if (pool.length === 0) break;
      const totalWeight = pool.reduce((sum, entry) => sum + Math.max(1, Number(entry.weight || 1)), 0);
      let cursor = Math.random() * totalWeight;
      let picked = pool[0];
      for (const entry of pool) {
        cursor -= Math.max(1, Number(entry.weight || 1));
        if (cursor <= 0) {
          picked = entry;
          break;
        }
      }
      const minQ = Math.max(1, Number(picked.minQty || 1));
      const maxQ = Math.max(minQ, Number(picked.maxQty || 1));
      const qty = minQ + Math.floor(Math.random() * (maxQ - minQ + 1));
      const existingDrop = itemsAwarded.find(x => x.itemId === picked.itemId);
      if (existingDrop) existingDrop.quantity += qty;
      else itemsAwarded.push({ itemId: picked.itemId, name: state.items.get(picked.itemId)?.name || picked.itemId, quantity: qty });
    }

    // Kredit Coins ke PlayGo wallet & material ke inventory
    if (coinsAwarded > 0) {
      await leaderboard.adjustUserPoints(userId, coinsAwarded);
    }
    for (const drop of itemsAwarded) {
      await addInventoryQty(userId, drop.itemId, drop.quantity, nowMs);
    }

    const player = getOrCreatePlayerSync(userId, nowMs);
    player.totalExplorations = Number(player.totalExplorations || 0) + 1;
    player.updatedAt = new Date(nowMs).toISOString();

    const progress = await applyProgressAndMilestones({
      userId,
      comp,
      rawXp: Number(loc.rewardXp || 30),
      rawAff: Number(loc.rewardAffection || 10),
      nextMood: 'excited',
      nowMs
    });

    // Event-driven Memory dari lokasi
    if (loc.memoryTemplateId) {
      const locMem = await unlockMemoryByTemplate({
        userId,
        templateId: loc.memoryTemplateId,
        companionId: comp.id,
        speciesId: comp.speciesId,
        locationId: loc.id,
        metadata: { explorationId: exploration.id, locationName: loc.name },
        nowMs
      });
      if (locMem) progress.unlockedMemories.push(locMem);
    }

    // Cek penemuan spesies baru berbasis lokasi / milestone
    let discoveredSpecies = null;
    const candidateSpeciesIds = [];
    if (loc.discoverableSpeciesId) candidateSpeciesIds.push(loc.discoverableSpeciesId);
    if (player.totalExplorations >= 3) candidateSpeciesIds.push('auri');

    for (const spId of candidateSpeciesIds) {
      const targetSp = state.species.get(spId);
      if (!targetSp || !targetSp.isActive || targetSp.deletedAt) continue;
      const alreadyOwned = Array.from(state.companions.values()).some(c => c.userId === userId && c.speciesId === spId);
      if (alreadyOwned) continue;

      const guaranteedByMilestone = spId === 'auri' && player.totalExplorations >= 3;
      const chance = Number(loc.discoveryChance || 0.35);
      if (guaranteedByMilestone || Math.random() < chance) {
        const nowIso = new Date(nowMs).toISOString();
        const newComp = {
          id: `ecmp_${crypto.randomUUID()}`,
          userId,
          speciesId: spId,
          name: targetSp.name,
          isPrimary: false,
          level: 1,
          xp: 0,
          affection: 15,
          milestoneKey: 'stranger',
          energy: 100,
          maxEnergy: 100,
          mood: 'curious',
          equippedOutfitId: null,
          equippedAccessoryId: null,
          equippedAnimationId: null,
          discoverySource: loc.id,
          lastEnergyAt: nowIso,
          lastTalkAt: null,
          lastPlayAt: null,
          lastWalkAt: null,
          lastObserveAt: null,
          lastGiftAt: null,
          discoveredAt: nowIso,
          createdAt: nowIso,
          updatedAt: nowIso
        };
        await saveCompanionRow(newComp);
        discoveredSpecies = targetSp;

        const friendMem = await unlockMemoryByTemplate({
          userId,
          templateId: 'mem_new_friend',
          companionId: comp.id,
          speciesId: spId,
          locationId: loc.id,
          metadata: { discoveredSpeciesId: spId, discoveredSpeciesName: targetSp.name },
          nowMs
        });
        if (friendMem) progress.unlockedMemories.push(friendMem);
        break;
      }
    }

    const claimIso = new Date(nowMs).toISOString();
    const rewardsGranted = {
      claimKey: idempotencyKey || null,
      coinsAwarded,
      xpGained: progress.xpGained,
      affectionGained: progress.affectionGained,
      itemsAwarded,
      discoveredSpecies: discoveredSpecies ? { id: discoveredSpecies.id, name: discoveredSpecies.name, rarity: discoveredSpecies.rarity } : null,
      unlockedMemories: progress.unlockedMemories
    };

    exploration.status = 'CLAIMED';
    exploration.claimedAt = claimIso;
    exploration.rewardsGranted = rewardsGranted;
    exploration.memoryId = progress.unlockedMemories[0]?.id || null;

    await savePlayerRow(player);
    await execPg(
      `UPDATE echo_explorations SET status = 'CLAIMED', claimed_at = $1, rewards_granted = $2, memory_id = $3 WHERE id = $4`,
      [claimIso, JSON.stringify(rewardsGranted), exploration.memoryId, exploration.id]
    );
    persistLocalFallback();

    return {
      idempotentReplay: false,
      exploration: enrichExploration(exploration, nowMs),
      rewards: rewardsGranted,
      companion: formatCompanion(comp, nowMs),
      progress,
      wallet: getWalletSummary(userId)
    };
  });
}

// ==========================================
// 4. MEMORIES, COLLECTION, INVENTORY & CRAFTING
// ==========================================

function listMemories(userId, { category = 'all', sort = 'newest' } = {}) {
  assertEchoEnabled();
  getOrCreatePlayerSync(userId);
  const cleanCat = String(category || 'all').trim();
  const userMemories = Array.from(state.memories.values()).filter(m => m.userId === userId);
  const byTemplate = new Map(userMemories.filter(m => m.templateId).map(m => [m.templateId, m]));

  const templates = Array.from(state.memoryTemplates.values())
    .filter(t => t.isActive)
    .sort((a, b) => a.sortOrder - b.sortOrder);

  let entries = templates.map(tpl => {
    const owned = byTemplate.get(tpl.id) || null;
    const loc = tpl.relatedLocationId ? state.locations.get(tpl.relatedLocationId) : null;
    return {
      id: owned ? owned.id : tpl.id,
      templateId: tpl.id,
      unlocked: Boolean(owned),
      title: owned ? owned.title : tpl.title,
      description: owned ? owned.description : 'Momen ini masih menanti untuk dialami bersama Echomu.',
      category: tpl.category,
      rarity: tpl.rarity,
      artKey: tpl.artKey,
      customImageUrl: tpl.customImageUrl || '',
      isSeasonal: tpl.isSeasonal,
      isFavorite: owned ? Boolean(owned.isFavorite) : false,
      locationName: loc?.name || null,
      speciesName: owned?.speciesId ? state.species.get(owned.speciesId)?.name || null : null,
      createdAt: owned ? owned.createdAt : null,
      metadata: owned ? owned.metadata : {}
    };
  });

  if (cleanCat && cleanCat !== 'all') {
    entries = entries.filter(e => e.category.toLowerCase() === cleanCat.toLowerCase());
  }

  entries.sort((a, b) => {
    if (a.unlocked !== b.unlocked) return a.unlocked ? -1 : 1;
    if (!a.unlocked && !b.unlocked) return 0;
    return sort === 'oldest'
      ? a.createdAt.localeCompare(b.createdAt)
      : b.createdAt.localeCompare(a.createdAt);
  });

  return {
    memories: entries,
    unlockedCount: userMemories.length,
    totalCount: templates.length,
    completionPct: templates.length > 0 ? Math.round((userMemories.length / templates.length) * 100) : 0,
    customization: getOrCreateCustomizationSync(userId)
  };
}

function getMemoryDetail(userId, memoryId) {
  assertEchoEnabled();
  const mem = state.memories.get(memoryId);
  if (!mem) throw makeError(404, 'Memory Moment tidak ditemukan.');
  if (mem.userId !== userId) throw makeError(403, 'Akses ditolak: Memory ini bukan milik akunmu.');

  const tpl = mem.templateId ? state.memoryTemplates.get(mem.templateId) : null;
  const loc = mem.locationId ? state.locations.get(mem.locationId) : null;
  const sp = mem.speciesId ? state.species.get(mem.speciesId) : null;

  return {
    ...mem,
    customImageUrl: tpl?.customImageUrl || '',
    locationName: loc?.name || null,
    speciesName: sp?.name || null
  };
}

async function toggleFavoriteMemory(userId, memoryId) {
  assertEchoEnabled();
  return withUserLock(userId, async () => {
    const mem = state.memories.get(memoryId);
    if (!mem) throw makeError(404, 'Memory Moment tidak ditemukan.');
    if (mem.userId !== userId) throw makeError(403, 'Akses ditolak: Memory ini bukan milik akunmu.');
    mem.isFavorite = !mem.isFavorite;
    await execPg('UPDATE echo_memories SET is_favorite = $1 WHERE id = $2 AND user_id = $3', [
      mem.isFavorite,
      mem.id,
      userId
    ]);
    persistLocalFallback();
    return mem;
  });
}

function getCollection(userId) {
  assertEchoEnabled();
  const owned = getUserCompanions(userId);
  const ownedBySpecies = new Map(owned.map(c => [c.speciesId, c]));

  const species = Array.from(state.species.values())
    .filter(s => s.isActive && !s.deletedAt)
    .sort((a, b) => a.sortOrder - b.sortOrder)
    .map(sp => {
      const comp = ownedBySpecies.get(sp.id) || null;
      const loc = sp.discoveryLocationId ? state.locations.get(sp.discoveryLocationId) : null;
      return {
        ...sp,
        discovered: Boolean(comp),
        isPrimary: Boolean(comp?.isPrimary),
        companion: comp ? { id: comp.id, name: comp.name, level: comp.level, discoveredAt: comp.discoveredAt, discoverySource: comp.discoverySource } : null,
        discoveryLocationName: loc?.name || 'Onboarding'
      };
    });

  return {
    species,
    discoveredCount: species.filter(s => s.discovered).length,
    totalCount: species.length
  };
}

function getInventory(userId) {
  assertEchoEnabled();
  const userInv = state.inventory.get(userId) || new Map();
  const items = Array.from(state.items.values())
    .filter(i => i.isActive)
    .sort((a, b) => a.sortOrder - b.sortOrder)
    .map(it => ({
      ...it,
      quantity: Number(userInv.get(it.id) || 0)
    }));

  const recipes = Array.from(state.recipes.values())
    .filter(r => r.isActive)
    .sort((a, b) => a.sortOrder - b.sortOrder)
    .map(r => {
      const ingredients = (r.ingredients || []).map(ing => {
        const meta = state.items.get(ing.itemId);
        const ownedQty = Number(userInv.get(ing.itemId) || 0);
        return {
          itemId: ing.itemId,
          name: meta?.name || ing.itemId,
          iconKey: meta?.iconKey || 'forest_leaf',
          required: Number(ing.quantity),
          owned: ownedQty,
          satisfied: ownedQty >= Number(ing.quantity)
        };
      });
      return {
        ...r,
        ingredients,
        canCraft: ingredients.every(i => i.satisfied)
      };
    });

  return { items, recipes };
}

async function craftRecipe({ userId, recipeId, idempotencyKey = null, nowMs = Date.now() }) {
  assertEchoEnabled();

  return withUserLock(userId, async () => {
    const { comp } = getPrimaryCompanionOrThrow(userId);
    const recipe = state.recipes.get(String(recipeId || '').trim());
    if (!recipe || !recipe.isActive) {
      throw makeError(404, 'Resep crafting tidak ditemukan.');
    }
    if (comp.level < Number(recipe.minLevel || 1)) {
      throw makeError(400, `Resep ${recipe.name} terbuka pada Level ${recipe.minLevel}.`);
    }

    const userInv = state.inventory.get(userId) || new Map();
    for (const ing of recipe.ingredients || []) {
      const ownedQty = Number(userInv.get(ing.itemId) || 0);
      if (ownedQty < Number(ing.quantity)) {
        const meta = state.items.get(ing.itemId);
        throw makeError(
          400,
          `Material ${meta?.name || ing.itemId} tidak cukup (butuh ${ing.quantity}, dimiliki ${ownedQty}).`
        );
      }
    }

    if (recipe.resultType === 'cosmetic' && state.unlocks.get(userId)?.has(recipe.resultId)) {
      throw makeError(409, `Dekorasi ${recipe.name} sudah kamu miliki di habitat.`);
    }

    // Kurangi bahan secara aman
    for (const ing of recipe.ingredients || []) {
      await addInventoryQty(userId, ing.itemId, -Number(ing.quantity), nowMs);
    }

    let resultLabel = recipe.name;
    if (recipe.resultType === 'cosmetic') {
      await grantShopUnlock(userId, recipe.resultId, 'crafting', nowMs);
    } else {
      await addInventoryQty(userId, recipe.resultId, Number(recipe.resultQuantity || 1), nowMs);
      resultLabel = state.items.get(recipe.resultId)?.name || recipe.name;
    }

    const progress = await applyProgressAndMilestones({
      userId,
      comp,
      rawXp: 15,
      rawAff: 8,
      nextMood: 'happy',
      nowMs
    });

    const craftMem = await unlockMemoryByTemplate({
      userId,
      templateId: 'mem_mysterious_discovery',
      companionId: comp.id,
      speciesId: comp.speciesId,
      metadata: { recipeId: recipe.id, recipeName: recipe.name, idempotencyKey },
      nowMs
    });
    if (craftMem) progress.unlockedMemories.push(craftMem);

    persistLocalFallback();

    return {
      recipe,
      craftedName: resultLabel,
      inventory: getInventory(userId),
      companion: formatCompanion(comp, nowMs),
      unlockedMemories: progress.unlockedMemories,
      unlocks: Array.from((state.unlocks.get(userId) || new Map()).keys())
    };
  });
}

// ==========================================
// 5. HABITAT, CUSTOMIZATION & SHOP
// ==========================================

function getHabitat(userId, nowMs = Date.now()) {
  assertEchoEnabled();
  const { comp } = getPrimaryCompanionOrThrow(userId);
  const cu = getOrCreateCustomizationSync(userId, nowMs);
  const unlockedIds = new Set((state.unlocks.get(userId) || new Map()).keys());

  const habitats = Array.from(state.habitats.values())
    .filter(h => h.isActive)
    .sort((a, b) => a.sortOrder - b.sortOrder)
    .map(h => ({
      ...h,
      unlocked: h.isDefault || unlockedIds.has('dec_moonlight_habitat') && h.id === 'moonlight_sanctuary'
    }));

  const ownedCosmetics = Array.from(state.shopItems.values())
    .filter(si => unlockedIds.has(si.id))
    .map(si => ({ ...si }));

  return {
    customization: cu,
    habitats,
    ownedCosmetics,
    companion: formatCompanion(comp, nowMs)
  };
}

async function customizeHabitat({ userId, updates = {}, nowMs = Date.now() }) {
  assertEchoEnabled();

  return withUserLock(userId, async () => {
    const { comp } = getPrimaryCompanionOrThrow(userId);
    const cu = getOrCreateCustomizationSync(userId, nowMs);
    const unlockedIds = new Set((state.unlocks.get(userId) || new Map()).keys());

    const assertOwned = (itemId, expectedSubSlot = null) => {
      if (!itemId) return null;
      const si = state.shopItems.get(itemId);
      if (!si || !unlockedIds.has(itemId)) {
        throw makeError(403, `Item kosmetik "${itemId}" belum dimiliki.`);
      }
      if (expectedSubSlot && si.subSlot !== expectedSubSlot) {
        throw makeError(400, `Item "${si.name}" bukan untuk slot ${expectedSubSlot}.`);
      }
      return si.id;
    };

    if (updates.habitatId !== undefined) {
      const hId = String(updates.habitatId || 'cozy_garden');
      const h = state.habitats.get(hId);
      if (!h || !h.isActive) throw makeError(404, 'Habitat tidak ditemukan.');
      if (!h.isDefault && hId === 'moonlight_sanctuary' && !unlockedIds.has('dec_moonlight_habitat')) {
        throw makeError(403, 'Buka Moonlight Habitat di Toko ECHO terlebih dahulu.');
      }
      cu.habitatId = hId;
    }

    const slotMap = [
      ['backgroundItemId', 'background'],
      ['furnitureItemId', 'furniture'],
      ['plantItemId', 'plant'],
      ['decorationItemId', 'decoration'],
      ['lightingItemId', 'lighting'],
      ['weatherItemId', 'weather'],
      ['memoryThemeId', 'memory_theme'],
      ['memoryFrameId', 'memory_frame']
    ];
    for (const [field, slot] of slotMap) {
      if (updates[field] !== undefined) {
        cu[field] = updates[field] ? assertOwned(updates[field], slot) : null;
      }
    }

    if (updates.outfitId !== undefined) {
      comp.equippedOutfitId = updates.outfitId ? assertOwned(updates.outfitId, 'outfit') : null;
    }
    if (updates.accessoryId !== undefined) {
      comp.equippedAccessoryId = updates.accessoryId ? assertOwned(updates.accessoryId, 'accessory') : null;
    }
    if (updates.animationId !== undefined) {
      comp.equippedAnimationId = updates.animationId ? assertOwned(updates.animationId, 'animation') : null;
    }

    const nowIso = new Date(nowMs).toISOString();
    cu.updatedAt = nowIso;
    comp.updatedAt = nowIso;
    state.customizations.set(userId, cu);
    await saveCompanionRow(comp);

    await execPg(
      `INSERT INTO echo_player_customizations
         (user_id, habitat_id, background_item_id, furniture_item_id, plant_item_id, decoration_item_id, lighting_item_id, weather_item_id, memory_theme_id, memory_frame_id, updated_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)
       ON CONFLICT (user_id) DO UPDATE SET
         habitat_id = EXCLUDED.habitat_id,
         background_item_id = EXCLUDED.background_item_id,
         furniture_item_id = EXCLUDED.furniture_item_id,
         plant_item_id = EXCLUDED.plant_item_id,
         decoration_item_id = EXCLUDED.decoration_item_id,
         lighting_item_id = EXCLUDED.lighting_item_id,
         weather_item_id = EXCLUDED.weather_item_id,
         memory_theme_id = EXCLUDED.memory_theme_id,
         memory_frame_id = EXCLUDED.memory_frame_id,
         updated_at = EXCLUDED.updated_at`,
      [
        userId,
        cu.habitatId,
        cu.backgroundItemId,
        cu.furnitureItemId,
        cu.plantItemId,
        cu.decorationItemId,
        cu.lightingItemId,
        cu.weatherItemId,
        cu.memoryThemeId,
        cu.memoryFrameId,
        nowIso
      ]
    );
    persistLocalFallback();

    return {
      customization: cu,
      companion: formatCompanion(comp, nowMs)
    };
  });
}

function getShop(userId) {
  assertEchoEnabled();
  const unlockedIds = new Set((state.unlocks.get(userId) || new Map()).keys());
  const userInv = state.inventory.get(userId) || new Map();

  const items = Array.from(state.shopItems.values())
    .filter(si => si.isActive)
    .sort((a, b) => a.sortOrder - b.sortOrder)
    .map(si => {
      const isConsumable = si.subSlot === 'consumable';
      const itemRef = si.metadata?.itemId || null;
      return {
        ...si,
        isConsumable,
        owned: !isConsumable && unlockedIds.has(si.id),
        ownedQuantity: isConsumable && itemRef ? Number(userInv.get(itemRef) || 0) : 0
      };
    });

  return {
    items,
    wallet: getWalletSummary(userId)
  };
}

async function purchaseShopItem({ userId, shopItemId, idempotencyKey = null, nowMs = Date.now() }) {
  assertEchoEnabled();
  const eco = getEconomyStore();

  return withUserLock(userId, async () => {
    const { comp } = getPrimaryCompanionOrThrow(userId);
    const cleanKey = idempotencyKey ? `epur:${userId}:${String(idempotencyKey).slice(0, 90)}` : null;
    if (cleanKey && state.purchasesByIdem.has(cleanKey)) {
      const prevPurchase = state.purchasesByIdem.get(cleanKey);
      return {
        idempotentReplay: true,
        purchase: prevPurchase,
        shopItem: state.shopItems.get(prevPurchase.shopItemId),
        wallet: getWalletSummary(userId)
      };
    }

    const si = state.shopItems.get(String(shopItemId || '').trim());
    if (!si || !si.isActive) {
      throw makeError(404, 'Produk tidak ditemukan atau sedang tidak tersedia.');
    }

    const isConsumable = si.subSlot === 'consumable';
    const userUnlocks = state.unlocks.get(userId) || new Map();
    if (!isConsumable && userUnlocks.has(si.id)) {
      throw makeError(409, `Kamu sudah memiliki ${si.name}.`);
    }

    const price = Math.trunc(Number(si.price));
    let walletTxId = null;

    if (si.currency === 'diamonds') {
      const spendRes = await eco.spendDiamonds({
        userId,
        amount: price,
        txType: 'ECHO_PURCHASE',
        referenceId: si.id,
        idempotencyKey: cleanKey || `echo_${crypto.randomUUID()}`,
        description: `Pembelian ECHO: ${si.name}`,
        metadata: { shopItemId: si.id, category: si.category },
        nowMs
      });
      walletTxId = spendRes.transaction?.id || null;
    } else {
      const debit = await leaderboard.adjustUserPoints(userId, -price);
      if (debit?.error) {
        throw makeError(debit.status || 400, debit.error);
      }
      walletTxId = `coins_${Date.now()}`;
    }

    if (isConsumable && si.metadata?.itemId) {
      await addInventoryQty(userId, si.metadata.itemId, Number(si.metadata.quantity || 1), nowMs);
    } else {
      await grantShopUnlock(userId, si.id, 'shop', nowMs);
    }

    // Pengalaman premium membuka memori spesial (jika ada)
    let unlockedMemory = null;
    if (si.metadata?.unlockMemoryId) {
      unlockedMemory = await unlockMemoryByTemplate({
        userId,
        templateId: si.metadata.unlockMemoryId,
        companionId: comp.id,
        speciesId: comp.speciesId,
        metadata: { viaShopItemId: si.id },
        nowMs
      });
    }

    const purchase = {
      id: `epur_${crypto.randomUUID()}`,
      userId,
      shopItemId: si.id,
      currency: si.currency,
      amount: price,
      walletTxId,
      idempotencyKey: cleanKey,
      createdAt: new Date(nowMs).toISOString()
    };
    state.purchases.push(purchase);
    if (cleanKey) state.purchasesByIdem.set(cleanKey, purchase);

    await execPg(
      `INSERT INTO echo_purchases (id, user_id, shop_item_id, currency, amount, wallet_tx_id, idempotency_key, created_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
      [purchase.id, userId, si.id, si.currency, price, walletTxId, cleanKey, purchase.createdAt]
    );
    persistLocalFallback();

    return {
      idempotentReplay: false,
      purchase,
      shopItem: si,
      unlockedMemory,
      wallet: getWalletSummary(userId)
    };
  });
}

// ==========================================
// 6. DAILY & WEEKLY REWARDS (Server-Date Verified)
// ==========================================

function getRewards(userId, nowMs = Date.now()) {
  assertEchoEnabled();
  const dateKey = getWibDateKey(nowMs);
  const weekKey = getWibWeekKey(nowMs);
  const userClaims = state.rewardClaims.filter(c => c.userId === userId);
  const dailyClaimsCount = userClaims.filter(c => c.rewardScope === 'daily' && c.periodKey === weekKey).length;
  const claimedToday = userClaims.some(c => c.rewardScope === 'daily' && c.metadata?.dateKey === dateKey);

  const dailyList = Array.from(state.rewards.values())
    .filter(r => r.isActive && r.rewardScope === 'daily')
    .sort((a, b) => a.dayIndex - b.dayIndex);
  const weeklyList = Array.from(state.rewards.values())
    .filter(r => r.isActive && r.rewardScope === 'weekly')
    .sort((a, b) => a.dayIndex - b.dayIndex);

  const daily = dailyList.map((r, idx) => {
    const claimed = userClaims.some(c => c.rewardId === r.id && c.periodKey === weekKey);
    const eligible = !claimed && !claimedToday && idx === dailyClaimsCount;
    return { ...r, claimed, eligible, periodKey: weekKey };
  });

  const weekly = weeklyList.map(r => {
    const claimed = userClaims.some(c => c.rewardId === r.id && c.periodKey === weekKey);
    return { ...r, claimed, eligible: !claimed, periodKey: weekKey };
  });

  return {
    dateKey,
    weekKey,
    claimedToday,
    daily,
    weekly,
    history: userClaims.slice(-15).reverse()
  };
}

async function claimReward({ userId, rewardId, idempotencyKey = null, nowMs = Date.now() }) {
  assertEchoEnabled();
  const eco = getEconomyStore();

  return withUserLock(userId, async () => {
    getPrimaryCompanionOrThrow(userId);
    const cleanKey = idempotencyKey ? `erwc:${userId}:${String(idempotencyKey).slice(0, 90)}` : null;
    if (cleanKey && state.rewardClaimsByIdem.has(cleanKey)) {
      const prev = state.rewardClaimsByIdem.get(cleanKey);
      return {
        idempotentReplay: true,
        claim: prev,
        rewards: getRewards(userId, nowMs),
        wallet: getWalletSummary(userId)
      };
    }

    const reward = state.rewards.get(String(rewardId || '').trim());
    if (!reward || !reward.isActive) {
      throw makeError(404, 'Hadiah tidak ditemukan atau sudah dinonaktifkan.');
    }

    const status = getRewards(userId, nowMs);
    const list = reward.rewardScope === 'daily' ? status.daily : status.weekly;
    const entry = list.find(x => x.id === reward.id);
    if (!entry) throw makeError(404, 'Jadwal hadiah tidak ditemukan.');
    if (entry.claimed) throw makeError(409, 'Hadiah pada periode ini sudah diklaim.');
    if (!entry.eligible) {
      throw makeError(400, reward.rewardScope === 'daily' ? 'Hadiah harian untuk hari ini belum tersedia atau sudah diklaim.' : 'Hadiah belum memenuhi syarat klaim.');
    }

    const periodKey = status.weekKey;
    const qty = Math.max(1, Number(reward.quantity || 1));

    if (reward.rewardType === 'coins') {
      await leaderboard.adjustUserPoints(userId, qty);
    } else if (reward.rewardType === 'diamonds') {
      await eco.grantDiamondReward({
        userId,
        amount: qty,
        txType: 'ECHO_REWARD',
        referenceId: reward.id,
        idempotencyKey: cleanKey || `${reward.id}_${periodKey}`,
        description: `Hadiah ECHO: ${reward.title}`,
        metadata: { rewardId: reward.id, scope: reward.rewardScope, periodKey },
        nowMs
      });
    } else if (reward.rewardType === 'item' && reward.rewardRef) {
      await addInventoryQty(userId, reward.rewardRef, qty, nowMs);
    } else if (reward.rewardType === 'cosmetic' && reward.rewardRef) {
      await grantShopUnlock(userId, reward.rewardRef, 'echo_reward', nowMs);
    }

    const claim = {
      id: `erwc_${crypto.randomUUID()}`,
      userId,
      rewardId: reward.id,
      rewardScope: reward.rewardScope,
      periodKey,
      rewardsGranted: {
        rewardType: reward.rewardType,
        rewardRef: reward.rewardRef,
        quantity: qty,
        title: reward.title
      },
      metadata: { dateKey: status.dateKey },
      idempotencyKey: cleanKey,
      claimedAt: new Date(nowMs).toISOString()
    };

    state.rewardClaims.push(claim);
    if (cleanKey) state.rewardClaimsByIdem.set(cleanKey, claim);

    await execPg(
      `INSERT INTO echo_reward_claims (id, user_id, reward_id, reward_scope, period_key, rewards_granted, idempotency_key, claimed_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
      [claim.id, userId, reward.id, reward.rewardScope, periodKey, JSON.stringify(claim.rewardsGranted), cleanKey, claim.claimedAt]
    );
    persistLocalFallback();

    return {
      idempotentReplay: false,
      claim,
      rewards: getRewards(userId, nowMs),
      wallet: getWalletSummary(userId)
    };
  });
}

async function updatePreferences({ userId, soundEnabled, animationsEnabled, nowMs = Date.now() }) {
  return withUserLock(userId, async () => {
    const player = getOrCreatePlayerSync(userId, nowMs);
    if (typeof soundEnabled === 'boolean') player.soundEnabled = soundEnabled;
    if (typeof animationsEnabled === 'boolean') player.animationsEnabled = animationsEnabled;
    player.updatedAt = new Date(nowMs).toISOString();
    await savePlayerRow(player);
    persistLocalFallback();
    return player;
  });
}

// ==========================================
// 7. ADMIN CMS MANAGEMENT & ANALYTICS
// ==========================================

function getAdminOverview(nowMs = Date.now()) {
  const dayMs = 24 * 3600 * 1000;
  const players = Array.from(state.players.values());
  const onboardedPlayers = players.filter(p => p.onboarded);
  const activeDay = onboardedPlayers.filter(p => nowMs - new Date(p.updatedAt).getTime() <= dayMs).length;
  const activeWeek = onboardedPlayers.filter(p => nowMs - new Date(p.updatedAt).getTime() <= 7 * dayMs).length;

  const speciesCounts = new Map();
  for (const c of state.companions.values()) {
    if (c.isPrimary) speciesCounts.set(c.speciesId, (speciesCounts.get(c.speciesId) || 0) + 1);
  }
  const popularSpecies = Array.from(speciesCounts.entries())
    .map(([speciesId, count]) => ({
      speciesId,
      name: state.species.get(speciesId)?.name || speciesId,
      count
    }))
    .sort((a, b) => b.count - a.count);

  const coinsSpentExplorations = Array.from(state.explorations.values()).reduce((s, e) => s + Number(e.costCoins || 0), 0);
  const coinsSpentShop = state.purchases.filter(p => p.currency === 'coins').reduce((s, p) => s + Number(p.amount || 0), 0);
  const diamondsSpentShop = state.purchases.filter(p => p.currency === 'diamonds').reduce((s, p) => s + Number(p.amount || 0), 0);

  const cosmeticCounts = new Map();
  for (const p of state.purchases) {
    cosmeticCounts.set(p.shopItemId, (cosmeticCounts.get(p.shopItemId) || 0) + 1);
  }
  const topCosmetics = Array.from(cosmeticCounts.entries())
    .map(([shopItemId, count]) => ({
      shopItemId,
      name: state.shopItems.get(shopItemId)?.name || shopItemId,
      count
    }))
    .sort((a, b) => b.count - a.count)
    .slice(0, 8);

  return {
    analytics: {
      totalPlayers: onboardedPlayers.length,
      dailyActivePlayers: activeDay,
      weeklyActivePlayers: activeWeek,
      totalExplorations: state.explorations.size,
      totalMemoriesCollected: state.memories.size,
      coinsSpentTotal: coinsSpentExplorations + coinsSpentShop,
      diamondsSpentTotal: diamondsSpentShop,
      popularSpecies,
      topCosmetics
    },
    settings: state.settings,
    species: Array.from(state.species.values()).filter(s => !s.deletedAt).sort((a, b) => a.sortOrder - b.sortOrder),
    locations: Array.from(state.locations.values()).filter(l => !l.deletedAt).sort((a, b) => a.sortOrder - b.sortOrder),
    items: Array.from(state.items.values()).sort((a, b) => a.sortOrder - b.sortOrder),
    recipes: Array.from(state.recipes.values()).sort((a, b) => a.sortOrder - b.sortOrder),
    shopItems: Array.from(state.shopItems.values()).sort((a, b) => a.sortOrder - b.sortOrder),
    memoryTemplates: Array.from(state.memoryTemplates.values()).sort((a, b) => a.sortOrder - b.sortOrder),
    rewards: Array.from(state.rewards.values()).sort((a, b) => a.sortOrder - b.sortOrder)
  };
}

async function updateGameSettings(patch = {}, adminUser = null) {
  const s = state.settings;
  if (patch.enabled !== undefined) s.enabled = Boolean(patch.enabled);
  if (patch.xpMultiplier !== undefined) s.xpMultiplier = Math.max(0.1, Math.min(10, Number(patch.xpMultiplier) || 1));
  if (patch.affectionMultiplier !== undefined) s.affectionMultiplier = Math.max(0.1, Math.min(10, Number(patch.affectionMultiplier) || 1));
  if (patch.maxActiveExplorations !== undefined) s.maxActiveExplorations = Math.max(1, Math.min(5, Math.trunc(Number(patch.maxActiveExplorations) || 1)));
  if (patch.talkCooldownSeconds !== undefined) s.talkCooldownSeconds = Math.max(0, Math.trunc(Number(patch.talkCooldownSeconds) || 0));
  if (patch.playCooldownSeconds !== undefined) s.playCooldownSeconds = Math.max(0, Math.trunc(Number(patch.playCooldownSeconds) || 0));
  if (patch.walkCooldownSeconds !== undefined) s.walkCooldownSeconds = Math.max(0, Math.trunc(Number(patch.walkCooldownSeconds) || 0));
  if (patch.observeCooldownSeconds !== undefined) s.observeCooldownSeconds = Math.max(0, Math.trunc(Number(patch.observeCooldownSeconds) || 0));
  if (patch.giftCoinsCost !== undefined) s.giftCoinsCost = Math.max(10, Math.trunc(Number(patch.giftCoinsCost) || 100));
  if (patch.seasonalEventActive !== undefined) s.seasonalEventActive = Boolean(patch.seasonalEventActive);
  if (patch.seasonalEventName !== undefined) s.seasonalEventName = String(patch.seasonalEventName || '').trim().slice(0, 80) || s.seasonalEventName;
  s.updatedAt = new Date().toISOString();
  s.updatedBy = adminUser?.username || 'admin';

  await execPg(
    `UPDATE echo_game_settings SET
       enabled = $1, xp_multiplier = $2, affection_multiplier = $3, max_active_explorations = $4,
       talk_cooldown_seconds = $5, play_cooldown_seconds = $6, walk_cooldown_seconds = $7,
       observe_cooldown_seconds = $8, gift_coins_cost = $9, seasonal_event_active = $10,
       seasonal_event_name = $11, updated_at = $12, updated_by = $13
     WHERE id = 1`,
    [
      s.enabled,
      s.xpMultiplier,
      s.affectionMultiplier,
      s.maxActiveExplorations,
      s.talkCooldownSeconds,
      s.playCooldownSeconds,
      s.walkCooldownSeconds,
      s.observeCooldownSeconds,
      s.giftCoinsCost,
      s.seasonalEventActive,
      s.seasonalEventName,
      s.updatedAt,
      s.updatedBy
    ]
  );
  persistLocalFallback();
  return s;
}

async function upsertSpecies(payload = {}) {
  const id = String(payload.id || `sp_${crypto.randomUUID().slice(0, 8)}`).trim().toLowerCase().replace(/[^a-z0-9_-]/g, '_');
  const existing = state.species.get(id) || {};
  const record = {
    id,
    name: String(payload.name || existing.name || '').trim(),
    title: String(payload.title ?? existing.title ?? '').trim(),
    personality: String(payload.personality || existing.personality || 'Curious and Cheerful').trim(),
    element: String(payload.element || existing.element || 'Starlight').trim(),
    rarity: ['Common', 'Uncommon', 'Rare', 'Epic', 'Legendary'].includes(payload.rarity) ? payload.rarity : (existing.rarity || 'Common'),
    description: String(payload.description ?? existing.description ?? '').trim(),
    lore: String(payload.lore ?? existing.lore ?? '').trim(),
    discoveryLocationId: payload.discoveryLocationId !== undefined ? (payload.discoveryLocationId || null) : (existing.discoveryLocationId || null),
    discoveryHint: String(payload.discoveryHint ?? existing.discoveryHint ?? '').trim(),
    discoveryCondition: payload.discoveryCondition || existing.discoveryCondition || {},
    isStarter: payload.isStarter !== undefined ? Boolean(payload.isStarter) : Boolean(existing.isStarter),
    accentColor: String(payload.accentColor || existing.accentColor || '#A78BFA').trim(),
    illustrationKey: String(payload.illustrationKey || existing.illustrationKey || 'lumi').trim(),
    customImageUrl: String(payload.customImageUrl ?? existing.customImageUrl ?? '').trim(),
    isActive: payload.isActive !== undefined ? Boolean(payload.isActive) : (existing.isActive !== undefined ? existing.isActive : true),
    deletedAt: null,
    sortOrder: Number(payload.sortOrder ?? existing.sortOrder ?? state.species.size + 1)
  };
  if (!record.name) throw makeError(400, 'Nama spesies wajib diisi.');
  state.species.set(id, record);
  await execPg(
    `INSERT INTO echo_species (id, name, title, personality, element, rarity, description, lore, discovery_location_id, discovery_hint, discovery_condition, is_starter, accent_color, illustration_key, custom_image_url, is_active, deleted_at, sort_order, updated_at)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,NULL,$17,NOW())
     ON CONFLICT (id) DO UPDATE SET
       name = EXCLUDED.name, title = EXCLUDED.title, personality = EXCLUDED.personality, element = EXCLUDED.element,
       rarity = EXCLUDED.rarity, description = EXCLUDED.description, lore = EXCLUDED.lore,
       discovery_location_id = EXCLUDED.discovery_location_id, discovery_hint = EXCLUDED.discovery_hint,
       discovery_condition = EXCLUDED.discovery_condition, is_starter = EXCLUDED.is_starter,
       accent_color = EXCLUDED.accent_color, illustration_key = EXCLUDED.illustration_key,
       custom_image_url = EXCLUDED.custom_image_url, is_active = EXCLUDED.is_active,
       deleted_at = NULL, sort_order = EXCLUDED.sort_order, updated_at = NOW()`,
    [
      record.id, record.name, record.title, record.personality, record.element, record.rarity,
      record.description, record.lore, record.discoveryLocationId, record.discoveryHint,
      JSON.stringify(record.discoveryCondition), record.isStarter, record.accentColor,
      record.illustrationKey, record.customImageUrl, record.isActive, record.sortOrder
    ]
  );
  persistLocalFallback();
  return record;
}

async function softDeleteSpecies(id) {
  const sp = state.species.get(id);
  if (!sp) throw makeError(404, 'Spesies tidak ditemukan.');
  if (sp.id === 'lumi') throw makeError(400, 'Spesies starter utama Lumi tidak dapat dihapus.');
  sp.deletedAt = new Date().toISOString();
  sp.isActive = false;
  await execPg('UPDATE echo_species SET deleted_at = $1, is_active = FALSE WHERE id = $2', [sp.deletedAt, id]);
  persistLocalFallback();
  return sp;
}

async function upsertLocation(payload = {}) {
  const id = String(payload.id || `loc_${crypto.randomUUID().slice(0, 8)}`).trim().toLowerCase().replace(/[^a-z0-9_-]/g, '_');
  const existing = state.locations.get(id) || {};
  const record = {
    id,
    name: String(payload.name || existing.name || '').trim(),
    description: String(payload.description ?? existing.description ?? '').trim(),
    themeKey: String(payload.themeKey || existing.themeKey || 'forest').trim(),
    costCoins: Math.max(0, Math.trunc(Number(payload.costCoins ?? existing.costCoins ?? 100))),
    durationSeconds: Math.max(5, Math.trunc(Number(payload.durationSeconds ?? existing.durationSeconds ?? 300))),
    minLevel: Math.max(1, Math.trunc(Number(payload.minLevel ?? existing.minLevel ?? 1))),
    minAffection: Math.max(0, Math.trunc(Number(payload.minAffection ?? existing.minAffection ?? 0))),
    rewardCoinsMin: Math.max(0, Math.trunc(Number(payload.rewardCoinsMin ?? existing.rewardCoinsMin ?? 50))),
    rewardCoinsMax: Math.max(0, Math.trunc(Number(payload.rewardCoinsMax ?? existing.rewardCoinsMax ?? 100))),
    rewardXp: Math.max(0, Math.trunc(Number(payload.rewardXp ?? existing.rewardXp ?? 30))),
    rewardAffection: Math.max(0, Math.trunc(Number(payload.rewardAffection ?? existing.rewardAffection ?? 10))),
    rewardPool: Array.isArray(payload.rewardPool) ? payload.rewardPool : (existing.rewardPool || []),
    memoryTemplateId: payload.memoryTemplateId !== undefined ? (payload.memoryTemplateId || null) : (existing.memoryTemplateId || null),
    discoverableSpeciesId: payload.discoverableSpeciesId !== undefined ? (payload.discoverableSpeciesId || null) : (existing.discoverableSpeciesId || null),
    discoveryChance: Math.max(0, Math.min(1, Number(payload.discoveryChance ?? existing.discoveryChance ?? 0.3))),
    isActive: payload.isActive !== undefined ? Boolean(payload.isActive) : (existing.isActive !== undefined ? existing.isActive : true),
    deletedAt: null,
    sortOrder: Number(payload.sortOrder ?? existing.sortOrder ?? state.locations.size + 1)
  };
  if (record.rewardCoinsMax < record.rewardCoinsMin) record.rewardCoinsMax = record.rewardCoinsMin;
  if (!record.name) throw makeError(400, 'Nama lokasi wajib diisi.');
  state.locations.set(id, record);
  await execPg(
    `INSERT INTO echo_locations (id, name, description, theme_key, cost_coins, duration_seconds, min_level, min_affection, reward_coins_min, reward_coins_max, reward_xp, reward_affection, reward_pool, memory_template_id, discoverable_species_id, discovery_chance, is_active, deleted_at, sort_order, updated_at)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,NULL,$18,NOW())
     ON CONFLICT (id) DO UPDATE SET
       name = EXCLUDED.name, description = EXCLUDED.description, theme_key = EXCLUDED.theme_key,
       cost_coins = EXCLUDED.cost_coins, duration_seconds = EXCLUDED.duration_seconds,
       min_level = EXCLUDED.min_level, min_affection = EXCLUDED.min_affection,
       reward_coins_min = EXCLUDED.reward_coins_min, reward_coins_max = EXCLUDED.reward_coins_max,
       reward_xp = EXCLUDED.reward_xp, reward_affection = EXCLUDED.reward_affection,
       reward_pool = EXCLUDED.reward_pool, memory_template_id = EXCLUDED.memory_template_id,
       discoverable_species_id = EXCLUDED.discoverable_species_id, discovery_chance = EXCLUDED.discovery_chance,
       is_active = EXCLUDED.is_active, deleted_at = NULL, sort_order = EXCLUDED.sort_order, updated_at = NOW()`,
    [
      record.id, record.name, record.description, record.themeKey, record.costCoins, record.durationSeconds,
      record.minLevel, record.minAffection, record.rewardCoinsMin, record.rewardCoinsMax, record.rewardXp,
      record.rewardAffection, JSON.stringify(record.rewardPool), record.memoryTemplateId,
      record.discoverableSpeciesId, record.discoveryChance, record.isActive, record.sortOrder
    ]
  );
  persistLocalFallback();
  return record;
}

async function softDeleteLocation(id) {
  const loc = state.locations.get(id);
  if (!loc) throw makeError(404, 'Lokasi tidak ditemukan.');
  loc.deletedAt = new Date().toISOString();
  loc.isActive = false;
  await execPg('UPDATE echo_locations SET deleted_at = $1, is_active = FALSE WHERE id = $2', [loc.deletedAt, id]);
  persistLocalFallback();
  return loc;
}

async function upsertShopItem(payload = {}) {
  const id = String(payload.id || `shop_${crypto.randomUUID().slice(0, 8)}`).trim().toLowerCase().replace(/[^a-z0-9_-]/g, '_');
  const existing = state.shopItems.get(id) || {};
  const validCategories = ['outfits', 'accessories', 'habitat_decorations', 'memory_themes', 'special_animations', 'premium_experiences'];
  const record = {
    id,
    name: String(payload.name || existing.name || '').trim(),
    description: String(payload.description ?? existing.description ?? '').trim(),
    category: validCategories.includes(payload.category) ? payload.category : (existing.category || 'habitat_decorations'),
    subSlot: String(payload.subSlot || existing.subSlot || 'decoration').trim(),
    currency: payload.currency === 'diamonds' ? 'diamonds' : (payload.currency === 'coins' ? 'coins' : (existing.currency || 'coins')),
    price: Math.max(1, Math.trunc(Number(payload.price ?? existing.price ?? 100))),
    rarity: ['Common', 'Uncommon', 'Rare', 'Epic', 'Legendary'].includes(payload.rarity) ? payload.rarity : (existing.rarity || 'Common'),
    previewKey: String(payload.previewKey || existing.previewKey || 'sparkle').trim(),
    customImageUrl: String(payload.customImageUrl ?? existing.customImageUrl ?? '').trim(),
    metadata: payload.metadata || existing.metadata || {},
    isFeatured: payload.isFeatured !== undefined ? Boolean(payload.isFeatured) : Boolean(existing.isFeatured),
    isActive: payload.isActive !== undefined ? Boolean(payload.isActive) : (existing.isActive !== undefined ? existing.isActive : true),
    sortOrder: Number(payload.sortOrder ?? existing.sortOrder ?? state.shopItems.size + 1)
  };
  if (!record.name) throw makeError(400, 'Nama item toko wajib diisi.');
  state.shopItems.set(id, record);
  await execPg(
    `INSERT INTO echo_shop_items (id, name, description, category, sub_slot, currency, price, rarity, preview_key, custom_image_url, metadata, is_featured, is_active, sort_order, updated_at)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,NOW())
     ON CONFLICT (id) DO UPDATE SET
       name = EXCLUDED.name, description = EXCLUDED.description, category = EXCLUDED.category,
       sub_slot = EXCLUDED.sub_slot, currency = EXCLUDED.currency, price = EXCLUDED.price,
       rarity = EXCLUDED.rarity, preview_key = EXCLUDED.preview_key, custom_image_url = EXCLUDED.custom_image_url,
       metadata = EXCLUDED.metadata, is_featured = EXCLUDED.is_featured, is_active = EXCLUDED.is_active,
       sort_order = EXCLUDED.sort_order, updated_at = NOW()`,
    [
      record.id, record.name, record.description, record.category, record.subSlot, record.currency,
      record.price, record.rarity, record.previewKey, record.customImageUrl, JSON.stringify(record.metadata),
      record.isFeatured, record.isActive, record.sortOrder
    ]
  );
  persistLocalFallback();
  return record;
}

async function upsertItem(payload = {}) {
  const id = String(payload.id || `item_${crypto.randomUUID().slice(0, 8)}`).trim().toLowerCase().replace(/[^a-z0-9_-]/g, '_');
  const existing = state.items.get(id) || {};
  const record = {
    id,
    name: String(payload.name || existing.name || '').trim(),
    description: String(payload.description ?? existing.description ?? '').trim(),
    category: ['material', 'gift', 'consumable', 'crafted'].includes(payload.category) ? payload.category : (existing.category || 'material'),
    rarity: ['Common', 'Uncommon', 'Rare', 'Epic', 'Legendary'].includes(payload.rarity) ? payload.rarity : (existing.rarity || 'Common'),
    iconKey: String(payload.iconKey || existing.iconKey || 'forest_leaf').trim(),
    affectionBonus: Math.max(0, Math.trunc(Number(payload.affectionBonus ?? existing.affectionBonus ?? 8))),
    xpBonus: Math.max(0, Math.trunc(Number(payload.xpBonus ?? existing.xpBonus ?? 10))),
    sellCoins: Math.max(0, Math.trunc(Number(payload.sellCoins ?? existing.sellCoins ?? 15))),
    isGiftable: payload.isGiftable !== undefined ? Boolean(payload.isGiftable) : Boolean(existing.isGiftable),
    isActive: payload.isActive !== undefined ? Boolean(payload.isActive) : (existing.isActive !== undefined ? existing.isActive : true),
    sortOrder: Number(payload.sortOrder ?? existing.sortOrder ?? state.items.size + 1)
  };
  if (!record.name) throw makeError(400, 'Nama item wajib diisi.');
  state.items.set(id, record);
  await execPg(
    `INSERT INTO echo_items (id, name, description, category, rarity, icon_key, affection_bonus, xp_bonus, sell_coins, is_giftable, is_active, sort_order, updated_at)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,NOW())
     ON CONFLICT (id) DO UPDATE SET
       name = EXCLUDED.name, description = EXCLUDED.description, category = EXCLUDED.category,
       rarity = EXCLUDED.rarity, icon_key = EXCLUDED.icon_key, affection_bonus = EXCLUDED.affection_bonus,
       xp_bonus = EXCLUDED.xp_bonus, sell_coins = EXCLUDED.sell_coins, is_giftable = EXCLUDED.is_giftable,
       is_active = EXCLUDED.is_active, sort_order = EXCLUDED.sort_order, updated_at = NOW()`,
    [
      record.id, record.name, record.description, record.category, record.rarity, record.iconKey,
      record.affectionBonus, record.xpBonus, record.sellCoins, record.isGiftable, record.isActive, record.sortOrder
    ]
  );
  persistLocalFallback();
  return record;
}

async function upsertRecipe(payload = {}) {
  const id = String(payload.id || `craft_${crypto.randomUUID().slice(0, 8)}`).trim().toLowerCase().replace(/[^a-z0-9_-]/g, '_');
  const existing = state.recipes.get(id) || {};
  const record = {
    id,
    name: String(payload.name || existing.name || '').trim(),
    description: String(payload.description ?? existing.description ?? '').trim(),
    resultType: payload.resultType === 'cosmetic' ? 'cosmetic' : 'item',
    resultId: String(payload.resultId || existing.resultId || '').trim(),
    resultQuantity: Math.max(1, Math.trunc(Number(payload.resultQuantity ?? existing.resultQuantity ?? 1))),
    minLevel: Math.max(1, Math.trunc(Number(payload.minLevel ?? existing.minLevel ?? 1))),
    ingredients: Array.isArray(payload.ingredients) ? payload.ingredients : (existing.ingredients || []),
    isActive: payload.isActive !== undefined ? Boolean(payload.isActive) : (existing.isActive !== undefined ? existing.isActive : true),
    sortOrder: Number(payload.sortOrder ?? existing.sortOrder ?? state.recipes.size + 1)
  };
  if (!record.name || !record.resultId) throw makeError(400, 'Nama resep dan target hasil wajib diisi.');
  state.recipes.set(id, record);
  await execPg(
    `INSERT INTO echo_crafting_recipes (id, name, description, result_type, result_id, result_quantity, min_level, ingredients, is_active, sort_order, updated_at)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,NOW())
     ON CONFLICT (id) DO UPDATE SET
       name = EXCLUDED.name, description = EXCLUDED.description, result_type = EXCLUDED.result_type,
       result_id = EXCLUDED.result_id, result_quantity = EXCLUDED.result_quantity, min_level = EXCLUDED.min_level,
       ingredients = EXCLUDED.ingredients, is_active = EXCLUDED.is_active, sort_order = EXCLUDED.sort_order, updated_at = NOW()`,
    [
      record.id, record.name, record.description, record.resultType, record.resultId,
      record.resultQuantity, record.minLevel, JSON.stringify(record.ingredients), record.isActive, record.sortOrder
    ]
  );
  persistLocalFallback();
  return record;
}

async function upsertMemoryTemplate(payload = {}) {
  const id = String(payload.id || `mem_${crypto.randomUUID().slice(0, 8)}`).trim().toLowerCase().replace(/[^a-z0-9_-]/g, '_');
  const existing = state.memoryTemplates.get(id) || {};
  const validCategories = ['Adventure', 'Friendship', 'Discovery', 'Milestone', 'Seasonal'];
  const record = {
    id,
    title: String(payload.title || existing.title || '').trim(),
    description: String(payload.description ?? existing.description ?? '').trim(),
    category: validCategories.includes(payload.category) ? payload.category : (existing.category || 'Discovery'),
    rarity: ['Common', 'Uncommon', 'Rare', 'Epic', 'Legendary'].includes(payload.rarity) ? payload.rarity : (existing.rarity || 'Common'),
    triggerType: String(payload.triggerType || existing.triggerType || 'manual').trim(),
    triggerRef: payload.triggerRef !== undefined ? (payload.triggerRef || null) : (existing.triggerRef || null),
    relatedLocationId: payload.relatedLocationId !== undefined ? (payload.relatedLocationId || null) : (existing.relatedLocationId || null),
    artKey: String(payload.artKey || existing.artKey || 'first_meeting').trim(),
    customImageUrl: String(payload.customImageUrl ?? existing.customImageUrl ?? '').trim(),
    isSeasonal: payload.isSeasonal !== undefined ? Boolean(payload.isSeasonal) : Boolean(existing.isSeasonal),
    isActive: payload.isActive !== undefined ? Boolean(payload.isActive) : (existing.isActive !== undefined ? existing.isActive : true),
    sortOrder: Number(payload.sortOrder ?? existing.sortOrder ?? state.memoryTemplates.size + 1)
  };
  if (!record.title) throw makeError(400, 'Judul template memori wajib diisi.');
  state.memoryTemplates.set(id, record);
  await execPg(
    `INSERT INTO echo_memory_templates (id, title, description, category, rarity, trigger_type, trigger_ref, related_location_id, art_key, custom_image_url, is_seasonal, is_active, sort_order, updated_at)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,NOW())
     ON CONFLICT (id) DO UPDATE SET
       title = EXCLUDED.title, description = EXCLUDED.description, category = EXCLUDED.category,
       rarity = EXCLUDED.rarity, trigger_type = EXCLUDED.trigger_type, trigger_ref = EXCLUDED.trigger_ref,
       related_location_id = EXCLUDED.related_location_id, art_key = EXCLUDED.art_key,
       custom_image_url = EXCLUDED.custom_image_url, is_seasonal = EXCLUDED.is_seasonal,
       is_active = EXCLUDED.is_active, sort_order = EXCLUDED.sort_order, updated_at = NOW()`,
    [
      record.id, record.title, record.description, record.category, record.rarity, record.triggerType,
      record.triggerRef, record.relatedLocationId, record.artKey, record.customImageUrl,
      record.isSeasonal, record.isActive, record.sortOrder
    ]
  );
  persistLocalFallback();
  return record;
}

async function upsertReward(payload = {}) {
  const id = String(payload.id || `rw_${crypto.randomUUID().slice(0, 8)}`).trim().toLowerCase().replace(/[^a-z0-9_-]/g, '_');
  const existing = state.rewards.get(id) || {};
  const record = {
    id,
    rewardScope: payload.rewardScope === 'weekly' ? 'weekly' : 'daily',
    dayIndex: Math.max(1, Math.trunc(Number(payload.dayIndex ?? existing.dayIndex ?? 1))),
    title: String(payload.title || existing.title || '').trim(),
    description: String(payload.description ?? existing.description ?? '').trim(),
    rewardType: ['coins', 'diamonds', 'item', 'cosmetic'].includes(payload.rewardType) ? payload.rewardType : (existing.rewardType || 'coins'),
    rewardRef: payload.rewardRef !== undefined ? (payload.rewardRef || null) : (existing.rewardRef || null),
    quantity: Math.max(1, Math.trunc(Number(payload.quantity ?? existing.quantity ?? 1))),
    isActive: payload.isActive !== undefined ? Boolean(payload.isActive) : (existing.isActive !== undefined ? existing.isActive : true),
    sortOrder: Number(payload.sortOrder ?? existing.sortOrder ?? state.rewards.size + 1)
  };
  if (!record.title) throw makeError(400, 'Judul hadiah wajib diisi.');
  state.rewards.set(id, record);
  await execPg(
    `INSERT INTO echo_daily_rewards (id, reward_scope, day_index, title, description, reward_type, reward_ref, quantity, is_active, sort_order)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
     ON CONFLICT (id) DO UPDATE SET
       reward_scope = EXCLUDED.reward_scope, day_index = EXCLUDED.day_index, title = EXCLUDED.title,
       description = EXCLUDED.description, reward_type = EXCLUDED.reward_type, reward_ref = EXCLUDED.reward_ref,
       quantity = EXCLUDED.quantity, is_active = EXCLUDED.is_active, sort_order = EXCLUDED.sort_order`,
    [
      record.id, record.rewardScope, record.dayIndex, record.title, record.description,
      record.rewardType, record.rewardRef, record.quantity, record.isActive, record.sortOrder
    ]
  );
  persistLocalFallback();
  return record;
}

module.exports = {
  hydrateFromPostgres,
  resetForTests,
  getProfile,
  completeOnboarding,
  getCompanion,
  interactWithCompanion,
  careForCompanion,
  evolveCompanion,
  giveGift,
  listLocations,
  startExploration,
  getActiveExploration,
  claimExploration,
  listMemories,
  getMemoryDetail,
  toggleFavoriteMemory,
  getCollection,
  getInventory,
  craftRecipe,
  getHabitat,
  customizeHabitat,
  getShop,
  purchaseShopItem,
  getRewards,
  claimReward,
  updatePreferences,
  getAdminOverview,
  updateGameSettings,
  upsertSpecies,
  softDeleteSpecies,
  upsertLocation,
  softDeleteLocation,
  upsertShopItem,
  upsertItem,
  upsertRecipe,
  upsertMemoryTemplate,
  upsertReward
};
