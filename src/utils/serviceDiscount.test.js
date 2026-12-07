import { computeTotals } from '../pages/bookAppointment/bookingParts';
import { hydrateServiceDiscount, serializeServiceDiscount, serviceDiscountAmounts, validServiceDiscount } from './serviceDiscount';

jest.mock('./services', () => ({ formatValue: value => Math.round(value * 100) / 100, getBirthDayAndAnniversary: () => ({}), getDayOfToday: () => 0 }));

test('discounts only the selected service/staff row before applying the overall discount', () => {
  const services = [{ price: 1000, staffId: 'A', serviceDiscountPercentage: 10 }, { price: 500, staffId: 'B' }];
  const totals = computeTotals({ services, products: [], discount: 10, gstApplied: false });
  expect(totals.grossServiceSubtotal).toBe(1500);
  expect(totals.serviceLineDiscount).toBe(100);
  expect(totals.serviceSubtotal).toBe(1400);
  expect(totals.discountAmount).toBe(140);
  expect(totals.totalPayable).toBe(1260);
  expect(serializeServiceDiscount(services[0])).toEqual(expect.objectContaining({ price: 900, serviceOriginalPrice: 1000, serviceDiscountAmount: 100, staffId: 'A' }));
  expect(serializeServiceDiscount(services[1]).price).toBe(500);
});
test('quantity expansion and GST use each discounted unit without changing retail prices', () => {
  const totals = computeTotals({ services: [{ price: 100, quantity: 2, serviceDiscountPercentage: 10 }, { price: 100 }],
    products: [{ price: 50, quantity: 2 }], discount: 0, gstApplied: true });
  expect(totals.serviceSubtotal).toBe(280);
  expect(totals.serviceGst).toBe(14);
  expect(totals.totalPayable).toBe(394);
});
test('reopening and saving preserves the original rate and never discounts the net price twice', () => {
  const stored = serializeServiceDiscount({ price: 100, serviceDiscountPercentage: 10, staffId: 'A' });
  const edited = hydrateServiceDiscount(stored);
  expect(edited.price).toBe(100);
  expect(serializeServiceDiscount(edited)).toEqual(stored);
  expect(serializeServiceDiscount({ ...edited, price: 200 }).price).toBe(180);
});
test('zero, cleared and missing discounts are optional; 100 percent makes only that row free', () => {
  for (const percentage of [undefined, '', 0]) expect(serviceDiscountAmounts({ price: 100, serviceDiscountPercentage: percentage }).net).toBe(100);
  expect(serializeServiceDiscount({ price: 100, serviceDiscountPercentage: 100 }).price).toBe(0);
  expect(computeTotals({ services: [{ price: 100, serviceDiscountPercentage: 100 }, { price: 50 }], products: [], discount: 0 }).totalPayable).toBe(50);
});
test('invalid percentages are rejected and fractional discounts round to paise per service unit', () => {
  for (const percentage of [-1, 101, 'wrong', Infinity]) expect(validServiceDiscount({ serviceDiscountPercentage: percentage })).toBe(false);
  expect(serviceDiscountAmounts({ price: 99.99, serviceDiscountPercentage: 12.5 })).toEqual({ percentage: 12.5, amount: 12.5, net: 87.49 });
});
