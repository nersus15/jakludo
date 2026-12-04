// Anti-Eliminasi: menahan injakan & Force Return lawan dengan konfirmasi pemilik.
// Mulai dengan `charges` kesempatan, +1 tiap bidak masuk finish, paling banyak `max`.
const { clampInt } = require('./params');

module.exports = {
  id: 'antiElimination',
  // ID event item yang dikirim ke klien (efek & suara), dipertahankan dari versi sebelumnya
  eventItemId: 'skinAntiElimination',
  label: 'Anti-Eliminasi',
  icon: '🛡️',
  defaults: { charges: 1, max: 3 },

  normalize(params = {}) {
    const max = clampInt(params.max, 1, 5, this.defaults.max);
    const charges = clampInt(params.charges, 0, max, Math.min(this.defaults.charges, max));
    return { charges, max };
  },

  describe({ charges, max }) {
    return `Menahan eliminasi dari injakan & Force Return dengan konfirmasi (${charges}x awal laga, +1 tiap bidak finish, maks. ${max}).`;
  },

  init({ charges, max }) {
    return { charges, max };
  },

  publicState(state) {
    return { charges: state.charges, max: state.max };
  }
};
