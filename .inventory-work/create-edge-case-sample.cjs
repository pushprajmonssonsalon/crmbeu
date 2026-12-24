const fs = require("node:fs");
const path = require("node:path");
const assert = require("node:assert/strict");
const XLSX = require("xlsx");
const { validateImportRows } = require("../src/utils/inventoryImport");
const { buildImport } = require("./backend/controllers/salonInventoryBulk");
const base = "http://localhost:4004";
const seed = JSON.parse(fs.readFileSync(path.join(__dirname, "real-catalogue-sample.json"), "utf8"));
const customName = "QA Edge Case Product 20261224";
const maskName = "QA Edge Case Mask 20261224";
const rows = [
  { name: seed[0].name, qty: 2, mrp: 650, brand: seed[0].brand, type: "Retail", size: "" },
  { name: seed[1].name, qty: 1, mrp: "", brand: seed[1].brand, type: "Retail", size: "" },
  { name: seed[2].name, qty: 2, mrp: "", brand: seed[2].brand, type: "Professional", size: 50 },
  { name: `  ${seed[0].name.toUpperCase().replaceAll(" ", "  ")}  `, qty: 1, mrp: 650, brand: ` ${seed[0].brand.toUpperCase()} `, type: "retail", size: "" },
  { name: customName, qty: 3, mrp: 0, brand: "Inventory QA", type: "Retail", size: 100 },
  { name: maskName, qty: 2, mrp: "", brand: "Inventory QA", type: "Professional", size: 250 },
  { name: customName, qty: 1, mrp: 400, brand: "Inventory QA", type: "Professional", size: 100 },
];
async function readCatalogue(name) {
  const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const response = await fetch(`${base}/inventory/getAllProducts?page=1&limit=1000`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name: `^${escaped}$` }), signal: AbortSignal.timeout(20000) });
  const body = await response.json();
  if (!response.ok || !Array.isArray(body.data?.products)) throw Error(`Catalogue lookup failed (${response.status}): ${body.message || "no products"}`);
  if (body.data.total > body.data.products.length) throw Error("Catalogue results were incomplete");
  return body.data.products;
}
async function main() {
  const sets = await Promise.all([seed[0].name, seed[1].name, seed[2].name, customName, maskName].map(readCatalogue));
  assert.equal(sets[3].length, 0, "The proposed Others product already exists in All Products");
  assert.equal(sets[4].length, 0, "The proposed Others mask already exists in All Products");
  const catalogue = sets.flat().sort((a, b) => String(a._id).localeCompare(String(b._id)));
  const checked = validateImportRows(rows);
  assert.deepEqual(checked.errors, []);
  const result = buildImport(checked.rows, [], catalogue);
  assert.equal(result.products.length, 6); assert.equal(result.matched, 3); assert.equal(result.others, 3);
  assert.equal(result.products.find(product => product.itemId === 6).stockQuantity, 3);
  assert.equal(result.products.find(product => product.itemId === 7).stockQuantity, 1);
  assert.equal(result.products.find(product => product.itemId === 145).totalSize, 100);
  assert.equal(result.products.find(product => product.name === maskName).totalSize, 500);
  assert.equal(result.products.filter(product => product.name === customName).length, 2);
  assert.equal(result.products.find(product => product.name === customName && product.type === "Retail").mrp, 0);
  const book = XLSX.utils.book_new();
  const sheet = XLSX.utils.aoa_to_sheet([["Name", "Qty", "MRP", "Brand", "Type", "Size"], ...rows.map(row => [row.name, row.qty, row.mrp, row.brand, row.type, row.size])]);
  sheet["!cols"] = [65, 12, 15, 25, 20, 15].map(wch => ({ wch }));
  XLSX.utils.book_append_sheet(book, sheet, "My Products");
  const output = path.join(__dirname, "inventory_edge_cases_7_rows.xlsx");
  XLSX.writeFile(book, output);
  const reread = XLSX.utils.sheet_to_json(XLSX.readFile(output).Sheets["My Products"], { defval: "" }).map(row => Object.fromEntries(Object.entries(row).map(([key, value]) => [key.toLowerCase(), value])));
  assert.deepEqual(validateImportRows(reread).errors, []); assert.equal(reread.length, 7);
  console.log("Verified against local All Products: 7 valid rows -> 3 catalogue products + 3 Others products. Repeated catalogue rows merge; blank MRP, zero MRP, optional Retail size, Professional size and type separation all pass. No inventory data was written.");
}
main().catch(error => { console.error(error.message); process.exitCode = 1; });
