import { useCallback, useEffect, useMemo, useState } from "react";
import { toast } from "react-hot-toast";
import CustomTable from "../../components/Table/CustomTable";
import exportToExcel from "../../utils/exportToExcel";
import { formatDate, getApiCall } from "../../utils/services";

// Backend statuses grouped into what the salon needs to know.
const STATUSES = {
  read: { label: "Read", group: "delivered", color: "bg-green-100 text-green-800" },
  delivered: { label: "Delivered", group: "delivered", color: "bg-green-100 text-green-800" },
  sent: { label: "Sent", group: "waiting", color: "bg-blue-100 text-blue-800" },
  accepted: { label: "Sending", group: "waiting", color: "bg-blue-100 text-blue-800" },
  processing: { label: "Sending", group: "waiting", color: "bg-blue-100 text-blue-800" },
  retry: { label: "Trying again", group: "waiting", color: "bg-yellow-100 text-yellow-800" },
  unknown: { label: "Not confirmed", group: "waiting", color: "bg-yellow-100 text-yellow-800" },
  failed: { label: "Failed", group: "failed", color: "bg-red-100 text-red-800" },
};
const FILTERS = [
  { id: "", label: "All" },
  { id: "delivered", label: "Delivered" },
  { id: "waiting", label: "Not delivered yet" },
  { id: "failed", label: "Failed" },
];
const statusOf = (row) => STATUSES[row.status] || STATUSES.unknown;
const daysText = (days) => (days === 1 ? "1 day before" : `${days} days before`);

const columns = [
  { name: "Customer", get: (row) => row.customerName || "—" },
  { name: "Phone No.", id: "phoneNumber" },
  { name: "Membership", id: "membershipName" },
  { name: "Expires On", get: (row) => formatDate(row.expiryDate, true) },
  { name: "Reminder", get: (row) => daysText(row.daysBefore) },
  { name: "Message Date", get: (row) => formatDate(row.sendDate, true) },
  {
    name: "Status",
    get: (row) => (
      <span className={`inline-block whitespace-nowrap rounded-full px-3 py-1 text-xs font-medium ${statusOf(row).color}`}>
        {statusOf(row).label}
      </span>
    ),
  },
  { name: "Reason", get: (row) => row.reason || "—" },
];

const control = "bg-white border rounded-[5px] py-[10px] px-[15px] text-secondary text-sm";

const ExpiryMessages = () => {
  const today = new Date();
  const [startDate, setStartDate] = useState(formatDate(new Date(today.getFullYear(), today.getMonth(), 1)));
  const [endDate, setEndDate] = useState(formatDate(today));
  const [rows, setRows] = useState([]);
  const [state, setState] = useState("loading");
  const [filter, setFilter] = useState("");
  const [search, setSearch] = useState("");

  const load = useCallback((start, end) => {
    if (!start || !end || start > end) return toast.error("Choose a valid start and end date");
    setState("loading");
    getApiCall(
      `membership/expiryMessages?startDate=${start}&endDate=${end}`,
      (data) => {
        setRows(data || []);
        setState("ready");
      },
      (_, error) => {
        setState("error");
        toast.error(error?.response?.data?.message || "Could not load the messages");
      }
    );
  }, []);

  // Later date changes load on Submit.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { load(startDate, endDate); }, [load]);

  const counts = useMemo(() => {
    const result = { "": rows.length };
    rows.forEach((row) => {
      const { group } = statusOf(row);
      result[group] = (result[group] || 0) + 1;
    });
    return result;
  }, [rows]);

  const text = search.trim().toLowerCase();
  const visible = rows.filter(
    (row) =>
      (!filter || statusOf(row).group === filter) &&
      (!text || `${row.customerName} ${row.phoneNumber}`.toLowerCase().includes(text))
  );

  const handleExport = () =>
    exportToExcel(
      visible.map((row) => ({
        Customer: row.customerName,
        "Phone Number": row.phoneNumber,
        Membership: row.membershipName,
        "Expires On": formatDate(row.expiryDate, true),
        Reminder: daysText(row.daysBefore),
        "Message Date": formatDate(row.sendDate, true),
        Status: statusOf(row).label,
        Reason: row.reason || "",
      })),
      "ExpiryMessages",
      "expiry_messages.xlsx"
    );

  return (
    <div className="rounded-[16px] border border-primaryGray p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-black text-start font-normal text-[22px] leading-[28px]">Expiry Messages</h2>
          <p className="mt-1 text-start text-sm text-secondary">
            WhatsApp reminders sent 7, 3, 2 and 1 days before a membership expires.
          </p>
        </div>
        {visible.length > 0 && (
          <button onClick={handleExport} className="bg-ternary text-white rounded-[16px] w-[110px] h-[36px] text-sm font-normal">
            Export
          </button>
        )}
      </div>

      <div className="my-4 flex flex-wrap items-center gap-3">
        <input type="date" aria-label="Start date" value={startDate} onChange={(e) => setStartDate(e.target.value)} className={control} />
        <span className="text-sm">to</span>
        <input type="date" aria-label="End date" value={endDate} onChange={(e) => setEndDate(e.target.value)} className={control} />
        <button
          onClick={() => load(startDate, endDate)}
          disabled={state === "loading"}
          className="px-[15px] py-[10px] w-[100px] bg-ternary text-white text-sm font-[400] rounded-2xl disabled:opacity-60"
        >
          {state === "loading" ? "Loading…" : "Submit"}
        </button>
        <input
          type="search"
          aria-label="Search customer"
          placeholder="Search name or number"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          className={`${control} w-full sm:w-[240px]`}
        />
      </div>

      <div className="mb-4 flex flex-wrap gap-2">
        {FILTERS.map(({ id, label }) => (
          <button
            key={id}
            aria-pressed={filter === id}
            onClick={() => setFilter(id)}
            className={`rounded-[16px] border px-4 py-2 text-sm ${filter === id ? "bg-black text-white" : "bg-white text-secondary"}`}
          >
            {label} ({counts[id] || 0})
          </button>
        ))}
      </div>

      {state === "error" && <p role="alert" className="text-sm text-red-600">Couldn’t load the messages. Press Submit to try again.</p>}
      {state === "ready" && !visible.length && (
        <p role="status" className="text-sm text-secondary">
          {rows.length ? "No messages match this filter." : "No expiry messages in these dates."}
        </p>
      )}
      {state === "ready" && visible.length > 0 && <CustomTable key={`${filter}|${text}`} columns={columns} rows={visible} />}
    </div>
  );
};

export default ExpiryMessages;
