const XLSX = require("xlsx");
const path = require("node:path");
const workbook = XLSX.utils.book_new();
const worksheet = XLSX.utils.aoa_to_sheet([
  ["Name", "Qty", "MRP", "Brand", "Type", "Size"],
  ["Test Retail Shampoo", 3, 450, "Test Brand", "Retail", ""],
  ["Test Professional Conditioner", 2, "", "Test Brand", "Professional", 500],
  ["Test Professional Hair Mask", 1, 650, "Test Brand", "Professional", 250],
]);
worksheet["!cols"] = [38, 12, 14, 24, 20, 16].map(wch => ({ wch }));
XLSX.utils.book_append_sheet(workbook, worksheet, "My Products");
const output = path.join(__dirname, "inventory_test_sample_mrp.xlsx");
XLSX.writeFile(workbook, output);
const check = XLSX.utils.sheet_to_json(XLSX.readFile(output).Sheets["My Products"], { defval: "" });
if (check.length !== 3 || check[1].MRP !== "" || check[1].Size !== 500) throw new Error("Sample validation failed");
console.log("Created and verified 3 mixed sample rows; Professional Conditioner has Size 500 and a blank MRP.");
