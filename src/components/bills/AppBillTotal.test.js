import {render, screen} from '@testing-library/react';
import '@testing-library/jest-dom';
import AppointmentBills from './index';
import {useLocation} from 'react-router';
jest.mock('react-router', () => ({useLocation: jest.fn()}));
jest.mock('react-to-print', () => ({useReactToPrint: () => jest.fn()}));
jest.mock('jspdf-autotable', () => ({}));
jest.mock('axios', () => ({create: jest.fn(), interceptors: {request: {use() {}}, response: {use() {}}}}));
jest.mock('../../utils/services', () => ({
  ...jest.requireActual('../../utils/services'),
  getApiCall: (endpoint, success) => success(endpoint === 'owner/getStaff' ? [] : {name: 'Test Outlet'}), postApiData: jest.fn(),
}));
const bill = extra => ({appointmentType: 'app', appointmentDate: '2026-12-23T14:30:00Z', customer: {name: 'Test customer'}, products: [],
  services: [{appPrice: 3, price: 91, name: 'Test service'}], subTotal: 3, discount: 0.3, total: 2.84, isPaid: true, isCaptured: true,
  paymentMethod: [{name: 'Online', amount: 2.84}], ...extra});
const show = state => {
  useLocation.mockReturnValue({state}); const {container} = render(<AppointmentBills />);
  const value = label => screen.getByText(label).nextElementSibling.textContent.trim();
  return {payable: value('Net Payable Amount:'), total: value('Total Bill Value:'), text: container.textContent};
};
beforeEach(() => {localStorage.clear(); jest.spyOn(console, 'log').mockImplementation(() => {});});
afterEach(() => jest.restoreAllMocks());
test('an app bill shows the paise that were charged', () => {
  const {payable, total, text} = show(bill());
  expect([payable, total]).toEqual(['Rs 2.84', 'Rs 2.84']);
  expect(text).toContain('0.14'); expect(text).not.toMatch(/\d\.\d{3,}|NaN/);
});
test.each([309.75, 1310.71, 94.5, 1.36, 105])('an app bill of %s is never rounded to the rupee', total => {
  const shown = show(bill({total, discount: 0, services: [{appPrice: Math.floor(total / 1.05), price: 1, name: 'x'}], paymentMethod: [{name: 'Online', amount: total}]}));
  expect(shown.payable).toBe(`Rs ${total}`); expect(shown.text).not.toMatch(/\d\.\d{3,}|NaN/);
});
test('older whole-rupee app bills are unchanged', () => {
  expect(show(bill({total: 309, discount: 0, services: [{appPrice: 295, price: 1, name: 'x'}]})).payable).toBe('Rs 309');
});
test('CRM bills still round to the rupee', () => {
  expect(show(bill({appointmentType: 'crm', services: [{price: 295}], discount: 0, serviceSubTotal: 295, serviceGst: 14.75, serviceTotal: 309.75, total: 310})).payable).toBe('Rs 310');
});
