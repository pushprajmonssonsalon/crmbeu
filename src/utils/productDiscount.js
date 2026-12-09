import core from './productDiscountCore';
export const { setDiscount: setProductDiscount, rebase: rebaseProductDiscount, bulkDiscount: bulkProductDiscount,
  serialize: serializeProductDiscount, hydrate: hydrateProductDiscount } = core;
export const productDraft = row => row.quantity === '' || row.price === '' ? core.rebase(row, { quantity: row.quantity === '' ? 1 : row.quantity, price: row.price === '' ? 0 : row.price }) : row;
export const productOptions = (type, value, version) => ({ overallProductDiscountType: type, overallProductDiscountValue: Number(value) || 0, productDiscountCalculationVersion: version });
export const productDiscountEnabled = core.enabled;
export const productPayload = totals => totals.productDiscountCalculationVersion === 1 ? Object.fromEntries([
  'productDiscountCalculationVersion', 'overallProductDiscountType', 'overallProductDiscountValue', 'productGrossSubtotal',
  'productDiscount', 'productDiscountPercentage', 'productSubTotal', 'productGst', 'productTotal', 'totalDiscount', 'products',
].map(key => [key, totals[key]])) : {};
export const productTotals = (rows, date, options = {}) => core.financials({ ...options, products: rows.map(row => core.serialize(productDraft(row))), appointmentDate: date });
