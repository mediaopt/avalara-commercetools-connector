import { LineItem } from '@commercetools/platform-sdk';
import { LineItemModel } from 'avatax/lib/models/LineItemModel';

/* Mapping CT LineItem Model to Avalara LineItem Model, 
if there is a simple amount off discount, it is applied directly to the item
prices, so no need to forward it to Avalara */

/* The line number identifies the line in the AvaTax response, so the tax can
be mapped back even when several line items share the same SKU */

function itemTaxCode(item: LineItem) {
  const avataxProductAttributeName = process.env
    .AVATAX_PRODUCT_ATTRIBUTE_NAME as string;
  const productTaxCode = item?.variant?.attributes?.filter(
    (attr) => attr.name === avataxProductAttributeName
  )[0]?.value;

  return productTaxCode;
}

export function lineItem(
  item: LineItem,
  catTaxCodes: { sku: string; taxCode: string }[]
) {
  const lineItem = new LineItemModel();

  lineItem.quantity = item?.quantity;

  lineItem.amount = item?.totalPrice?.centAmount / 100;

  lineItem.number = item?.id;

  lineItem.itemCode = item?.variant?.sku;

  lineItem.taxIncluded = item.taxRate?.includedInPrice;
  lineItem.taxCode =
    itemTaxCode(item) ??
    catTaxCodes.find((x) => x.sku === item?.variant?.sku)?.taxCode;

  return lineItem;
}
