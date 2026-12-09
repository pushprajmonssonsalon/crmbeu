const OverallDiscountInput = ({ type, value, onChange, disabled = false, label = 'Overall service discount', ariaPrefix = 'Overall discount' }) => (
  <div className="col-span-2 min-w-0 xl:col-span-1">
    <span className="mb-1 block text-xs font-medium text-secondary">{label}</span>
    <div className="flex gap-1">
      <select aria-label={`${ariaPrefix} type`} value={type} disabled={disabled}
        onChange={e => onChange(e.target.value, 0)} className="h-10 w-16 shrink-0 rounded-lg border border-primaryGray bg-white px-2 py-0 text-sm text-gray2">
        <option value="percentage">%</option><option value="fixed">₹</option>
      </select>
      <input aria-label={`${ariaPrefix} value`} type="number" min="0" step="0.01" max={type === 'percentage' ? 100 : undefined}
        value={value} disabled={disabled} onChange={e => onChange(type, e.target.value)}
        className="h-10 w-full min-w-0 rounded-lg border border-primaryGray bg-white px-2 py-0 text-sm text-gray2" />
      <button type="button" disabled={disabled} onClick={() => onChange(type, value)}
        className="rounded-lg border border-primaryGray bg-white px-2 py-0 text-xs text-ternary disabled:opacity-50">Apply</button>
    </div>
  </div>
);
export default OverallDiscountInput;
