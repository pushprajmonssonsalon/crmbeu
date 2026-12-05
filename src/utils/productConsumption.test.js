import { consumptionGroups, consumptionTotals, isProfessionalProduct, productsForConsumptionEdit, quantityChoices, validateConsumption } from "./productConsumption";

const professional = { itemId: 10, name: "Colour", type: "Professional", totalSize: 100, unit: "ml" };
const services = (...quantities) => quantities.map((sizeUsed) => ({ productConsumption: [{ itemId: 10, name: "Colour", sizeUsed }] }));

test("counts the same professional product across services", () => {
  expect(consumptionTotals(services(30, 60)).get(10)).toBe(90);
  expect(validateConsumption(services(30, 60), [professional])).toBe("");
  expect(validateConsumption(services(60, 60), [professional])).toMatch(/120 ml selected/);
});

test("rejects unavailable, retail and invalid quantities", () => {
  expect(validateConsumption(services(15), [])).toMatch(/professional inventory/);
  expect(validateConsumption(services(15), [{ ...professional, type: "Retail" }])).toMatch(/professional inventory/);
  for (const invalid of [0, -5, "", "invalid", Infinity]) {
    expect(validateConsumption(services(invalid), [professional])).toMatch(/positive quantity/);
  }
});

test("preserves decimal usage and allows consuming the exact available volume", () => {
  expect(validateConsumption(services(0.1, 0.2), [{ ...professional, totalSize: 0.3 }])).toBe("");
  expect(consumptionTotals(services(2.5, 1.25)).get(10)).toBe(3.75);
  expect(validateConsumption(services(100), [professional])).toBe("");
});

test("refuses products with unknown or exhausted stock", () => {
  expect(validateConsumption(services(15), [{ ...professional, totalSize: undefined }])).toMatch(/Not enough/);
  expect(validateConsumption(services(15), [{ ...professional, totalSize: 0 }])).toMatch(/Not enough/);
});

test("uses product units for quantity presets and separates professional inventory", () => {
  expect(quantityChoices("ml")).toEqual(expect.arrayContaining([15, 30, 60]));
  expect(quantityChoices("g")).toContain(30);
  expect(quantityChoices("pcs")[0]).toBe(1);
  expect(isProfessionalProduct(professional)).toBe(true);
  expect(isProfessionalProduct({ type: "Retail" })).toBe(false);
});

test("editing can reuse this booking's previously deducted volume", () => {
  const appointment = { services: services(60), productUsed: [{ itemId: 10, sizeUsed: 60 }] };
  const available = productsForConsumptionEdit([{ ...professional, totalSize: 40 }], appointment);
  expect(available[0].totalSize).toBe(100);
  expect(validateConsumption(services(60, 30), available)).toBe("");
  expect(validateConsumption(services(60, 60), available)).toMatch(/Not enough/);
  expect(productsForConsumptionEdit([{ ...professional, totalSize: 0 }], { services: services(60), productUsed: [] })[0].totalSize).toBe(0);
});

test("consumption details stay grouped by service even for the same product", () => {
  const appointment = { services: services(15, 30).map((s, i) => ({ ...s, miniSubcategory: `Treatment ${i + 1}` })), productUsed: [{ itemId: 10, sizeUsed: 45 }] };
  const groups = consumptionGroups(appointment);
  expect(groups.map((g) => g.serviceName)).toEqual(["Treatment 1", "Treatment 2"]);
  expect(groups.map((g) => g.rows[0].sizeUsed)).toEqual([15, 30]);
});

test("legacy usage remains visible without guessing its service", () => {
  const groups = consumptionGroups({ services: services(15), productUsed: [{ itemId: 10, sizeUsed: 30 }, { itemId: 10, sizeUsed: 15 }] });
  expect(groups[1].serviceName).toBe(null);
  expect(groups[1].rows[0].sizeUsed).toBe(30);
});
