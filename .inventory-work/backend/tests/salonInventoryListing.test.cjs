const test = require("node:test"), assert = require("node:assert/strict");
const { salonInventoryPipelines } = require("../utils/salonInventoryListing");
test("Others filtering is applied before pagination and count, using actual catalogue ids for legacy rows", () => {
  const listing = salonInventoryPipelines({ salonId: "my-salon", filters: { source: "Others", type: "Professional" }, page: 3, limit: 10, catalogueCollection: "inventories" });
  const shared = listing.count.slice(0, -1);
  assert.deepEqual(listing.rows.slice(0, shared.length), shared);
  assert.deepEqual(shared[0], { $match: { _id: "my-salon" } });
  const lookup = shared.find(stage => stage.$lookup).$lookup;
  assert.equal(lookup.from, "inventories"); assert.equal(lookup.let.productItemId, "$products.itemId");
  assert.deepEqual(shared.at(-1).$match, { "products.type": "Professional", "products.inventorySource": "Others" });
  assert.deepEqual(listing.rows.slice(-2), [{ $skip: 20 }, { $limit: 10 }]);
});
test("Catalogue and all inventory use the same salon scope and normal filters", () => {
  const catalogue = salonInventoryPipelines({ salonId: "salon", filters: { source: "Catalogue", name: "Shampoo", brand: "Brand", type: "Retail" }, catalogueCollection: "inventories" });
  assert.equal(catalogue.count.at(-2).$match["products.inventorySource"], "Catalogue");
  assert.equal(catalogue.count.at(-2).$match["products.brand"], "Brand");
  const all = salonInventoryPipelines({ salonId: "salon", filters: {}, catalogueCollection: "inventories" });
  assert.deepEqual(all.count.at(-2), { $match: {} });
});
