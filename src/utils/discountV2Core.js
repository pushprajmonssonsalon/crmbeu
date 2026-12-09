/* global BigInt */
// Shared verbatim with the API. Money is allocated in integer paise.
const VERSION = 2;
const fail = message => { throw Object.assign(new Error(message), { status: 400 }); };
const number = (value, label) => {
  const n = Number(value);
  if (value === null || value === '' || !Number.isFinite(n) || n < 0) fail(`Invalid ${label}`);
  return n;
};
const cents = value => {
  const n = Math.round((Number(value) + Number.EPSILON) * 100);
  if (!Number.isSafeInteger(n) || n < 0) fail('Invalid monetary amount');
  return n;
};
const money = value => cents(value) / 100;
const units = row => {
  const q = row.quantity === undefined ? 1 : number(row.quantity, 'service quantity');
  if (!Number.isSafeInteger(q) || q < 1 || q > 10000) fail('Service quantity must be a positive whole number (maximum 10000)');
  return q;
};
function allocate(total, weights) {
  const sum = weights.reduce((a, b) => a + b, 0);
  if (!Number.isSafeInteger(sum) || weights.some(w => !Number.isSafeInteger(w) || w < 0)) fail('Invalid allocation weights');
  if (!Number.isSafeInteger(total) || total < 0 || total > sum) fail('Discount exceeds original service subtotal');
  if (!sum) return weights.map(() => 0);
  // BigInt avoids loss of precision in proportional allocations.
  const parts = weights.map((w, i) => {
    const numerator = BigInt(total) * BigInt(w);
    return { i, value: Number(numerator / BigInt(sum)), remainder: numerator % BigInt(sum) };
  });
  const left = total - parts.reduce((n, p) => n + p.value, 0);
  const order = [...parts].sort((a, b) => a.remainder === b.remainder ? a.i - b.i : a.remainder > b.remainder ? -1 : 1);
  for (let i = 0; i < left; i++) order[i].value++;
  return parts.map(p => p.value);
}
function rowWithDiscount(row, discountPaise, type = 'percentage', enteredPercentage) {
  const original = money(number(row.price, 'original service price'));
  const q = units(row), gross = cents(original) * q;
  if (!Number.isSafeInteger(gross) || discountPaise < 0 || discountPaise > gross) fail('Service discount exceeds original price');
  return { ...row, discountCalculationVersion: VERSION, serviceDiscountInputType: type,
    serviceDiscountPercentage: enteredPercentage ?? (gross ? discountPaise / gross * 100 : 0),
    serviceDiscountAmount: discountPaise / 100 / q,
    serviceRowOriginalTotal: gross / 100, serviceRowDiscount: discountPaise / 100,
    serviceRowTotal: (gross - discountPaise) / 100 };
}
function setDiscount(row, type, value) {
  const original = money(number(row.price, 'original service price')), q = units(row);
  const n = value === '' ? 0 : number(value, 'service discount');
  if ((type === 'percentage' && n > 100) || (type === 'fixed' && n > original)) fail('Service discount exceeds original price');
  const amount = type === 'fixed' ? cents(n) * q : Math.round(cents(original) * q * n / 100);
  return rowWithDiscount(row, amount, type, type === 'percentage' ? n : undefined);
}
function rebase(row, patch) {
  const next = { ...row, ...patch };
  const type = row.serviceDiscountInputType || 'percentage';
  const value = type === 'fixed' ? Math.min(Number(row.serviceDiscountAmount) || 0, Number(next.price) || 0) : Number(row.serviceDiscountPercentage) || 0;
  return setDiscount(next, type, value);
}
function bulkDiscount(rows, type, value) {
  const n = value === '' ? 0 : number(value, 'overall discount');
  if (!['percentage', 'fixed'].includes(type)) fail('Invalid overall discount type');
  const weights = rows.map(row => cents(number(row.price, 'original service price')) * units(row));
  const gross = weights.reduce((a, b) => a + b, 0);
  if (!Number.isSafeInteger(gross)) fail('Invalid original service subtotal');
  if (type === 'percentage') {
    if (n > 100) fail('Discount must be between 0 and 100%');
    return rows.map(row => setDiscount(row, 'percentage', n));
  }
  return allocate(cents(n), weights).map((amount, i) => rowWithDiscount(rows[i], amount, 'percentage'));
}
// Validate authoritative row amounts. Never derive a rounded fixed allocation
// again from its displayed percentage or rounded per-unit amount.
function serialize(row) {
  const original = money(number(row.price, 'original service price')), q = units(row);
  const pct = number(row.serviceDiscountPercentage ?? 0, 'service discount percentage');
  if (pct > 100) fail('Discount must be between 0 and 100%');
  const amount = row.serviceRowDiscount === undefined ? Math.round(cents(original) * q * pct / 100) : cents(number(row.serviceRowDiscount, 'row discount'));
  if (row.serviceDiscountAmount !== undefined) {
    const unitAmount = number(row.serviceDiscountAmount, 'service discount amount');
    if (unitAmount > original || Math.abs(unitAmount * q - amount / 100) > .010001) fail('Service discount fields do not match');
  }
  const result = rowWithDiscount({ ...row, price: original }, amount, row.serviceDiscountInputType || 'percentage', pct);
  const expectedPct = result.serviceRowOriginalTotal ? result.serviceRowDiscount / result.serviceRowOriginalTotal * 100 : 0;
  // A typed percentage may differ due to paise rounding; larger differences
  // indicate a stale or tampered row amount.
  if (Math.abs(pct - expectedPct) * result.serviceRowOriginalTotal / 100 > .010001) fail('Service discount fields do not match');
  return { ...result, serviceOriginalPrice: original, price: result.serviceRowTotal / q };
}
function normalizeSaved(row) {
  return serialize({ ...row, price: row.serviceOriginalPrice ?? row.price });
}
function expand(rows) {
  return rows.flatMap(row => {
    const saved = serialize(row), q = units(row);
    const amounts = allocate(cents(saved.serviceRowDiscount), Array(q).fill(cents(saved.serviceOriginalPrice)));
    return amounts.map(amount => rowWithDiscount({ ...row, quantity: 1 }, amount, row.serviceDiscountInputType || 'percentage'));
  });
}
function financials(bill, gstExclusive) {
  const services = (bill.services || []).map(normalizeSaved);
  const gross = services.reduce((n, r) => n + cents(r.serviceRowOriginalTotal), 0);
  const discount = services.reduce((n, r) => n + cents(r.serviceRowDiscount), 0);
  const net = gross - discount;
  const when = new Date(bill.appointmentDate || '');
  if (!Number.isFinite(when.getTime())) fail('Appointment date is required for GST');
  const date = when.toISOString().slice(0, 10);
  const rate = date < '2025-09-22' ? 18 : 5;
  const base = gstExclusive ? net : Math.round(net * 100 / (100 + rate));
  const tax = gstExclusive ? Math.round(net * rate / 100) : net - base;
  const serviceTotal = Math.round((gstExclusive ? net + tax : net) / 100);
  const weights = services.map(r => cents(r.serviceRowTotal));
  // Inclusive taxable amounts sum exactly to the saved taxable value.
  const taxable = gstExclusive ? weights : allocate(base, weights);
  // Exclusive tax can exceed the subtotal only for invalid rates (not used).
  const taxes = gstExclusive ? allocate(tax, weights) : weights.map((n, i) => n - taxable[i]);
  const products = (bill.products || []).map(row => {
    const price = money(number(row.price, 'retail price'));
    const quantity = number(row.quantity, 'retail quantity');
    if (!Number.isSafeInteger(quantity) || quantity < 1) fail('Retail quantity must be a positive whole number');
    const productRate = date < '2025-09-22' || Number(row.gst) !== 5 ? 18 : 5;
    const productBase = money(price * 100 / (100 + productRate));
    return { ...row, price, quantity, baseAmount: productBase, gstAmount: money(price - productBase) };
  });
  const productPaise = products.reduce((n, row) => n + cents(row.price) * row.quantity, 0);
  const productBase = products.reduce((n, row) => n + cents(row.baseAmount) * row.quantity, 0);
  const type = bill.overallDiscountType || 'percentage';
  if (!['percentage', 'fixed'].includes(type)) fail('Invalid overall discount type');
  const value = number(bill.overallDiscountValue ?? 0, 'overall discount');
  if (type === 'percentage' && value > 100) fail('Overall discount exceeds 100%');
  return { discountCalculationVersion: VERSION, overallDiscountType: type, overallDiscountValue: value,
    services: services.map((r, i) => ({ ...r, serviceRowTaxable: taxable[i] / 100, serviceRowGst: taxes[i] / 100 })), products,
    subTotal: gross / 100, discount: discount / 100, discountPercentage: gross ? discount / gross * 100 : 0,
    serviceNetSubtotal: net / 100, serviceSubTotal: base / 100, serviceGst: tax / 100,
    serviceGstExclusive: Boolean(gstExclusive), serviceGstRate: rate, serviceTotal,
    productSubTotal: productBase / 100, productGst: (productPaise - productBase) / 100,
    productTotal: productPaise / 100, total: Math.round(serviceTotal + productPaise / 100) };
}
module.exports = { VERSION, cents, money, units, allocate, setDiscount, rebase, bulkDiscount, serialize, normalizeSaved, expand, financials };
