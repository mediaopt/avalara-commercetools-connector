import { describe, expect, it } from '@jest/globals';
import { Cart } from '@commercetools/platform-sdk';
import { TransactionModel } from 'avatax/lib/models/TransactionModel';
import { postProcessing } from '../src/avalara/requests/postprocess/postprocess.get.tax';

const duplicateSkuCart = () =>
  ({
    id: 'cart-id',
    taxMode: 'ExternalAmount',
    country: 'US',
    totalPrice: { currencyCode: 'USD', centAmount: 30000 },
    lineItems: [
      {
        id: 'line-item-1',
        quantity: 12,
        variant: { sku: 'sku123' },
        totalPrice: { currencyCode: 'USD', centAmount: 12720 },
      },
      {
        id: 'line-item-2',
        quantity: 6,
        variant: { sku: 'sku123' },
        totalPrice: { currencyCode: 'USD', centAmount: 3180 },
      },
    ],
    customLineItems: [],
    shippingInfo: {
      price: { currencyCode: 'USD', centAmount: 1000 },
    },
  }) as unknown as Cart;

const duplicateSkuTaxResponse = () =>
  ({
    lines: [
      {
        lineNumber: 'line-item-1',
        itemCode: 'sku123',
        tax: 13.04,
        details: [{ taxableAmount: 127.2, nonTaxableAmount: 0, rate: 0.1025 }],
      },
      {
        lineNumber: 'line-item-2',
        itemCode: 'sku123',
        tax: 3.26,
        details: [{ taxableAmount: 31.8, nonTaxableAmount: 0, rate: 0.1025 }],
      },
      {
        itemCode: 'Shipping',
        tax: 1.03,
        details: [{ taxableAmount: 10, nonTaxableAmount: 0, rate: 0.1025 }],
      },
    ],
  }) as unknown as TransactionModel;

describe('postProcessing', () => {
  it('assigns each duplicate-SKU line item its own tax', () => {
    // Regression for the duplicate-SKU bug: AvaTax lines used to be matched
    // by itemCode, so every line item with the same SKU got the tax of the
    // first matching line. The expected values are the ones from the
    // reproduction in Redmine #40791 / GitHub issue #40.
    const actions = postProcessing(
      duplicateSkuCart(),
      duplicateSkuTaxResponse()
    );

    const lineItemActions: any[] = actions.filter(
      (action) => action.action === 'setLineItemTaxAmount'
    );

    expect(lineItemActions).toHaveLength(2);
    expect(
      lineItemActions.map((action) => action.externalTaxAmount.totalGross)
    ).toEqual([
      { currencyCode: 'USD', centAmount: 14024 },
      { currencyCode: 'USD', centAmount: 3506 },
    ]);
    expect(
      lineItemActions.map((action) => action.externalTaxAmount.taxRate.amount)
    ).toEqual([0.1025, 0.1025]);

    const totalTaxAction = actions.find(
      (action) => action.action === 'setCartTotalTax'
    ) as any;
    // 30000 cart total + 1304 + 326 + 103 shipping tax
    expect(totalTaxAction.externalTotalGross.centAmount).toBe(31733);
  });

  it('matches custom line items by their id, not their key', () => {
    // A custom line item without a key used to produce no AvaTax match at
    // all, so a NaN tax amount flowed into the update actions.
    const cart = {
      ...duplicateSkuCart(),
      lineItems: [],
      customLineItems: [
        {
          id: 'custom-line-item-1',
          quantity: 1,
          totalPrice: { currencyCode: 'USD', centAmount: 4200 },
        },
      ],
    } as unknown as Cart;
    const taxResponse = {
      lines: [
        {
          lineNumber: 'custom-line-item-1',
          itemCode: 'custom-line-item-1',
          tax: 3.05,
          details: [{ taxableAmount: 42, nonTaxableAmount: 0, rate: 0.0725 }],
        },
        {
          itemCode: 'Shipping',
          tax: 1.03,
          details: [{ taxableAmount: 10, nonTaxableAmount: 0, rate: 0.1025 }],
        },
      ],
    } as unknown as TransactionModel;

    const actions = postProcessing(cart, taxResponse);

    const customLineItemAction: any = actions.find(
      (action) => action.action === 'setCustomLineItemTaxAmount'
    );
    expect(customLineItemAction.customLineItemId).toBe('custom-line-item-1');
    expect(customLineItemAction.externalTaxAmount.totalGross.centAmount).toBe(
      4505
    );
    expect(
      Number.isNaN(customLineItemAction.externalTaxAmount.totalGross.centAmount)
    ).toBe(false);
  });
});
