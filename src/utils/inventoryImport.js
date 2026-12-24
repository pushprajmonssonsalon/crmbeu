// Kept identical to the backend validator: never trust spreadsheet values.
const MAX_IMPORT_ROWS = 500;
const clean = value => typeof value === "string" ? value.trim().replace(/\s+/g, " ") : "";
const identity = row => [row.name, row.brand, row.type].map(value => clean(value).toLowerCase()).join("\u0000");
const numeric = value => (typeof value === "number" || typeof value === "string") && String(value).trim() !== "" && /^\d+(\.\d+)?$/.test(String(value).trim()) && Number.isFinite(Number(value));

function validateImportRows(input) {
  const errors = [], rows = [];
  if (!Array.isArray(input) || input.length === 0) return { rows, errors: ["The spreadsheet has no product rows."] };
  if (input.length > MAX_IMPORT_ROWS) return { rows, errors: [`Upload at most ${MAX_IMPORT_ROWS} rows at a time.`] };
  input.forEach((source, index) => {
    const rowNumber = Number.isSafeInteger(source?.rowNumber) ? source.rowNumber : index + 2;
    const row = { name: clean(source?.name), brand: clean(source?.brand), type: clean(source?.type), qty: Number(source?.qty), rowNumber };
    row.type = { retail: "Retail", professional: "Professional" }[row.type.toLowerCase()] || row.type;
    const issues = [];
    for (const field of ["name", "brand"]) {
      if (!row[field]) issues.push(`${field} is required`);
      else if (row[field].length > 200) issues.push(`${field} must be at most 200 characters`);
    }
    if (!["Retail", "Professional"].includes(row.type)) issues.push("type must be Retail or Professional");
    if (!numeric(source?.qty) || row.qty <= 0 || row.qty > 1000000000 || !Number.isSafeInteger(row.qty)) issues.push("qty must be a positive whole number up to 1,000,000,000");
    const size = source?.size;
    const hasSize = size !== undefined && size !== null && !(typeof size === "string" && size.trim() === "");
    if (hasSize) {
      if (!numeric(size) || Number(size) < 0.000001 || Number(size) > 1000000000) issues.push("size must be a positive number between 0.000001 and 1,000,000,000");
      else row.size = Number(size);
    } else if (row.type === "Professional") issues.push("size is required for Professional products (amount in one pack/bottle)");
    const mrp = source?.mrp;
    if (mrp !== undefined && mrp !== null && !(typeof mrp === "string" && mrp.trim() === "")) {
      if (!numeric(mrp) || Number(mrp) > 1000000000) issues.push("MRP must be a non-negative number up to 1,000,000,000 or blank");
      else row.mrp = Number(mrp);
    }
    if (issues.length) errors.push(`Row ${rowNumber}: ${issues.join("; ")}.`);
    else rows.push(row);
  });
  const mrps = new Map(), sizes = new Map();
  rows.forEach(row => {
    const key = identity(row);
    if (row.size !== undefined) {
      if (sizes.has(key) && sizes.get(key) !== row.size) errors.push(`Row ${row.rowNumber}: duplicate product has conflicting sizes.`);
      sizes.set(key, row.size);
    }
    if (row.mrp !== undefined) {
      if (mrps.has(key) && mrps.get(key) !== row.mrp) errors.push(`Row ${row.rowNumber}: duplicate product has conflicting MRPs.`);
      mrps.set(key, row.mrp);
    }
  });
  return { rows, errors };
}

module.exports = { MAX_IMPORT_ROWS, identity, validateImportRows, normalizeName: value => clean(value).toLowerCase() };
