import { calculateGst } from './services';
const money = n => Math.round((Number(n) + Number.EPSILON) * 100) / 100;

// Only legacy revenue is reconstructed. V2 uses the frozen bill-level split.
export function reportServiceTax(revenue, date, saved = {}, roundLegacy = false) {
  const legacy = calculateGst(money((Number(revenue) || 0) - (Number(saved.serviceNetSubtotal) || 0)), date);
  const round = roundLegacy ? Math.round : n => n;
  return {
    baseAmount: money(round(legacy.baseAmount || 0) + (Number(saved.serviceSubTotal) || 0)),
    gstAmount: money(round(legacy.gstAmount || 0) + (Number(saved.serviceGst) || 0)),
    finalAmount: money(round(legacy.finalAmount || 0) + (Number(saved.serviceTotal) || 0)),
  };
}
export function savedInvoiceFinancials(bill) {
  if (bill.discountCalculationVersion !== 2 && bill.productDiscountCalculationVersion !== 1) return null;
  return { total: bill.total, net: money((bill.serviceSubTotal || 0) + (bill.productSubTotal || 0)),
    gst: money((bill.serviceGst || 0) + (bill.productGst || 0)) };
}
