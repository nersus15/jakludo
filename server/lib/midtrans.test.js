process.env.NODE_ENV = 'test';

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');
const paymentGateway = require('./paymentGateway');
const midtrans = require('./midtrans');

test('Midtrans Core API: Gateway name is midtrans by default', () => {
  const active = paymentGateway.getActiveGatewayName();
  assert.equal(active, 'midtrans');
});

test('Midtrans Core API: Catalog contains strictly GoPay Dynamic QRIS and BCA Virtual Account', () => {
  const catalog = paymentGateway.getPaymentMethodsCatalog('midtrans');
  assert.equal(catalog.length, 2);

  const codes = catalog.map(m => m.code);
  assert.deepEqual(codes, ['qris', 'bca_va']);
  assert.equal(catalog[0].label, 'GoPay Dynamic QRIS');
  assert.equal(catalog[0].acquirer, 'gopay');
  assert.equal(catalog[1].label, 'BCA Virtual Account');
});

test('Midtrans Core API: createInvoice generates Core API charges without SNAP & rejects unsupported methods', async () => {
  const pkg = { id: 'diamond_50', name: '50 Coins', price: 5000, totalDiamonds: 50 };
  const user = { id: 'u1', username: 'player1', name: 'Player One' };

  // 1. GoPay Dynamic QRIS
  const qrisRes = await paymentGateway.createInvoice({
    gateway: 'midtrans',
    orderId: 'PGD_TEST_QRIS',
    pkg,
    user,
    paymentMethod: 'qris'
  });
  assert.equal(qrisRes.success, true);
  assert.equal(qrisRes.gateway, 'midtrans');
  assert.equal(qrisRes.paymentUrl, null, 'Must NOT have Snap paymentUrl');
  assert.equal(qrisRes.paymentMethod, 'qris');
  assert.equal(qrisRes.paymentMethodName, 'GoPay Dynamic QRIS');
  assert.ok(qrisRes.qrString, 'Must return QR string for GoPay Dynamic QRIS');
  assert.ok(qrisRes.qrCodeUrl, 'Must return QR code image URL for GoPay Dynamic QRIS');

  // 2. Alias gopay otomatis memakai GoPay Dynamic QRIS
  const gopayAliasRes = await paymentGateway.createInvoice({
    gateway: 'midtrans',
    orderId: 'PGD_TEST_GOPAY_ALIAS',
    pkg,
    user,
    paymentMethod: 'gopay'
  });
  assert.equal(gopayAliasRes.success, true);
  assert.equal(gopayAliasRes.paymentMethod, 'qris');
  assert.ok(gopayAliasRes.qrString, 'Must return dynamic QRIS for gopay alias');

  // 3. BCA Virtual Account
  const bcaRes = await paymentGateway.createInvoice({
    gateway: 'midtrans',
    orderId: 'PGD_TEST_BCA',
    pkg,
    user,
    paymentMethod: 'bca_va'
  });
  assert.equal(bcaRes.success, true);
  assert.equal(bcaRes.gateway, 'midtrans');
  assert.equal(bcaRes.paymentUrl, null, 'Must NOT have Snap paymentUrl');
  assert.ok(bcaRes.vaNumber, 'Must return VA Number for BCA');
  assert.equal(bcaRes.bank, 'BCA');

  // 4. Metode lain di luar GoPay Dynamic QRIS & BCA VA ditolak dengan status 400
  for (const unsupported of ['bni_va', 'bri_va', 'shopeepay', 'dana', 'ovo']) {
    await assert.rejects(
      () =>
        paymentGateway.createInvoice({
          gateway: 'midtrans',
          orderId: `PGD_TEST_${unsupported.toUpperCase()}`,
          pkg,
          user,
          paymentMethod: unsupported
        }),
      err => err.status === 400
    );
  }
});

test('Midtrans Core API: Webhook signature verification and normalization', () => {
  const prevKey = process.env.MIDTRANS_SERVER_KEY;
  const serverKey = 'SB-Mid-server-playgo-sandbox-key';
  process.env.MIDTRANS_SERVER_KEY = serverKey;
  try {
    const orderId = 'PGD_ORDER_123';
    const statusCode = '200';
    const grossAmount = '5000.00';

    const validSig = crypto
      .createHash('sha512')
      .update(`${orderId}${statusCode}${grossAmount}${serverKey}`)
      .digest('hex');

    const validPayload = {
      order_id: orderId,
      status_code: statusCode,
      gross_amount: grossAmount,
      signature_key: validSig,
      transaction_status: 'settlement',
      payment_type: 'bank_transfer',
      transaction_id: 'midtrans_tx_123'
    };

    assert.equal(paymentGateway.verifyCallback(validPayload), true);

    const invalidPayload = { ...validPayload, signature_key: 'invalid_sha512_hash' };
    assert.equal(paymentGateway.verifyCallback(invalidPayload), false);

    // Normalization
    const normalized = paymentGateway.normalizeCallback(validPayload);
    assert.equal(normalized.gateway, 'midtrans');
    assert.equal(normalized.merchantOrderId, orderId);
    assert.equal(normalized.resultCode, '00');
    assert.equal(normalized.statusMessage, 'SUCCESS');
    assert.equal(normalized.reference, 'midtrans_tx_123');
  } finally {
    if (prevKey === undefined) delete process.env.MIDTRANS_SERVER_KEY;
    else process.env.MIDTRANS_SERVER_KEY = prevKey;
  }
});

