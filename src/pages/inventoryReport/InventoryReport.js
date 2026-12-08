import { useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import CustomTable from "../../components/Table/CustomTable";
import { getApiCall } from "../../utils/services";
import exportToExcel from "../../utils/exportToExcel";

const calendarDate = date => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
const monthDates = month => {
  const [year, monthNumber] = month.split("-").map(Number);
  return { start: `${month}-01`, end: calendarDate(new Date(year, monthNumber, 0)) };
};
const validDate = value => /^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(new Date(`${value}T00:00:00Z`).getTime()) && new Date(`${value}T00:00:00Z`).toISOString().slice(0, 10) === value;
const quantity = value => value == null ? "—" : Number(value).toLocaleString("en-IN", { maximumFractionDigits: 6 });
const money = value => value == null ? "—" : Number(value).toLocaleString("en-IN", { style: "currency", currency: "INR" });
const columns = [
  { id: "name", name: "Name" }, { id: "brand", name: "Brand" }, { id: "type", name: "Type" },
  { id: "unit", name: "Unit" },
  { id: "stockQuantity", name: "Opening Balance", get: row => quantity(row.stockQuantity) },
  { id: "receivedBal", name: "Received", get: row => quantity(row.receivedBal) },
  { id: "usedBal", name: "Consumed", get: row => row.type === "Retail" && row.usedBal != null ? `${quantity(row.usedBal)} units` : quantity(row.usedBal) },
  { id: "finalBal", name: "Closing Balance", get: row => quantity(row.finalBal) },
  { id: "closingValue", name: "Closing Value", get: row => money(row.closingValue) },
];

const InventoryReport = () => {
  const [params, setParams] = useSearchParams();
  const [initial] = useState(() => {
    const legacy = params.get("date");
    const legacyDate = legacy ? new Date(legacy) : new Date();
    const month = calendarDate(Number.isFinite(legacyDate.getTime()) ? legacyDate : new Date()).slice(0, 7);
    const custom = params.has("start") && params.has("end");
    return custom ? { start: params.get("start"), end: params.get("end") } : monthDates(month);
  });
  const [draft, setDraft] = useState({ start: initial.start, end: initial.end });
  const [applied, setApplied] = useState({ start: initial.start, end: initial.end });
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [validation, setValidation] = useState("");

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError("");
    setRows([]);
    const query = new URLSearchParams({ startDate: applied.start, endDate: applied.end });
    getApiCall(`inventory/getInventorySnap?${query}`, response => {
      if (!active) return;
      if (!Array.isArray(response?.rows)) {
        setError("The inventory report could not be loaded. Please try again.");
      } else {
        setRows(response.rows);
      }
      setLoading(false);
    }, failure => {
      if (!active) return;
      setError(failure?.response?.data?.message || "The inventory report could not be loaded. Please try again.");
      setLoading(false);
    });
    return () => { active = false; };
  }, [applied]);

  const apply = event => {
    event.preventDefault();
    if (!validDate(draft.start) || !validDate(draft.end) || draft.start > draft.end) {
      setValidation("Choose valid dates. The end date must be on or after the start date.");
      return;
    }
    setValidation("");
    const next = new URLSearchParams(params);
    next.set("start", draft.start);
    next.set("end", draft.end);
    next.delete("date");
    setParams(next, { replace: true });
    setApplied({ ...draft });
  };
  const exportReport = () => {
    const data = rows.map(row => ({
      "Start Date": applied.start, "End Date": applied.end,
      Name: row.name, Brand: row.brand, Type: row.type, Unit: row.unit,
      "Opening Balance": row.stockQuantity, Received: row.receivedBal, Consumed: row.usedBal,
      "Closing Balance": row.finalBal, "Closing Value (INR)": row.closingValue,
    }));
    exportToExcel(data, "Inventory", `inventory_${applied.start}_${applied.end}.xlsx`);
  };
  const inputClass = "rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm text-gray-900";
  return (
    <>
      <form onSubmit={apply} className="mb-5 flex flex-row flex-wrap items-end justify-start gap-3">
          <label className="flex flex-col gap-1 text-sm text-gray-900">From
            <input type="date" value={draft.start} className={inputClass} required onChange={event => {
              setDraft({ ...draft, start: event.target.value });
            }} />
          </label>
          <label className="flex flex-col gap-1 text-sm text-gray-900">To
            <input type="date" value={draft.end} className={inputClass} required onChange={event => {
              setDraft({ ...draft, end: event.target.value });
            }} />
          </label>
        <button type="submit" disabled={loading} className="rounded-2xl bg-ternary px-5 py-2 text-sm text-white disabled:opacity-50">{loading ? "Loading…" : "Apply"}</button>
        <button type="button" disabled={loading || !!error || rows.length === 0} onClick={exportReport} className="rounded-2xl bg-ternary px-5 py-2 text-sm text-white disabled:opacity-50">Export All</button>
        {validation && <p role="alert" className="w-full text-sm text-red-700">{validation}</p>}
      </form>
      <div className="rounded-2xl border border-primaryGray p-5">
        <div className="flex flex-wrap items-center gap-4 mb-3">
          <h2 className="text-[22px] text-black">Inventory Report</h2>
          <span className="rounded-2xl border border-gray2 px-4 text-xs">{rows.length} Products</span>
          <span className="text-sm text-gray-700">{applied.start} to {applied.end} (inclusive)</span>
        </div>
        {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
        {loading ? <p role="status">Loading inventory report…</p> : !error && <>
          <CustomTable key={`${applied.start}_${applied.end}`} columns={columns} rows={rows} />
          {rows.length === 0 && <p className="mt-3 text-sm text-gray-700">No inventory products found.</p>}
        </>}
      </div>
    </>
  );
};

export default InventoryReport;
