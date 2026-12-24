import {render, screen, fireEvent} from '@testing-library/react';
import '@testing-library/jest-dom';
import AppointmentBills from './index';
import {useLocation} from 'react-router';
jest.mock('react-router', () => ({useLocation: jest.fn()}));
jest.mock('react-to-print', () => ({useReactToPrint: () => jest.fn()}));
jest.mock('jspdf-autotable', () => ({}));
jest.mock('../../utils/services', () => ({
  calculateGst: () => ({baseAmount: 0, finalAmount: 0, gstAmount: 0}),
  calculateProductGst: () => ({prodBaseAmount: 0, prodGstAmount: 0}),
  formatValue: value => Math.round(Number(value) * 100) / 100,
  formatDateToFull: () => '19 December 2026',
  getApiCall: (endpoint, success) => success(endpoint === 'owner/getStaff' ? [] : {name: 'Test Monsoon Outlet'}), postApiData: jest.fn(),
}));
const bill = () => ({appointmentType: 'app', total: 1000, appointmentDate: '2026-12-19T12:30:00Z', customer: {name: 'Test customer'},
  services: [{appPrice: 1000, price: 1100, miniSubcategory: 'Test service'}], products: [], membershipCreditUsed: 0,
  isPaid: true, isCaptured: true, cashbackUsed: 0, monsoonCoins: {usedMinor: 35100, valuePaise: 35100, fundingConfirmed: true},
  paymentMethod: [{name: 'Online', amount: 649}, {name: 'Monsoon Coins', amount: 351}]});
beforeEach(() => {localStorage.clear();});
test('printed sheet and receipt show the 351-coin payment exactly once in the existing payment table', () => {
  useLocation.mockReturnValue({state: bill()}); const {container} = render(<AppointmentBills />);
  expect(screen.getAllByText('Monsoon Coins Used (351.00 coins)')).toHaveLength(1);
  expect(screen.getByText('Monsoon Coins Used:')).toBeInTheDocument();
  expect(screen.getByText('Monsoon Coins Used (351.00 coins)').closest('tr')).toHaveTextContent('351');
  expect(container.querySelector('.bill-document')).toHaveTextContent('1000');
  fireEvent.change(screen.getByLabelText('Bill print format'), {target: {value: 'receipt'}});
  expect(screen.getAllByText('Monsoon Coins Used (351.00 coins)')).toHaveLength(1);
  expect(screen.getByLabelText('Receipt paper width')).toHaveValue(80);
});
test('bill snapshots restore a missing payment row and show cashback separately', () => {
  const original = bill(); original.paymentMethod = [{name: 'Online', amount: 639}]; original.cashbackUsed = 10;
  useLocation.mockReturnValue({state: original}); render(<AppointmentBills />);
  expect(screen.getByText('Monsoon Coins Used (351.00 coins)')).toBeInTheDocument();
  expect(screen.getByText('Cashback Used').closest('tr')).toHaveTextContent('10');
});
test('ordinary bills retain the existing payment rows without adding a zero coin line', () => {
  const original = bill(); delete original.monsoonCoins; original.paymentMethod = [{name: 'Online', amount: 1000}];
  useLocation.mockReturnValue({state: original}); render(<AppointmentBills />);
  expect(screen.queryByText(/Monsoon Coins Used/)).not.toBeInTheDocument(); expect(screen.getByText('Online')).toBeInTheDocument();
});

test('zero coin snapshots and zero tender rows never print a coins-used summary', () => {
  const original = bill(); original.monsoonCoins = {usedMinor: 0, valuePaise: 0, fundingConfirmed: false};
  original.paymentMethod = [{name: 'Online', amount: 1000}, {name: 'Monsoon Coins', amount: 0}];
  useLocation.mockReturnValue({state: original}); render(<AppointmentBills />);
  expect(screen.queryByText(/Monsoon Coins Used/)).not.toBeInTheDocument();
});