test('Midtrans Core API: getMidtransConfig menyesuaikan endpoint Production/Sandbox otomatis berdasar prefix key', () => {
  const prevKey = process.env.MIDTRANS_SERVER_KEY;
  const prevProd = process.env.MIDTRANS_IS_PRODUCTION;
  try {
    process.env.MIDTRANS_SERVER_KEY = 'Mid-server-live-example-key';
    process.env.MIDTRANS_IS_PRODUCTION = 'false';
    const prodCfg = midtrans.getMidtransConfig();
    assert.equal(prodCfg.isProduction, true);
    assert.equal(prodCfg.chargeUrl, 'https://api.midtrans.com/v2/charge');

    process.env.MIDTRANS_SERVER_KEY = 'SB-Mid-server-sandbox-example-key';
    process.env.MIDTRANS_IS_PRODUCTION = 'true';
    const sbCfg = midtrans.getMidtransConfig();
    assert.equal(sbCfg.isProduction, false);
    assert.equal(sbCfg.chargeUrl, 'https://api.sandbox.midtrans.com/v2/charge');
  } finally {
    if (prevKey === undefined) delete process.env.MIDTRANS_SERVER_KEY;
    else process.env.MIDTRANS_SERVER_KEY = prevKey;
    if (prevProd === undefined) delete process.env.MIDTRANS_IS_PRODUCTION;
    else process.env.MIDTRANS_IS_PRODUCTION = prevProd;
  }
});

test('Midtrans Core API: fallback otomatis qris -> gopay saat channel qris 402 & error 401/402 terstruktur (expose=true)', async () => {
  const prevEnv = {
    MIDTRANS_SERVER_KEY: process.env.MIDTRANS_SERVER_KEY,
    MIDTRANS_LIVE_TEST: process.env.MIDTRANS_LIVE_TEST,
    MIDTRANS_SIMULATION: process.env.MIDTRANS_SIMULATION
  };
  const origFetch = global.fetch;

  try {
    process.env.MIDTRANS_SERVER_KEY = 'Mid-server-live-mock-key-123';
    process.env.MIDTRANS_LIVE_TEST = '1';
    delete process.env.MIDTRANS_SIMULATION;

    const pkg = { id: 'pkg_starter', name: 'Starter', price: 5000, totalDiamonds: 10 };
    const user = { id: 'u_live', username: 'pemain1', name: 'Pemain Satu', email: 'pemain1@gmail.com' };

    // 1. qris 402 -> fallback ke payment_type='gopay' sukses mengembalikan QR & deeplink
    const calls = [];
    global.fetch = async (targetUrl, opts) => {
      const body = JSON.parse(opts.body);
      calls.push({ targetUrl, paymentType: body.payment_type });
      if (body.payment_type === 'qris') {
        return {
          ok: true,
          status: 200,
          text: async () => JSON.stringify({ status_code: '402', status_message: 'Payment channel is not activated.' })
        };
      }
      return {
        ok: true,
        status: 201,
        text: async () =>
          JSON.stringify({
            status_code: '201',
            status_message: 'Success, GoPay transaction is created',
            transaction_id: 'gp_live_tx_1',
            gross_amount: '5000.00',
            actions: [
              { name: 'generate-qr-code-v2', method: 'GET', url: 'https://api.midtrans.com/v2/gopay/qr_1.png' },
              { name: 'deeplink-redirect', method: 'GET', url: 'https://gojek.link/pay/1' }
            ]
          })
      };
    };

    const res = await midtrans.createInvoice({ orderId: 'PGD_LIVE_1', pkg, user, paymentMethod: 'qris' });
    assert.equal(calls.length, 2);
    assert.equal(calls[0].targetUrl, 'https://api.midtrans.com/v2/charge');
    assert.equal(calls[0].paymentType, 'qris');
    assert.equal(calls[1].paymentType, 'gopay');
    assert.equal(res.paymentMethod, 'qris');
    assert.equal(res.qrCodeUrl, 'https://api.midtrans.com/v2/gopay/qr_1.png');
    assert.equal(res.deeplinkUrl, 'https://gojek.link/pay/1');

    // 2. Penolakan 401/400 mempertahankan status_message + validation_messages dengan expose=true & status=400
    global.fetch = async () => ({
      ok: false,
      status: 400,
      text: async () =>
        JSON.stringify({
          status_code: '400',
          status_message: 'Validation Error',
          validation_messages: ['customer_details.email format is invalid']
        })
    });
    await assert.rejects(
      () => midtrans.createInvoice({ orderId: 'PGD_LIVE_2', pkg, user, paymentMethod: 'bca_va' }),
      err =>
        err.status === 400 &&
        err.expose === true &&
        /Validation Error/.test(err.message) &&
        /customer_details\.email/.test(err.message)
    );
  } finally {
    global.fetch = origFetch;
    if (prevEnv.MIDTRANS_SERVER_KEY === undefined) delete process.env.MIDTRANS_SERVER_KEY;
    else process.env.MIDTRANS_SERVER_KEY = prevEnv.MIDTRANS_SERVER_KEY;
    if (prevEnv.MIDTRANS_LIVE_TEST === undefined) delete process.env.MIDTRANS_LIVE_TEST;
    else process.env.MIDTRANS_LIVE_TEST = prevEnv.MIDTRANS_LIVE_TEST;
    if (prevEnv.MIDTRANS_SIMULATION === undefined) delete process.env.MIDTRANS_SIMULATION;
    else process.env.MIDTRANS_SIMULATION = prevEnv.MIDTRANS_SIMULATION;
  }
});
