// Hint Langkah Terbaik: menyorot bidak paling menguntungkan saat giliran pemilik.
// Perhitungannya berjalan di klien (utils/oceanBlueHints.mjs); server hanya menentukan siapa yang berhak.
module.exports = {
  id: 'hint',
  label: 'Hint Langkah Terbaik',
  icon: '🌊',
  defaults: {},

  normalize() {
    return {};
  },

  describe() {
    return 'Menyorot bidak dengan peluang posisi paling menguntungkan dan mengurutkannya (#1, #2, #3) saat giliranmu.';
  },

  init() {
    return {};
  },

  publicState() {
    return {};
  }
};
