// API publik modul shop: katalog dan definisi item (dipakai ludo dan admin) plus route toko.
// Modul ini ada di siklus impor dengan ludo lewat items, jadi route dimuat saat dipanggil.
'use strict';

const items = require('./items');

module.exports = {
  list: items.list,
  get: items.get,
  catalog: items.catalog,
  protectorsOf: items.protectorsOf,
  registerShopRoutes: (api, deps) => require('./routes').registerShopRoutes(api, deps)
};
