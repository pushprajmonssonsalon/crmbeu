import { billCoinPayment, withBillCoinPayment } from './billCoinPayments';
const bill = () => ({isPaid: true, isCaptured: true, monsoonCoins: {usedMinor: 35100, valuePaise: 35100, fundingConfirmed: true}, paymentMethod: [{name: 'Online', amount: 649}, {name: 'Monsoon Coins', amount: 351}]});
test('coin tender is labelled once and retains its stored quantity and value', () => {
  const original = bill(), before = JSON.stringify(original);
  expect(withBillCoinPayment(original)).toEqual([{name: 'Online', amount: 649}, {name: 'Monsoon Coins Used', amount: 351, coins: 351}]);
  expect(JSON.stringify(original)).toBe(before);
});
test('saved wallet payment supplies a missing row without using current settings', () => {
  const original = bill(); original.paymentMethod = []; original.monsoonCoins.valuePaise = 70200;
  expect(billCoinPayment(original)).toEqual({name: 'Monsoon Coins Used', amount: 702, coins: 351});
});
test('pending reservations are never shown as paid coins', () => {
  const original = bill(); original.monsoonCoins.fundingConfirmed = false; original.isCaptured = false;
  expect(billCoinPayment(original)).toBeNull();
});
test('cashback, membership and advance tender rows stay separate and unchanged', () => {
  const original = bill(), credits = [{name: 'Cashback Used', amount: 10}, {name: 'Advance Used', amount: 20}, {name: 'Membership Used', amount: 30}];
  expect(withBillCoinPayment(original, [...original.paymentMethod, ...credits]).slice(1, 4)).toEqual(credits);
});
test('legacy bills preserve existing rows and can display a legacy coin tender without inventing quantity', () => {
  expect(withBillCoinPayment({paymentMethod: [{name: 'Cash', amount: 100}]})).toEqual([{name: 'Cash', amount: 100}]);
  expect(billCoinPayment({paymentMethod: [{name: 'Monsoon Coins', amount: 1.55}]})).toEqual({name: 'Monsoon Coins Used', amount: 1.55, coins: null});
});
