import { useRef, useState } from "react";
import toast from "react-hot-toast";
import { isSalonOwner } from "../../utils/auth";
import { postApiData } from "../../utils/services";
import { downloadInventoryTemplate, parseInventoryWorkbook } from "../../utils/inventorySpreadsheet";

const NEW_PRODUCT = "new";
const number = value => Number(value).toLocaleString("en-IN", { maximumFractionDigits: 6 });
const errorsFrom = (error, fallback) => {
  const body = error?.response?.data;
  return body?.errors?.length ? body.errors : [body?.message || fallback];
};
// All Products items a row can still be linked to: the current match first, then suggestions.
function matchOptions(line) {
  const options = [];
  if (line.product?.itemId !== undefined) options.push({ value: String(line.product.itemId), label: line.product.name });
  for (const suggestion of line.suggestions || []) {
    if (!options.some(option => option.value === String(suggestion.itemId))) options.push({ value: String(suggestion.itemId), label: `${suggestion.name}${suggestion.size ? ` (${suggestion.size})` : ""}` });
  }
  return options;
}
function stockText(line) {
  if (!line.qty) return "No stock (product only)";
  if (line.type !== "Professional") return `${number(line.qty)} units`;
  return `${number(line.qty)} × ${number(line.size)} ${line.unit} = ${number(line.stockAdded)} ${line.unit}`;
}

