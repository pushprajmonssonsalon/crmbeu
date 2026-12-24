const isCoinPayment = name => /^monsoon coins(?: used)?$/i.test(String(name || "").trim());

// Display the saved tender and conversion, never a current program setting.
export function billCoinPayment(bill) {
  const context = bill?.monsoonCoins;
  if (context && context.fundingConfirmed !== true && !(bill.isPaid === true && bill.isCaptured === true)) return null;
  const stored = (bill?.paymentMethod || []).find(row => isCoinPayment(row.name) && Number(row.amount) > 0);
  const amount = Number.isSafeInteger(context?.valuePaise) && context.valuePaise > 0 ? context.valuePaise / 100 : Number(stored?.amount || 0);
  if (!Number.isFinite(amount) || amount <= 0) return null;
  const coins = Number.isSafeInteger(context?.usedMinor) && context.usedMinor > 0 ? context.usedMinor / 100 : null;
  return { name: "Monsoon Coins Used", amount, coins };
}

export function withBillCoinPayment(bill, rows = bill?.paymentMethod || []) {
  const payment = billCoinPayment(bill);
  return [...rows.filter(row => !isCoinPayment(row.name)), ...(payment ? [payment] : [])];
}
