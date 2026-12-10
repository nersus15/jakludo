// API publik modul Ludo: satu-satunya pintu bagi kode di luar server/modules/ludo/.
//
// Setiap berkas internal dimuat saat fungsi dipanggil, bukan saat index ini dimuat. Ludo berada dalam
// siklus impor dengan economy/store.js, items/force-return.js, dan social/store.js. Kalau berkas internal
// dimuat di top-level, pemanggil bisa menerima API yang belum lengkap tanpa error. Pemanggil di dalam
// siklus juga sebaiknya memakai `ludo.nama(...)` saat dipanggil, jangan di-destructure di top-level.
'use strict';

const internal = {
  store: () => require('./store'),
  engine: () => require('./engine'),
  lobby: () => require('./lobby'),
  inventory: () => require('./inventory'),
  organicBots: () => require('./organicBots'),
  skinSkills: () => require('./skinSkills')
};

// Setiap fungsi meneruskan panggilan ke berkas asalnya dengan nama yang sama
const fromStore = name => (...args) => internal.store()[name](...args);
const fromEngine = name => (...args) => internal.engine()[name](...args);
const fromLobby = name => (...args) => internal.lobby()[name](...args);
const fromInventory = name => (...args) => internal.inventory()[name](...args);
const fromOrganicBots = name => (...args) => internal.organicBots()[name](...args);
const fromSkinSkills = name => (...args) => internal.skinSkills()[name](...args);

module.exports = {
  // Map room Ludo. Dipakai engine game lain hanya untuk cek kode room bentrok (lihat catatan
  // rencana modular monolith, B2). Pemanggil tidak boleh menulisnya langsung.
  get rooms() {
    return internal.store().rooms;
  },

  // Siklus server (dipanggil dari server/index.js)
  init: fromStore('init'),
  restoreRooms: fromStore('restoreRooms'),
  flushRooms: fromStore('flushRooms'),
  stopAllTimers: fromStore('stopAllTimers'),
  getIo: fromStore('getIo'),

  // Penyiaran dan data room yang dipakai pemanggil produksi
  publicRoom: fromStore('publicRoom'),
  emitRoom: fromStore('emitRoom'),
  addHistory: fromStore('addHistory'),
  markRoomDirty: fromStore('markRoomDirty'),

  // Dipanggil ekonomi saat skin/status pertandingan berubah
  syncPlayerSkin: fromStore('syncPlayerSkin'),
  isUserInActiveMatch: fromStore('isUserInActiveMatch'),

  // Aksi dan baca untuk admin
  listRooms: fromStore('listRooms'),
  adminCloseRoom: fromStore('adminCloseRoom'),
  buildAdminSnapshot: fromStore('buildAdminSnapshot'),
  syncOwnedItems: fromStore('syncOwnedItems'),
  syncPlayerName: fromStore('syncPlayerName'),

  // Alur permainan dari socket dan HTTP
  createRoom: fromLobby('createRoom'),
  joinRoom: fromLobby('joinRoom'),
  findRandomPlayers: fromLobby('findRandomPlayers'),
  cancelRandomMatch: fromLobby('cancelRandomMatch'),
  updateSettings: fromLobby('updateSettings'),
  handleDeparture: fromLobby('handleDeparture'),
  startGame: fromEngine('startGame'),
  restartGame: fromEngine('restartGame'),
  triggerTurn: fromEngine('triggerTurn'),
  handleRoll: fromEngine('handleRoll'),
  handleMove: fromEngine('handleMove'),
  decideShield: fromEngine('decideShield'),
  useItem: fromEngine('useItem'),
  useSkinSkill: fromEngine('useSkinSkill'),

  // Stok item pemain (dipakai saat memuat profil dan setelah hadiah)
  loadOwned: fromInventory('loadOwned'),

  // Skin Ludo: katalog skill dan status skill yang dipakai ekonomi dan item
  normalizeSkillList: fromSkinSkills('normalizeSkillList'),
  defaultSkillsForAsset: fromSkinSkills('defaultSkillsForAsset'),
  describeSkills: fromSkinSkills('describeSkills'),
  skillCatalog: fromSkinSkills('skillCatalog'),
  isSkinInvisibleActive: fromSkinSkills('isSkinInvisibleActive'),

  // Avatar bot organik (dipakai rute profil)
  renderOrganicAvatarSvg: fromOrganicBots('renderOrganicAvatarSvg')
};
