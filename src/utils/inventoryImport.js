// Kept identical in the backend (utils/inventoryImport.js) and the CRM
// (src/utils/inventoryImport.js): never trust spreadsheet values.
const MAX_IMPORT_ROWS = 500;
const MAX_AMOUNT = 1000000000;
const clean = value => typeof value === "string" ? value.trim().replace(/\s+/g, " ") : "";
const identity = row => [row.name, row.brand, row.type].map(value => clean(value).toLowerCase()).join("\u0000");
const blank = value => value === undefined || value === null || (typeof value === "string" && value.trim() === "");
const numeric = value => (typeof value === "number" || typeof value === "string") && /^\d+(\.\d+)?$/.test(String(value).trim()) && Number.isFinite(Number(value));
const round = value => Math.round(value * 1e6) / 1e6;
const TYPES = { retail: "Retail", professional: "Professional", pro: "Professional", prof: "Professional" };

// Words salons write for a pack size, mapped to the unit the stock is kept in.
const UNIT_WORDS = {};
const addWords = (unit, factor, words) => words.forEach(word => { UNIT_WORDS[word] = { unit, factor }; });
addWords("ml", 1, ["ml", "mls", "millilitre", "millilitres", "milliliter", "milliliters"]);
addWords("ml", 1000, ["l", "ltr", "ltrs", "litre", "litres", "liter", "liters"]);
addWords("gm", 1, ["g", "gm", "gms", "gram", "grams", "grm"]);
addWords("gm", 1000, ["kg", "kgs"]);
addWords("pcs", 1, ["pc", "pcs", "piece", "pieces", "nos"]);
addWords("pack", 1, ["pack", "packs", "kit", "kits"]);
const COUNT_UNITS = new Set(["pcs", "pack", "unit", "units", "treatment", "treatments", "box", "boxes", "set", "sets", "sachet", "sachets"]);

// Stored units are free text ("ML", "gm", "GMS", "pc"): compare their meaning, not their spelling.
const unitKey = unit => {
  const word = clean(String(unit ?? "")).toLowerCase();
  return UNIT_WORDS[word] && UNIT_WORDS[word].factor === 1 ? UNIT_WORDS[word].unit : word;
};
const sameUnit = (a, b) => unitKey(a) === unitKey(b);
const countUnit = unit => COUNT_UNITS.has(unitKey(unit));
const compatibleUnits = (a, b) => !a || !b || sameUnit(a, b) || (countUnit(a) && countUnit(b));
const sameSize = (a, b) => Math.abs(a.amount - b.amount) < 0.000001 && compatibleUnits(a.unit, b.unit);
const sizeLabel = size => `${size.amount}${size.unit ? ` ${size.unit}` : ""}`;

const NAME_SIZE = /(\d+(?:\.\d+)?)\s*(millilitres?|milliliters?|mls?|ltrs?|litres?|liters?|l|grams?|grm|gms?|g|kgs?)(?![a-z])/gi;

// The last "500 ml" / "1L" / "490G" written in a product name, if any.
function sizeFromName(name) {
  let last = null;
  for (const match of String(name ?? "").matchAll(NAME_SIZE)) last = match;
  if (!last) return null;
  const word = UNIT_WORDS[last[2].toLowerCase()];
  const amount = round(Number(last[1]) * word.factor);
  return amount >= 0.000001 && amount <= MAX_AMOUNT ? { amount, unit: word.unit } : null;
}

// Size cell: "500 ml", "1 L", "490 gm", "1 kg", "500" (unit decided later), or
// "Pack"/"Kit"/"pcs" meaning one countable piece, written without an amount.
function parseSize(value) {
  if (blank(value)) return null;
  const inRange = amount => amount >= 0.000001 && amount <= MAX_AMOUNT;
  if (typeof value === "number") return Number.isFinite(value) && inRange(value) ? { amount: value, unit: null } : { invalid: true };
  if (typeof value !== "string") return { invalid: true };
  const text = clean(value).toLowerCase().replace(/\.$/, "");
  let match = text.match(/^(\d+(?:\.\d+)?)\s*([a-z]+)?(?:\s+(?:bottle|jar|tube|can|pouch|packet))?$/);
  if (match) {
    const word = match[2] ? UNIT_WORDS[match[2]] : { unit: null, factor: 1 };
    const amount = word ? round(Number(match[1]) * word.factor) : NaN;
    return word && inRange(amount) ? { amount, unit: word.unit } : { invalid: true };
  }
  match = text.match(/^(?:pack|box) of (\d+)(?: ?(?:pcs?|pieces?))?$/);
  if (match && inRange(Number(match[1]))) return { amount: Number(match[1]), unit: "pcs" };
  const word = UNIT_WORDS[text];
  if (word && (word.unit === "pack" || word.unit === "pcs")) return { amount: 1, unit: word.unit, word: true };
  return { invalid: true };
}
// parseSize(sizeText(size)) gives the same size back, so normalized rows re-validate unchanged.
const sizeText = size => size.word ? size.unit : sizeLabel(size);

