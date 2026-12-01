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

/* ---------- project overview ---------- */

function checkItem(label, ok) {
  return `<span class="check-item ${ok ? 'ok' : 'miss'}">${ok ? '&#10003;' : '&#10007;'} ${label}</span>`;
}

function renderProject(data) {
  const view = $('project-view');
  if (!data) {
    view.innerHTML = '<p class="hint">No overview loaded yet.</p>';
    return;
  }
  const checklist = data.connectorChecklist;
  const missingTypes = checklist.customTypes.filter((t) => !t.present);

  let html = `
    <p>
      <strong>${data.project.name}</strong> (${data.project.key}) -
      currencies ${data.project.currencies.join(', ')} -
      countries ${data.project.countries.length ? data.project.countries.join(', ') : 'all'}
    </p>
    <h4>Connector setup</h4>
    <div class="check-line">
      ${checkItem('cart update extension', checklist.cartUpdateExtension)}
      ${checkItem('order subscription', checklist.orderSubscription)}
      ${checkItem('merchant settings', checklist.merchantSettings)}
      ${checkItem(`custom types (${checklist.customTypes.length - missingTypes.length}/${checklist.customTypes.length})`, missingTypes.length === 0)}
    </div>
    ${
      missingTypes.length
        ? `<p class="hint">missing types: ${missingTypes.map((t) => t.key).join(', ')}</p>`
        : ''
    }
    ${
      data.settingsSummary
        ? `<p class="hint">settings: taxCalculation ${data.settingsSummary.taxCalculation}, commitOnOrderCreation ${data.settingsSummary.commitOnOrderCreation}, commitOrderStates [${data.settingsSummary.commitOrderStates.join(', ')}], returns ${data.settingsSummary.activateReturns}</p>`
        : '<p class="hint">no avalara-connector-settings custom object found</p>'
    }
    <h4>API extensions (${data.extensions.length})</h4>`;
  if (data.extensions.length === 0) {
    html += '<p class="hint">none</p>';
  } else {
    html += `<table>
      <tr><th>key</th><th>destination</th><th>triggers</th></tr>`;
    for (const extension of data.extensions) {
      html += `
        <tr>
          <td>${extension.key}</td>
          <td title="${extension.destination.url || JSON.stringify(extension.destination)}">${
            extension.destination.url || extension.destination.type
          }</td>
          <td>${extension.triggers
            .map((t) => `${t.resourceTypeId} (${t.actions.join('/')})${t.condition ? ' - ' + t.condition : ''}`)
            .join('<br/>')}</td>
        </tr>`;
    }
    html += '</table>';
  }
  html += `<h4>Subscriptions (${data.subscriptions.length})</h4>`;
  if (data.subscriptions.length === 0) {
    html += '<p class="hint">none</p>';
  } else {
    html += `<table>
      <tr><th>key</th><th>destination</th><th>messages</th></tr>`;
    for (const subscription of data.subscriptions) {
      html += `
        <tr>
          <td>${subscription.key}</td>
          <td title="${subscription.destination.topic || ''}">${subscription.destination.type}${subscription.destination.topic ? `: ${subscription.destination.topic}` : ''}</td>
          <td>${subscription.messages
            .map((m) => `${m.resourceTypeId} (${m.types.join(', ')})`)
            .join('<br/>')}</td>
        </tr>`;
    }
    html += '</table>';
  }
  html += `
    <h4>Merchant Center applications</h4>
    <p class="hint">${data.mcApps.note}</p>`;
  view.innerHTML = html;
}

async function loadProject() {
  try {
    renderProject(await api('GET', '/api/project'));
  } catch (error) {
    renderProject(null);
  }
}

/* ---------- connection ---------- */

