import { Order, ReturnItem } from '@commercetools/platform-sdk';
import { ReturnItemHelper } from '../types/index.types';
import { CreateTransactionModel } from 'avatax/lib/models/CreateTransactionModel';

export function extractRefundLines(
  returnItems: ReturnItemHelper[],
  taxDocument: CreateTransactionModel
) {
  // Lines of transactions recorded with the line item ids as line numbers can
  // be matched exactly, so duplicate SKUs are told apart.
  const matchByLineItemId = returnItems?.some(
    (returnItem) =>
      returnItem.lineItemId &&
      taxDocument.lines?.some((line) => line.number === returnItem.lineItemId)
  );

  return taxDocument.lines
    .map((line) => {
      let returnItem = matchByLineItemId
        ? returnItems?.find(
            (returnItem) => returnItem.lineItemId === line.number
          )
        : // Transactions recorded before the line numbers carried the line
          // item ids can only be matched by the legacy itemCode.
          returnItems?.find(
            (returnItem) => returnItem.itemCode === line.itemCode
          );
      if (returnItem) {
        // Refund the returned quantity's exact share of the line amount.
        // Deriving it from a rounded unit price is off by cents whenever the
        // line total does not divide evenly by the quantity (e.g. a line
        // discounted by a document discount).
        const quantity = returnItem?.quantity as number;
        const refundedAmount =
          Math.round(
            ((line.amount as number) * quantity * 100) /
              (line.quantity as number)
          ) / 100;
        line.quantity = quantity;
        line.amount = -refundedAmount;
      } else {
        line.quantity = 0;
      }
      return line;
    })
    .filter((line) => (line?.quantity as number) > 0);
}

export function extractReturnItems(
  order: Order,
  returnItemId: string
): ReturnItemHelper[] {
  const returnInfos = order?.returnInfo
    ?.map((returnInfo) =>
      returnInfo.items.find((item) => item.id === returnItemId)
    )
    .filter(Boolean);

  let returnItems = returnInfos
    ?.filter(
      (item: ReturnItem | undefined) => item?.paymentState === 'Refunded'
    )
    .map((item) => ({
      itemCode: order.lineItems.find(
        (lineItem) => lineItem.id === (item as any)?.lineItemId
      )?.variant?.sku,
      lineItemId: (item as any)?.lineItemId as string,
      quantity: item?.quantity,
    }))
    .filter((item) => item?.itemCode && item?.quantity)
    .map((item) => ({
      itemCode: item?.itemCode as string,
      lineItemId: item?.lineItemId,
      quantity: item?.quantity as number,
    }));

  return returnItems ?? [];
}
