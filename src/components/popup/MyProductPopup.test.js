import "@testing-library/jest-dom";
import { act, fireEvent, render, screen } from "@testing-library/react";
import MyProductPopup from "./MyProductPopup";
import { isSalonOwner } from "../../utils/auth";
import { postApiData } from "../../utils/services";
jest.mock("../../utils/auth", () => ({ isSalonOwner: jest.fn() }));
jest.mock("../../utils/services", () => ({ postApiData: jest.fn() }));
jest.mock("react-hot-toast", () => ({ __esModule: true, default: { success: jest.fn() } }));
const product = { _id: "222222222222222222222222", name: "Shampoo", brand: "Brand", type: "Retail", stockQuantity: 5, price: 100, mrp: 150, gst: 18 };
const setup = (data = product) => { const props = { data, isVisible: true, onClose: jest.fn(), setIsChanged: jest.fn() }; render(<MyProductPopup {...props} />); return props; };
beforeEach(() => { jest.clearAllMocks(); isSalonOwner.mockReturnValue(true); });
test("manager edits pricing without a quantity control or quantity in the payload", () => {
  isSalonOwner.mockReturnValue(false); setup(); expect(screen.queryByLabelText("Available Qty")).not.toBeInTheDocument();
  fireEvent.change(screen.getByLabelText("Price"), { target: { value: "0" } }); fireEvent.click(screen.getByText("Save"));
  expect(postApiData.mock.calls[0][1]).toEqual({ id: product._id, price: 0 });
});
test("owner edits stock to zero, waits for success and prevents repeated submission", () => {
  const props = setup(); fireEvent.change(screen.getByLabelText("Available Qty"), { target: { value: "0" } });
  fireEvent.click(screen.getByText("Save")); fireEvent.submit(screen.getByText("Saving…").closest("form"));
  expect(postApiData).toHaveBeenCalledTimes(1); expect(postApiData.mock.calls[0][1]).toEqual({ id: product._id, quantity: 0 }); expect(props.onClose).not.toHaveBeenCalled();
  act(() => postApiData.mock.calls[0][2]("done")); expect(props.onClose).toHaveBeenCalledTimes(1); expect(props.setIsChanged).toHaveBeenCalledTimes(1);
});
test("failed save stays open and shows backend message without refresh", () => {
  const props = setup(); fireEvent.change(screen.getByLabelText("MRP"), { target: { value: "200" } }); fireEvent.click(screen.getByText("Save"));
  act(() => postApiData.mock.calls[0][3]({ response: { data: { message: "Inventory changed" } } }));
  expect(screen.getByRole("alert")).toHaveTextContent("Inventory changed"); expect(props.onClose).not.toHaveBeenCalled(); expect(props.setIsChanged).not.toHaveBeenCalled();
});
test("professional quantity is remaining volume divided by pack size, with fractional packs", () => {
  setup({ ...product, type: "Professional", totalSize: 125, inventoryBalance: { packSize: 100, unit: "ml" } });
  expect(screen.getByLabelText("Available Qty (packs)")).toHaveValue(1.25);
  fireEvent.change(screen.getByLabelText("Available Qty (packs)"), { target: { value: "2.5" } }); fireEvent.click(screen.getByText("Save")); expect(postApiData.mock.calls[0][1].quantity).toBe(2.5);
});
test("unknown Professional pack size disables quantity and still allows pricing edits", () => {
  setup({ ...product, type: "Professional", totalSize: 125 }); expect(screen.getByLabelText("Available Qty (packs)")).toBeDisabled();
  fireEvent.change(screen.getByLabelText("GST (%)"), { target: { value: "5" } }); fireEvent.click(screen.getByText("Save")); expect(postApiData.mock.calls[0][1]).toEqual({ id: product._id, gst: 5 });
});
test("unchanged save and cancel do not send any request", () => {
  const props = setup(); fireEvent.click(screen.getByText("Save")); expect(postApiData).not.toHaveBeenCalled(); expect(props.onClose).toHaveBeenCalledTimes(1);
  fireEvent.click(screen.getByText("Cancel")); expect(postApiData).not.toHaveBeenCalled();
});
test("missing price stays omitted when only owner quantity changes", () => {
  setup({ ...product, price: undefined }); fireEvent.change(screen.getByLabelText("Available Qty"), { target: { value: "8" } }); fireEvent.click(screen.getByText("Save")); expect(postApiData.mock.calls[0][1]).toEqual({ id: product._id, quantity: 8 });
});
