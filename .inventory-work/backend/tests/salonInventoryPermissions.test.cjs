const test = require("node:test"), assert = require("node:assert/strict"), fs = require("node:fs"), path = require("node:path"), vm = require("node:vm");
const backendRoot = process.env.INVENTORY_BACKEND_ROOT || path.resolve(__dirname, "..");
function realSalonModel() {
  const mongoose = require(path.join(backendRoot, "node_modules/mongoose"));
  const isolated = new mongoose.Mongoose(), module = { exports: {} };
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, "../models/parlor.js"), "utf8"), {
    module, require: () => ({ Schema: mongoose.Schema, model: isolated.model.bind(isolated) }),
  });
  return module.exports;
}

function authFor(role, decodedRole = "owner") {
  const exports = {};
  const account = { _id: "account", salonId: "111111111111111111111111", role, tokenVersion: 0, isActive: true };
  vm.runInNewContext(fs.readFileSync(path.join(backendRoot, "middlewares/auth.js"), "utf8"), {
    exports, console,
    require: name => name === "../utils/tokens" ? {
      bearerToken: () => "fixture-token", verifyToken: () => ({ id: "account", typ: "owner", role: decodedRole, tv: 0 }), hashToken: () => "fixture-hash",
    } : name.endsWith("revokedToken") ? { exists: async () => false } : { findById: () => ({ lean: async () => account }) },
  });
  return exports;
}
async function run(chain, req) {
  let passed = false;
  const res = { statusCode: 200, status(code) { this.statusCode = code; return this; }, send(value) { this.body = value; return this; } };
  for (const middleware of chain) {
    let next = false; await middleware(req, res, () => { next = true; });
    if (!next) return { res, passed };
  }
  passed = true; return { res, passed };
}
test("owner middleware rereads database role and rejects manager even with owner token claim", async () => {
  const auth = authFor("manager", "owner"), req = {};
  const result = await run(auth.accessToSalonOwner, req);
  assert.equal(result.passed, false); assert.equal(result.res.statusCode, 403); assert.equal(req.salon.role, "manager");
});
test("database owner can use owner middleware; manager can import, staff cannot", async () => {
  assert.equal((await run(authFor("owner", "manager").accessToSalonOwner, {})).passed, true);
  for (const role of ["owner", "manager", "staff"]) assert.equal((await run(authFor(role).accessToSalonOwnerOrManager, {})).passed, role !== "staff");
});
test("inventory routes apply real owner and manager gates to the correct actions", () => {
  const auth = authFor("owner"), recorded = [];
  const router = { post: (...args) => recorded.push(args), get() {} };
  const handlers = new Proxy({}, { get: (_, key) => key });
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, "../routes/inventory.js"), "utf8"), {
    module: { exports: {} }, require: name => name === "express" ? { Router: () => router } : name.includes("middlewares") ? auth : handlers,
  });
  const wipe = recorded.find(route => route[0] === "/deleteAllSalonProducts"), upload = recorded.find(route => route[0] === "/bulkImportSalonProducts");
  assert.equal(wipe[1], auth.accessToSalonOwner); assert.equal(wipe[2], "deleteAllSalonProducts");
  assert.equal(upload[1], auth.accessToSalonOwnerOrManager); assert.equal(upload[2], "bulkImportSalonProducts");
});
test("real Mongoose schema casts salon-scoped stock snapshots and creates product ids", () => {
  const mongoose = require(path.join(backendRoot, "node_modules/mongoose"));
  const Salon = realSalonModel();
  const sid = new mongoose.Types.ObjectId(), pid = new mongoose.Types.ObjectId();
  const before = [{ _id: pid, name: "Shampoo", brand: "Brand", type: "Retail", stockQuantity: 2, itemId: 10 }];
  const after = [...before, { name: "Mask", brand: "Brand", type: "Professional", stockQuantity: 2, totalSize: 200, size: 100, unit: "ml", itemId: 11, catalogueId: pid, inventorySource: "Catalogue" }];
  const document = new Salon({ products: after });
  assert.equal(document.validateSync(["products"]), undefined);
  const cast = document.products.map(product => product.toObject());
  assert.ok(cast[1]._id instanceof mongoose.Types.ObjectId);
  assert.equal(cast[1].totalSize, 200);
  assert.equal(cast[1].inventorySource, "Catalogue");
  assert.equal(String(cast[1].catalogueId), String(pid));
  assert.equal(String(cast[0]._id), String(pid));
  // The original lean snapshot must be passed directly to the native driver.
  assert.deepEqual(Object.keys(before[0]), ["_id", "name", "brand", "type", "stockQuantity", "itemId"]);
  const controller = fs.readFileSync(path.join(__dirname, "../controllers/salonInventoryBulk.js"), "utf8");
  assert.match(controller, /Salon\.collection\.updateOne/);
});
test("import handler validates with real schema while preserving the original BSON filter", async () => {
  const mongoose = require(path.join(backendRoot, "node_modules/mongoose"));
  const Salon = realSalonModel();
  const { createHandlers } = require("../controllers/salonInventoryBulk");
  const sid = "111111111111111111111111", pid = new mongoose.Types.ObjectId();
  const before = [{ _id: pid, name: "Shampoo", brand: "Brand", type: "Retail", stockQuantity: 2, itemId: 10 }];
  const oldFind = Salon.findById, oldUpdate = Salon.collection.updateOne;
  let captured;
  try {
    Salon.findById = () => ({ lean: async () => ({ products: before }) });
    Salon.collection.updateOne = async (filter, update) => { captured = { filter, update }; return { matchedCount: 1 }; };
    const Inventory = { find: () => ({ sort() { return this; }, lean: async () => [] }) };
    const handlers = createHandlers({ Salon, Inventory, Counter: {}, ObjectId: mongoose.Types.ObjectId });
    const res = { status(code) { this.code = code; return this; }, send(value) { this.body = value; return this; } };
    await handlers.bulkImportSalonProducts({ salon: { salonId: sid, role: "owner" }, body: { products: [{ name: "Shampoo", brand: "Brand", type: "Retail", qty: 2 }] } }, res);
    assert.equal(res.code, 200, JSON.stringify(res.body));
    assert.equal(captured.filter.products, before);
    assert.deepEqual(Object.keys(captured.filter.products[0]), Object.keys(before[0]));
    assert.equal(captured.update.$set.products[0].stockQuantity, 4);
    assert.equal(captured.update.$set.products[0].inventorySource, "Others");
    assert.equal(String(captured.update.$set.products[0]._id), String(pid));
  } finally { Salon.findById = oldFind; Salon.collection.updateOne = oldUpdate; }
});
