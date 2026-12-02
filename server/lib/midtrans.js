// Integrasi Midtrans Core API (Direct Charge API v2) Sandbox untuk PlayGo
// Dokumentasi resmi: https://docs.midtrans.com/reference/core-api-overview
// - Charge API      : POST /v2/charge
// - Status API      : GET /v2/{order_id}/status
// - Cancel API      : POST /v2/{order_id}/cancel
// - Callback Verify : SHA512(order_id + status_code + gross_amount + ServerKey)
// PENTING: Menggunakan CORE API, BUKAN SNAP (tanpa popup snap, tanpa redirect snap)!
const crypto = require('crypto');
const { reloadDotEnvIfChanged } = require('../migrate');

// 2 Metode Pembayaran Resmi Midtrans Core API untuk PlayGo:
// 1. GoPay Dynamic QRIS (payment_type: 'qris', acquirer: 'gopay')
// 2. BCA Virtual Account (payment_type: 'bank_transfer', bank: 'bca')
const MIDTRANS_PAYMENT_METHODS = [
  {
    code: 'qris',
    midtransType: 'qris',
    acquirer: 'gopay',
    bank: 'QRIS',
    label: 'GoPay Dynamic QRIS',
    category: 'qris',
    badge: 'Instan',
    description: 'Scan QRIS dinamis (GoPay) via GoPay, OVO, DANA, ShopeePay, atau mobile banking.'
  },
  {
    code: 'bca_va',
    midtransType: 'bank_transfer',
    bank: 'BCA',
    label: 'BCA Virtual Account',
    category: 'va',
    badge: 'Populer',
    description: 'Transfer via myBCA, BCA Mobile, KlikBCA, atau ATM BCA.'
  }
];

function findPaymentMethodMeta(code) {
  const raw = String(code || '').trim().toLowerCase();
  if (!raw) {
    return MIDTRANS_PAYMENT_METHODS[0]; // default GoPay Dynamic QRIS
  }
  const aliasMap = {
    bca_va: 'bca_va',
    bca: 'bca_va',
    bc: 'bca_va',
    qris: 'qris',
    gopay_qris: 'qris',
    gopay: 'qris',
    gp: 'qris',
    qr: 'qris',
    sp: 'qris'
  };

  const resolvedCode = aliasMap[raw];
  if (!resolvedCode) return null;
  return MIDTRANS_PAYMENT_METHODS.find(m => m.code === resolvedCode) || null;
}

