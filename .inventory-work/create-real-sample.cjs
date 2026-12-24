const XLSX = require("xlsx");
const fs = require("node:fs");
const path = require("node:path");
const { validateImportRows, normalizeName } = require("../src/utils/inventoryImport");
const base = process.argv[2] || "http://localhost:4004";
if (!["http://localhost:4004", "https://crm.smartsalon.in"].includes(base)) throw new Error("Unexpected catalogue server");
async function catalogue(type) {
  const response = await fetch(`${base}/inventory/getAllProducts?page=1&limit=100`, {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ type }), signal: AbortSignal.timeout(35000),
  });
  const result = await response.json();
  if (!response.ok || !Array.isArray(result.data?.products)) throw new Error(`Catalogue request failed (${response.status}): ${result.message || "no products"}`);
  return result.data.products.filter(product => product.name && product.brand && product.type === type);
}
async function main() {
  const [retail, professional] = await Promise.all([catalogue("Retail"), catalogue("Professional")]);
  const chosen = [...retail.slice(0, 2), ...professional.filter(product => Number(product.size) > 0 && Number(product.size) <= 1e9).slice(0, 1)];
  if (chosen.length < 2) throw new Error("Not enough catalogue products are available for a matching sample.");
  const rows = chosen.map((product, index) => ({ name: product.name, qty: index === 0 ? 2 : 1, mrp: index === 1 || product.mrp == null ? "" : product.mrp, brand: product.brand, type: product.type, size: product.type === "Professional" ? product.size : "" }));
  const checked = validateImportRows(rows);
  if (checked.errors.length) throw new Error(checked.errors.join("; "));
  const all = [...retail, ...professional];
  for (let index = 0; index < rows.length; index++) {
    const row = rows[index], expected = chosen[index];
    const matches = all.filter(product => normalizeName(product.name) === normalizeName(row.name) && product.type === row.type && normalizeName(product.brand) === normalizeName(row.brand) && (row.size === "" || Number(product.size) === Number(row.size)));
    if (matches.length !== 1 || Number(matches[0].itemId) !== Number(expected.itemId)) throw new Error(`The sample product ${row.name} has ambiguous catalogue matches.`);
  }
  const workbook = XLSX.utils.book_new();
  const sheet = XLSX.utils.aoa_to_sheet([["Name", "Qty", "MRP", "Brand", "Type", "Size"], ...rows.map(row => [row.name, row.qty, row.mrp, row.brand, row.type, row.size])]);
  sheet["!cols"] = [55, 12, 15, 25, 20, 15].map(wch => ({ wch }));
  XLSX.utils.book_append_sheet(workbook, sheet, "My Products");
  XLSX.writeFile(workbook, path.join(__dirname, "inventory_real_catalogue_sample.xlsx"));
  fs.writeFileSync(path.join(__dirname, "real-catalogue-sample.json"), JSON.stringify(chosen.map((product, index) => ({ name: product.name, brand: product.brand, type: product.type, itemId: product.itemId, catalogueId: String(product._id), size: rows[index].size, mrp: rows[index].mrp })), null, 2));
  console.log(JSON.stringify(chosen.map((product, index) => ({ name: product.name, type: product.type, mappedItemId: product.itemId, blankMRP: rows[index].mrp === "" })), null, 2));
}
main().catch(error => { console.error(error.message); process.exitCode = 1; });
