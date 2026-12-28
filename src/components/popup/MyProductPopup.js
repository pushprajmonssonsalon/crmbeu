import { useEffect, useRef, useState } from "react";
import { MdOutlineClose } from "react-icons/md";
import { postApiData } from "../../utils/services";
import { isSalonOwner } from "../../utils/auth";
import toast from "react-hot-toast";

export default function MyProductPopup({ data, isVisible, onClose, setIsChanged }) {
  const owner = isSalonOwner();
  const [details, setDetails] = useState({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const locked = useRef(false);
  const professional = data?.type === "Professional";
  const packSize = Number(data?.size || data?.inventoryBalance?.packSize);
  const quantity = professional ? (packSize > 0 ? Number(data?.totalSize || 0) / packSize : "") : data?.stockQuantity ?? 0;
  const initialQuantity = quantity === "" ? "" : Math.round(quantity * 1e6) / 1e6;
  useEffect(() => {
    if (!isVisible) return;
    setDetails({ price: data?.price ?? "", mrp: data?.mrp ?? "", gst: data?.gst ?? "", quantity: initialQuantity });
    setError("");
  }, [data, isVisible, initialQuantity]);
  if (!isVisible || !data) return null;

  const save = event => {
    event.preventDefault();
    if (locked.current) return;
    const payload = { id: data._id };
    for (const field of ["price", "mrp", "gst"]) {
      const value = details[field];
      if (String(value) === String(data[field] ?? "")) continue;
      if (String(value).trim() === "" || !Number.isFinite(Number(value)) || Number(value) < 0 || Number(value) > (field === "gst" ? 100 : 1e9)) return setError(`Enter a valid ${field}.`);
      payload[field] = Number(value);
    }
    if (owner && String(details.quantity) !== String(initialQuantity)) {
      if (String(details.quantity).trim() === "" || !Number.isFinite(Number(details.quantity)) || Number(details.quantity) < 0 || Number(details.quantity) > 1e9 || (!professional && !Number.isSafeInteger(Number(details.quantity)))) return setError("Enter a valid non-negative quantity. Retail quantities must be whole numbers.");
      payload.quantity = Number(details.quantity);
    }
    if (Object.keys(payload).length === 1) return onClose();
    locked.current = true; setBusy(true); setError("");
    postApiData("inventory/editSalonProducts", payload, () => {
      locked.current = false; setBusy(false); toast.success("Product updated."); setIsChanged(value => !value); onClose();
    }, failure => {
      locked.current = false; setBusy(false); setError(failure?.response?.data?.message || "Product could not be saved. Please try again.");
    });
  };
  return <div className="fixed z-40 inset-0 bg-black/20 flex items-center justify-center p-4 overflow-y-auto">
    <form onSubmit={save} className="w-full max-w-md rounded-xl bg-white p-5 max-h-[calc(100dvh-2rem)] overflow-y-auto text-gray-900">
      <div className="mb-5 flex justify-between items-center"><h1 className="text-2xl">Edit Inventory</h1><button type="button" aria-label="Close edit inventory" disabled={busy} onClick={onClose} className="text-xl text-black disabled:opacity-50"><MdOutlineClose /></button></div>
      <p className="mb-4 text-sm">{data.name} · {data.brand}</p>
      {[{ name: "mrp", label: "MRP", max: 1e9 }, { name: "price", label: "Price", max: 1e9 }, { name: "gst", label: "GST (%)", max: 100 }, ...(owner ? [{ name: "quantity", label: professional ? "Available Qty (packs)" : "Available Qty", max: 1e9 }] : [])].map(field => <label key={field.name} className="mb-3 flex items-center justify-between gap-4 text-sm">{field.label}<input aria-label={field.label} type="number" min="0" max={field.max} step={field.name === "quantity" && !professional ? "1" : "any"} className="w-40 rounded-lg border p-2" value={details[field.name] ?? ""} disabled={busy || (field.name === "quantity" && professional && !(packSize > 0))} onChange={event => setDetails(value => ({ ...value, [field.name]: event.target.value }))} /></label>)}
      {owner && <p className="mb-3 text-xs text-gray-600">Quantity replaces available stock. {professional && (packSize > 0 ? `One pack = ${packSize} ${data.unit || data.inventoryBalance?.unit || "ml"}; partial packs are allowed.` : "Configure the Professional pack size before changing quantity.")}</p>}
      {error && <p role="alert" className="mb-3 text-sm text-red-700">{error}</p>}
      <div className="mt-5 flex justify-end gap-3"><button type="button" disabled={busy} onClick={onClose} className="rounded border border-gray-400 bg-gray-100 px-4 py-2 text-gray-900 hover:bg-gray-200 disabled:opacity-50">Cancel</button><button type="submit" disabled={busy} className="rounded bg-ternary px-4 py-2 text-white disabled:opacity-50">{busy ? "Saving…" : "Save"}</button></div>
    </form>
  </div>;
}