function stripEnvQuotes(val) {
  return String(val || '').trim().replace(/^['"]|['"]$/g, '');
}

let lastKeyMismatchWarning = '';

function getMidtransConfig() {
  reloadDotEnvIfChanged();
  const serverKey = stripEnvQuotes(process.env.MIDTRANS_SERVER_KEY);
  const clientKey = stripEnvQuotes(process.env.MIDTRANS_CLIENT_KEY);
  const merchantId = stripEnvQuotes(process.env.MIDTRANS_MERCHANT_ID);
  const envIsProd =
    process.env.MIDTRANS_IS_PRODUCTION === 'true' ||
    process.env.MIDTRANS_IS_PRODUCTION === '1';

  let isProduction = envIsProd;
  if (serverKey.startsWith('SB-Mid-') || serverKey.startsWith('SB-')) {
    isProduction = false;
    if (envIsProd && lastKeyMismatchWarning !== 'sandbox_override') {
      lastKeyMismatchWarning = 'sandbox_override';
      console.warn('[MIDTRANS CONFIG] MIDTRANS_SERVER_KEY memakai prefix Sandbox (SB-Mid-), otomatis memakai endpoint Sandbox.');
    }
  } else if (serverKey.startsWith('Mid-server-') || serverKey.startsWith('Mid-')) {
    isProduction = true;
    if (!envIsProd && lastKeyMismatchWarning !== 'prod_override') {
      lastKeyMismatchWarning = 'prod_override';
      console.warn('[MIDTRANS CONFIG] MIDTRANS_SERVER_KEY memakai prefix Production (Mid-server-), otomatis memakai endpoint Production.');
    }
  }

  const baseUrl = isProduction
    ? 'https://api.midtrans.com'
    : 'https://api.sandbox.midtrans.com';

  return {
    gateway: 'midtrans',
    serverKey,
    clientKey,
    merchantId,
    isProduction,
    isConfigured: Boolean(serverKey),
    baseUrl,
    chargeUrl: `${baseUrl}/v2/charge`,
    statusUrl: orderId => `${baseUrl}/v2/${encodeURIComponent(orderId)}/status`,
    cancelUrl: orderId => `${baseUrl}/v2/${encodeURIComponent(orderId)}/cancel`
  };
}

async function sendMidtransCharge(config, chargePayload) {
  const basicAuthHeader = `Basic ${Buffer.from(`${config.serverKey}:`).toString('base64')}`;

  let res;
  try {
    res = await fetch(config.chargeUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        Authorization: basicAuthHeader
      },
      body: JSON.stringify(chargePayload),
      signal: typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function'
        ? AbortSignal.timeout(15000)
        : undefined
    });
  } catch (netErr) {
    console.error('[MIDTRANS NETWORK ERROR]', {
      url: config.chargeUrl,
      isProduction: config.isProduction,
      paymentType: chargePayload.payment_type,
      error: netErr.message
    });
    const err = new Error('Tidak dapat terhubung ke server Midtrans. Silakan coba beberapa saat lagi.');
    err.status = 502;
    err.expose = true;
    throw err;
  }

  const rawText = await res.text();
  let data = {};
  try {
    data = rawText ? JSON.parse(rawText) : {};
  } catch {
    data = { status_message: rawText };
  }

  const codeStr = data.status_code !== undefined && data.status_code !== null ? String(data.status_code) : '';
  const ok = res.ok && (!codeStr || codeStr === '200' || codeStr === '201');
  if (ok) {
    return { ok: true, httpStatus: res.status, statusCode: codeStr || '201', data };
  }

  const validationMsg = Array.isArray(data.validation_messages) && data.validation_messages.length > 0
    ? data.validation_messages.join(', ')
    : '';
  const parts = [data.status_message, validationMsg].filter(Boolean);
  const errorMsg = parts.length > 0 ? parts.join(' - ') : rawText || `Midtrans Core API Error (${res.status})`;

  console.error('[MIDTRANS CHARGE ERROR]', {
    url: config.chargeUrl,
    isProduction: config.isProduction,
    paymentType: chargePayload.payment_type,
    httpStatus: res.status,
    statusCode: codeStr || String(res.status),
    statusMessage: data.status_message,
    validationMessages: data.validation_messages
  });

  return {
    ok: false,
    httpStatus: res.status,
    statusCode: codeStr || String(res.status),
    errorMsg,
    data
  };
}

function buildMidtransFailureError(result) {
  const code = String(result?.statusCode || result?.httpStatus || '502');
  let detail = result?.errorMsg || 'Transaksi Midtrans gagal diproses.';
  if (code === '401') {
    detail += ' Pastikan MIDTRANS_SERVER_KEY sesuai dengan mode Sandbox/Production di Dashboard Midtrans.';
  } else if (code === '402') {
    detail += ' Pastikan channel pembayaran (GoPay/QRIS & BCA Virtual Account) sudah diaktifkan di Dashboard Midtrans.';
  }
  const err = new Error(`Midtrans (${code}): ${detail}`);
  err.status = ['400', '401', '402', '404', '406', '409', '412', '422'].includes(code) ? 400 : 502;
  err.expose = true;
  err.midtransCode = code;
  return err;
}

function buildQrImageUrl(qrString) {
  if (!qrString) return null;
  return `https://api.qrserver.com/v1/create-qr-code/?size=300x300&margin=10&data=${encodeURIComponent(qrString)}`;
}

async function getPaymentMethods(amount = 10000) {
  return {
    success: true,
    gateway: 'midtrans',
    source: 'midtrans_core_catalog',
    amount: Number(amount) || 10000,
    methods: MIDTRANS_PAYMENT_METHODS
  };
}

/**
 * Buat transaksi langsung via Midtrans Core API v2 Charge (TANPA SNAP)
 * Endpoint: POST https://api.sandbox.midtrans.com/v2/charge
 * Auth: Basic base64(serverKey + ':')
 */