function validateImportRows(input) {
  const errors = [], rows = [];
  if (!Array.isArray(input) || input.length === 0) return { rows, errors: ["The spreadsheet has no product rows."] };
  if (input.length > MAX_IMPORT_ROWS) return { rows, errors: [`Upload at most ${MAX_IMPORT_ROWS} rows at a time.`] };
  input.forEach((source, index) => {
    const rowNumber = Number.isSafeInteger(source?.rowNumber) ? source.rowNumber : index + 2;
    const row = { name: clean(source?.name), brand: clean(source?.brand), type: clean(source?.type), rowNumber };
    row.type = TYPES[row.type.toLowerCase()] || row.type;
    const issues = [];
    for (const field of ["name", "brand"]) {
      if (!row[field]) issues.push(`${field} is required`);
      else if (row[field].length > 200) issues.push(`${field} must be at most 200 characters`);
    }
    if (!["Retail", "Professional"].includes(row.type)) issues.push("type must be Retail or Professional");
    // Blank Qty adds the product without stock. Professional stock may be part of a pack (0.5 = half a bottle).
    const qty = source?.qty;
    if (blank(qty)) row.qty = 0;
    else if (!numeric(qty) || Number(qty) > MAX_AMOUNT) issues.push("qty must be a number from 0 to 1,000,000,000, for example 2 or 0.5");
    else row.qty = Number(qty);
    if (row.type === "Retail" && row.qty !== undefined && !Number.isSafeInteger(row.qty)) issues.push("Retail qty must be a whole number (use type Professional for part-used bottles)");
    // Retail stock is counted in units, so a Retail Size is only a hint and never blocks the upload.
    const size = parseSize(source?.size);
    if (size?.invalid) {
      if (row.type === "Professional") issues.push("size must look like 500 ml, 1 L, 250 gm, 1 kg or Pack");
    } else if (size) {
      row.size = sizeText(size);
      const named = row.type === "Professional" && !size.word ? sizeFromName(row.name) : null;
      if (named && Math.abs(named.amount - size.amount) > 0.000001) issues.push(`the name says ${sizeLabel(named)} but size says ${sizeLabel(size)}; correct one of them`);
    }
    const mrp = source?.mrp;
    if (!blank(mrp)) {
      if (!numeric(mrp) || Number(mrp) > MAX_AMOUNT) issues.push("MRP must be a non-negative number up to 1,000,000,000 or blank");
      else row.mrp = Number(mrp);
    }
    // Set by the CRM preview when the salon picks an All Products item or "new product".
    const picked = source?.catalogueItemId;
    if (!blank(picked)) {
      if (typeof picked === "boolean" || !numeric(picked) || !Number.isSafeInteger(Number(picked))) issues.push("the chosen All Products item is invalid");
      else row.catalogueItemId = Number(picked);
    }
    if (source?.newProduct === true) {
      if (row.catalogueItemId !== undefined) issues.push("choose either an All Products item or a new product");
      else row.newProduct = true;
    }
    if (issues.length) errors.push(`Row ${rowNumber}: ${issues.join("; ")}.`);
    else rows.push(row);
  });
  const mrps = new Map(), sizes = new Map();
  rows.forEach(row => {
    const key = identity(row);
    const size = row.type === "Professional" && row.size !== undefined ? parseSize(row.size) : null;
    if (size && !size.word) {
      if (sizes.has(key) && !sameSize(sizes.get(key), size)) errors.push(`Row ${row.rowNumber}: duplicate product has conflicting sizes.`);
      sizes.set(key, size);
    }
    if (row.mrp !== undefined) {
      if (mrps.has(key) && mrps.get(key) !== row.mrp) errors.push(`Row ${row.rowNumber}: duplicate product has conflicting MRPs.`);
      mrps.set(key, row.mrp);
    }
  });
  return { rows, errors };
}

module.exports = {
  MAX_IMPORT_ROWS, identity, validateImportRows, normalizeName: value => clean(value).toLowerCase(),
  parseSize, sizeFromName, sizeLabel, sameSize, sameUnit, compatibleUnits, countUnit, unitKey, round, NAME_SIZE,
};
