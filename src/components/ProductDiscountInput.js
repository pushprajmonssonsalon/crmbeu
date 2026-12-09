const ProductDiscountInput = ({ line, onChange, disabled = false, className = '', hideLabelOnDesktop = false, inputClassName = '' }) => {
  const name = `${line.name || 'product'} - ${line.staffName || line.satffName || 'unassigned staff'}`;
  const input = `h-9 w-full min-w-0 rounded-md border border-primaryGray bg-white px-2 py-0 text-sm text-gray2 disabled:bg-secondaryGray ${inputClassName}`;
  return <div className={`min-w-0 ${className}`}>
    <span className={`mb-1 block text-[11px] text-secondary ${hideLabelOnDesktop ? 'md:hidden' : ''}`}>Discount</span>
    <div className="flex gap-1">
      <span className="relative min-w-0 flex-1">
        <input aria-label={`Product discount amount for ${name}`} className={`${input} pl-5 pr-1`} type="number" min="0" step="0.01"
          max={(Number(line.price) || 0) * (Number(line.quantity) || 1)} value={line.productRowDiscount || 0} disabled={disabled}
          onChange={e => onChange('fixed', Math.min((Number(line.price) || 0) * (Number(line.quantity) || 1), Math.max(0, Number(e.target.value) || 0)))} />
        <span className="pointer-events-none absolute left-1 top-1/2 -translate-y-1/2 text-sm text-gray2">₹</span>
      </span>
      <span className="relative min-w-0 flex-1">
        <input aria-label={`Product discount percentage for ${name}`} className={`${input} pr-7`} type="number" min="0" max="100" step="0.01"
          value={Number(Number(line.productDiscountPercentage || 0).toFixed(6))} disabled={disabled}
          onChange={e => onChange('percentage', Math.min(100, Math.max(0, Number(e.target.value) || 0)))} />
        <span className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 text-sm text-gray2">%</span>
      </span>
    </div>
  </div>;
};
export default ProductDiscountInput;
