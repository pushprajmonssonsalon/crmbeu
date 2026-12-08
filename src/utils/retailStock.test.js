import { retailQuantityLimit, validateRetailStock } from './retailStock';
const inventory = [{ _id: 'salon-product', itemId: 9, name: 'Shampoo', type: 'Retail', stockQuantity: 2 }];
test('the limit uses remaining units rather than lifetime receipts', () => {
  expect(validateRetailStock([{ itemId: 9, quantity: 10 }], inventory)).toContain('2 units available');
  expect(validateRetailStock([{ itemId: 9, quantity: 2 }], inventory)).toBe('');
  expect(retailQuantityLimit([{ itemId: 9, quantity: 1 }], 0, inventory)).toBe(2);
});
test('repeated products/staff rows share the same stock limit', () => {
  const rows = [{ itemId: 9, quantity: 1, staffId: 'alice' }, { itemId: 9, quantity: 1, staffId: 'bob' }];
  expect(retailQuantityLimit(rows, 0, inventory)).toBe(1);
  expect(retailQuantityLimit(rows, 1, inventory)).toBe(1);
  expect(validateRetailStock([{ ...rows[0], quantity: 2 }, rows[1]], inventory)).toContain('3 units selected');
});
test('legacy ID-only and itemId rows map to the same salon stock record', () => {
  expect(retailQuantityLimit([{ _id: 'salon-product', quantity: 1 }, { itemId: 9, quantity: 1 }], 0, inventory)).toBe(1);
  expect(validateRetailStock([{ _id: 'catalogue-id', itemId: 9, quantity: 3 }], inventory)).toContain('2 units available');
});
test('missing, exhausted and fractional retail quantities cannot be saved', () => {
  expect(validateRetailStock([{ itemId: 10, quantity: 1 }], inventory)).toContain('not available');
  expect(validateRetailStock([{ itemId: 9, quantity: 1 }], [{ ...inventory[0], stockQuantity: 0 }])).toContain('0 units available');
  for (const quantity of [0, -1, '', 1.5, Infinity]) expect(validateRetailStock([{ itemId: 9, quantity }], inventory)).toContain('whole-unit');
});
