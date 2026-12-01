/* Demo frontend server for the Avalara commercetools connector.
 *
 * Walks through the usual shopper and merchant flows against a commercetools
 * project that has the connector deployed (extension + subscription), and
 * shows the resulting AvaTax documents. The connector reacts on its own:
 * the cart extension taxes carts on every cart update, the order
 * subscription commits on the configured order states and refunds on
 * returns.
 *
 * No build step and no dependencies:  node demo/server.js
 * Credentials are read from event/.env (override the file with DEMO_ENV).
 * The server keeps them; nothing is exposed to the browser.
 */

const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const envFile =
  process.env.DEMO_ENV || path.join(__dirname, '..', 'event', '.env');
const env = parseEnv(fs.readFileSync(envFile, 'utf8'));

const PORT = Number(process.env.DEMO_PORT || 3000);
const CURRENCY = 'USD';
/* The active connection. Defaults to event/.env, can be switched from the
 * UI with any project + API client (and optionally another AvaTax account). */
const DEFAULT_CONNECTION = {
  region: env.CTP_REGION,
  project: env.CTP_PROJECT_KEY,
  clientId: env.CTP_CLIENT_ID,
  clientSecret: env.CTP_CLIENT_SECRET,
  avalaraEnv: env.AVALARA_ENV || 'sandbox',
  avalaraUsername: env.AVALARA_USERNAME,
  avalaraPassword: env.AVALARA_PASSWORD,
  avalaraCompany: env.AVALARA_COMPANY_CODE,
  source: 'env',
};
let connection = { ...DEFAULT_CONNECTION };
const SLOT_TYPE_KEY = 'demo-line-slot';
const CUSTOM_LINE_ITEM_TYPE_KEY =
  env.CUSTOM_LINE_ITEM_CUSTOM_TYPE_KEY || 'avalara-connector-custom-line-item';

function connectionView() {
  return {
    source: connection.source,
    region: connection.region,
    project: connection.project,
    clientId: connection.clientId
      ? `${connection.clientId.slice(0, 4)}...`
      : null,
    avalaraEnv: connection.avalaraEnv,
    avalaraCompany: connection.avalaraCompany,
  };
}

