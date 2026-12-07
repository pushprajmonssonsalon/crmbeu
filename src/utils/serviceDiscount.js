const roundMoney = value => Math.round((Number(value) + Number.EPSILON) * 100) / 100;

export const validServiceDiscount = line => {
  const value = Number(line.serviceDiscountPercentage ?? 0);
  return Number.isFinite(value) && value >= 0 && value <= 100;
};

// Editors use the original rate. Saved rows keep price as the discounted rate
// so billing, staff revenue, membership allocation and cashback use the same net.
export const serviceDiscountAmounts = line => {
  const price = Number(line.price) || 0;
  const percentage = Math.min(100, Math.max(0, Number(line.serviceDiscountPercentage) || 0));
  const amount = roundMoney(price * percentage / 100);
  return { percentage, amount, net: roundMoney(price - amount) };
};

export const hydrateServiceDiscount = line => ({
  ...line,
  price: line.serviceOriginalPrice ?? line.price,
  serviceDiscountPercentage: line.serviceDiscountPercentage ?? 0,
});

export const serializeServiceDiscount = line => {
  const { percentage, amount, net } = serviceDiscountAmounts(line);
  return { ...line, serviceOriginalPrice: Number(line.price) || 0,
    serviceDiscountPercentage: percentage, serviceDiscountAmount: amount, price: net };
};
