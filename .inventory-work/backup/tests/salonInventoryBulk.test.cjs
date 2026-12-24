const test = require("node:test"), assert = require("node:assert/strict");
const { createHandlers, buildImport } = require("../controllers/salonInventoryBulk");
const { validateImportRows } = require("../utils/inventoryImport");
const sid = "111111111111111111111111", pid = "222222222222222222222222";
const clone = value => JSON.parse(JSON.stringify(value));
const row = changes => ({ name: "Shampoo", brand: "Brand", type: "Retail", qty: 2, ...changes });
const product = changes => ({ _id: pid, name: "Shampoo", brand: "Brand", type: "Retail", itemId: 10, stockQuantity: 4, price: 50, ...changes });
const master = changes => product({ _id: "333333333333333333333333", size: 100, unit: "ml", ...changes });
const normalized = rows => { const result = validateImportRows(rows); assert.deepEqual(result.errors, []); return result.rows; };
function fixture({ products = [product()], catalogue = [master()], conflicts = 0, missing = false, failWrite = false } = {}) {
  let stock = clone(products), writes = [], reads = 0, nextId = 100;
  const chain = value => ({ lean: async () => clone(value), sort() { return this; }, select() { return this; } });
  class ObjectId { constructor(id) { this.id = id; } toString() { return this.id; } }
  const Salon = {
    findById: id => { assert.equal(String(id), sid); reads++; return chain(missing ? null : { products: stock }); },
    updateOne: async (filter, update) => {
      assert.equal(String(filter._id), sid); writes.push({ filter, update });
      if (failWrite) throw new Error("database failed");
      if (conflicts-- > 0) { stock[0].stockQuantity++; return { matchedCount: 0 }; }
      if (missing) return { matchedCount: 0 };
      if (Array.isArray(update.$set.products)) stock = clone(update.$set.products);
      return { matchedCount: 1 };
    },
  };
  const Inventory = { find: () => chain(catalogue), findOne: () => chain(catalogue[0] || null) };
  const Counter = { updateOne: async () => {}, findOneAndUpdate: (_, update) => { const old = nextId; nextId += update.$inc.itemId; return chain({ itemId: old }); } };
  Salon.collection = { updateOne: Salon.updateOne };
  const handlers = createHandlers({ Salon, Inventory, Counter, ObjectId, serializeProducts: products => products });
  async function call(action, body = {}, role = "owner", salon = sid) {
    const res = { statusCode: 200, status(code) { this.statusCode = code; return this; }, send(body) { this.body = body; return this; } };
    await handlers[action]({ salon: { salonId: salon, role }, body }, res);
    return res;
  }
  return { call, writes, stock: () => stock, reads: () => reads };
}

