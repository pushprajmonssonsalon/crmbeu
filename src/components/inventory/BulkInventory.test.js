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
const validRow = { name: "Shampoo", qty: 2, brand: "Brand", type: "Retail" };
const upload = file => fireEvent.change(screen.getByLabelText("Inventory Excel file"), { target: { files: [file] } });
const excel = () => ({ name: "inventory.xlsx", size: 100, arrayBuffer: jest.fn().mockResolvedValue(new ArrayBuffer(2)) });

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
test("valid Excel requires confirmation, blocks double submit and refreshes after success", async () => {
  const changed = jest.fn(); parseInventoryWorkbook.mockReturnValue({ rows: [validRow], errors: [] }); render(<BulkInventory onChanged={changed} />); upload(excel());
  const confirm = await screen.findByText("Confirm Import"); expect(postApiData).not.toHaveBeenCalled(); fireEvent.click(confirm); fireEvent.click(confirm);
  expect(postApiData).toHaveBeenCalledTimes(1); expect(changed).not.toHaveBeenCalled();
  expect(postApiData.mock.calls[0][1]).toEqual({ products: [validRow] });
  act(() => postApiData.mock.calls[0][2]({ rows: 1, added: 1, updated: 0 })); await waitFor(() => expect(changed).toHaveBeenCalledTimes(1));
  expect(screen.queryByText("Confirm Import")).not.toBeInTheDocument();
});
test("preview displays optional MRP instead of Price", async () => {
  parseInventoryWorkbook.mockReturnValue({ rows: [{ ...validRow, mrp: 250 }], errors: [] });
  render(<BulkInventory onChanged={jest.fn()} />); upload(excel());
  await screen.findByText("Confirm Import");
  expect(screen.getByRole("columnheader", { name: "MRP" })).toBeInTheDocument();
  expect(screen.queryByRole("columnheader", { name: "Price" })).not.toBeInTheDocument();
  expect(screen.getByText("250")).toBeInTheDocument();
});
test("server validation errors preserve preview and do not refresh", async () => {
  const changed = jest.fn(); parseInventoryWorkbook.mockReturnValue({ rows: [validRow], errors: [] }); render(<BulkInventory onChanged={changed} />); upload(excel());
  fireEvent.click(await screen.findByText("Confirm Import")); act(() => postApiData.mock.calls[0][3]({ response: { data: { errors: ["Pack size missing"] } } }));
  expect(await screen.findByRole("alert")).toHaveTextContent("Pack size missing"); expect(changed).not.toHaveBeenCalled(); expect(screen.getByText("Confirm Import")).toBeEnabled();
});
