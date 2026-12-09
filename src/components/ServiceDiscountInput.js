import { SERVICE_DISCOUNT_INPUT_ENABLED } from "../utils/featureFlags";

const ServiceDiscountInput = ({ line, onChange, onAmountChange, disabled = false, className = "", hideLabelOnDesktop = false, inputClassName = "" }) => SERVICE_DISCOUNT_INPUT_ENABLED ? (
  <label className={`block min-w-0 ${className}`}>
    <span className={`mb-1 block text-[11px] text-secondary ${hideLabelOnDesktop ? "md:hidden" : ""}`}>Discount</span>
    <span className="flex gap-1">
    <span className="relative block min-w-0 flex-1">
      <input type="number" min="0" max={Number(line.price) || 0} step="0.01" inputMode="decimal"
        aria-label={`Discount amount for ${line.miniSubcategory || line.name || "service"} - ${line.staffName || line.satffName || "unassigned staff"}`}
        value={line.discountCalculationVersion === 2 ? Number(Number(line.serviceDiscountAmount ?? (Number(line.price) || 0) * (Number(line.serviceDiscountPercentage) || 0) / 100).toFixed(6)) : Math.round((Number(line.price) || 0) * (Number(line.serviceDiscountPercentage) || 0)) / 100}
        disabled={disabled} onChange={event => {
          const amount = Math.min(Number(line.price) || 0, Math.max(0, Number(event.target.value) || 0));
          if (onAmountChange) onAmountChange(amount);
          else onChange(Number(line.price) ? amount / Number(line.price) * 100 : 0);
        }}
        className={`h-9 w-full rounded-md border border-primaryGray bg-white pl-5 pr-1 py-0 text-sm text-gray2 outline-none focus:border-ternary disabled:bg-secondaryGray ${inputClassName}`} />
      <span className="pointer-events-none absolute left-1 top-1/2 -translate-y-1/2 text-sm text-gray2">₹</span>
    </span>
    <span className="relative block min-w-0 flex-1">
      <input type="number" min="0" max="100" step="0.01" inputMode="decimal"
        aria-label={`Discount for ${line.miniSubcategory || line.name || "service"} - ${line.staffName || line.satffName || "unassigned staff"}`}
        value={line.serviceDiscountPercentage === '' ? '' : Number(Number(line.serviceDiscountPercentage || 0).toFixed(6))} disabled={disabled}
        onChange={event => onChange(event.target.value === '' ? '' : Math.min(100, Math.max(0, Number(event.target.value) || 0)))}
        onBlur={() => line.serviceDiscountPercentage === "" && onChange(0)}
        className={`h-9 w-full rounded-md border border-primaryGray bg-white px-2 py-0 pr-7 text-sm text-gray2 outline-none focus:border-ternary disabled:bg-secondaryGray ${inputClassName}`} />
      <span className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 text-sm text-gray2">%</span>
    </span>
    </span>
  </label>
) : null;

export default ServiceDiscountInput;
