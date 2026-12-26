import * as XLSX from "xlsx";
import { validateImportRows, MAX_IMPORT_ROWS } from "./inventoryImport";

export const INVENTORY_HEADERS = ["Name", "Qty", "MRP", "Brand", "Type", "Size"];
export const PRODUCTS_SHEET = "My Products";
// Other titles salons give the same columns.
const HEADER_ALIASES = { quantity: "qty", "pack size": "size", "bottle size": "size", "product name": "name" };
const HOW_TO_FILL = [
  ["How to fill the My Products sheet"],
  [],
  ["Column", "What to write", "Examples"],
  ["Name", "Product name, written like in All Products where possible", "INOA 6.34"],
  ["Qty", "How much you have now. Professional: part of a bottle is fine (0.5 = half a bottle). Retail: whole numbers. Blank or 0 adds the product without stock.", "2 / 0.5 / 2.3"],
  ["MRP", "Optional", "850"],
  ["Brand", "Brand name", "Loreal"],
  ["Type", "Retail (sold to clients) or Professional (used in services)", "Professional"],
  ["Size", "Amount in ONE bottle or pack. Can be blank for products already in All Products. Kits used one at a time: Pack", "500 ml / 1 L / 250 gm / 1 kg / Pack"],
];

export function downloadInventoryTemplate() {
  const workbook = XLSX.utils.book_new();
  const sheet = XLSX.utils.aoa_to_sheet([INVENTORY_HEADERS]);
  sheet["!cols"] = [40, 14, 16, 25, 20, 18].map(wch => ({ wch }));
  XLSX.utils.book_append_sheet(workbook, sheet, PRODUCTS_SHEET);
  const help = XLSX.utils.aoa_to_sheet(HOW_TO_FILL);
  help["!cols"] = [12, 100, 36].map(wch => ({ wch }));
  XLSX.utils.book_append_sheet(workbook, help, "How to fill");
  XLSX.writeFile(workbook, "my_products_template.xlsx");
}

export function parseInventoryWorkbook(buffer) {
  const workbook = XLSX.read(buffer, { type: "array", sheetRows: MAX_IMPORT_ROWS + 3 });
  // Read the "My Products" sheet (the template also has a "How to fill" sheet); otherwise exactly one sheet.
  const named = workbook.SheetNames.find(name => name.trim().toLowerCase() === PRODUCTS_SHEET.toLowerCase());
  if (!named && workbook.SheetNames.length !== 1) throw new Error(`Use one worksheet containing your products, or name it "${PRODUCTS_SHEET}".`);
  const sheet = workbook.Sheets[named || workbook.SheetNames[0]];
  const range = XLSX.utils.decode_range(sheet["!fullref"] || sheet["!ref"] || "A1");
  if (range.e.r > MAX_IMPORT_ROWS || range.e.c > 20) throw new Error(`Use the template with at most ${MAX_IMPORT_ROWS} product rows.`);
  const matrix = XLSX.utils.sheet_to_json(sheet, { header: 1, defval: "", blankrows: true, raw: true });
  const headers = (matrix[0] || []).map(value => {
    const text = String(value).trim().toLowerCase().replace(/\s+/g, " ");
    return HEADER_ALIASES[text] || text;
  });
  if (headers.includes("price")) throw new Error("The template now uses optional MRP instead of Price. Download the updated template.");
  for (const header of INVENTORY_HEADERS.map(value => value.toLowerCase())) {
    const count = headers.filter(value => value === header).length;
    if (count > 1 || (!["mrp", "size"].includes(header) && count !== 1)) throw new Error(`The template must contain one ${header} column.`);
  }
  const rows = [];
  matrix.slice(1).forEach((values, index) => {
    if (values.every(value => value === "" || value == null || (typeof value === "string" && !value.trim()))) return;
    const rowNumber = index + 2;
    const row = { rowNumber };
    headers.forEach((header, column) => {
      if (!INVENTORY_HEADERS.some(value => value.toLowerCase() === header)) return;
      const cell = sheet[XLSX.utils.encode_cell({ r: index + 1, c: column })];
      if (cell?.f || cell?.t === "e") throw new Error(`Row ${rowNumber}: replace formulas and spreadsheet errors with plain values.`);
      row[header] = values[column];
    });
    rows.push(row);
  });
  return validateImportRows(rows);
}
