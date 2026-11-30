/* Frontend logic for the Avalara connector flow demo. Vanilla JS, no build step. */

const $ = (id) => document.getElementById(id);

let meta = null;
let cart = null;
let order = null;

/* ---------- api ---------- */

async function api(method, path, body) {
  const res = await fetch(path, {
    method,
    headers: body ? { 'Content-Type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  $('log').textContent = JSON.stringify(data, null, 2);
  if (!res.ok) {
    showError(data.error || `Request failed: ${res.status}`);
    throw new Error(data.error);
  }
  return data;
}

function showError(message) {
  const toast = $('error-toast');
  toast.textContent = message;
  toast.style.display = 'block';
  clearTimeout(showError.timer);
  showError.timer = setTimeout(() => (toast.style.display = 'none'), 8000);
}

/* ---------- formatting ---------- */

const money = (m) =>
  m
    ? `${(m.centAmount / 100).toLocaleString('en-US', { minimumFractionDigits: 2 })} ${m.currencyCode}`
    : '-';

const num = (n) =>
  n === null || n === undefined
    ? '-'
    : n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

const short = (id) => (id || '').slice(0, 8);

const chip = (text, kind) => `<span class="chip ${kind}">${text}</span>`;

/* ---------- cart ---------- */

function renderCart() {
  const view = $('cart-view');
  if (!cart) {
    view.innerHTML = '<p class="hint">No cart yet - create one above.</p>';
    return;
  }

  const skuSeen = {};
  for (const item of cart.lineItems || []) skuSeen[item.sku] = (skuSeen[item.sku] || 0) + 1;

  let html = `
    <table>
      <tr><th>line</th><th>sku</th><th class="num">qty</th><th class="num">total</th><th class="num">tax</th><th class="num">tax/unit</th></tr>`;
  for (const item of cart.lineItems || []) {
    const dup = item.duplicateSku;
    html += `
      <tr class="${dup ? 'dup' : ''}">
        <td title="${item.id}">${short(item.id)}</td>
        <td>${item.sku}${dup ? ' <span class="badge">duplicate SKU</span>' : ''}</td>
        <td class="num">${item.quantity}</td>
        <td class="num">${money(item.totalPrice)}</td>
        <td class="num">${item.lineTax ? money(item.lineTax) : '-'}</td>
        <td class="num">${
          item.lineTax && item.lineTax.centAmount
            ? (item.lineTax.centAmount / item.quantity / 100).toFixed(2)
            : '-'
        }</td>
      </tr>`;
  }
  for (const item of cart.customLineItems || []) {
    html += `
      <tr>
        <td title="${item.id}">${short(item.id)}</td>
        <td>${item.name} (custom line item${item.key ? '' : ', no key'})</td>
        <td class="num">${item.quantity}</td>
        <td class="num">${money(item.totalPrice)}</td>
        <td class="num">${item.lineTax ? money(item.lineTax) : '-'}</td>
        <td class="num">-</td>
      </tr>`;
  }
  if (cart.shippingInfo) {
    html += `
      <tr>
        <td>-</td>
        <td>Shipping: ${cart.shippingInfo.name}</td>
        <td class="num">1</td>
        <td class="num">${money(cart.shippingInfo.price)}</td>
        <td class="num">${cart.shippingInfo.tax ? money(cart.shippingInfo.tax) : '-'}</td>
        <td class="num">-</td>
      </tr>`;
  }
  html += '</table>';

  const taxed = cart.taxedPrice;
  html += `
    <div class="totals">
      <div><span>totalPrice (net)</span><span>${money(cart.totalPrice)}</span></div>
      ${taxed ? `<div><span>totalTax</span><span>${money(taxed.totalTax)}</span></div>` : ''}
      ${taxed ? `<div class="strong"><span>totalGross</span><span>${money(taxed.totalGross)}</span></div>` : ''}
      ${
        cart.discountOnTotalPrice
          ? `<div><span>discount on total</span><span>${money(cart.discountOnTotalPrice.discountedAmount)}</span></div>`
          : ''
      }
      <div><span>taxMode</span><span>${chip(cart.taxMode, cart.taxMode === 'ExternalAmount' ? 'ok' : 'mut')}</span></div>
      <div><span>connector hash</span><span>${
        cart.avalaraHash ? chip('set (taxed by connector)', 'ok') : chip('none', 'mut')
      }</span></div>
      ${
        (cart.discountCodes || []).length
          ? `<div><span>discount codes</span><span>${cart.discountCodes.join(', ')}</span></div>`
          : ''
      }
    </div>`;
  view.innerHTML = html;
}

/* ---------- order ---------- */

function renderOrder() {
  const view = $('order-view');
  const actions = $('order-actions');
  const returnCard = $('return-card');
  if (!order) {
    view.innerHTML = '<p class="hint">No order yet - check out the cart.</p>';
    actions.style.display = 'none';
    returnCard.style.display = 'none';
    return;
  }

  let html = `
    <p>
      <strong>${order.orderNumber}</strong> ${chip(order.orderState, order.orderState === 'Complete' ? 'ok' : 'mut')}
    </p>
    <table>
      <tr><th>line</th><th>sku</th><th class="num">qty</th><th class="num">total</th><th class="num">tax</th></tr>`;
  for (const item of [...(order.lineItems || []), ...(order.customLineItems || [])]) {
    html += `
      <tr>
        <td title="${item.id}">${short(item.id)}</td>
        <td>${item.sku || item.name}</td>
        <td class="num">${item.quantity}</td>
        <td class="num">${money(item.totalPrice)}</td>
        <td class="num">${item.lineTax ? money(item.lineTax) : '-'}</td>
      </tr>`;
  }
  html += '</table>';
  if (order.taxedPrice) {
    html += `
      <div class="totals">
        <div><span>totalPrice (net)</span><span>${money(order.totalPrice)}</span></div>
        <div><span>totalTax</span><span>${money(order.taxedPrice.totalTax)}</span></div>
        <div class="strong"><span>totalGross</span><span>${money(order.taxedPrice.totalGross)}</span></div>
      </div>`;
  }
  for (const ret of order.returnInfo || []) {
    html += `<p class="hint">return ${short(ret.id)}: qty ${ret.quantity} of line ${short(ret.lineItemId)}, ${ret.shipmentState}/${ret.paymentState}</p>`;
  }
  view.innerHTML = html;

  const lineSelect = $('return-line');
  lineSelect.innerHTML = '';
  for (const item of order.lineItems || []) {
    const option = document.createElement('option');
    option.value = item.id;
    option.textContent = `${item.sku} (qty ${item.quantity}) - ${short(item.id)}`;
    lineSelect.appendChild(option);
  }
  const haveLines = (order.lineItems || []).length > 0;
  returnCard.style.display = haveLines ? 'block' : 'none';
  actions.style.display = 'block';
}

/* ---------- AvaTax docs ---------- */

function renderDocs(docs) {
  const view = $('docs-view');
  if (!docs || docs.length === 0) {
    view.innerHTML = '<p class="hint">No AvaTax documents for this order (yet).</p>';
    return;
  }
  let html = '';
  for (const doc of docs) {
    html += `
      <div class="doc">
        <div class="doc-head">
          <span class="code">${doc.code}</span>
          ${chip(doc.type, 'mut')}
          ${chip(doc.status, doc.status === 'Committed' ? 'ok' : 'warn')}
          <span class="hint">amount ${num(doc.totalAmount)}, tax ${num(doc.totalTax)}, discount ${num(doc.totalDiscount)}</span>
        </div>
        <table>
          <tr><th>lineNumber</th><th>itemCode</th><th class="num">qty</th><th class="num">amount</th><th class="num">tax</th></tr>`;
    for (const line of doc.lines || []) {
      html += `
          <tr>
            <td title="${line.lineNumber}">${short(line.lineNumber)}</td>
            <td>${line.itemCode}</td>
            <td class="num">${line.quantity}</td>
            <td class="num">${num(line.lineAmount)}</td>
            <td class="num">${num(line.tax)}</td>
          </tr>`;
    }
    html += `
        </table>
      </div>`;
  }
  view.innerHTML = html;
}

/* ---------- actions ---------- */

async function refreshCart() {
  try {
    cart = await api('GET', '/api/cart');
    renderCart();
  } catch (error) {
    cart = null;
    renderCart();
  }
}

async function refreshOrder() {
  try {
    order = await api('GET', '/api/order');
    renderOrder();
  } catch (error) {
    order = null;
    renderOrder();
  }
}

async function refreshDocs() {
  const docs = await api('GET', '/api/avatax/docs');
  renderDocs(docs);
}

function checkCart(action) {
  if (!cart) {
    showError('Create a cart first.');
    return null;
  }
  return action();
}

/* ---------- wiring ---------- */

window.addEventListener('DOMContentLoaded', async () => {
  meta = await api('GET', '/api/meta');
  const settings = meta.settings || {};
  $('meta-line').textContent =
    `project ${meta.project} (${meta.region}) - currency ${meta.currency} - ` +
    `taxCalculation ${settings.taxCalculation || '?'} - commitOnOrderCreation ${String(!!settings.commitOnOrderCreation)} - ` +
    `commitOrderStates ${(settings.commitOrderStates || []).join(', ') || '?'} - returns ${String(!!settings.activateReturns)}`;

  const addressSelect = $('address-select');
  for (const [key, address] of Object.entries(meta.addresses)) {
    const option = document.createElement('option');
    option.value = key;
    option.textContent = address.label;
    addressSelect.appendChild(option);
  }

  const productSelect = $('product-select');
  for (const product of meta.products) {
    const option = document.createElement('option');
    option.value = product.sku;
    option.textContent = `${product.sku} (${product.centAmount / 100} USD)`;
    productSelect.appendChild(option);
  }

  $('btn-new-cart').addEventListener('click', async () => {
    cart = await api('POST', '/api/cart/new', {
      address: $('address-select').value,
    });
    renderCart();
  });

  $('btn-add-item').addEventListener('click', () =>
    checkCart(async () => {
      cart = await api('POST', '/api/cart/item', {
        sku: $('product-select').value,
        quantity: Number($('item-qty').value),
        separate: $('item-separate').checked,
      });
      renderCart();
    })
  );

  $('btn-add-cli').addEventListener('click', () =>
    checkCart(async () => {
      cart = await api('POST', '/api/cart/custom-line-item', {
        name: $('cli-name').value,
        centAmount: Number($('cli-cents').value),
        taxCode: $('cli-taxcode').value,
        keyless: $('cli-keyless').checked,
      });
      renderCart();
    })
  );

  $('btn-make-discount').addEventListener('click', async () => {
    const result = await api('POST', '/api/discount/make', {
      type: $('discount-type').value,
    });
    $('discount-code').value = result.code;
  });

  $('btn-add-code').addEventListener('click', () =>
    checkCart(async () => {
      cart = await api('POST', '/api/cart/code', {
        code: $('discount-code').value,
      });
      renderCart();
    })
  );

  $('btn-recalc').addEventListener('click', () =>
    checkCart(async () => {
      cart = await api('POST', '/api/cart/recalculate');
      renderCart();
    })
  );

  $('btn-checkout').addEventListener('click', () =>
    checkCart(async () => {
      order = await api('POST', '/api/order/create', {});
      cart = null;
      renderOrder();
      renderCart();
    })
  );

  $('btn-state-complete').addEventListener('click', async () => {
    order = await api('POST', '/api/order/state', { orderState: 'Complete' });
    renderOrder();
  });
  $('btn-state-cancelled').addEventListener('click', async () => {
    order = await api('POST', '/api/order/state', { orderState: 'Cancelled' });
    renderOrder();
  });
  $('btn-state-open').addEventListener('click', async () => {
    order = await api('POST', '/api/order/state', { orderState: 'Open' });
    renderOrder();
  });

  $('btn-return').addEventListener('click', async () => {
    order = await api('POST', '/api/order/return', {
      lineItemId: $('return-line').value,
      quantity: Number($('return-qty').value),
    });
    renderOrder();
  });

  $('btn-docs').addEventListener('click', refreshDocs);

  $('btn-cleanup').addEventListener('click', async () => {
    const result = await api('POST', '/api/cleanup');
    cart = null;
    order = null;
    renderCart();
    renderOrder();
    renderDocs([]);
    showError(
      `cleanup: ${result.deletedCarts} carts, ${result.deletedCodes} codes, ${result.deletedDiscounts} discounts deleted` +
        (result.errors.length ? ` - errors: ${result.errors.join(' | ')}` : '')
    );
  });

  renderCart();
  renderOrder();
  renderDocs([]);
});
