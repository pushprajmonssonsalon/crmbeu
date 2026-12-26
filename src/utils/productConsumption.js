export const isProfessionalProduct = (product) =>
  String(product?.type || "").toLowerCase() === "professional";

export const consumptionTotals = (services) => {
  const totals = new Map();
  services.forEach((service) => (service.productConsumption || []).forEach((row) => {
    const id = Number(row.itemId);
    totals.set(id, (totals.get(id) || 0) + Number(row.sizeUsed || 0));
  }));
  return totals;
};

export const validateConsumption = (services, products) => {
  const available = new Map(products.map((product) => [Number(product.itemId), product]));
  for (const service of services) {
    for (const row of service.productConsumption || []) {
      const product = available.get(Number(row.itemId));
      if (!product || !isProfessionalProduct(product)) {
        return `${row.name || "Selected product"} is no longer in your professional inventory. Refresh the products.`;
      }
      if (!Number.isFinite(Number(row.sizeUsed)) || Number(row.sizeUsed) <= 0) {
        return `Choose a positive quantity for ${product.name}.`;
      }
    }
  }
  for (const [id, used] of consumptionTotals(services)) {
    const product = available.get(id);
    if (!Number.isFinite(Number(product.totalSize)) || used > Number(product.totalSize) + 0.000001) {
      return `Not enough ${product.name}: ${used} ${product.unit || "ml"} selected across services, ${Number(product.totalSize) || 0} available.`;
    }
  }
  return "";
};

// Units counted one by one (kits, packs, pieces) rather than measured in ml/gm.
export const isCountUnit = (unit) =>
  /^(pcs?|pieces?|units?|nos|packs?|kits?|box(es)?|sets?|sachets?|treatments?)$/i.test(String(unit || "").trim());

export const quantityChoices = (unit) =>
  isCountUnit(unit)
    ? [1, 2, 3, 4, 5, 10, 15, 20]
    : [5, 10, 15, 20, 30, 45, 60, 75, 90, 100, 120, 150, 200, 250, 500];

// Amount pre-filled when a product is added to a service: one piece for
// countable units, otherwise 15 (or the largest preset that is in stock).
export const defaultQuantity = (unit, available) => {
  const stock = Number(available) || 0;
  if (isCountUnit(unit)) return stock >= 1 ? 1 : "";
  const presets = quantityChoices(unit);
  return presets.includes(15) && stock >= 15 ? 15 : presets.find((q) => q <= stock) || "";
};

// Existing allocations have already been deducted from live inventory. Make
// only that booking's allocation available again when validating its edit.
export const productsForConsumptionEdit = (products, appointment) => {
  const allocated = consumptionTotals(appointment?.services || []);
  const recorded = consumptionTotals([{ productConsumption: appointment?.productUsed || [] }]);
  return products.map((product) => ({
    ...product,
    totalSize: Number(product.totalSize) + Math.min(
      allocated.get(Number(product.itemId)) || 0,
      recorded.get(Number(product.itemId)) || 0
    ),
  }));
};

export const consumptionGroups = (appointment) => {
  const groups = (appointment?.services || []).flatMap((service, index) =>
    service.productConsumption?.length ? [{
      key: `service-${index}`,
      serviceName: service.miniSubcategory || service.name || `Service ${index + 1}`,
      rows: service.productConsumption,
    }] : []
  );
  const allocated = consumptionTotals(appointment?.services || []);
  const previous = new Map();
  (appointment?.productUsed || []).forEach((row) => {
    const id = Number(row.itemId);
    previous.set(id, { ...row, sizeUsed: Number(row.sizeUsed) + (previous.get(id)?.sizeUsed || 0) });
  });
  const unassigned = [...previous.values()].flatMap((row) => {
    const remainder = row.sizeUsed - (allocated.get(Number(row.itemId)) || 0);
    return remainder > 0.000001 ? [{ ...row, sizeUsed: Math.round(remainder * 1e6) / 1e6 }] : [];
  });
  if (unassigned.length) groups.push({ key: "unassigned", serviceName: null, rows: unassigned });
  return groups;
};
