import * as XLSX from "xlsx";
import { parseInventoryWorkbook, INVENTORY_HEADERS } from "./inventorySpreadsheet";
import { validateImportRows, identity } from "./inventoryImport";

const row = changes => ({ name: "Shampoo", qty: 2, mrp: "", brand: "Brand", type: "Retail", ...changes });
const workbook = (matrix, change, sheetName = "My Products") => {
  const book = XLSX.utils.book_new(), sheet = XLSX.utils.aoa_to_sheet(matrix);
  XLSX.utils.book_append_sheet(book, sheet, sheetName);
  if (change) change(book, sheet);
  return XLSX.write(book, { type: "array", bookType: "xlsx" });
};
test.each([undefined, null, "", "  ", 0, "0", 12.50])("optional mrp accepts %p", mrp => {
  const result = validateImportRows([row({ mrp })]);
  expect(result.errors).toEqual([]);
  expect(result.rows[0].mrp).toBe(mrp == null || String(mrp).trim() === "" ? undefined : Number(mrp));
});
test.each(["name", "brand", "type"])("requires %s", field => {
  expect(validateImportRows([row({ [field]: " " })]).errors).toHaveLength(1);
});
test.each([undefined, "", " ", 0, "0"])("blank or zero qty %p adds the product without stock", qty => {
  const result = validateImportRows([row({ qty })]);
  expect(result.errors).toEqual([]); expect(result.rows[0].qty).toBe(0);
});
test.each([-1, 1.5, "NaN", Infinity, true, {}, [], "1e3", "0x10", "1,000", 1000000001])("rejects invalid Retail qty %p", qty => {
  expect(validateImportRows([row({ qty })]).errors.length).toBeGreaterThan(0);
});
test.each([0.5, 0.4, "0.3", 2.3, "2.5"])("Professional qty may be part of a bottle: %p", qty => {
  const result = validateImportRows([row({ type: "Professional", size: "1 L", qty })]);
  expect(result.errors).toEqual([]); expect(result.rows[0].qty).toBe(Number(qty));
});
test.each([-1, true, [], {}, Infinity, "abc"])("rejects invalid mrp %p", mrp => {
  expect(validateImportRows([row({ mrp })]).errors.length).toBeGreaterThan(0);
});
test("normalizes text and type without merging Retail and Professional", () => {
  const result = validateImportRows([row({ name: "  Hair   Mask  ", brand: " A  Brand ", type: " professional ", size: 100 })]);
  expect(result.rows[0]).toMatchObject({ name: "Hair Mask", brand: "A Brand", type: "Professional" });
  expect(identity(row())).not.toBe(identity(row({ type: "Professional" })));
});
test("rejects duplicate product rows with conflicting mrps", () => {
  expect(validateImportRows([row({ mrp: 1 }), row({ name: "shampoo", mrp: 2 })]).errors).toHaveLength(1);
  expect(validateImportRows([row({ mrp: 1 }), row({ mrp: "" })]).errors).toEqual([]);
});
test("rejects invalid type, empty input, excessive rows and overlong names", () => {
  for (const input of [[], null, [null], [row({ type: "Both" })], [row({ name: "x".repeat(201) })], Array.from({ length: 501 }, () => row())]) expect(validateImportRows(input).errors.length).toBeGreaterThan(0);
});
test("reads template with blank mrps, reordered/case-insensitive headers and skips blank rows", () => {
  const result = parseInventoryWorkbook(workbook([[" type ", "BRAND", "Name", "MRP", "Qty", "Size"], ["retail", "Brand", "Shampoo", "", 3, ""], [], ["Professional", "Brand", "Mask", 0, 2, 100]]));
  expect(result.errors).toEqual([]);
  expect(result.rows).toHaveLength(2);
  expect(result.rows[0]).toMatchObject({ type: "Retail", qty: 3, rowNumber: 2 });
  expect(result.rows[1]).toMatchObject({ mrp: 0, rowNumber: 4 });
});
test("Size is optional in the sheet (the server uses the All Products pack size); written sizes keep their unit", () => {
  expect(validateImportRows([row({ type: "Professional" })]).errors).toEqual([]);
  expect(validateImportRows([row({ type: "Professional", size: "500" })]).rows[0].size).toBe("500");
  expect(validateImportRows([row({ size: "" })]).errors).toEqual([]);
  expect(validateImportRows([row({ size: 250 })]).rows[0].size).toBe("250");
});
test.each([["500 ml", "500 ml"], ["500ML", "500 ml"], ["1 L", "1000 ml"], ["1.5 ltr", "1500 ml"], ["490 gm", "490 gm"], ["250 grams", "250 gm"], ["1 kg", "1000 gm"], ["Pack", "pack"], ["Kit", "pack"], ["pcs", "pcs"], ["Pack of 10", "10 pcs"]])("Size %p is read as %p", (size, expected) => {
  expect(validateImportRows([row({ type: "Professional", size })]).rows[0].size).toBe(expected);
});
test.each([0, -1, "abc", "ml", "bottle", true, [], {}, Infinity, 0.0000001, 1000000001])("rejects invalid Professional Size %p", size => {
  expect(validateImportRows([row({ type: "Professional", size })]).errors.length).toBeGreaterThan(0);
});
test("a Retail Size never blocks the upload", () => {
  expect(validateImportRows([row({ size: "abc" }), row({ name: "Oil", size: "Pack" })]).errors).toEqual([]);
});
test("a size in the name must agree with the Size column", () => {
  expect(validateImportRows([row({ type: "Professional", name: "Hair Spa Cream 490G", size: "1500 ml" })]).errors[0]).toMatch(/name says 490 gm but size says 1500 ml/);
});
test("normalized rows validate to the same rows again (they are what the CRM sends)", () => {
  const first = validateImportRows([row({ type: "Professional", size: "1 L", qty: "0.5" }), row({ type: "Professional", name: "Kit", size: "Kit", qty: "" }), row({ mrp: "12.5" })]);
  expect(validateImportRows(first.rows)).toEqual(first);
});
test("reads Size from Excel and rejects conflicting duplicate sizes", () => {
  const parsed = parseInventoryWorkbook(workbook([INVENTORY_HEADERS, ["Mask", 3, "", "Brand", "Professional", 500], ["Oil", 0.5, "", "Brand", "Professional", "1 L"]]));
  expect(parsed.errors).toEqual([]); expect(parsed.rows[0]).toMatchObject({ qty: 3, size: "500", type: "Professional" });
  expect(parsed.rows[1]).toMatchObject({ qty: 0.5, size: "1000 ml" });
  expect(validateImportRows([row({ type: "Professional", size: 100 }), row({ type: "Professional", size: 200 })]).errors[0]).toMatch(/conflicting sizes/);
});
test("accepts Quantity and Pack Size as column titles", () => {
  const result = parseInventoryWorkbook(workbook([["Name", "Quantity", "Brand", "Type", "Pack Size"], ["Mask", "2.5", "Brand", "Professional", "500 ml"]]));
  expect(result.errors).toEqual([]); expect(result.rows[0]).toMatchObject({ qty: 2.5, size: "500 ml" });
});
test("reports actual Excel row numbers", () => {
  const result = parseInventoryWorkbook(workbook([INVENTORY_HEADERS, [], ["", 2, "", "Brand", "Retail"]]));
  expect(result.errors[0]).toMatch(/^Row 3:/);
});
test("accepts a spreadsheet without the optional MRP column", () => {
  const result = parseInventoryWorkbook(workbook([["Name", "Qty", "Brand", "Type"], ["Shampoo", 2, "Brand", "Retail"]]));
  expect(result.errors).toEqual([]);
  expect(result.rows[0].mrp).toBeUndefined();
});
test("the template uses MRP, rejects old Price files, and never imports a selling price", () => {
  expect(INVENTORY_HEADERS).toContain("MRP"); expect(INVENTORY_HEADERS).not.toContain("Price");
  expect(() => parseInventoryWorkbook(workbook([["Name", "Qty", "Price", "Brand", "Type"], ["Shampoo", 2, 50, "Brand", "Retail"]]))).toThrow(/MRP instead of Price/);
  const result = validateImportRows([row({ mrp: "100", price: 999 })]);
  expect(result.rows[0].mrp).toBe(100); expect(result.rows[0].price).toBeUndefined();
});
test("rejects missing/duplicate headers and a header-only template", () => {
  expect(() => parseInventoryWorkbook(workbook([["Name", "Qty"]]))).toThrow(/column/);
  expect(() => parseInventoryWorkbook(workbook([[...INVENTORY_HEADERS, "NAME"]]))).toThrow(/column/);
  expect(parseInventoryWorkbook(workbook([INVENTORY_HEADERS])).errors).toHaveLength(1);
});
test("reads the My Products sheet next to the template's How to fill sheet; other workbooks need one sheet", () => {
  const matrix = [INVENTORY_HEADERS, ["Shampoo", 2, 0, "Brand", "Retail"]];
  const withHelp = parseInventoryWorkbook(workbook(matrix, book => XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet([["How to fill"], ["Name", "x"]]), "How to fill")));
  expect(withHelp.errors).toEqual([]); expect(withHelp.rows[0].name).toBe("Shampoo");
  expect(() => parseInventoryWorkbook(workbook(matrix, book => XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet([["extra"]]), "Other"), "Stock"))).toThrow(/one worksheet/);
  expect(parseInventoryWorkbook(workbook(matrix, null, "Stock")).errors).toEqual([]);
});
test("rejects formulas, spreadsheet errors, oversized sheets and corrupt data", () => {
  const matrix = [INVENTORY_HEADERS, ["Shampoo", 2, 0, "Brand", "Retail"]];
  expect(() => parseInventoryWorkbook(workbook(matrix, (_, sheet) => { sheet.B2 = { t: "n", v: 2, f: "1+1" }; }))).toThrow(/formulas/);
  expect(() => parseInventoryWorkbook(workbook(matrix, (_, sheet) => { sheet.B2 = { t: "e", v: 7 }; }))).toThrow(/errors/);
  expect(() => parseInventoryWorkbook(workbook([INVENTORY_HEADERS, ...Array.from({ length: 501 }, () => matrix[1])]))).toThrow(/500/);
  expect(() => parseInventoryWorkbook(new Uint8Array([0, 1, 2, 3]))).toThrow();
});
