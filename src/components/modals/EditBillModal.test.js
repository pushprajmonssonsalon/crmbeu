import { fireEvent, render, screen, within } from "@testing-library/react";
import { getApiCall, postApiData } from "../../utils/services";
import EditBillModal from "./EditBillModal";

jest.mock("react-modal", () => ({ __esModule: true, default: ({ isOpen, children }) => isOpen ? <div role="dialog" aria-label="Edit Bill">{children}</div> : null }));
jest.mock("../../utils/services", () => ({
  getApiCall: jest.fn(), postApiData: jest.fn(), formatValue: (v) => v, formatDateToFull: () => "5 Dec 2026",
  handleProductAndServiceGst: (amount, products) => ({ updatedProducts: products, serviceSubTotal: amount, serviceTotal: amount, serviceGst: 0, productGstTotal: 0, productBaseAmountTotal: 0, productTotal: 0 }),
}));

const bill = {
  _id: "bill", appointmentDate: "2026-12-05T10:00:00.000Z", customer: { name: "Saved client", phoneNumber: "9999999999" },
  services: [
    { miniSubcategory: "Hair colour", price: 100, productConsumption: [{ itemId: 1, name: "Colour cream", sizeUsed: 30, unit: "ml" }] },
    { miniSubcategory: "Hair treatment", price: 100, productConsumption: [{ itemId: 1, name: "Colour cream", sizeUsed: 15, unit: "ml" }] },
  ],
  products: [], productUsed: [{ itemId: 1, name: "Colour cream", sizeUsed: 45, unit: "ml" }], paymentMethod: [{ name: "Cash", amount: 200 }],
};

beforeEach(() => {
  jest.clearAllMocks();
  localStorage.setItem("gstApplied", "false");
  getApiCall.mockImplementation((endpoint, success) => success([]));
});

test("Edit Bill shows each service's consumed products and quantities separately", () => {
  render(<EditBillModal appointment={bill} />);
  const colour = screen.getByRole("region", { name: "Products consumed for Hair colour" });
  const treatment = screen.getByRole("region", { name: "Products consumed for Hair treatment" });
  expect(within(colour).getByText("30 ml")).toBeTruthy();
  expect(within(treatment).getByText("15 ml")).toBeTruthy();
  expect(within(colour).queryByRole("combobox")).toBeNull();
  expect(within(colour).queryByRole("spinbutton")).toBeNull();
});

test("saving an ordinary bill correction preserves consumption and does not bill it as retail", () => {
  render(<EditBillModal appointment={bill} />);
  fireEvent.change(screen.getAllByRole("textbox", { name: "Service" })[0], { target: { value: "Updated colour service" } });
  expect(screen.getByRole("region", { name: "Products consumed for Updated colour service" })).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Save" }));
  expect(postApiData).toHaveBeenCalledTimes(1);
  const [endpoint, payload] = postApiData.mock.calls[0];
  expect(endpoint).toBe("appointment/editAppointmentBill");
  expect(payload.services.map((s) => s.productConsumption[0].sizeUsed)).toEqual([30, 15]);
  expect(payload.products).toEqual([]);
  expect(payload.total).toBe(200);
});

test("older consumption without a saved service remains visible", () => {
  render(<EditBillModal appointment={{ ...bill, services: [{ name: "Earlier service", price: 200 }] }} />);
  const previous = screen.getByRole("region", { name: "Earlier consumption without a recorded service" });
  expect(within(previous).getByText("Colour cream")).toBeTruthy();
  expect(within(previous).getByText("45 ml")).toBeTruthy();
});

test('Edit Bill prefills service discounts and saves them alongside the original rate', () => {
  render(<EditBillModal appointment={{ ...bill, services: [{ ...bill.services[0], price: 90, serviceOriginalPrice: 100, serviceDiscountPercentage: 10, serviceDiscountAmount: 10 }], paymentMethod: [{ name: 'Cash', amount: 90 }] }} />);
  const discount = screen.getByRole('spinbutton', { name: /Discount for Hair colour/ });
  expect(discount.value).toBe('10');
  expect(screen.getByRole('spinbutton', { name: 'Price' }).value).toBe('100');
  fireEvent.click(screen.getByRole('button', { name: 'Save' }));
  expect(postApiData.mock.calls[0][1].services[0]).toEqual(expect.objectContaining({ price: 90, serviceOriginalPrice: 100, serviceDiscountPercentage: 10, serviceDiscountAmount: 10 }));
  expect(postApiData.mock.calls[0][1].total).toBe(90);
});
