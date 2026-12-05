const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const backendRoot = process.env.CONSUMPTION_BACKEND_ROOT || __dirname;
const { aggregateUsage, prepareServices, stockChange, stockUpdate } = require(path.join(backendRoot, 'utils/professionalConsumption'));
const stock = [
  { itemId: 10, type: 'Professional', name: 'Colour', unit: 'ml', totalSize: 100 },
  { itemId: 11, type: 'Professional', name: 'Powder', unit: 'g', totalSize: 100 },
  { itemId: 12, type: 'Retail', name: 'Shampoo', totalSize: 100 },
];
const service = (sizeUsed, itemId=10, unit='ml') => ({ name: 'Treatment', productConsumption: [{ itemId, sizeUsed, unit, name: 'Client-supplied name' }] });

test('aggregates repeated products across services and uses authoritative inventory metadata', () => {
  const result = prepareServices([service(15), service(30)], stock);
  assert.equal(result.services.length, 2);
  assert.deepEqual(result.productUsed, [{ itemId: 10, name: 'Colour', unit: 'ml', sizeUsed: 45 }]);
  assert.deepEqual(result.services[0].productConsumption, [{ itemId: 10, name: 'Colour', unit: 'ml', sizeUsed: 15 }]);
});

test('rejects retail products, other salons products, wrong units and invalid quantities', () => {
  for (const row of [service(15,12), service(15,999), service(15,10,'g'), service(-15), service(0), service(''), service(NaN), service(Infinity)]) {
    assert.throws(() => prepareServices([row], stock));
  }
  assert.throws(() => prepareServices([{ productConsumption: {} }], stock));
});

test('keeps fractional consumption and removes floating point accumulation noise', () => {
  assert.equal(prepareServices([service(0.1), service(0.2)], stock).productUsed[0].sizeUsed, 0.3);
  assert.equal(prepareServices([service(2.5)], stock).productUsed[0].sizeUsed, 2.5);
});

test('preserves names and units from stored MongoDB subdocuments', () => {
  const values = { itemId: 10, name: 'Colour', unit: 'ml', sizeUsed: 15 };
  const document = { toObject: () => ({ ...values }) };
  for (const key of Object.keys(values)) Object.defineProperty(document, key, { get: () => values[key] });
  assert.deepEqual(aggregateUsage([document]), [values]);
});

test('saving identical consumption never deducts again', () => {
  const usage = prepareServices([service(30)], stock).productUsed;
  assert.deepEqual(stockChange(usage, usage), []);
  assert.equal(stockUpdate('salon', usage, usage), null);
});

test('edits use the difference and cancellation restores the original quantity once', () => {
  const before = prepareServices([service(30), service(15)], stock).productUsed;
  const after = prepareServices([service(30)], stock).productUsed;
  assert.deepEqual(stockChange(before, after), [{ itemId: 10, name: 'Colour', delta: -15 }]);
  const command = stockUpdate('salon', before, []);
  assert.equal(command.update.$inc['products.$[consumed0].totalSize'], 45);
});

test('all product checks and deductions are atomic and use totalSize, never retail bottle counts', () => {
  const usage = prepareServices([service(30), service(60,11,'g')], stock).productUsed;
  const command = stockUpdate('salon', [], usage);
  assert.equal(command.filter._id, 'salon');
  assert.equal(command.filter.$and.length, 2);
  assert.deepEqual(command.filter.$and[0], { products: { $elemMatch: { itemId: 10, type: 'Professional', totalSize: { $gte: 30 } } } });
  assert.deepEqual(command.filter.$and[1], { products: { $elemMatch: { itemId: 11, type: 'Professional', totalSize: { $gte: 60 } } } });
  assert.equal(command.update.$inc['products.$[consumed0].totalSize'], -30);
  assert.equal(command.update.$inc['products.$[consumed1].totalSize'], -60);
  assert(!JSON.stringify(command).includes('stockQuantity'));
});
