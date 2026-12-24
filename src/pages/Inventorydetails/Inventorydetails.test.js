import "@testing-library/jest-dom";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import Inventorydetails from "./Inventorydetails";
import { getApiCall, postApiData } from "../../utils/services";
jest.mock("../../utils/services", () => ({ getApiCall: jest.fn(), postApiData: jest.fn() }));
jest.mock("../../components/inventory/BulkInventory", () => () => <div>Bulk inventory</div>);
jest.mock("../../components/popup/OrderPopup", () => () => null);
jest.mock("../../components/popup/MyProductPopup", () => () => null);
jest.mock("../../components/inventoryProductAdd/InventoryModel", () => () => null);
const entries = [
  { products: { _id: "catalogue-row", name: "Catalogue shampoo", brand: "Brand", type: "Retail", stockQuantity: 3, inventorySource: "Catalogue" } },
  { products: { _id: "other-row", name: "Custom mask", brand: "Brand", type: "Professional", totalSize: 500, inventorySource: "Others" } },
];
beforeEach(() => {
  jest.useFakeTimers(); jest.clearAllMocks();
  getApiCall.mockImplementation((_, success) => success({ products: [] }));
  postApiData.mockImplementation((endpoint, body, success) => {
    if (endpoint.startsWith("inventory/getSalonProducts")) {
      const products = entries.filter(entry => !body.source || entry.products.inventorySource === body.source);
      success({ products, totalCount: products.length });
    }
  });
});
afterEach(() => { jest.clearAllTimers(); jest.useRealTimers(); });
test("My Products exposes Others filter and sends it to server before displaying results", () => {
  render(<MemoryRouter><Inventorydetails tab={1} /></MemoryRouter>);
  act(() => jest.advanceTimersByTime(500));
  expect(screen.getByText("Catalogue shampoo")).toBeInTheDocument(); expect(screen.getByText("Custom mask")).toBeInTheDocument();
  fireEvent.change(screen.getByLabelText("Inventory group"), { target: { value: "Others" } });
  act(() => jest.advanceTimersByTime(500));
  expect(postApiData.mock.calls.at(-1)[1].source).toBe("Others");
  expect(screen.queryByText("Catalogue shampoo")).not.toBeInTheDocument(); expect(screen.getByText("Custom mask")).toBeInTheDocument();
  fireEvent.click(screen.getByText("clear")); act(() => jest.advanceTimersByTime(500));
  expect(screen.getByLabelText("Inventory group")).toHaveValue(""); expect(screen.getByText("Catalogue shampoo")).toBeInTheDocument();
});