function readConnectionForm() {
  return {
    region: $('conn-region').value,
    project: $('conn-project').value,
    clientId: $('conn-client-id').value,
    clientSecret: $('conn-client-secret').value,
    avalaraEnv: $('conn-ava-env').value,
    avalaraUsername: $('conn-ava-user').value || undefined,
    avalaraPassword: $('conn-ava-pass').value || undefined,
    avalaraCompany: $('conn-ava-company').value || undefined,
  };
}

function writeConnectionForm(saved) {
  if (!saved) return;
  $('conn-region').value = saved.region || '';
  $('conn-project').value = saved.project || '';
  $('conn-client-id').value = saved.clientId || '';
  $('conn-client-secret').value = saved.clientSecret || '';
  if (saved.avalaraEnv) $('conn-ava-env').value = saved.avalaraEnv;
  $('conn-ava-user').value = saved.avalaraUsername || '';
  $('conn-ava-pass').value = saved.avalaraPassword || '';
  $('conn-ava-company').value = saved.avalaraCompany || '';
}

async function applyConnection(next, { persist }) {
  const active = await api('POST', '/api/connect', next);
  if (persist) localStorage.setItem('demo-connection', JSON.stringify(next));
  $('conn-status').textContent =
    `connected to ${active.project} (${active.region}) - client ${active.clientId}`;
  await reloadMeta();
  cart = null;
  order = null;
  renderCart();
  renderOrder();
  renderDocs([]);
  await loadProject();
}

/* ---------- wiring ---------- */

function fillProductSelect() {
  const productSelect = $('product-select');
  productSelect.innerHTML = '';
  for (const product of meta.products) {
    const option = document.createElement('option');
    option.value = product.sku;
    option.textContent = `${product.sku} (${product.centAmount / 100} ${meta.currency})`;
    productSelect.appendChild(option);
  }
}

async function reloadMeta() {
  meta = await api('GET', '/api/meta');
  const connection = meta.connection;
  const settings = meta.settings || {};
  $('meta-line').textContent =
    `${connection.project} (${connection.region}) - AvaTax ${connection.avalaraEnv} - ` +
    `taxCalculation ${settings.taxCalculation || '?'} - commitOnOrderCreation ${String(!!settings.commitOnOrderCreation)} - ` +
    `commitOrderStates ${(settings.commitOrderStates || []).join(', ') || '?'} - returns ${String(!!settings.activateReturns)}`;
  $('conn-status').textContent =
    `connected to ${connection.project} (${connection.region}) - client ${connection.clientId}`;
  fillProductSelect();
}

window.addEventListener('DOMContentLoaded', async () => {
  const addressSelect = $('address-select');
  for (const [key, address] of Object.entries(meta.addresses)) {
    const option = document.createElement('option');
    option.value = key;
    option.textContent = address.label;
    addressSelect.appendChild(option);
  }

  // products and the connection line are filled by reloadMeta() below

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

  $('btn-connect').addEventListener('click', async () => {
    try {
      await applyConnection(readConnectionForm(), { persist: true });
    } catch (error) {
      /* error already shown */
    }
  });

  $('btn-disconnect').addEventListener('click', async () => {
    localStorage.removeItem('demo-connection');
    const active = await api('POST', '/api/disconnect');
    $('conn-status').textContent =
      `connected to ${active.project} (${active.region}) - client ${active.clientId}`;
    await reloadMeta();
    cart = null;
    order = null;
    renderCart();
    renderOrder();
    renderDocs([]);
    await loadProject();
  });

  $('btn-project').addEventListener('click', loadProject);

  renderCart();
  renderOrder();
  renderDocs([]);
  await reloadMeta();

  const saved = JSON.parse(localStorage.getItem('demo-connection') || 'null');
  if (
    saved &&
    saved.region &&
    saved.project &&
    saved.clientId &&
    saved.clientSecret
  ) {
    writeConnectionForm(saved);
    try {
      await applyConnection(saved, { persist: true });
    } catch (error) {
      /* fall back to the env default connection */
    }
  } else {
    await loadProject();
  }
});
