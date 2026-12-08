import { renderHook, waitFor } from '@testing-library/react';
import { postApiData } from '../services';
import useRetailProducts from './useRetailProducts';
jest.mock('../services', () => ({ postApiData: jest.fn() }));
beforeEach(() => jest.clearAllMocks());
test('loads fresh Retail stock from every salon inventory page and ignores Professional rows', async () => {
  postApiData.mockImplementation((url, body, success) => {
    expect(body).toEqual({ type: 'Retail' });
    const page = url.includes('page=1') ? 1 : 2;
    success({ totalPages: 2, products: [{ products: { itemId: page, type: 'Retail', stockQuantity: 2 } }, { products: { itemId: 99, type: 'Professional', totalSize: 60 } }] });
  });
  const { result } = renderHook(() => useRetailProducts());
  await waitFor(() => expect(result.current.loading).toBe(false));
  expect(result.current.products.map(product => product.itemId)).toEqual([1, 2]);
});
test('failed lookups leave stock unavailable instead of allowing unlimited quantities', async () => {
  postApiData.mockImplementation((url, body, success, failure) => failure({}));
  const { result } = renderHook(() => useRetailProducts());
  await waitFor(() => expect(result.current.loading).toBe(false));
  expect(result.current.products).toEqual([]);
  expect(result.current.error).toContain('Could not load Retail stock');
});