export default function BulkInventory({ onChanged }) {
  const [preview, setPreview] = useState(null);
  const [errors, setErrors] = useState([]);
  const [busy, setBusy] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [confirmation, setConfirmation] = useState("");
  const inputRef = useRef(null), locked = useRef(false);
  const owner = isSalonOwner();
  const button = "rounded-2xl border border-ternary px-4 py-2 text-sm text-ternary disabled:opacity-50";
  // Server check without saving: matches to All Products, pack sizes, suggestions and row errors.
  const check = (name, rows) => {
    locked.current = true; setBusy(true); setErrors([]);
    postApiData("inventory/bulkImportSalonProducts", { products: rows, dryRun: true }, response => {
      locked.current = false; setBusy(false);
      const rowErrors = response?.errors || [];
      setPreview({ name, rows, plan: response?.rows || [], blocked: rowErrors.length > 0 });
      setErrors(rowErrors);
    }, error => {
      locked.current = false; setBusy(false); setPreview(null);
      setErrors(errorsFrom(error, "The upload could not be checked. Please try again."));
    });
  };
  const readFile = async event => {
    const file = event.target.files?.[0];
    event.target.value = "";
    setErrors([]); setPreview(null);
    if (!file || locked.current) return;
    if (!/\.xlsx?$/i.test(file.name)) return setErrors(["Choose an Excel .xlsx or .xls file."]);
    if (file.size > 5 * 1024 * 1024) return setErrors(["Choose a spreadsheet smaller than 5 MB."]);
    locked.current = true; setBusy(true);
    let result;
    try {
      result = parseInventoryWorkbook(await file.arrayBuffer());
    } catch (error) {
      result = { errors: [error.message || "This Excel file could not be read."] };
    }
    locked.current = false; setBusy(false);
    if (result.errors.length) return setErrors(result.errors);
    check(file.name, result.rows);
  };
  const choose = (rowNumber, value) => {
    if (!preview || locked.current) return;
    const rows = preview.rows.map(row => {
      if (row.rowNumber !== rowNumber) return row;
      const { catalogueItemId, newProduct, ...rest } = row;
      return value === NEW_PRODUCT ? { ...rest, newProduct: true } : { ...rest, catalogueItemId: Number(value) };
    });
    check(preview.name, rows);
  };
  const importRows = () => {
    if (!preview || preview.blocked || locked.current) return;
    locked.current = true; setBusy(true); setErrors([]);
    postApiData("inventory/bulkImportSalonProducts", { products: preview.rows }, response => {
      locked.current = false; setBusy(false); setPreview(null);
      toast.success(`Imported ${response.rows} rows: ${response.added} added, ${response.updated} updated.${Number.isInteger(response.others) ? ` ${response.others} in Others.` : ""}`);
      onChanged();
    }, error => {
      locked.current = false; setBusy(false);
      setErrors(errorsFrom(error, "Upload could not be confirmed. Refresh inventory before trying again."));
    });
  };
  const clearInventory = () => {
    if (!owner || confirmation !== "DELETE" || locked.current) return;
    locked.current = true; setBusy(true); setErrors([]);
    postApiData("inventory/deleteAllSalonProducts", { confirmation }, () => {
      locked.current = false; setBusy(false); setConfirmDelete(false); setConfirmation(""); setPreview(null);
      toast.success("My Products inventory cleared."); onChanged();
    }, error => {
      locked.current = false; setBusy(false);
      setErrors([error?.response?.data?.message || "Inventory could not be cleared. Please try again."]);
    });
  };
  const plan = preview?.plan || [];
  const inCatalogue = plan.filter(line => line.source === "Catalogue").length;
  const unchosen = plan.filter(line => line.source === "Others" && line.suggestions?.length && !preview.rows.find(row => row.rowNumber === line.rowNumber)?.newProduct).length;
  const withoutStock = plan.filter(line => !line.qty).length;
  return <div className="mb-5 rounded-xl border border-primaryGray p-4 text-left text-gray-900">
    <div className="flex flex-wrap gap-3">
      <button type="button" className={button} disabled={busy || confirmDelete} onClick={downloadInventoryTemplate}>Download Template</button>
      <button type="button" className={button} disabled={busy || confirmDelete} onClick={() => inputRef.current?.click()}>{busy ? "Working…" : "Upload Excel"}</button>
      <input ref={inputRef} aria-label="Inventory Excel file" type="file" accept=".xlsx,.xls" className="hidden" disabled={busy} onChange={readFile} />
      {owner && <button type="button" className="rounded-2xl border border-red-600 px-4 py-2 text-sm text-red-700 disabled:opacity-50" disabled={busy} onClick={() => { setConfirmDelete(true); setConfirmation(""); setPreview(null); setErrors([]); }}>Delete All Inventory</button>}
    </div>
    <p className="mt-3 text-xs text-gray-600">Name, Brand and Type are required. Qty is how much you have now: Professional can be part of a bottle (0.5 = half), Retail must be whole numbers, blank or 0 adds the product without stock. Size is the amount in one bottle or pack (500 ml, 1 L, 250 gm, 1 kg, or Pack for kits); it can be blank for products in All Products, whose pack size is always used. Names are matched to All Products even with small spelling differences; similar names are shown for you to confirm, and unmatched products go to Others. Maximum 500 rows.</p>
    {errors.length > 0 && <div role="alert" className="mt-3 max-h-48 overflow-y-auto text-sm text-red-700"><ul className="list-disc pl-5">{errors.map((error, index) => <li key={index}>{error}</li>)}</ul></div>}
    {preview && <div className="mt-4">
      <p className="text-sm">{preview.name}: {plan.length} rows checked, {inCatalogue} in All Products, {plan.length - inCatalogue} in Others{withoutStock ? `, ${withoutStock} without stock` : ""}. Blank MRP preserves existing or catalogue MRP. Selling price is unchanged. Repeated uploads add stock again.</p>
      {preview.blocked && <p className="mt-1 text-sm text-red-700">Fix the rows listed above in your sheet and upload it again.</p>}
      {unchosen > 0 && <p className="mt-1 text-sm text-amber-700">{unchosen} {unchosen === 1 ? "product looks" : "products look"} like an All Products item. Check the "In All Products" column; choose the item if it is the same product.</p>}
      <div className="mt-2 max-h-80 overflow-auto"><table className="w-full text-sm"><thead><tr>{["Row", "Name", "In All Products", "Type", "Qty", "Stock added", "MRP"].map(label => <th key={label} className="p-2">{label}</th>)}</tr></thead><tbody>{plan.map(line => {
        const row = preview.rows.find(entry => entry.rowNumber === line.rowNumber) || {};
        const options = ["exact", "existing"].includes(line.match) ? [] : matchOptions(line);
        const selected = row.newProduct ? NEW_PRODUCT : row.catalogueItemId !== undefined ? String(row.catalogueItemId) : line.product?.itemId !== undefined ? String(line.product.itemId) : NEW_PRODUCT;
        return <tr key={line.rowNumber}>
          <td className="p-2">{line.rowNumber}</td>
          <td className="p-2">{line.name}{(line.notes || []).map(note => <div key={note} className="text-xs text-gray-600">{note}</div>)}</td>
          <td className="p-2">{options.length
            ? <select aria-label={`All Products match for row ${line.rowNumber}`} className="max-w-xs rounded border p-1" value={selected} disabled={busy} onChange={event => choose(line.rowNumber, event.target.value)}>
              {options.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}
              <option value={NEW_PRODUCT}>New product (Others)</option>
            </select>
            : line.source === "Catalogue" ? line.product.name : line.match === "existing" ? `${line.product.name} (already in My Products)` : "New product (Others)"}</td>
          <td className="p-2">{line.type}</td>
          <td className="p-2">{number(line.qty)}</td>
          <td className="p-2">{stockText(line)}</td>
          <td className="p-2">{row.mrp ?? "Not set"}</td>
        </tr>;
      })}</tbody></table></div>
      <div className="mt-3 flex gap-3"><button type="button" className={button} disabled={busy || preview.blocked} onClick={importRows}>{busy ? "Importing…" : "Confirm Import"}</button><button type="button" className={button} disabled={busy} onClick={() => { setPreview(null); setErrors([]); }}>Cancel</button></div>
    </div>}
    {owner && confirmDelete && <div role="group" aria-label="Confirm inventory deletion" className="mt-4 rounded-lg border border-red-300 p-3">
      <p className="text-sm text-red-700">This permanently clears all Retail and Professional products from this salon’s My Products, including products hidden by filters. Purchase orders, bills and the shared catalogue stay unchanged. Stock must be reloaded before booking more product usage.</p>
      <label className="mt-3 block text-sm">Type DELETE to confirm<input aria-label="Deletion confirmation" className="ml-3 rounded border p-2" value={confirmation} disabled={busy} onChange={event => setConfirmation(event.target.value)} /></label>
      <div className="mt-3 flex gap-3"><button type="button" className={button} disabled={busy || confirmation !== "DELETE"} onClick={clearInventory}>{busy ? "Deleting…" : "Confirm Delete"}</button><button type="button" className={button} disabled={busy} onClick={() => { setConfirmDelete(false); setConfirmation(""); }}>Cancel</button></div>
    </div>}
  </div>;
}
