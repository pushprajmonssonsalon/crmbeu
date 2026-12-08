const itemId = product => product?.itemId == null || product.itemId === "" ? null : Number(product.itemId);
export const retailStockProduct = (line, inventory) => {
  const id = itemId(line);
  return (inventory || []).find(product => product.type === "Retail" && (
    id !== null && Number.isFinite(id) ? Number(product.itemId) === id : line._id != null && String(product._id) === String(line._id)
  ));
};
const available = product => Number.isFinite(Number(product?.stockQuantity)) ? Math.max(0, Math.floor(Number(product.stockQuantity))) : 0;
export const sameRetailStock = (a, b) => itemId(a) !== null && itemId(b) !== null
  ? itemId(a) === itemId(b) : a?._id != null && b?._id != null && String(a._id) === String(b._id);

export const retailQuantityLimit = (lines, index, inventory) => {
  const selected = lines[index];
  const stock = retailStockProduct(selected, inventory);
  const others = lines.reduce((sum, line, i) => i !== index && sameRetailStock(retailStockProduct(line, inventory), stock) ? sum + Math.max(0, Number(line.quantity) || 0) : sum, 0);
  return Math.max(0, available(stock) - others);
};

export const validateRetailStock = (lines, inventory) => {
  const totals = new Map();
  for (const line of lines) {
    const stock = retailStockProduct(line, inventory);
    if (!stock) return `${line.name || "Retail product"} is not available in this salon's Retail inventory. Refresh the products.`;
    const count = Number(line.quantity);
    if (!Number.isSafeInteger(count) || count < 1) return `Enter a positive whole-unit quantity for ${stock.name}.`;
    const key = String(stock._id ?? stock.itemId);
    const total = (totals.get(key) || 0) + count;
    totals.set(key, total);
    if (total > available(stock)) return `Not enough ${stock.name}: ${total} units selected, ${available(stock)} units available.`;
  }
  return "";
};