function parseEnv(text) {
  const out = {};
  for (const line of text.split('\n')) {
    const entry = line.trim();
    if (!entry || entry.startsWith('#')) continue;
    const idx = entry.indexOf('=');
    if (idx > 0) {
      out[entry.slice(0, idx).trim()] = entry
        .slice(idx + 1)
        .trim()
        .replace(/^['"]|['"]$/g, '');
    }
  }
  return out;
}

/* ---------- state: one active cart/order per running demo ---------- */

const state = {
  cartId: null,
  cart: null,
  order: null,
  orderNumber: null,
  createdCodes: [], // discount-code ids, for cleanup
  createdDiscounts: [], // cart-discount ids, for cleanup
  createdCarts: [],
  slotTypeId: null,
};

/* ---------- commercetools and AvaTax clients ---------- */

let accessToken = null;

async function ctToken() {
  if (accessToken) return accessToken;
  const basic = Buffer.from(
    `${connection.clientId}:${connection.clientSecret}`
  ).toString('base64');
  const res = await fetch(
    `https://auth.${connection.region}.commercetools.com/oauth/token?grant_type=client_credentials`,
    { method: 'POST', headers: { Authorization: `Basic ${basic}` } }
  );
  if (!res.ok) throw new Error(`commercetools auth failed: ${res.status}`);
  accessToken = (await res.json()).access_token;
  return accessToken;
}

async function ct(method, p, body) {
  const call = async () => {
    const token = await ctToken();
    const base = `https://api.${connection.region}.commercetools.com/${connection.project}`;
    return fetch(p ? `${base}/${p}` : base, {
      method,
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  };
  let res = await call();
  if (res.status === 401) {
    accessToken = null;
    res = await call();
  }
  if (!res.ok) {
    throw new Error(`commercetools ${res.status}: ${(await res.text()).slice(0, 400)}`);
  }
  return res.status === 204 ? null : res.json();
}

async function ava(method, p, body) {
  const host =
    connection.avalaraEnv === 'production'
      ? 'https://rest.avatax.com'
      : 'https://sandbox-rest.avatax.com';
  const basic = Buffer.from(
    `${connection.avalaraUsername}:${connection.avalaraPassword}`
  ).toString('base64');
  const res = await fetch(host + p, {
    method,
    headers: { Authorization: `Basic ${basic}`, 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (res.status === 404) return null;
  if (!res.ok) {
    throw new Error(`AvaTax ${res.status}: ${(await res.text()).slice(0, 400)}`);
  }
  return res.status === 204 ? null : res.json();
}

/* ---------- helpers ---------- */

const ADDRESSES = {
  irvine: {
    label: 'Irvine, CA (US) - taxable US',
    firstName: 'Ava',
    lastName: 'Tax',
    streetName: 'Main Street',
    streetNumber: '2000',
    postalCode: '92614',
    city: 'Irvine',
    state: 'CA',
    country: 'US',
  },
  newyork: {
    label: 'New York, NY (US)',
    firstName: 'Ava',
    lastName: 'Tax',
    streetName: 'Broadway',
    streetNumber: '1',
    postalCode: '10004',
    city: 'New York',
    state: 'NY',
    country: 'US',
  },
  toronto: {
    label: 'Toronto, ON (CA) - taxable CA',
    firstName: 'Ava',
    lastName: 'Tax',
    streetName: 'Queen Street W',
    streetNumber: '100',
    postalCode: 'M5H 2N2',
    city: 'Toronto',
    state: 'ON',
    country: 'CA',
  },
  berlin: {
    label: 'Berlin (DE) - outside US/CA, connector skips it',
    firstName: 'Ava',
    lastName: 'Tax',
    streetName: 'Hauptstrasse',
    streetNumber: '1',
    postalCode: '10115',
    city: 'Berlin',
    country: 'DE',
  },
};

async function getCart() {
  if (!state.cartId) throw new Error('No active cart. Create one first.');
  state.cart = await ct('GET', `carts/${state.cartId}`);
  return state.cart;
}

async function updateCart(actions) {
  const cart = await getCart();
  state.cart = await ct('POST', `carts/${cart.id}`, {
    version: cart.version,
    actions,
  });
  return state.cart;
}

async function getOrder() {
  if (!state.order) throw new Error('No active order. Create one first.');
  state.order = await ct('GET', `orders/${state.order.id}`);
  return state.order;
}

async function updateOrder(actions) {
  const order = await getOrder();
  state.order = await ct('POST', `orders/${order.id}`, {
    version: order.version,
    actions,
  });
  return state.order;
}

async function firstTaxCategoryId() {
  const taxCategories = await ct('GET', 'tax-categories?limit=1');
  const first = taxCategories.results[0];
  if (!first) throw new Error('The project has no tax category.');
  return first.id;
}

async function ensureSlotType() {
  if (state.slotTypeId) return state.slotTypeId;
  const types = await ct(
    'GET',
    `types?where=${encodeURIComponent(`key = "${SLOT_TYPE_KEY}"`)}`
  );
  if (types.results.length > 0) {
    state.slotTypeId = types.results[0].id;
    return state.slotTypeId;
  }
  const created = await ct('POST', 'types', {
    key: SLOT_TYPE_KEY,
    name: { en: 'Demo: keeps duplicate-SKU line items separate' },
    resourceTypeIds: ['line-item'],
    fieldDefinitions: [
      {
        type: { name: 'String' },
        name: 'slot',
        label: { en: 'slot' },
        required: false,
      },
    ],
  });
  state.slotTypeId = created.id;
  return state.slotTypeId;
}

/* Tries the project's shipping methods in order; falls back to a custom one. */
async function applyShipping(cart) {
  const methods = (await ct('GET', 'shipping-methods?limit=50')).results;
  for (const method of methods) {
    try {
      return await ct('POST', `carts/${cart.id}`, {
        version: cart.version,
        actions: [
          {
            action: 'setShippingMethod',
            shippingMethod: { typeId: 'shipping-method', id: method.id },
          },
        ],
      });
    } catch (error) {
      /* method not applicable to this address, try the next one */
    }
  }
  const taxCategoryId = await firstTaxCategoryId();
  return ct('POST', `carts/${cart.id}`, {
    version: (await getCart()).version,
    actions: [
      {
        action: 'setCustomShippingMethod',
        shippingMethodName: 'Demo custom shipping',
        shippingRate: { price: { currencyCode: CURRENCY, centAmount: 1000 } },
        taxCategory: { typeId: 'tax-category', id: taxCategoryId },
      },
    ],
  });
}

function sortValue() {
  return `0.${Math.floor(Math.random() * 1e8)}1`;
}

async function listProducts() {
  const projections = await ct(
    'GET',
    'product-projections?staged=false&limit=200'
  );
  return projections.results
    .map((projection) => {
      const variant = projection.masterVariant;
      const usdPrice = (variant.prices || []).find(
        (price) => price.value.currencyCode === 'USD'
      );
      return {
        sku: variant.sku,
        name: projection.name.en || projection.name[Object.keys(projection.name)[0]],
        centAmount: usdPrice ? usdPrice.value.centAmount : null,
      };
    })
    .filter((product) => product.sku);
}

async function getSettings() {
  try {
    const object = await ct(
      'GET',
      'custom-objects/avalara-connector-settings/settings'
    );
    return object ? object.value : null;
  } catch (error) {
    return null;
  }
}

function cents(money) {
  return (money || {}).centAmount;
}

function cartView(cart) {
  if (!cart) return null;
  const skuCount = {};
  for (const item of cart.lineItems || []) {
    const sku = item.variant.sku;
    skuCount[sku] = (skuCount[sku] || 0) + 1;
  }
  return {
    id: cart.id,
    version: cart.version,
    taxMode: cart.taxMode,
    cartState: cart.cartState,
    totalPrice: cart.totalPrice,
    taxedPrice: cart.taxedPrice || null,
    discountOnTotalPrice: cart.discountOnTotalPrice || null,
    discountCodes: (cart.discountCodes || []).map((code) => code.code),
    avalaraHash: (cart.custom || {}).fields
      ? cart.custom.fields.avalaraHash
      : null,
    lineItems: (cart.lineItems || []).map((item) => ({
      id: item.id,
      sku: item.variant.sku,
      quantity: item.quantity,
      totalPrice: item.totalPrice,
      lineTax: (item.taxedPrice || {}).totalTax || null,
      duplicateSku: skuCount[item.variant.sku] > 1,
    })),
    customLineItems: (cart.customLineItems || []).map((item) => ({
      id: item.id,
      key: item.key || null,
      name: item.name.en,
      quantity: item.quantity,
      totalPrice: item.totalPrice,
      lineTax: (item.taxedPrice || {}).totalTax || null,
    })),
    shippingInfo: cart.shippingInfo
      ? {
          name: cart.shippingInfo.shippingMethodName,
          price: cart.shippingInfo.price,
          tax: (cart.shippingInfo.taxedPrice || {}).totalTax || null,
        }
      : null,
    shippingAddress: cart.shippingAddress || null,
  };
}

function orderView(order) {
  if (!order) return null;
  return {
    id: order.id,
    orderNumber: order.orderNumber,
    orderState: order.orderState,
    version: order.version,
    totalPrice: order.totalPrice,
    taxedPrice: order.taxedPrice || null,
    lineItems: (order.lineItems || []).map((item) => ({
      id: item.id,
      sku: item.variant.sku,
      quantity: item.quantity,
      totalPrice: item.totalPrice,
      lineTax: (item.taxedPrice || {}).totalTax || null,
    })),
    customLineItems: (order.customLineItems || []).map((item) => ({
      id: item.id,
      key: item.key || null,
      name: item.name.en,
      quantity: item.quantity,
      totalPrice: item.totalPrice,
      lineTax: (item.taxedPrice || {}).totalTax || null,
    })),
    returnInfo: (order.returnInfo || []).flatMap((info) =>
      info.items.map((item) => ({
        id: item.id,
        quantity: item.quantity,
        lineItemId: item.lineItemId || null,
        paymentState: item.paymentState,
        shipmentState: item.shipmentState,
      }))
    ),
  };
}

const CONNECTOR_TYPE_KEYS = [
  'avalara-connector-custom-shipping',
  'avalara-connector-custom-line-item',
  'avalara-connector-category',
  'avalara-connector-shipping-method',
  'avalara-connector-customer',
  'avalara-connector-order',
];

async function projectOverview() {
  const project = await ct('GET', '');
  const extensions = (await ct('GET', 'extensions?limit=50')).results.map(
    (extension) => ({
      key: extension.key,
      destination: extension.destination,
      triggers: (extension.triggers || []).map((trigger) => ({
        resourceTypeId: trigger.resourceTypeId,
        actions: trigger.actions,
        condition: trigger.condition || null,
      })),
    })
  );
  const subscriptions = (await ct('GET', 'subscriptions?limit=50')).results.map(
    (subscription) => ({
      key: subscription.key,
      destination: subscription.destination,
      messages: (subscription.messages || []).map((message) => ({
        resourceTypeId: message.resourceTypeId,
        types: message.types,
      })),
    })
  );

  let settings = null;
  try {
    const object = await ct(
      'GET',
      'custom-objects/avalara-connector-settings/settings'
    );
    settings = object ? object.value : null;
  } catch (error) {
    /* no connector settings in this project */
  }

  const typeKeys = (await ct('GET', 'types?limit=500')).results.map(
    (type) => type.key
  );

  const checklist = {
    cartUpdateExtension: extensions.some(
      (extension) => extension.key === 'avalara-connector-cartUpdateExtension'
    ),
    orderSubscription: subscriptions.some(
      (subscription) =>
        subscription.key === 'avalara-connector-orderSubscription'
    ),
    merchantSettings: !!settings,
    customTypes: CONNECTOR_TYPE_KEYS.map((key) => ({
      key,
      present: typeKeys.includes(key),
    })),
  };

  return {
    project: {
      key: project.key,
      name: project.name,
      currencies: project.currencies,
      countries: project.countries,
    },
    extensions,
    subscriptions,
    connectorChecklist: checklist,
    settingsSummary: settings
      ? {
          taxCalculation: settings.taxCalculation || null,
          commitOnOrderCreation: !!settings.commitOnOrderCreation,
          commitOrderStates: settings.commitOrderStates || [],
          activateReturns: !!settings.activateReturns,
        }
      : null,
    /* Merchant Center applications are registered per organization in the
     * Merchant Center and need an MC user session; they cannot be listed
     * with API client credentials. */
    mcApps: {
      available: false,
      note: 'Merchant Center applications are registered per organization (Merchant Center > Settings > Developer settings) and cannot be listed with API client credentials. Open the Merchant Center to see them.',
    },
  };
}

function resetSessionState() {
  state.cartId = null;
  state.cart = null;
  state.order = null;
  state.orderNumber = null;
}

/* ---------- flow endpoints ---------- */

const routes = {
  'GET /api/connection': async () => connectionView(),

  'POST /api/connect': async (body) => {
    if (
      !body.region ||
      !body.project ||
      !body.clientId ||
      !body.clientSecret
    ) {
      throw new Error('region, project key, client id and client secret are required');
    }
    const candidate = {
      region: String(body.region).trim(),
      project: String(body.project).trim(),
      clientId: String(body.clientId).trim(),
      clientSecret: String(body.clientSecret),
      avalaraEnv: body.avalaraEnv || connection.avalaraEnv,
      avalaraUsername: body.avalaraUsername || connection.avalaraUsername,
      avalaraPassword: body.avalaraPassword || connection.avalaraPassword,
      avalaraCompany: body.avalaraCompany || connection.avalaraCompany,
      source: 'manual',
    };
    const previous = connection;
    connection = candidate;
    accessToken = null;
    resetSessionState();
    try {
      await ct('GET', ''); // validates project and credentials
    } catch (error) {
      connection = previous;
      accessToken = null;
      resetSessionState();
      throw new Error(`Could not connect: ${error.message}`);
    }
    return connectionView();
  },

  'POST /api/disconnect': async () => {
    connection = { ...DEFAULT_CONNECTION };
    accessToken = null;
    resetSessionState();
    return connectionView();
  },

  'GET /api/project': async () => projectOverview(),

  'GET /api/meta': async () => ({
    connection: connectionView(),
    currency: CURRENCY,
    addresses: ADDRESSES,
    products: await listProducts(),
    settings: await getSettings(),
  }),

  /* --- shopper --- */

  'POST /api/cart/new': async (body) => {
    const address = ADDRESSES[body.address] || ADDRESSES.irvine;
    let cart = await ct('POST', 'carts', {
      currency: CURRENCY,
      country: address.country,
      inventoryMode: 'None',
      shippingAddress: address,
    });
    state.cartId = cart.id;
    state.createdCarts.push(cart.id);
    cart = await applyShipping(cart);
    state.cart = cart;
    return cartView(cart);
  },

  'POST /api/cart/item': async (body) => {
    const action = {
      action: 'addLineItem',
      sku: body.sku,
      quantity: Number(body.quantity || 1),
    };
    if (body.separate) {
      // Duplicate-SKU line items merge unless something distinguishes them;
      // a unique custom field value keeps them as separate lines.
      const typeId = await ensureSlotType();
      action.custom = {
        type: { typeId: 'type', id: typeId },
        fields: { slot: crypto.randomUUID() },
      };
    }
    return cartView(await updateCart([action]));
  },

  'POST /api/cart/custom-line-item': async (body) => {
    const taxCategoryId = await firstTaxCategoryId();
    const action = {
      action: 'addCustomLineItem',
      name: { en: body.name || 'Demo custom line item' },
      slug: `demo-${Date.now()}`,
      quantity: Number(body.quantity || 1),
      money: {
        currencyCode: CURRENCY,
        centAmount: Number(body.centAmount || 1000),
      },
      taxCategory: { typeId: 'tax-category', id: taxCategoryId },
    };
    if (!body.keyless) action.key = `demo-${Date.now()}`;
    if (body.taxCode) {
      action.custom = {
        type: { typeId: 'type', key: CUSTOM_LINE_ITEM_TYPE_KEY },
        fields: { avalaraTaxCode: body.taxCode },
      };
    }
    return cartView(await updateCart([action]));
  },

  'POST /api/discount/make': async (body) => {
    const type = body.type || 'totalPrice';
    let target;
    if (type === 'totalPrice') target = { type: 'totalPrice' };
    else if (type === 'lineItems')
      target = { type: 'lineItems', predicate: '1 = 1' };
    else if (type === 'shipping')
      target = {
        type: 'shipping',
      };
    else throw new Error(`Unknown discount type ${type}`);

    let value;
    if (type === 'shipping') {
      value = {
        type: 'absolute',
        money: [{ currencyCode: CURRENCY, centAmount: Number(body.centAmount || 500) }],
      };
    } else {
      value = { type: 'relative', permyriad: Number(body.permyriad || 1000) };
    }

    const key = `demo-${Date.now()}`;
    const cartDiscount = await ct('POST', 'cart-discounts', {
      key,
      name: { en: `Demo ${type} discount` },
      value,
      cartPredicate: '1 = 1',
      target,
      sortOrder: sortValue(),
      isActive: true,
      requiresDiscountCode: true,
      stackingMode: 'Stacking',
    });
    const discountCode = await ct('POST', 'discount-codes', {
      code: key.toUpperCase(),
      cartDiscounts: [{ typeId: 'cart-discount', id: cartDiscount.id }],
      isActive: true,
    });
    state.createdDiscounts.push(cartDiscount.id);
    state.createdCodes.push(discountCode.id);
    return { code: discountCode.code };
  },

  'POST /api/cart/code': async (body) => {
    return cartView(
      await updateCart([{ action: 'addDiscountCode', code: body.code }])
    );
  },

  'POST /api/cart/recalculate': async () => {
    // The connector skips recalculation while the cart hash is unchanged.
    // Clearing it forces the extension to tax the cart again.
    return cartView(
      await updateCart([
        { action: 'setCustomField', name: 'avalaraHash', value: '' },
      ])
    );
  },

  'GET /api/cart': async () => cartView(await getCart()),

  /* --- merchant --- */

  'POST /api/order/create': async (body) => {
    const cart = await getCart();
    const orderNumber =
      body.orderNumber || `DEMO${Date.now() % 100000}-${Math.floor(Math.random() * 90 + 10)}`;
    const order = await ct('POST', 'orders', {
      id: cart.id,
      version: cart.version,
      orderNumber,
    });
    state.order = order;
    state.orderNumber = order.orderNumber;
    state.cartId = null;
    state.cart = null;
    return orderView(order);
  },

  'GET /api/order': async () => orderView(await getOrder()),

  'POST /api/order/state': async (body) => {
    return orderView(
      await updateOrder([
        { action: 'changeOrderState', orderState: body.orderState },
      ])
    );
  },

  'POST /api/order/return': async (body) => {
    let order = await updateOrder([
      {
        action: 'addReturnInfo',
        returnTrackingId: `demo-return-${Date.now()}`,
        items: [
          {
            quantity: Number(body.quantity),
            lineItemId: body.lineItemId,
            shipmentState: 'Returned',
          },
        ],
      },
    ]);
    const returnItem = order.returnInfo[order.returnInfo.length - 1].items[0];
    order = await ct('POST', `orders/${order.id}`, {
      version: order.version,
      actions: [
        {
          action: 'setReturnPaymentState',
          returnItemId: returnItem.id,
          paymentState: 'Refunded',
        },
      ],
    });
    order = await ct('POST', `orders/${order.id}`, {
      version: order.version,
      actions: [
        {
          action: 'setReturnShipmentState',
          returnItemId: returnItem.id,
          shipmentState: 'BackInStock',
        },
      ],
    });
    state.order = order;
    return orderView(order);
  },

  /* --- AvaTax --- */

  'GET /api/avatax/docs': async () => {
    if (!state.orderNumber) return [];
    const since = new Date(Date.now() - 40 * 24 * 3600 * 1000)
      .toISOString()
      .slice(0, 10);
    const result = await ava(
      'GET',
      `/api/v2/companies/${connection.avalaraCompany}/transactions?` +
        `$filter=${encodeURIComponent(
          `code startsWith '${state.orderNumber}' AND date ge '${since}'`
        )}&$include=${encodeURIComponent('Lines')}`
    );
    return (result && result.value ? result.value : []).map((doc) => ({
      code: doc.code,
      type: doc.type,
      status: doc.status,
      date: doc.date,
      totalAmount: doc.totalAmount,
      totalTax: doc.totalTax,
      totalDiscount: doc.totalDiscount,
      lines: (doc.lines || []).map((line) => ({
        lineNumber: line.lineNumber,
        itemCode: line.itemCode,
        quantity: line.quantity,
        lineAmount: line.lineAmount,
        tax: line.tax,
        taxCode: line.taxCode,
      })),
    }));
  },

  /* --- housekeeping --- */

  'POST /api/cleanup': async () => {
    const log = { deletedCarts: 0, deletedCodes: 0, deletedDiscounts: 0, errors: [] };
    for (const cartId of state.createdCarts) {
      try {
        const cart = await ct('GET', `carts/${cartId}`);
        await ct('DELETE', `carts/${cartId}?version=${cart.version}`);
        log.deletedCarts += 1;
      } catch (error) {
        log.errors.push(`cart ${cartId}: ${error.message}`);
      }
    }
    for (const codeId of state.createdCodes) {
      try {
        const code = await ct('GET', `discount-codes/${codeId}`);
        await ct('DELETE', `discount-codes/${codeId}?version=${code.version}`);
        log.deletedCodes += 1;
      } catch (error) {
        log.errors.push(`discount-code ${codeId}: ${error.message}`);
      }
    }
    for (const discountId of state.createdDiscounts) {
      try {
        const discount = await ct('GET', `cart-discounts/${discountId}`);
        await ct('DELETE', `cart-discounts/${discountId}?version=${discount.version}`);
        log.deletedDiscounts += 1;
      } catch (error) {
        log.errors.push(`cart-discount ${discountId}: ${error.message}`);
      }
    }
    state.createdCarts = [];
    state.createdCodes = [];
    state.createdDiscounts = [];
    state.cartId = null;
    state.cart = null;
    return log;
  },
};

/* ---------- static files and dispatch ---------- */

const CONTENT_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
};

function sendJson(res, status, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  res.end(body);
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let data = '';
    req.on('data', (chunk) => {
      data += chunk;
    });
    req.on('end', () => resolve(data ? JSON.parse(data) : {}));
    req.on('error', reject);
  });
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host}`);
  const pathname = url.pathname;
  try {
    const route = `${req.method} ${pathname}`;
    const handler = routes[route];
    if (handler) {
      const body = req.method === 'POST' ? await readBody(req) : {};
      sendJson(res, 200, await handler(body));
      return;
    }

    const file = pathname === '/' ? 'index.html' : pathname.slice(1);
    const filePath = path.join(__dirname, 'public', file);
    if (fs.existsSync(filePath) && fs.statSync(filePath).isFile()) {
      const ext = path.extname(filePath);
      res.writeHead(200, {
        'Content-Type': CONTENT_TYPES[ext] || 'text/plain',
        'Cache-Control': 'no-store',
      });
      res.end(fs.readFileSync(filePath));
      return;
    }

    sendJson(res, 404, { error: `Unknown endpoint: ${route}` });
  } catch (error) {
    sendJson(res, 500, { error: error.message });
  }
});

server.listen(PORT, () => {
  console.log(`Avalara connector demo on http://localhost:${PORT}`);
  console.log(`default project ${DEFAULT_CONNECTION.project} (${DEFAULT_CONNECTION.region}), AvaTax ${DEFAULT_CONNECTION.avalaraEnv}`);
});