async function createInvoice({
  orderId,
  pkg,
  user,
  host = '',
  callbackPath = '/api/topup/notification',
  returnUrlOverride = '',
  paymentMethod = 'qris'
}) {
  const config = getMidtransConfig();
  const unitPrice = Number(pkg?.price ?? pkg?.priceIdr ?? pkg?.amountIdr ?? 0);
  const totalDiamonds = Number(pkg?.totalDiamonds ?? pkg?.diamonds ?? pkg?.coins ?? 0);
  const methodMeta = findPaymentMethodMeta(paymentMethod);
  if (!methodMeta) {
    const err = new Error('Metode pembayaran tidak didukung. Gunakan GoPay Dynamic QRIS (qris) atau BCA Virtual Account (bca_va).');
    err.status = 400;
    throw err;
  }
  const paymentAmount = Math.trunc(unitPrice);

  const isDummyKey =
    !config.serverKey ||
    config.serverKey.includes('sandbox-key') ||
    config.serverKey.includes('test-key') ||
    config.serverKey.startsWith('SB-Mid-server-playgo');

  const shouldMockInTest =
    (process.env.NODE_ENV === 'test' && process.env.MIDTRANS_LIVE_TEST !== '1') ||
    process.env.MIDTRANS_SIMULATION === 'true' ||
    isDummyKey;

  // Fallback simulasi jika dalam test environment atau key belum diisi di sandbox
  if (shouldMockInTest) {
    const isVa = methodMeta.code === 'bca_va';
    const isQris = methodMeta.code === 'qris';

    const mockVa = isVa ? `70070${String(Date.now()).slice(-8)}` : null;

    const mockQr = isQris
      ? `00020101021226590014ID.LINKAJA.WWW01189360091800215505920208215505920303UMI520458125303360540${paymentAmount}5802ID5912PLAYGO STORE6007JAKARTA62200116${orderId}6304ABCD`
      : null;

    return {
      success: true,
      gateway: 'midtrans',
      orderId,
      reference: `midtrans_tx_${orderId}`,
      paymentUrl: null, // PENTING: Tidak ada SNAP redirect/popup
      vaNumber: mockVa,
      qrString: mockQr,
      qrCodeUrl: buildQrImageUrl(mockQr),
      deeplinkUrl: null,
      actions: [
        ...(mockQr ? [{ name: 'generate-qr-code', method: 'GET', url: buildQrImageUrl(mockQr) }] : [])
      ],
      paymentMethod: methodMeta.code,
      paymentMethodName: methodMeta.label,
      paymentCategory: methodMeta.category,
      bank: methodMeta.bank || null,
      statusCode: '201',
      statusMessage: 'SUCCESS (MIDTRANS CORE API SIMULATION)',
      grossAmount: paymentAmount,
      diamonds: totalDiamonds,
      status: 'pending',
      isSimulation: true
    };
  }

  if (!config.isConfigured) {
    const err = new Error(
      'Sistem pembayaran Midtrans Core API belum dikonfigurasi. Pastikan MIDTRANS_SERVER_KEY telah diisi di file .env.'
    );
    err.status = 503;
    err.expose = true;
    throw err;
  }

  if (!Number.isFinite(paymentAmount) || paymentAmount <= 0) {
    const err = new Error('Nominal pembayaran harus lebih dari 0.');
    err.status = 400;
    err.expose = true;
    throw err;
  }

  const configuredBaseUrl = String(process.env.PUBLIC_URL || process.env.APP_URL || '').trim().replace(/\/+$/, '');
  const sanitizedHost = String(host || '').replace(/[^a-zA-Z0-9.:-]/g, '');

  let returnUrl = returnUrlOverride;
  if (!returnUrl && configuredBaseUrl) returnUrl = configuredBaseUrl;
  if (!returnUrl && sanitizedHost) {
    const proto = sanitizedHost.includes('localhost') || sanitizedHost.startsWith('127.0.0.1') ? 'http' : 'https';
    returnUrl = `${proto}://${sanitizedHost}`;
  }
  if (!returnUrl) returnUrl = 'https://playgo.devgate.my.id';

  const cleanUsername = String(user?.username || 'player').replace(/[^a-zA-Z0-9._-]/g, '') || 'player';
  const cleanCustomerName =
    String(user?.name || user?.username || 'PlayGo Player')
      .replace(/[^a-zA-Z0-9 ]/g, ' ')
      .trim()
      .slice(0, 30) || 'PlayGo Player';
  const rawEmail = String(user?.email || '').trim().toLowerCase();
  const email = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(rawEmail)
    ? rawEmail
    : `${cleanUsername}@playgo.devgate.my.id`;
  const digitsPhone = String(user?.phone || '').replace(/\D/g, '');
  const phoneNumber = digitsPhone.length >= 8 && digitsPhone.length <= 15 ? digitsPhone : '081234567890';
  const rawTitle = `${pkg?.name || 'Diamonds'} (${totalDiamonds} ${callbackPath.includes('economy') ? 'Diamonds' : 'Coins'})`;
  const productTitle = rawTitle.replace(/[^a-zA-Z0-9 ()_+\-.,]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 50) || 'PlayGo Topup';

  // Susun payload Core API charge sesuai tipe pembayaran
  const baseDetails = {
    transaction_details: {
      order_id: orderId,
      gross_amount: paymentAmount
    },
    customer_details: {
      first_name: cleanCustomerName,
      email,
      phone: phoneNumber
    },
    item_details: [
      {
        id: String(pkg?.id || 'diamonds_topup').replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 50) || 'diamonds_topup',
        price: paymentAmount,
        quantity: 1,
        name: productTitle
      }
    ]
  };

  const buildChargePayload = typeOverride => {
    const pType = typeOverride || methodMeta.midtransType;
    const payload = { ...baseDetails, payment_type: pType };
    if (pType === 'bank_transfer') {
      payload.bank_transfer = { bank: 'bca' };
    } else if (pType === 'qris') {
      payload.qris = { acquirer: methodMeta.acquirer || 'gopay' };
    } else if (pType === 'gopay') {
      payload.gopay = { enable_callback: true, callback_url: returnUrl };
    }
    return payload;
  };

  let chargeRes = await sendMidtransCharge(config, buildChargePayload());

  // Jika akun merchant produksi hanya mengaktifkan channel GoPay (tanpa QRIS terpisah),
  // fallback otomatis ke payment_type='gopay' yang tetap mengeluarkan QR dinamis GoPay + deeplink.
  if (
    !chargeRes.ok &&
    methodMeta.code === 'qris' &&
    (chargeRes.statusCode === '402' || /not activated|not enabled|unsupported payment_type/i.test(chargeRes.errorMsg || ''))
  ) {
    console.warn('[MIDTRANS] Channel qris belum aktif di merchant, fallback otomatis ke payment_type=gopay (Dynamic QRIS).');
    chargeRes = await sendMidtransCharge(config, buildChargePayload('gopay'));
  }

  if (!chargeRes.ok) {
    throw buildMidtransFailureError(chargeRes);
  }

  const data = chargeRes.data;

  // Parse VA Numbers
  let vaNumber = null;
  if (Array.isArray(data.va_numbers) && data.va_numbers.length > 0) {
    vaNumber = data.va_numbers[0].va_number || null;
  } else if (data.briva_number) {
    vaNumber = data.briva_number;
  } else if (data.permata_va_number) {
    vaNumber = data.permata_va_number;
  } else if (data.bill_key) {
    vaNumber = `${data.biller_code || ''} ${data.bill_key}`;
  }

  // Parse QRIS
  const qrString = data.qr_string || null;

  // Parse Actions (Deeplink, QR image)
  const actions = Array.isArray(data.actions) ? data.actions : [];
  const deeplinkAction = actions.find(
    a => a.name === 'deeplink-redirect' || a.name === 'deeplink'
  );
  const qrAction = actions.find(
    a => a.name === 'generate-qr-code' || a.name === 'generate-qr-code-v2'
  );

  const deeplinkUrl = deeplinkAction?.url || null;
  const qrCodeUrl = qrAction?.url || (qrString ? buildQrImageUrl(qrString) : null);

  return {
    success: true,
    gateway: 'midtrans',
    orderId,
    reference: data.transaction_id || null,
    paymentUrl: null, // STRICTLY CORE API: no snap redirect
    vaNumber,
    qrString,
    qrCodeUrl,
    deeplinkUrl,
    actions,
    paymentMethod: methodMeta.code,
    paymentMethodName: methodMeta.label,
    paymentCategory: methodMeta.category,
    bank: methodMeta.bank || null,
    statusCode: String(data.status_code || '201'),
    statusMessage: data.status_message || 'SUCCESS',
    grossAmount: Number(data.gross_amount || paymentAmount),
    diamonds: totalDiamonds,
    status: 'pending'
  };
}

