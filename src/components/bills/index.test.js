import { render, screen, within } from '@testing-library/react';
import AppointmentBills from './index';
import { calculateGst, getApiCall } from '../../utils/services';

let mockBill;
jest.mock('react-router', () => ({ useLocation: () => ({ state: mockBill }) }));
jest.mock('react-to-print', () => ({ useReactToPrint: () => jest.fn() }));
jest.mock('jspdf-autotable', () => ({}));
jest.mock('../../utils/services', () => ({
  getApiCall: jest.fn(), formatDateToFull: () => '7 December 2026', formatValue: value => value,
  calculateGst: jest.fn(value => ({ baseAmount: value, finalAmount: value, gstAmount: 0 })),
  calculateProductGst: () => ({ prodBaseAmount: 0, prodGstAmount: 0 }),
}));
beforeEach(() => {
  jest.clearAllMocks();
  calculateGst.mockImplementation(value => ({ baseAmount: value, finalAmount: value, gstAmount: 0 }));
  getApiCall.mockImplementation((endpoint, success) => success(endpoint === 'owner/getStaff' ? [] : { name: 'Salon' }));
  mockBill = { appointmentType: 'crm', appointmentDate: '2026-12-07T10:00:00Z', customer: { name: 'Client', phoneNumber: '9999999999' },
    services: [
      { miniSubcategory: 'Colour', staffName: 'Alice', staffId: 'alice', price: 900, serviceOriginalPrice: 1000, serviceDiscountPercentage: 10, serviceDiscountAmount: 100 },
      { miniSubcategory: 'Cut', staffName: 'Bob', staffId: 'bob', price: 500 },
    ], products: [], discount: 140, total: 1260, paymentMethod: [{ name: 'Cash', amount: 1260 }] };
});
test('printed bill shows original price, service-specific discount, net rate and the correct staff', () => {
  render(<AppointmentBills />);
  const alice = within(screen.getByRole('row', { name: /Colour.*Alice/ }));
  expect(alice.getByText('Rs.1000')).toBeTruthy();
  expect(alice.getByText('10% (Rs.100)')).toBeTruthy();
  expect(alice.getByText('Rs.900')).toBeTruthy();
  const bob = within(screen.getByRole('row', { name: /Cut.*Bob/ }));
  expect(bob.getByText('0% (Rs.0)')).toBeTruthy();
  expect(calculateGst).toHaveBeenCalledWith(1260, mockBill.appointmentDate);
});
