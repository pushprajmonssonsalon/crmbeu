import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import '@testing-library/jest-dom';
import InventoryReport from './InventoryReport';
import { getApiCall } from '../../utils/services';
import exportToExcel from '../../utils/exportToExcel';

jest.mock('../../utils/services', () => ({ getApiCall: jest.fn() }));
jest.mock('../../utils/exportToExcel', () => jest.fn());
const row = { name: 'Colour cream', brand: 'Demo', type: 'Professional', unit: 'ml', stockQuantity: 60, receivedBal: 60, usedBal: 20, finalBal: 100, closingValue: 1000 };
beforeEach(() => {
  jest.clearAllMocks();
  getApiCall.mockImplementation((url, success) => success({ rows: [row], warnings: [
    'Historical balances are reconstructed from current stock, received purchase orders and current appointment records. Undated manual stock additions and past edits or cancellations may affect historical accuracy.',
    'Negative reconstructed balances indicate incomplete or inconsistent stock history.',
  ] }));
});
const open = (url = '/reports?tab=1') => render(<MemoryRouter initialEntries={[url]}><InventoryReport /></MemoryRouter>);

test('fills report fields from the response, including professional volume and closing value', async () => {
  open();
  const cells = within(await screen.findByRole('row', { name: /Colour cream/ })).getAllByRole('cell');
  expect(cells.map(cell => cell.textContent)).toEqual(['1', 'Colour cream', 'Demo', 'Professional', 'ml', '60', '60', '20', '100', '₹1,000.00']);
  expect(screen.queryByText(/Historical balances are reconstructed/)).toBeNull();
  expect(screen.queryByText(/Negative reconstructed balances/)).toBeNull();
  expect(screen.queryByText(/Receipts use received dates/)).toBeNull();
  expect(screen.queryByLabelText('Period')).toBeNull();
  expect(screen.getByLabelText('From')).toBeTruthy();
  expect(screen.getByLabelText('To')).toBeTruthy();
});
test('custom dates fetch exactly the selected inclusive weekly range', async () => {
  open();
  await screen.findByText('Colour cream');
  fireEvent.change(screen.getByLabelText('From'), { target: { value: '2026-11-28' } });
  fireEvent.change(screen.getByLabelText('To'), { target: { value: '2026-12-04' } });
  fireEvent.click(screen.getByRole('button', { name: 'Apply' }));
  await waitFor(() => expect(getApiCall.mock.calls.at(-1)[0]).toBe('inventory/getInventorySnap?startDate=2026-11-28&endDate=2026-12-04'));
});
test('date pickers allow a single day and a complete month', async () => {
  open();
  await screen.findByText('Colour cream');
  fireEvent.change(screen.getByLabelText('From'), { target: { value: '2026-12-07' } });
  fireEvent.change(screen.getByLabelText('To'), { target: { value: '2026-12-07' } });
  fireEvent.click(screen.getByRole('button', { name: 'Apply' }));
  await waitFor(() => expect(getApiCall.mock.calls.at(-1)[0]).toContain('startDate=2026-12-07&endDate=2026-12-07'));
  fireEvent.change(screen.getByLabelText('From'), { target: { value: '2028-02-01' } });
  fireEvent.change(screen.getByLabelText('To'), { target: { value: '2028-02-29' } });
  fireEvent.click(screen.getByRole('button', { name: 'Apply' }));
  await waitFor(() => expect(getApiCall.mock.calls.at(-1)[0]).toContain('startDate=2028-02-01&endDate=2028-02-29'));
});
test('reversed dates show validation without requesting a report', async () => {
  open('/reports?tab=1&start=2026-12-01&end=2026-12-07');
  await screen.findByText('Colour cream');
  const before = getApiCall.mock.calls.length;
  fireEvent.change(screen.getByLabelText('From'), { target: { value: '2026-12-08' } });
  fireEvent.click(screen.getByRole('button', { name: 'Apply' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('end date');
  expect(getApiCall.mock.calls.length).toBe(before);
});
test('exports the applied dates and numeric balances, rather than unsubmitted draft dates', async () => {
  open('/reports?tab=1&start=2026-12-01&end=2026-12-07');
  await screen.findByText('Colour cream');
  fireEvent.change(screen.getByLabelText('From'), { target: { value: '2026-12-02' } });
  fireEvent.click(screen.getByRole('button', { name: 'Export All' }));
  expect(exportToExcel).toHaveBeenCalledWith([expect.objectContaining({ 'Start Date': '2026-12-01', 'End Date': '2026-12-07', 'Opening Balance': 60, Received: 60, Consumed: 20, 'Closing Balance': 100, 'Closing Value (INR)': 1000 })], 'Inventory', 'inventory_2026-12-01_2026-12-07.xlsx');
});
test('failed date requests clear old results and disable export', async () => {
  open('/reports?tab=1&start=2026-12-01&end=2026-12-07');
  await screen.findByText('Colour cream');
  getApiCall.mockImplementation((url, success, failure) => failure({ response: { data: { message: 'Report unavailable' } } }));
  fireEvent.change(screen.getByLabelText('From'), { target: { value: '2026-12-02' } });
  fireEvent.click(screen.getByRole('button', { name: 'Apply' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('Report unavailable');
  expect(screen.queryByText('Colour cream')).toBeNull();
  expect(screen.getByRole('button', { name: 'Export All' })).toBeDisabled();
});
test('an empty or legacy null response does not crash or invent balances', async () => {
  getApiCall.mockImplementation((url, success) => success(null));
  open();
  expect(await screen.findByRole('alert')).toHaveTextContent('could not be loaded');
  expect(screen.getByRole('button', { name: 'Export All' })).toBeDisabled();
});
test('Apply retries the same range after a failed request', async () => {
  getApiCall.mockImplementationOnce((url, success, failure) => failure({}));
  open();
  await screen.findByRole('alert');
  fireEvent.click(screen.getByRole('button', { name: 'Apply' }));
  expect(await screen.findByText('Colour cream')).toBeTruthy();
  expect(getApiCall.mock.calls.length).toBe(2);
});

test('retail report consumption shows whole units sold and preserves numeric balances', async () => {
  getApiCall.mockImplementation((url, success) => success({ rows: [{ name: 'Retail shampoo', type: 'Retail', unit: 'units', stockQuantity: 5, receivedBal: 2, usedBal: 3, finalBal: 4, closingValue: 400 }] }));
  open();
  const cells = within(await screen.findByRole('row', { name: /Retail shampoo/ })).getAllByRole('cell');
  expect(cells[7].textContent).toBe('3 units');
  expect(cells[8].textContent).toBe('4');
  expect(cells[9].textContent).toBe('₹400.00');
});