/**
 * Verifikasi signature webhook notifikasi dari Midtrans secara aman (constant-time)
 * Rumus signature webhook Midtrans:
 * SHA512(order_id + status_code + gross_amount + ServerKey)
 */
function verifyMidtransCallback(payload) {
  const config = getMidtransConfig();
  const orderId = String(payload?.order_id || payload?.orderId || '').trim();
  const statusCode = String(payload?.status_code || payload?.statusCode || '').trim();
  const grossAmount = String(payload?.gross_amount || payload?.grossAmount || '').trim();
  const signatureKey = String(payload?.signature_key || payload?.signature || '').trim();

  if (!signatureKey || !orderId || !statusCode || !grossAmount || !config.serverKey) {
    return false;
  }

  const hashPayload = `${orderId}${statusCode}${grossAmount}${config.serverKey}`;
  const expectedSignature = crypto.createHash('sha512').update(hashPayload).digest('hex');

  try {
    const receivedBuf = Buffer.from(signatureKey, 'utf-8');
    const expectedBuf = Buffer.from(expectedSignature, 'utf-8');
    return (
      receivedBuf.length === expectedBuf.length &&
      crypto.timingSafeEqual(receivedBuf, expectedBuf)
    );
  } catch {
    return false;
  }
}

/**
 * Normalisasi payload callback webhook Midtrans ke format standar PlayGo
 */
