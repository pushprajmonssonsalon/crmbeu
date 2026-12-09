const itemId = product => product?.itemId == null || product.itemId === "" ? null : Number(product.itemId);
export const retailStockProduct = (line, inventory) => {
  const id = itemId(line);
  return (inventory || []).find(product => product.type === "Retail" && (
    id !== null && Number.isFinite(id) ? Number(product.itemId) === id : line._id != null && String(product._id) === String(line._id)
  ));
};
export const validateRetailStock = (lines, inventory) => {
  for (const line of lines) {
    const stock = retailStockProduct(line, inventory);
    if (!stock) return `${line.name || "Retail product"} is not available in this salon's Retail inventory. Refresh the products.`;
    const count = Number(line.quantity);
    if (!Number.isSafeInteger(count) || count < 1) return `Enter a positive whole-unit quantity for ${stock.name}.`;
  }
  return "";
};
