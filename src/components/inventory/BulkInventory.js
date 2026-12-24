import { useRef, useState } from "react";
import toast from "react-hot-toast";
import { isSalonOwner } from "../../utils/auth";
import { postApiData } from "../../utils/services";
import { downloadInventoryTemplate, parseInventoryWorkbook } from "../../utils/inventorySpreadsheet";

export default function BulkInventory({ onChanged }) {
  const [preview, setPreview] = useState(null);
  const [errors, setErrors] = useState([]);
  const [busy, setBusy] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [confirmation, setConfirmation] = useState("");
  const inputRef = useRef(null), locked = useRef(false);
  const owner = isSalonOwner();
  const button = "rounded-2xl border border-ternary px-4 py-2 text-sm text-ternary disabled:opacity-50";
  const readFile = async event => {
    const file = event.target.files?.[0];
    event.target.value = "";
    setErrors([]); setPreview(null);
    if (!file || locked.current) return;
    if (!/\.xlsx?$/i.test(file.name)) return setErrors(["Choose an Excel .xlsx or .xls file."]);
    if (file.size > 5 * 1024 * 1024) return setErrors(["Choose a spreadsheet smaller than 5 MB."]);
    locked.current = true; setBusy(true);
    try {
      const result = parseInventoryWorkbook(await file.arrayBuffer());
      setErrors(result.errors);
      if (!result.errors.length) setPreview({ name: file.name, rows: result.rows });
    } catch (error) { setErrors([error.message || "This Excel file could not be read."]); }
    finally { locked.current = false; setBusy(false); }
  };
  const importRows = () => {
    if (!preview || locked.current) return;
    locked.current = true; setBusy(true); setErrors([]);
    postApiData("inventory/bulkImportSalonProducts", { products: preview.rows }, response => {
      locked.current = false; setBusy(false); setPreview(null);
      toast.success(`Imported ${response.rows} rows: ${response.added} added, ${response.updated} updated.${Number.isInteger(response.others) ? ` ${response.others} in Others.` : ""}`);
      onChanged();
    }, error => {
      locked.current = false; setBusy(false);
      const body = error?.response?.data;
      setErrors(body?.errors?.length ? body.errors : [body?.message || "Upload could not be confirmed. Refresh inventory before trying again."]);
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
  return <div className="mb-5 rounded-xl border border-primaryGray p-4 text-left text-gray-900">
    <div className="flex flex-wrap gap-3">
      <button type="button" className={button} disabled={busy || confirmDelete} onClick={downloadInventoryTemplate}>Download Template</button>
      <button type="button" className={button} disabled={busy || confirmDelete} onClick={() => inputRef.current?.click()}>{busy ? "Working…" : "Upload Excel"}</button>
      <input ref={inputRef} aria-label="Inventory Excel file" type="file" accept=".xlsx,.xls" className="hidden" disabled={busy} onChange={readFile} />
      {owner && <button type="button" className="rounded-2xl border border-red-600 px-4 py-2 text-sm text-red-700 disabled:opacity-50" disabled={busy} onClick={() => { setConfirmDelete(true); setConfirmation(""); setPreview(null); setErrors([]); }}>Delete All Inventory</button>}
    </div>
    <p className="mt-3 text-xs text-gray-600">Name, Qty, Brand and Type are required. MRP is optional. Size is required for Professional products and optional for Retail. Name + Brand + Type matches link to All Products; duplicate matches use the first catalogue entry, and unmatched products go to Others. Size means the amount in one pack/bottle, using the product’s configured unit (ml for new Professional products). Professional stock added = Qty × Size. Existing pack sizes must match. Maximum 500 rows.</p>
    {errors.length > 0 && <div role="alert" className="mt-3 max-h-48 overflow-y-auto text-sm text-red-700"><ul className="list-disc pl-5">{errors.map((error, index) => <li key={index}>{error}</li>)}</ul></div>}
    {preview && <div className="mt-4">
      <p className="text-sm">{preview.name}: {preview.rows.length} rows ready. Blank MRP preserves existing or catalogue MRP. Selling price is unchanged. Repeated uploads add stock again.</p>
      <div className="mt-2 max-h-64 overflow-auto"><table className="w-full text-sm"><thead><tr>{["Name", "Qty", "MRP", "Brand", "Type", "Size"].map(label => <th key={label} className="p-2">{label}</th>)}</tr></thead><tbody>{preview.rows.map((row, index) => <tr key={index}>{[row.name, row.qty, row.mrp ?? "Not set", row.brand, row.type, row.size ?? "Not set"].map((value, cell) => <td key={cell} className="p-2">{value}</td>)}</tr>)}</tbody></table></div>
      <div className="mt-3 flex gap-3"><button type="button" className={button} disabled={busy} onClick={importRows}>{busy ? "Importing…" : "Confirm Import"}</button><button type="button" className={button} disabled={busy} onClick={() => { setPreview(null); setErrors([]); }}>Cancel</button></div>
    </div>}
    {owner && confirmDelete && <div role="group" aria-label="Confirm inventory deletion" className="mt-4 rounded-lg border border-red-300 p-3">
      <p className="text-sm text-red-700">This permanently clears all Retail and Professional products from this salon’s My Products, including products hidden by filters. Purchase orders, bills and the shared catalogue stay unchanged. Stock must be reloaded before booking more product usage.</p>
      <label className="mt-3 block text-sm">Type DELETE to confirm<input aria-label="Deletion confirmation" className="ml-3 rounded border p-2" value={confirmation} disabled={busy} onChange={event => setConfirmation(event.target.value)} /></label>
      <div className="mt-3 flex gap-3"><button type="button" className={button} disabled={busy || confirmation !== "DELETE"} onClick={clearInventory}>{busy ? "Deleting…" : "Confirm Delete"}</button><button type="button" className={button} disabled={busy} onClick={() => { setConfirmDelete(false); setConfirmation(""); }}>Cancel</button></div>
    </div>}
  </div>;
}
