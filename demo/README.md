# Connector flow demo

A small, dependency-free frontend to walk through the connector's usual
flows against a commercetools project that has the connector deployed:

- **Shopper** - create a cart (US, CA or DE address), add line items
  (including duplicate-SKU line items that stay separate), custom line items
  with an AvaTax tax code, create and apply cart discounts, and watch the
  connector tax the cart on every update.
- **Merchant** - check out, change the order state (Complete commits the
  SalesInvoice in AvaTax, Cancelled voids or refunds), return single lines
  (the connector refunds exactly those lines in AvaTax).
- **AvaTax documents** - the committed SalesInvoice and ReturnInvoice
  documents for the current order, line by line.

The demo never calls the connector itself. It only talks to the commercetools
and AvaTax APIs; the connector reacts through the deployed cart extension
and order subscription. That also makes it a before/after showcase: with the
pre-fix connector deployed, duplicate-SKU lines visibly share the first
line's tax and refunds pick the wrong line; with the fix deployed
(Redmine #40791 / PR #41) each line is taxed and refunded on its own.

## Run it

```bash
node demo/server.js        # http://localhost:3000 (DEMO_PORT to override)
```

Requirements:

- Node.js with global `fetch` (18+)
- `event/.env` with the commercetools and AvaTax credentials of the demo
  project (override with `DEMO_ENV=/path/to/env`)
- The connector deployed in that project (extension + subscription). Without
  it, carts simply stay untaxed and no AvaTax documents appear.

Optional environment variables: `DEMO_PORT` (default 3000).

## Configuring the project

The server starts with the connection from `event/.env`, but any project can
be connected from the UI: region, project key, client id and secret (the
Avalara account is optional and defaults to the env values). Credentials are
kept in the browser's localStorage and the server's memory only. The client
needs scopes for carts, orders, products, types and subscriptions;
`view_settings` or `manage_project` is needed for the project overview.

The **project overview** shows:

- the project's key data and a connector setup checklist (cart update
  extension, order subscription, merchant settings, custom types)
- all **API extensions** with destinations and triggers
- all **subscriptions** with destinations and messages
- a note on **Merchant Center applications**: they are registered per
  organization in the Merchant Center and cannot be listed with API client
  credentials - open the Merchant Center (Settings > Developer settings) to
  see them

## Notes

- The server keeps one active cart/order in memory - one browser session
  at a time.
- **Cleanup** (footer button) deletes the carts, discount codes and cart
  discounts created through the demo. Orders and their AvaTax documents
  cannot be deleted and remain as demo artifacts in the project.
- The duplicate-SKU line items stay separate through a small helper type
  (`demo-line-slot`, created automatically) that gives each line a unique
  custom field value.
- "Force recalculation" clears the connector's `avalaraHash` on the cart so
  the next cart update recalculates the tax.
