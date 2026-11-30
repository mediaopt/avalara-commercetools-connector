import { Order } from '@commercetools/platform-sdk';
import { describe, expect, jest, it, afterEach } from '@jest/globals';

import { createOrderEdit, applyOrderEdit } from '../../src/client/post.client';
import {
  buildOrderEditUpdateActions,
  createAndApplyOrderEdit,
} from '../../src/avalara/helpers/order.edit.helpers';
import { order } from '../order.test.data';

jest.mock('../../src/client/post.client');

const mockCreateOrderEdit = createOrderEdit as jest.MockedFunction<
  typeof createOrderEdit
>;
const mockApplyOrderEdit = applyOrderEdit as jest.MockedFunction<
  typeof applyOrderEdit
>;

describe('order.edit.helpers', () => {
  afterEach(() => {
    jest.clearAllMocks();
  });
  describe('createAndApplyOrderEdit', () => {
    it('should create and apply order edit successfully', async () => {
      const orderToBeEdited = order({
        orderNumber: '12345',
        country: 'US',
      }) as unknown as Order;
      const transactionModel: any = {
        summary: [{ rate: 0.0725 }],
        lines: [
          { lineNumber: '123', itemCode: 'sku123', tax: 10 },
          {
            lineNumber: '641649e5-2337-4871-90ab-164fd3e919b3',
            itemCode: '12345678909',
            tax: 10,
          },
          { itemCode: 'Shipping', tax: 10 },
        ],
      };
      const orderEdit: any = { id: 'order-edit-id' };

      mockCreateOrderEdit.mockResolvedValue(orderEdit);

      orderEdit.result = {
        type: 'Applied',
      };
      mockApplyOrderEdit.mockResolvedValue(orderEdit);

      const result = await createAndApplyOrderEdit(
        transactionModel,
        orderToBeEdited
      );

      expect(mockCreateOrderEdit).toHaveBeenCalledWith('123', [
        { action: 'changeTaxMode', taxMode: 'ExternalAmount' },
        {
          action: 'setLineItemTaxAmount',
          externalTaxAmount: {
            taxRate: { amount: 0, country: 'US', name: 'avaTaxRate' },
            totalGross: { centAmount: 13300, currencyCode: 'USD' },
          },
          lineItemId: '123',
        },
        {
          action: 'setCustomLineItemTaxAmount',
          customLineItemId: '641649e5-2337-4871-90ab-164fd3e919b3',
          externalTaxAmount: {
            taxRate: { amount: 0, country: 'US', name: 'avaTaxRate' },
            totalGross: { centAmount: 5200, currencyCode: 'USD' },
          },
        },
        {
          action: 'setShippingMethodTaxAmount',
          externalTaxAmount: {
            taxRate: { amount: 0, country: 'US', name: 'avaTaxRate' },
            totalGross: { centAmount: 1123, currencyCode: 'USD' },
          },
          shippingKey: undefined,
        },
        {
          action: 'setOrderTotalTax',
          externalTotalGross: { centAmount: 27600, currencyCode: 'USD' },
        },
      ]);
      expect(mockApplyOrderEdit).toHaveBeenCalledWith(orderEdit);
      expect(result).toEqual(true);
    });
  });
  describe('buildOrderEditUpdateActions', () => {
    it('scales setOrderTotalTax up for a totalPrice discount', () => {
      // Regression for the negative-tax bug: commercetools re-applies a
      // totalPrice discount to externalTotalGross, so the value sent must be
      // scaled by (totalPrice + discountedAmount) / totalPrice.
      const transactionModel: any = {
        summary: [{ rate: 0.0725 }],
        lines: [
          { lineNumber: '123', itemCode: 'sku123', tax: 10 },
          {
            lineNumber: '641649e5-2337-4871-90ab-164fd3e919b3',
            itemCode: '12345678909',
            tax: 10,
          },
          { itemCode: 'Shipping', tax: 10 },
        ],
      };
      const discounted = {
        ...(order({ orderNumber: '12345', country: 'US' }) as any),
        discountOnTotalPrice: {
          discountedAmount: { centAmount: 3000, currencyCode: 'USD' },
        },
      } as unknown as Order;

      const undiscounted = order({
        orderNumber: '12345',
        country: 'US',
      }) as unknown as Order;

      const find = (actions: any[]) =>
        actions.find((a) => a.action === 'setOrderTotalTax');

      const withDiscount = find(
        buildOrderEditUpdateActions(transactionModel, discounted)
      );
      const without = find(
        buildOrderEditUpdateActions(transactionModel, undiscounted)
      );

      const totalPrice = (undiscounted as any).totalPrice.centAmount;
      const expected = Math.round(
        (without.externalTotalGross.centAmount * (totalPrice + 3000)) /
          totalPrice
      );

      expect(withDiscount.externalTotalGross.centAmount).toBe(expected);
      expect(withDiscount.externalTotalGross.centAmount).toBeGreaterThan(
        without.externalTotalGross.centAmount
      );
    });

    it('assigns each duplicate-SKU line item its own tax', () => {
      // Regression for the duplicate-SKU bug: AvaTax lines used to be matched
      // by itemCode, so every line item with the same SKU got the tax of the
      // first matching line.
      const duplicateSkuOrder = {
        ...(order({ orderNumber: '12345', country: 'US' }) as any),
        lineItems: [
          {
            quantity: 1,
            id: 'line-item-1',
            totalPrice: { currencyCode: 'USD', centAmount: 10000 },
            name: { en: 'Test Product' },
            taxRate: { includedInPrice: false },
            variant: { id: 1, sku: 'sku123' },
          },
          {
            quantity: 1,
            id: 'line-item-2',
            totalPrice: { currencyCode: 'USD', centAmount: 20000 },
            name: { en: 'Test Product' },
            taxRate: { includedInPrice: false },
            variant: { id: 1, sku: 'sku123' },
          },
        ],
      } as unknown as Order;
      const transactionModel: any = {
        summary: [{ rate: 0.1025 }],
        lines: [
          { lineNumber: 'line-item-1', itemCode: 'sku123', tax: 10.25 },
          { lineNumber: 'line-item-2', itemCode: 'sku123', tax: 20.5 },
          {
            lineNumber: '641649e5-2337-4871-90ab-164fd3e919b3',
            itemCode: '12345678909',
            tax: 0,
          },
          { itemCode: 'Shipping', tax: 0 },
        ],
      };

      const actions = buildOrderEditUpdateActions(
        transactionModel,
        duplicateSkuOrder
      );

      const lineItemActions: any[] = actions.filter(
        (action) => (action as any).action === 'setLineItemTaxAmount'
      );
      expect(lineItemActions.map((action) => action.lineItemId)).toEqual([
        'line-item-1',
        'line-item-2',
      ]);
      expect(
        lineItemActions.map(
          (action) => action.externalTaxAmount.totalGross.centAmount
        )
      ).toEqual([11025, 22050]);
    });

    it('should build update actions for order edit', () => {
      const transactionModel: any = {
        summary: [{ rate: 0.0725 }],
        lines: [
          { lineNumber: '123', itemCode: 'sku123', tax: 10 },
          {
            lineNumber: '641649e5-2337-4871-90ab-164fd3e919b3',
            itemCode: '12345678909',
            tax: 10,
          },
          { itemCode: 'Shipping', tax: 10 },
        ],
      };
      const orderToBeEdited = order({
        orderNumber: '12345',
        country: 'US',
      }) as unknown as Order;

      const actions = buildOrderEditUpdateActions(
        transactionModel,
        orderToBeEdited
      );

      expect(actions).toEqual([
        {
          action: 'changeTaxMode',
          taxMode: 'ExternalAmount',
        },
        {
          action: 'setLineItemTaxAmount',
          externalTaxAmount: {
            taxRate: {
              amount: 0,
              country: 'US',
              name: 'avaTaxRate',
            },
            totalGross: {
              centAmount: 13300,
              currencyCode: 'USD',
            },
          },
          lineItemId: '123',
        },
        {
          action: 'setCustomLineItemTaxAmount',
          customLineItemId: '641649e5-2337-4871-90ab-164fd3e919b3',
          externalTaxAmount: {
            taxRate: {
              amount: 0,
              country: 'US',
              name: 'avaTaxRate',
            },
            totalGross: {
              centAmount: 5200,
              currencyCode: 'USD',
            },
          },
        },
        {
          action: 'setShippingMethodTaxAmount',
          externalTaxAmount: {
            taxRate: {
              amount: 0,
              country: 'US',
              name: 'avaTaxRate',
            },
            totalGross: {
              centAmount: 1123,
              currencyCode: 'USD',
            },
          },
          shippingKey: undefined,
        },
        {
          action: 'setOrderTotalTax',
          externalTotalGross: {
            centAmount: 27600,
            currencyCode: 'USD',
          },
        },
      ]);
    });
  });
});
