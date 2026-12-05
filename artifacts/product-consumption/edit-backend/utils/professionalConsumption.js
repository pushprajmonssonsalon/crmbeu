// Quantities are measured in each professional product's inventory unit, not bottles.
const round = (value) => Math.round(value * 1e6) / 1e6;

function fail(message, status = 400) {
  const error = new Error(message);
  error.status = status;
  throw error;
}

function aggregateUsage(rows) {
  const result = new Map();
  for (const entry of rows || []) {
    const row = typeof entry.toObject === "function" ? entry.toObject() : entry;
    const itemId = Number(row.itemId);
    const previous = result.get(itemId);
    result.set(itemId, { ...row, itemId, sizeUsed: round((previous?.sizeUsed || 0) + Number(row.sizeUsed)) });
  }
  return [...result.values()];
}

function prepareServices(services, inventory) {
  if (!Array.isArray(services)) fail("Services must be a list");
  const products = new Map(inventory.map((product) => [Number(product.itemId), product]));
  const normalized = services.map((service) => {
    const rows = service.productConsumption || [];
    if (!Array.isArray(rows)) fail("Service consumption must be a list");
    const consumption = rows.map((row) => {
      const product = products.get(Number(row.itemId));
      if (!product || product.type !== "Professional") fail("Consumption products must belong to this salon's Professional inventory");
      const quantity = Number(row.sizeUsed);
      if (row.sizeUsed === null || row.sizeUsed === "" || !Number.isFinite(quantity) || quantity <= 0 || round(quantity) <= 0) fail(`Enter a positive quantity for ${product.name}`);
      const unit = product.unit || "ml";
      if (row.unit && String(row.unit).toLowerCase() !== String(unit).toLowerCase()) fail(`Use ${unit} for ${product.name}`);
      return { itemId: Number(product.itemId), name: product.name, unit, sizeUsed: round(quantity) };
    });
    return { ...service, productConsumption: aggregateUsage(consumption) };
  });
  return { services: normalized, productUsed: aggregateUsage(normalized.flatMap((s) => s.productConsumption)) };
}

function stockChange(previous, next) {
  const before = new Map(aggregateUsage(previous).map((r) => [r.itemId, r]));
  const after = new Map(aggregateUsage(next).map((r) => [r.itemId, r]));
  return [...new Set([...before.keys(), ...after.keys()])].map((id) => ({
    itemId: id,
    delta: round((after.get(id)?.sizeUsed || 0) - (before.get(id)?.sizeUsed || 0)),
    name: after.get(id)?.name || before.get(id)?.name,
  })).filter((r) => r.delta !== 0);
}

// Every product condition and decrement is in ONE salon update. A stale screen
// or simultaneous booking cannot push any professional product below zero.
function stockUpdate(salonId, previous, next) {
  const changes = stockChange(previous, next);
  if (!changes.length) return null;
  const $inc = {};
  const arrayFilters = [];
  const conditions = changes.map((row, i) => {
    $inc[`products.$[consumed${i}].totalSize`] = -row.delta;
    arrayFilters.push({ [`consumed${i}.itemId`]: row.itemId, [`consumed${i}.type`]: "Professional" });
    return { products: { $elemMatch: { itemId: row.itemId, type: "Professional", ...(row.delta > 0 ? { totalSize: { $gte: row.delta } } : {}) } } };
  });
  return { filter: { _id: salonId, $and: conditions }, update: { $inc }, options: { arrayFilters } };
}

module.exports = { round, fail, aggregateUsage, prepareServices, stockChange, stockUpdate };
