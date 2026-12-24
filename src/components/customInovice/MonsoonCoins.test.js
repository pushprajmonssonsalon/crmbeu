import {render, screen} from '@testing-library/react';
import '@testing-library/jest-dom';
import InvoiceGenerator from './index';
import {useLocation} from 'react-router-dom';
jest.mock('react-router-dom', () => ({useLocation: jest.fn()}));
jest.mock('react-to-pdf', () => ({usePDF: () => ({toPDF: jest.fn(), targetRef: {current: null}})}));
jest.mock('../bills', () => () => <div>Modern bill</div>);
jest.mock('../../utils/services', () => ({getApiCall: (endpoint, success) => success(endpoint === 'owner/getStaff' ? [] : {name: 'Test Outlet'})}));
test('legacy print view includes the original 390-coin tender even when its payment row is absent', () => {
  useLocation.mockReturnValue({state: {total: 1890, appointmentType: 'app', customer: {name: 'Test Customer'}, services: [], products: [], discount: 0,
    isPaid: true, isCaptured: true, monsoonCoins: {usedMinor: 39000, valuePaise: 39000, fundingConfirmed: true}, paymentMethod: [{name: 'Online', amount: 1500}]}});
  render(<InvoiceGenerator />);
  expect(screen.getAllByText('Monsoon Coins Used (390.00 coins)')).toHaveLength(1);
  expect(screen.getByText('Monsoon Coins Used:')).toBeInTheDocument();
  expect(screen.getByText('Monsoon Coins Used (390.00 coins)').closest('tr')).toHaveTextContent('390');
});
test('legacy print view does not duplicate an existing Monsoon Coins payment row', () => {
  useLocation.mockReturnValue({state: {total: 1890, customer: {name: 'Test Customer'}, services: [], products: [], discount: 0,
    paymentMethod: [{name: 'Online', amount: 1500}, {name: 'Monsoon Coins', amount: 390}]}});
  render(<InvoiceGenerator />); expect(screen.getAllByText('Monsoon Coins Used')).toHaveLength(1);
});

test('legacy bills hide the coin summary when no coins were used', () => {
  useLocation.mockReturnValue({state: {total: 100, customer: {name: 'Test Customer'}, services: [], products: [], discount: 0,
    monsoonCoins: {usedMinor: 0, valuePaise: 0}, paymentMethod: [{name: 'Online', amount: 100}]}});
  render(<InvoiceGenerator />); expect(screen.queryByText(/Monsoon Coins Used/)).not.toBeInTheDocument();
});
