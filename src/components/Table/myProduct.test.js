import { render, screen, within } from '@testing-library/react';
import MyProductTable from './myProduct';

jest.mock('../../utils/services', () => ({ postApiData: jest.fn() }));

test('shows received volume, consumption, remaining volume and its value in separate columns', () => {
  render(<MyProductTable data={[{ products: {
    _id: 'professional', name: 'Colour cream', type: 'Professional', price: 600, totalSize: 40,
    inventoryBalance: { receivedQuantity: 1, receivedSize: 60, consumed: 20, remaining: 40,
      unit: 'ml', sizeUnit: 'ml', remainingValue: 400, unitPrice: 600, packSize: 60, priceSource: 'salon' },
  } }]} />);
  expect(screen.getByRole('columnheader', { name: 'CONSUMED' })).toBeTruthy();
  const cells = within(screen.getByRole('row', { name: /Colour cream/ })).getAllByRole('cell');
  expect(cells[2].textContent).toBe('60 ml');
  expect(cells[3].textContent).toBe('20 ml');
  expect(cells[4].textContent).toBe('40 ml');
  expect(cells[5].textContent).toBe('₹400.00');
});
test('shows retail usage in units, including explicit zero stock value', () => {
  render(<MyProductTable data={[{ products: {
    _id: 'retail', name: 'Shampoo', type: 'Retail', inventoryBalance: {
      receivedQuantity: 5, receivedSize: null, consumed: 5, remaining: 0, unit: 'units',
      remainingValue: 0, unitPrice: 100, priceSource: 'catalogue',
    },
  } }]} />);
  expect(screen.getByText('5 units')).toBeTruthy();
  expect(screen.getByText('0 units')).toBeTruthy();
  expect(screen.getByText('₹0.00').title).toContain('catalogue price');
});
test('unknown prices remain unavailable rather than displaying a fabricated zero', () => {
  render(<MyProductTable data={[{ products: { name: 'Unpriced product', type: 'Retail',
    inventoryBalance: { remaining: 3, unit: 'units', remainingValue: null, unitPrice: null },
  } }]} />);
  expect(screen.getByTitle('Set a product price in Edit Inventory.').textContent).toBe('—');
  expect(screen.getByText('3 units')).toBeTruthy();
});
