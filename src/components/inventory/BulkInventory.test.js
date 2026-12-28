import "@testing-library/jest-dom";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import BulkInventory from "./BulkInventory";
import { isSalonOwner } from "../../utils/auth";
import { postApiData } from "../../utils/services";
import { parseInventoryWorkbook, downloadInventoryTemplate } from "../../utils/inventorySpreadsheet";
jest.mock("../../utils/auth", () => ({ isSalonOwner: jest.fn() }));
jest.mock("../../utils/services", () => ({ postApiData: jest.fn() }));
jest.mock("../../utils/inventorySpreadsheet", () => ({ parseInventoryWorkbook: jest.fn(), downloadInventoryTemplate: jest.fn() }));
jest.mock("react-hot-toast", () => ({ __esModule: true, default: { success: jest.fn() } }));
beforeEach(() => { jest.clearAllMocks(); isSalonOwner.mockReturnValue(true); });
const validRow = { name: "Shampoo", qty: 2, brand: "Brand", type: "Retail", rowNumber: 2 };
const plan = changes => ({ rowNumber: 2, name: "Shampoo", type: "Retail", qty: 2, action: "add", source: "Catalogue", match: "exact", product: { name: "Shampoo", itemId: 10 }, unit: "units", stockAdded: 2, notes: [], suggestions: [], ...changes });
const upload = file => fireEvent.change(screen.getByLabelText("Inventory Excel file"), { target: { files: [file] } });
const excel = () => ({ name: "inventory.xlsx", size: 100, arrayBuffer: jest.fn().mockResolvedValue(new ArrayBuffer(2)) });
// Upload a sheet and answer the server check with the given plan.
async function checked(rows, lines, errors = []) {
  parseInventoryWorkbook.mockReturnValue({ rows, errors: [] });
  upload(excel());
  await waitFor(() => expect(postApiData).toHaveBeenCalledTimes(1));
  expect(postApiData.mock.calls[0].slice(0, 2)).toEqual(["inventory/bulkImportSalonProducts", { products: rows, dryRun: true }]);
  act(() => postApiData.mock.calls[0][2]({ rows: lines, errors }));
}

