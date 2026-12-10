// API publik modul payments: gateway pembayaran (DOKU, Duitku, Midtrans) plus route top-up Coins.
'use strict';

const gateway = require('./paymentGateway');

module.exports = {
  getActiveGatewayName: gateway.getActiveGatewayName,
  getGatewayAdapter: gateway.getGatewayAdapter,
  getActiveConfig: gateway.getActiveConfig,
  getPaymentMethodsCatalog: gateway.getPaymentMethodsCatalog,
  getPaymentMethods: gateway.getPaymentMethods,
  createInvoice: gateway.createInvoice,
  detectCallbackGateway: gateway.detectCallbackGateway,
  normalizeCallback: gateway.normalizeCallback,
  verifyCallback: gateway.verifyCallback,
  checkStatus: gateway.checkStatus,
  doku: gateway.doku,
  duitku: gateway.duitku,
  registerPaymentsRoutes: (api, deps) => require('./routes').registerPaymentsRoutes(api, deps)
};
