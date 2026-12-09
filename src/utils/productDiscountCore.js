// Shared with the API. Product discounts are independent of service discounts.
const { cents, money, allocate } = require('./discountV2Core');
const fail = message => { throw Object.assign(new Error(message), { status: 400 }); };
const numeric = (value, label) => {
  const n = Number(value);
  if (value === '' || value == null || !Number.isFinite(n) || n < 0) fail(`Invalid ${label}`);
  return n;
};
function original(row) {
  const price = money(numeric(row.price, 'original product price'));
  const quantity = numeric(row.quantity, 'Retail quantity');
  if (!Number.isSafeInteger(quantity) || quantity < 1) fail('Retail quantity must be a positive whole number');
  const gross = cents(price) * quantity;
  if (!Number.isSafeInteger(gross)) fail('Invalid original product subtotal');
  return { price, quantity, gross };
}
function withDiscount(row, amount, type, percentage) {
  if (!['percentage', 'fixed'].includes(type)) fail('Invalid product discount input type');
  const { price, quantity, gross } = original(row);
  if (!Number.isSafeInteger(amount) || amount < 0 || amount > gross) fail('Product discount exceeds the original row total');
  return { ...row, price, quantity, productDiscountCalculationVersion: 1, productDiscountInputType: type,
    productDiscountPercentage: percentage ?? (gross ? amount / gross * 100 : 0),
    productDiscountAmount: amount / 100 / quantity, productRowOriginalTotal: gross / 100,
    productRowDiscount: amount / 100, productRowTotal: (gross - amount) / 100 };
}
function setDiscount(row, type, value) {
  const n = value === '' ? 0 : numeric(value, 'product discount');
  const { gross } = original(row);
  if (!['percentage', 'fixed'].includes(type) || (type === 'percentage' && n > 100)) fail('Product discount must be between 0 and 100%');
  return withDiscount(row, type === 'fixed' ? cents(n) : Math.round(gross * n / 100), type, type === 'percentage' ? n : undefined);
}
function rebase(row, patch) {
  const next = { ...row, ...patch };
  if (next.price === '' || next.quantity === '') return next;
  const draft = { ...next, price: next.price === '' ? 0 : next.price, quantity: next.quantity === '' ? 1 : next.quantity };
  const type = row.productDiscountInputType || 'percentage';
  const value = type === 'fixed' ? Math.min(Number(row.productRowDiscount) || 0, original(draft).gross / 100) : Number(row.productDiscountPercentage) || 0;
  return { ...setDiscount(draft, type, value), price: next.price, quantity: next.quantity };
}
function bulkDiscount(rows, type, value) {
  const n = value === '' ? 0 : numeric(value, 'overall products discount');
  if (type === 'percentage') return rows.map(row => setDiscount(row, type, n));
  if (type !== 'fixed') fail('Invalid overall products discount type');
  const weights = rows.map(row => original(row).gross);
  if (cents(n) > weights.reduce((a, b) => a + b, 0)) fail('Overall products discount exceeds original product subtotal');
  return allocate(cents(n), weights).map((amount, i) => withDiscount(rows[i], amount, 'percentage'));
}
function serialize(row) {
  const { quantity, gross, price } = original(row);
  const pct = numeric(row.productDiscountPercentage ?? 0, 'product discount percentage');
  if (pct > 100) fail('Product discount exceeds 100%');
  const amount = row.productRowDiscount === undefined ? Math.round(gross * pct / 100) : cents(numeric(row.productRowDiscount, 'product row discount'));
  if (Math.abs(gross * pct / 100 - amount) > 1.0001) fail('Product discount fields do not match');
  if (row.productDiscountAmount !== undefined && Math.abs(numeric(row.productDiscountAmount, 'product unit discount') * quantity * 100 - amount) > 1.0001) fail('Product discount fields do not match');
  const saved = withDiscount(row, amount, row.productDiscountInputType || 'percentage', pct);
  return { ...saved, productOriginalPrice: price, price: saved.productRowTotal / quantity };
}
const normalizeSaved = row => serialize({ ...row, price: row.productOriginalPrice ?? row.price });
const hydrate = row => ({ ...row, price: row.productOriginalPrice ?? row.price });
const enabled = bill => bill.productDiscountCalculationVersion === 1 || (bill.products || []).some(row => row.productDiscountCalculationVersion === 1);
function financials(bill) {
  const when = new Date(bill.appointmentDate);
  if (!Number.isFinite(when.getTime())) fail('Appointment date is required for product GST');
  const oldRate = when.toISOString().slice(0, 10) < '2025-09-22';
  const products = (bill.products || []).map(row => {
    const saved = normalizeSaved(row);
    const rate = oldRate || Number(row.gst) !== 5 ? 18 : 5;
    const base = money(saved.productRowTotal * 100 / (100 + rate));
    const tax = money(saved.productRowTotal - base);
    return { ...saved, productRowTaxable: base, productRowGst: tax, baseAmount: base / saved.quantity, gstAmount: tax / saved.quantity };
  });
  const sum = field => products.reduce((n, row) => n + cents(row[field]), 0) / 100;
  const type = bill.overallProductDiscountType || 'percentage';
  const value = numeric(bill.overallProductDiscountValue ?? 0, 'overall products discount');
  if (!['percentage', 'fixed'].includes(type) || (type === 'percentage' && value > 100)) fail('Invalid overall products discount');
  const gross = sum('productRowOriginalTotal'), discount = sum('productRowDiscount');
  return { products, productDiscountCalculationVersion: 1, overallProductDiscountType: type, overallProductDiscountValue: value,
    productGrossSubtotal: gross, productDiscount: discount, productDiscountPercentage: gross ? discount / gross * 100 : 0,
    productSubTotal: sum('productRowTaxable'), productGst: sum('productRowGst'), productTotal: sum('productRowTotal') };
}
function applyFinancials(serviceResult, bill) {
  const result = financials(bill);
  return { ...serviceResult, ...result, totalDiscount: money(Number(serviceResult.discount || 0) + result.productDiscount),
    total: Math.round(Number(serviceResult.serviceTotal || 0) + result.productTotal) };
}
const rowTotal = row => row.productDiscountCalculationVersion === 1 ? row.productRowTotal : Number(row.price || 0) * Number(row.quantity || 0);
module.exports = { setDiscount, rebase, bulkDiscount, serialize, normalizeSaved, hydrate, enabled, financials, applyFinancials, rowTotal };