test("manager sees template/upload but no bulk-delete controls", () => {
  isSalonOwner.mockReturnValue(false); render(<BulkInventory onChanged={jest.fn()} />);
  expect(screen.queryByRole("button", { name: "Delete All Inventory" })).not.toBeInTheDocument();
  fireEvent.click(screen.getByText("Download Template")); expect(downloadInventoryTemplate).toHaveBeenCalledTimes(1);
  expect(screen.getByText("Upload Excel")).toBeInTheDocument();
});
test("owner deletion needs exact confirmation and refreshes only after successful response", () => {
  const onChanged = jest.fn(); render(<BulkInventory onChanged={onChanged} />);
  fireEvent.click(screen.getByText("Delete All Inventory"));
  const confirm = screen.getByText("Confirm Delete"); expect(confirm).toBeDisabled();
  fireEvent.change(screen.getByLabelText("Deletion confirmation"), { target: { value: "delete" } }); expect(confirm).toBeDisabled();
  fireEvent.change(screen.getByLabelText("Deletion confirmation"), { target: { value: "DELETE" } }); fireEvent.click(confirm); fireEvent.click(confirm);
  expect(postApiData).toHaveBeenCalledTimes(1); expect(onChanged).not.toHaveBeenCalled();
  expect(postApiData.mock.calls[0].slice(0, 2)).toEqual(["inventory/deleteAllSalonProducts", { confirmation: "DELETE" }]);
  act(() => postApiData.mock.calls[0][2]({ cleared: true })); expect(onChanged).toHaveBeenCalledTimes(1);
});
test("cancel deletion sends no request; errors keep inventory and allow retry", async () => {
  const changed = jest.fn(); render(<BulkInventory onChanged={changed} />);
  fireEvent.click(screen.getByText("Delete All Inventory")); fireEvent.click(screen.getByText("Cancel")); expect(postApiData).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText("Delete All Inventory")); fireEvent.change(screen.getByLabelText("Deletion confirmation"), { target: { value: "DELETE" } }); fireEvent.click(screen.getByText("Confirm Delete"));
  act(() => postApiData.mock.calls[0][3]({ response: { data: { message: "Forbidden" } } }));
  expect(await screen.findByRole("alert")).toHaveTextContent("Forbidden"); expect(changed).not.toHaveBeenCalled();
});
test("invalid file format, oversize and workbook errors send no API requests", async () => {
  render(<BulkInventory onChanged={jest.fn()} />);
  upload({ name: "inventory.csv", size: 100 }); expect(screen.getByRole("alert")).toHaveTextContent("Excel");
  upload({ name: "inventory.xlsx", size: 6 * 1024 * 1024 }); expect(screen.getByRole("alert")).toHaveTextContent("5 MB");
  parseInventoryWorkbook.mockImplementation(() => { throw new Error("Bad workbook"); }); upload(excel());
  expect(await screen.findByRole("alert")).toHaveTextContent("Bad workbook"); expect(postApiData).not.toHaveBeenCalled();
});
test("invalid rows block preview and import", async () => {
  parseInventoryWorkbook.mockReturnValue({ rows: [validRow], errors: ["Row 3: name is required"] }); render(<BulkInventory onChanged={jest.fn()} />); upload(excel());
  expect(await screen.findByRole("alert")).toHaveTextContent("Row 3"); expect(screen.queryByText("Confirm Import")).not.toBeInTheDocument(); expect(postApiData).not.toHaveBeenCalled();
});
test("valid Excel is checked without saving, then requires confirmation, blocks double submit and refreshes after success", async () => {
  const changed = jest.fn(); render(<BulkInventory onChanged={changed} />);
  await checked([validRow], [plan()]);
  const confirm = await screen.findByText("Confirm Import"); expect(postApiData).toHaveBeenCalledTimes(1);
  fireEvent.click(confirm); fireEvent.click(confirm);
  expect(postApiData).toHaveBeenCalledTimes(2); expect(changed).not.toHaveBeenCalled();
  expect(postApiData.mock.calls[1][1]).toEqual({ products: [validRow] });
  act(() => postApiData.mock.calls[1][2]({ rows: 1, added: 1, updated: 0 })); await waitFor(() => expect(changed).toHaveBeenCalledTimes(1));
  expect(screen.queryByText("Confirm Import")).not.toBeInTheDocument();
});
test("preview displays optional MRP instead of Price", async () => {
  render(<BulkInventory onChanged={jest.fn()} />);
  await checked([{ ...validRow, mrp: 250 }], [plan()]);
  await screen.findByText("Confirm Import");
  expect(screen.getByRole("columnheader", { name: "MRP" })).toBeInTheDocument();
  expect(screen.queryByRole("columnheader", { name: "Price" })).not.toBeInTheDocument();
  expect(screen.getByText("250")).toBeInTheDocument();
});
test("preview shows part-bottle Professional stock as qty × pack size and the All Products match", async () => {
  render(<BulkInventory onChanged={jest.fn()} />);
  await checked([{ ...validRow, type: "Professional", qty: 0.5 }], [plan({ type: "Professional", qty: 0.5, size: 1000, unit: "ml", stockAdded: 500, product: { name: "Vitamino Shampoo 1500", itemId: 10 } }), plan({ rowNumber: 3, name: "Kit", qty: 0, source: "Others", match: "none", product: { name: "Kit" } })]);
  expect(await screen.findByText("0.5 × 1,000 ml = 500 ml")).toBeInTheDocument();
  expect(screen.getByText("Vitamino Shampoo 1500")).toBeInTheDocument();
  expect(screen.getByText("No stock (product only)")).toBeInTheDocument();
  expect(screen.getByText(/2 rows checked, 1 in All Products, 1 in Others, 1 without stock/)).toBeInTheDocument();
});
test("row errors from the server check are listed and block the import", async () => {
  render(<BulkInventory onChanged={jest.fn()} />);
  await checked([validRow], [plan()], ["Row 4: size is required for this Professional product"]);
  expect(await screen.findByRole("alert")).toHaveTextContent("Row 4: size is required");
  fireEvent.click(screen.getByText("Confirm Import"));
  expect(screen.getByText("Confirm Import")).toBeDisabled(); expect(postApiData).toHaveBeenCalledTimes(1);
});
test("a failed server check shows the error and no preview", async () => {
  parseInventoryWorkbook.mockReturnValue({ rows: [validRow], errors: [] });
  render(<BulkInventory onChanged={jest.fn()} />); upload(excel());
  await waitFor(() => expect(postApiData).toHaveBeenCalledTimes(1));
  act(() => postApiData.mock.calls[0][3]({ response: { data: { errors: ["Row 2: type must be Retail or Professional."] } } }));
  expect(await screen.findByRole("alert")).toHaveTextContent("Row 2: type must be"); expect(screen.queryByText("Confirm Import")).not.toBeInTheDocument();
});
test("a similar All Products item can be chosen or rejected, and the sheet is checked again", async () => {
  render(<BulkInventory onChanged={jest.fn()} />);
  await checked([validRow], [plan({ source: "Others", match: "none", product: { name: "Shampoo" }, suggestions: [{ itemId: 44, name: "Shampoo 300 ML", size: "300 ml" }] })]);
  expect(await screen.findByText(/1 product looks like an All Products item/)).toBeInTheDocument();
  const select = screen.getByLabelText("All Products match for row 2");
  expect(select).toHaveValue("new");
  fireEvent.change(select, { target: { value: "44" } });
  expect(postApiData).toHaveBeenCalledTimes(2);
  expect(postApiData.mock.calls[1][1]).toEqual({ products: [{ ...validRow, catalogueItemId: 44 }], dryRun: true });
  act(() => postApiData.mock.calls[1][2]({ rows: [plan({ match: "picked", product: { name: "Shampoo 300 ML", itemId: 44 } })], errors: [] }));
  await waitFor(() => expect(screen.getByLabelText("All Products match for row 2")).toHaveValue("44"));
  fireEvent.change(screen.getByLabelText("All Products match for row 2"), { target: { value: "new" } });
  expect(postApiData.mock.calls[2][1]).toEqual({ products: [{ ...validRow, newProduct: true }], dryRun: true });
});
test("server validation errors on import preserve preview and do not refresh", async () => {
  const changed = jest.fn(); render(<BulkInventory onChanged={changed} />);
  await checked([validRow], [plan()]);
  fireEvent.click(await screen.findByText("Confirm Import")); act(() => postApiData.mock.calls[1][3]({ response: { data: { errors: ["Pack size missing"] } } }));
  expect(await screen.findByRole("alert")).toHaveTextContent("Pack size missing"); expect(changed).not.toHaveBeenCalled(); expect(screen.getByText("Confirm Import")).toBeEnabled();
});