test("mixed imports add Retail units and Professional pack volume, preserve price and metadata", () => {
  const before = [product(), product({ _id: "p2", itemId: 11, name: "Mask", type: "Professional", stockQuantity: 1, totalSize: 75, size: 100, unit: "ml" })];
  const result = buildImport(normalized([row(), row({ name: "Mask", type: "Professional", qty: 3, price: 0 })]), before, []);
  assert.equal(result.products[0].stockQuantity, 6); assert.equal(result.products[0].price, 50);
  assert.equal(result.products[1].totalSize, 375); assert.equal(result.products[1].stockQuantity, 4); assert.equal(result.products[1].price, 0);
  assert.equal(before[1].totalSize, 75); assert.equal(result.updated, 2);
});
test("same name and brand stay separate across types", () => {
  const result = buildImport(normalized([row(), row({ type: "Professional" })]), [], [master(), master({ type: "Professional", itemId: 11 })]);
  assert.equal(result.added, 2); assert.deepEqual(result.products.map(p => p.type), ["Retail", "Professional"]);
  assert.equal(result.products[1].totalSize, 200);
});
test("duplicate rows add quantities once per row; missing price never overwrites another row's price", () => {
  const result = buildImport(normalized([row({ price: 25 }), row({ name: "shampoo", qty: 3 })]), [product()], []);
  assert.equal(result.products.length, 1); assert.equal(result.products[0].stockQuantity, 9); assert.equal(result.products[0].price, 25); assert.equal(result.updated, 1);
});
test("unknown Retail product stays salon-local, unknown Professional size is rejected", () => {
  const result = buildImport(normalized([row()]), [], []);
  assert.equal(result.products[0].price, undefined); assert.equal(result.products[0].itemId, undefined);
  assert.throws(() => buildImport(normalized([row({ type: "Professional" })]), [], []), /Pack size/);
});
test("ambiguous catalogue or salon products reject the whole import", () => {
  for (const [stock, catalogue] of [[[product(), product()], []], [[], [master(), master()]]]) assert.throws(() => buildImport(normalized([row()]), stock, catalogue), /multiple products/);
});
test("Professional import uses stored pack size or catalogue fallback, allows partial existing packs", () => {
  const result = buildImport(normalized([row({ type: "Professional" })]), [product({ type: "Professional", stockQuantity: 0.5, totalSize: 50 })], [master({ type: "Professional" })]);
  assert.equal(result.products[0].stockQuantity, 2.5); assert.equal(result.products[0].totalSize, 250);
  assert.equal(result.products[0].size, 100);
});
test("unit conflicts and volume overflow reject import", () => {
  assert.throws(() => buildImport(normalized([row({ type: "Professional" })]), [product({ type: "Professional", unit: "g" })], [master({ unit: "ml" })]), /units differ/);
  assert.throws(() => buildImport(normalized([row({ type: "Professional", qty: 1000000000 })]), [], [master({ type: "Professional", size: 1e10 })]), /too large/);
});
test("valid import is one salon-scoped write, updates only products", async () => {
  const f = fixture(); const res = await f.call("bulkImportSalonProducts", { products: [row()] }, "manager");
  assert.equal(res.statusCode, 200); assert.equal(f.stock()[0].stockQuantity, 6);
  assert.equal(f.writes.length, 1); assert.deepEqual(Object.keys(f.writes[0].update.$set), ["products"]);
});
test("validation rejects entire mixed batch without any write", async () => {
  const f = fixture(); const res = await f.call("bulkImportSalonProducts", { products: [row(), row({ qty: -1 })] });
  assert.equal(res.statusCode, 400); assert.equal(f.writes.length, 0); assert.equal(f.reads(), 0);
});
test("allocates distinct item ids for custom Retail products", async () => {
  const f = fixture({ products: [], catalogue: [] });
  const res = await f.call("bulkImportSalonProducts", { products: [row(), row({ name: "Oil" })] });
  assert.equal(res.statusCode, 200); assert.deepEqual(f.stock().map(p => p.itemId), [100, 101]);
});
test("concurrent stock changes retry against latest balance without losing a sale/receipt", async () => {
  const f = fixture({ conflicts: 1 }); const res = await f.call("bulkImportSalonProducts", { products: [row()] });
  assert.equal(res.statusCode, 200); assert.equal(f.stock()[0].stockQuantity, 7); assert.equal(f.writes.length, 2);
});
test("persistent contention returns 409 instead of overwriting newer inventory", async () => {
  const f = fixture({ conflicts: 3 }); const res = await f.call("bulkImportSalonProducts", { products: [row()] });
  assert.equal(res.statusCode, 409); assert.equal(f.writes.length, 3);
});
test("missing salon and database errors do not report success", async () => {
  for (const [options, code] of [[{ missing: true }, 404], [{ failWrite: true }, 500]]) {
    const f = fixture(options); assert.equal((await f.call("bulkImportSalonProducts", { products: [row()] })).statusCode, code);
  }
});
for (const role of ["manager", "staff", undefined, "Owner"]) test(`bulk delete rejects role ${role}`, async () => {
  const f = fixture(); const res = await f.call("deleteAllSalonProducts", { confirmation: "DELETE" }, role === undefined ? null : role);
  assert.equal(res.statusCode, 403); assert.equal(f.writes.length, 0);
});
test("bulk delete requires exact confirmation and clears only authenticated salon products", async () => {
  const f = fixture();
  for (const confirmation of [undefined, "", "delete", true]) assert.equal((await f.call("deleteAllSalonProducts", { confirmation })).statusCode, 400);
  assert.equal(f.writes.length, 0);
  assert.equal((await f.call("deleteAllSalonProducts", { confirmation: "DELETE", salonId: "another salon" })).statusCode, 200);
  assert.deepEqual(f.stock(), []); assert.deepEqual(f.writes[0].update, { $set: { products: [] } });
  assert.equal((await f.call("deleteAllSalonProducts", { confirmation: "DELETE" })).statusCode, 200);
});
test("manager can change prices/MRP/GST including zero without quantity changes", async () => {
  const f = fixture(); const res = await f.call("editSalonProducts", { id: pid, price: 0, mrp: 0, gst: 0 }, "manager");
  assert.equal(res.statusCode, 200); assert.deepEqual(f.writes[0].update.$set, { "products.$.price": 0, "products.$.mrp": 0, "products.$.gst": 0 });
});
for (const quantity of [0, 2, null, "", -1]) test(`manager quantity attempt ${JSON.stringify(quantity)} rejects all changes`, async () => {
  const f = fixture(); const res = await f.call("editSalonProducts", { id: pid, quantity, price: 99 }, "manager");
  assert.equal(res.statusCode, 403); assert.equal(f.writes.length, 0); assert.equal(f.reads(), 0);
});
test("owner can set Retail quantity to zero; rejects invalid numbers and fractional Retail", async () => {
  const f = fixture(); assert.equal((await f.call("editSalonProducts", { id: pid, quantity: 0 })).statusCode, 200);
  assert.equal(f.writes[0].update.$set["products.$.stockQuantity"], 0);
  for (const quantity of [-1, "", null, true, [], {}, Infinity, 1.5, 1e10]) assert.equal((await f.call("editSalonProducts", { id: pid, quantity })).statusCode, 400);
  assert.equal(f.writes.length, 1);
});
test("owner Professional correction updates available packs and volume together", async () => {
  const f = fixture({ products: [product({ type: "Professional", totalSize: 250, size: 100, unit: "ml" })] });
  const res = await f.call("editSalonProducts", { id: pid, quantity: 1.25 });
  assert.equal(res.statusCode, 200); assert.equal(f.writes[0].update.$set["products.$.totalSize"], 125);
  assert.equal(f.writes[0].update.$set["products.$.stockQuantity"], 1.25);
  assert.equal(f.writes[0].filter.products.$elemMatch.totalSize, 250);
});
test("quantity corrections reject unknown Professional size and concurrent stock changes", async () => {
  const missing = fixture({ products: [product({ type: "Professional" })], catalogue: [] });
  assert.equal((await missing.call("editSalonProducts", { id: pid, quantity: 1 })).statusCode, 400); assert.equal(missing.writes.length, 0);
  const conflict = fixture({ conflicts: 1 }); assert.equal((await conflict.call("editSalonProducts", { id: pid, quantity: 1 })).statusCode, 409);
});
test("bad identifiers, other salon product ids, invalid price/tax, empty edits are rejected", async () => {
  const f = fixture();
  for (const body of [{ id: "bad" }, { id: "444444444444444444444444", price: 1 }, { id: pid, price: -1 }, { id: pid, gst: 101 }, { id: pid, price: null }, { id: pid }]) assert.ok([400, 404].includes((await f.call("editSalonProducts", body)).statusCode));
  assert.equal((await f.call("editSalonProducts", { id: pid, price: 1 }, "owner", "bad")).statusCode, 403);
  assert.equal(f.writes.length, 0);
});
