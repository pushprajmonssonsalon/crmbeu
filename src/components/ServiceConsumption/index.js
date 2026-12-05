import { useEffect, useRef } from "react";
import Select from "react-select";
import { quantityChoices } from "../../utils/productConsumption";

const ServiceConsumption = ({ serviceName, rows = [], products, loading, error, onRetry, onChange, autoOpen, disabled, compact = false, quantityMultiplier = 1 }) => {
  const searchRef = useRef(null);
  useEffect(() => {
    if (autoOpen && !loading && !disabled) searchRef.current?.focus();
  }, [autoOpen, loading, disabled]);
  const options = products.filter((p) => !rows.some((r) => Number(r.itemId) === Number(p.itemId)))
    .map((product) => ({
      value: product.itemId,
      label: `${product.name}${product.brand ? ` · ${product.brand}` : ""} — ${Number(product.totalSize) || 0} ${product.unit || "ml"} available`,
      product,
      isDisabled: !(Number(product.totalSize) > 0),
    }));
  const addProduct = (option) => {
    if (!option) return;
    const product = option.product;
    const unit = product.unit || "ml";
    const presets = quantityChoices(unit);
    const sizeUsed = presets.includes(15) && Number(product.totalSize) >= 15 ? 15
      : presets.find((q) => q <= Number(product.totalSize)) || "";
    onChange([...rows, { itemId: product.itemId, name: product.name, unit, sizeUsed }]);
  };
  return (
    <div className={compact ? "mt-2 rounded-lg border border-lightGray bg-gray-50 p-3 text-left text-gray2" : "my-3 rounded-xl border border-purple-200 bg-white p-4 text-left text-gray-900"}>
      <h3 className="font-semibold text-sm mb-3">Professional products used for {serviceName}{quantityMultiplier > 1 ? " (per service unit)" : ""}</h3>
      {error ? <p className="text-sm text-red-700" role="alert">{error} <button type="button" onClick={onRetry} disabled={disabled} className="underline font-semibold">Retry</button></p> : (
        <Select
          ref={searchRef}
          aria-label={`Products consumed for ${serviceName}`}
          placeholder="Search your professional products…"
          options={options} value={null} onChange={addProduct} isSearchable
          isLoading={loading} isDisabled={disabled || loading}
          defaultMenuIsOpen={autoOpen}
          menuPortalTarget={typeof document !== "undefined" ? document.body : null}
          menuPosition="fixed" menuPlacement="auto"
          styles={{ menuPortal: (base) => ({ ...base, zIndex: 10000 }), control: (base) => ({ ...base, minHeight: compact ? 36 : 42, fontSize: compact ? 13 : 14, borderRadius: 8 }) }}
          noOptionsMessage={() => loading ? "Loading products…" : "No more professional products available"}
        />
      )}
      <div className="space-y-2 mt-3">
        {rows.map((row, index) => {
          const product = products.find((p) => Number(p.itemId) === Number(row.itemId));
          const presets = quantityChoices(row.unit);
          const custom = row.sizeUsed !== "" && !presets.includes(Number(row.sizeUsed));
          return <div key={row.itemId} className="flex flex-wrap items-center gap-3 rounded-lg bg-purple-50 p-3">
            <span className="flex-1 min-w-[140px] text-sm font-medium">{row.name}</span>
            <label className="flex items-center gap-2 text-sm">
              Quantity
              <select aria-label={`Quantity of ${row.name} for ${serviceName}`} value={row.sizeUsed}
                disabled={disabled} className="rounded-lg border border-gray-300 bg-white p-2 text-gray-900"
                onChange={(e) => onChange(rows.map((r, i) => i === index ? { ...r, sizeUsed: Number(e.target.value) } : r))}>
                <option value="" disabled>Choose quantity</option>
                {custom && <option value={row.sizeUsed}>{row.sizeUsed} {row.unit}</option>}
                {presets.map((q) => <option key={q} value={q} disabled={!!product && q > Number(product.totalSize)}>{q} {row.unit}</option>)}
              </select>
            </label>
            {quantityMultiplier > 1 && <span className="text-xs font-medium text-gray2">{Math.round(Number(row.sizeUsed || 0) * quantityMultiplier * 1e6) / 1e6} {row.unit} for {quantityMultiplier} units</span>}
            <span className="text-xs text-gray-600">{product ? `${Number(product.totalSize) || 0} ${row.unit} available` : "Product unavailable"}</span>
            <button type="button" disabled={disabled} aria-label={`Remove ${row.name} from ${serviceName}`}
              onClick={() => onChange(rows.filter((_, i) => i !== index))} className="text-sm text-red-700 underline">Remove</button>
          </div>;
        })}
      </div>
    </div>
  );
};

export default ServiceConsumption;
