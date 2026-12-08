// The unit is configured in inventory; this input edits only the quantity.
const QuantitySelector = ({ label, value, unit, onChange, disabled = false, max, min = 1, step = 1 }) => {
  const inputClass = "h-9 min-w-0 rounded-lg border border-primaryGray bg-white px-2 py-0 text-sm text-gray2 disabled:bg-secondaryGray";
  return (
    <div className="relative flex min-w-0 flex-col gap-1">
      <input type="number" min={min} step={step} max={max} inputMode={step === 1 ? "numeric" : "decimal"}
        aria-label={`${label} custom quantity`} placeholder="Quantity" value={value ?? ""} disabled={disabled}
        aria-invalid={max != null && Number(value) > max ? true : undefined}
        className={`${inputClass} w-full`} onChange={event => onChange(event.target.value !== "" && max != null && Number(event.target.value) > max ? String(max) : event.target.value)}
        onBlur={() => value === "" && onChange(String(min))} />
      <span className="text-[11px] text-secondary md:absolute md:left-0 md:top-full md:mt-1">{unit}</span>
    </div>
  );
};

export default QuantitySelector;
