const ServiceDiscountInput = ({ line, onChange, disabled = false, className = "" }) => (
  <label className={`block min-w-0 ${className}`}>
    <span className="mb-1 block text-[11px] text-secondary">Discount</span>
    <span className="relative block">
      <input type="number" min="0" max="100" step="0.01" inputMode="decimal"
        aria-label={`Discount for ${line.miniSubcategory || line.name || "service"} - ${line.staffName || line.satffName || "unassigned staff"}`}
        value={line.serviceDiscountPercentage ?? 0} disabled={disabled}
        onChange={event => onChange(event.target.value)}
        onBlur={() => line.serviceDiscountPercentage === "" && onChange(0)}
        className="h-9 w-full rounded-md border border-primaryGray bg-white px-2 py-0 pr-7 text-sm text-gray2 outline-none focus:border-ternary disabled:bg-secondaryGray" />
      <span className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 text-sm text-gray2">%</span>
    </span>
  </label>
);

export default ServiceDiscountInput;