function normalizeMidtransCallbackPayload(payload) {
  const orderId = String(payload?.order_id || payload?.orderId || '').trim();
  const transactionStatus = String(payload?.transaction_status || '').toLowerCase().trim();
  const fraudStatus = String(payload?.fraud_status || '').toLowerCase().trim();
  const paymentType = String(payload?.payment_type || '').toLowerCase().trim();
  const statusCode = String(payload?.status_code || '').trim();

  let resultCode = '01'; // Default: PENDING
  let statusMessage = payload?.status_message || transactionStatus || 'PENDING';

  if (transactionStatus === 'settlement') {
    resultCode = '00';
    statusMessage = 'SUCCESS';
  } else if (transactionStatus === 'capture') {
    if (fraudStatus === 'accept' || !fraudStatus) {
      resultCode = '00';
      statusMessage = 'SUCCESS';
    } else {
      resultCode = '02';
      statusMessage = `CAPTURE_${fraudStatus.toUpperCase()}`;
    }
  } else if (['deny', 'cancel', 'expire', 'failure'].includes(transactionStatus)) {
    resultCode = '02';
    statusMessage = transactionStatus.toUpperCase();
  }

  return {
    gateway: 'midtrans',
    merchantOrderId: orderId,
    amount: payload?.gross_amount ? Number(payload.gross_amount) : null,
    merchantCode: payload?.merchant_id || null,
    resultCode,
    statusCode: resultCode,
    statusMessage,
    reference: payload?.transaction_id || null,
    signature: payload?.signature_key || null,
    paymentMethod: paymentType || 'midtrans',
    rawStatus: transactionStatus,
    rawFraudStatus: fraudStatus
  };
}

/**
 * Cek status transaksi via Midtrans Status API v2
 * GET https://api.sandbox.midtrans.com/v2/{order_id}/status
 */
async function checkMidtransStatus(orderId) {
  const config = getMidtransConfig();
  const isDummyKey =
    !config.serverKey ||
    config.serverKey.includes('sandbox-key') ||
    config.serverKey.includes('test-key') ||
    config.serverKey.startsWith('SB-Mid-server-playgo');

  if (!config.isConfigured || process.env.NODE_ENV === 'test' || isDummyKey) {
    return {
      statusCode: '01',
      status: '01',
      resultCode: '01',
      statusMessage: 'PENDING_SIMULATION',
      amount: null
    };
  }

  try {
    const basicAuthHeader = `Basic ${Buffer.from(`${config.serverKey}:`).toString('base64')}`;
    const res = await fetch(config.statusUrl(orderId), {
      method: 'GET',
      headers: {
        Accept: 'application/json',
        Authorization: basicAuthHeader
      }
    });

    if (!res.ok) {
      return {
        statusCode: '01',
        status: '01',
        resultCode: '01',
        statusMessage: `Midtrans Status Error (${res.status})`
      };
    }

    const data = await res.json();
    const transactionStatus = String(data?.transaction_status || '').toLowerCase().trim();
    const fraudStatus = String(data?.fraud_status || '').toLowerCase().trim();

    let resultCode = '01';
    if (transactionStatus === 'settlement') {
      resultCode = '00';
    } else if (transactionStatus === 'capture' && (fraudStatus === 'accept' || !fraudStatus)) {
      resultCode = '00';
    } else if (['deny', 'cancel', 'expire', 'failure'].includes(transactionStatus)) {
      resultCode = '02';
    }

    return {
      statusCode: resultCode,
      status: resultCode,
      resultCode,
      statusMessage: data.status_message || transactionStatus.toUpperCase(),
      amount: data.gross_amount ? Number(data.gross_amount) : null,
      raw: data
    };
  } catch (err) {
    console.warn('[MIDTRANS CHECK STATUS ERROR]', err.message);
    return {
      statusCode: '01',
      status: '01',
      resultCode: '01',
      statusMessage: err.message
    };
  }
}

module.exports = {
  MIDTRANS_PAYMENT_METHODS,
  findPaymentMethodMeta,
  getMidtransConfig,
  getPaymentMethods,
  createInvoice,
  verifyMidtransCallback,
  normalizeMidtransCallbackPayload,
  checkMidtransStatus,
  buildQrImageUrl
};
