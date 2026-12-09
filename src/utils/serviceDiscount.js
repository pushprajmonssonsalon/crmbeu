import core from './discountV2Core';
import productCore from './productDiscountCore';
import { productDraft } from './productDiscount';
export const { bulkDiscount, setDiscount: setServiceDiscount, rebase: rebaseServiceDiscount, expand: expandDiscountServices } = core;
export const v2Financials = (services, products, date, gstApplied, overallDiscountType = 'percentage', overallDiscountValue = 0, productOptions = {}) => {
  const bill = { services: services.map(core.serialize),
    // Inputs may be empty between clearing and typing. Keep the editor state
    // intact for save validation; only the live totals preview uses defaults.
    products: products.map(row => ({ ...row,
      quantity: row.quantity === '' ? 1 : row.quantity,
      price: row.price === '' ? 0 : row.price,
    })),
    appointmentDate: date, overallDiscountType, overallDiscountValue: Number(overallDiscountValue) || 0, ...productOptions };
  if (!productCore.enabled(bill)) return core.financials(bill, gstApplied);
  const savedProducts = products.map(row => productCore.serialize(productDraft(row)));
  return productCore.applyFinancials(core.financials({ ...bill, products: [] }, gstApplied), { ...bill, products: savedProducts });
};
const roundMoney = value => Math.round((Number(value) + Number.EPSILON) * 100) / 100;

export const validServiceDiscount = line => {
  const value = Number(line.serviceDiscountPercentage ?? 0);
  return Number.isFinite(value) && value >= 0 && value <= 100;
};

// Editors use the original rate. Saved rows keep price as the discounted rate
// so billing, staff revenue, membership allocation and cashback use the same net.
export const serviceDiscountAmounts = line => {
  if (line.discountCalculationVersion === 2) {
    const row = core.serialize({ ...line, quantity: line.quantity || 1 });
    return { percentage: row.serviceDiscountPercentage, amount: row.serviceDiscountAmount, net: row.price };
  }
  const price = Number(line.price) || 0;
  const percentage = Math.min(100, Math.max(0, Number(line.serviceDiscountPercentage) || 0));
  const amount = roundMoney(price * percentage / 100);
  return { percentage, amount, net: roundMoney(price - amount) };
};

export const hydrateServiceDiscount = line => ({
  ...line,
  price: line.serviceOriginalPrice ?? line.price,
  serviceDiscountPercentage: line.serviceDiscountPercentage ?? 0,
});

export const serializeServiceDiscount = line => {
  if (line.discountCalculationVersion === 2) return core.serialize(line);
  const { percentage, amount, net } = serviceDiscountAmounts(line);
  return { ...line, serviceOriginalPrice: Number(line.price) || 0,
    serviceDiscountPercentage: percentage, serviceDiscountAmount: amount, price: net };
};
