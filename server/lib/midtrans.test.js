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
