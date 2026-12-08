import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { getApiCall, postApiData } from "../../utils/services";
import Edit from "./Edit";

jest.mock("react-redux", () => ({
  useDispatch: () => jest.fn(),
  useSelector: (selector) => selector({ parlorReducer: { parlorData: { services: [{ _id: "second", name: "Spa", price: 200 }], products: [] } } }),
}));
jest.mock("react-router", () => ({ useParams: () => ({ id: "appointment" }), useNavigate: () => jest.fn() }));
jest.mock("../../redux/reducers", () => ({ fetchParlors: () => ({ type: "REFRESH" }) }));
jest.mock("../../utils/hooks/useProfessionalProducts", () => () => ({
  products: [{ itemId: 7, name: "Colour cream", type: "Professional", unit: "ml", totalSize: 40 }], loading: false, error: "", refresh: jest.fn(),
}));
jest.mock("../../utils/hooks/useDebouncer", () => () => ({ debouncedFunction: (callback, delay, ...args) => callback(...args) }));
jest.mock("react-hot-toast", () => ({ toast: { success: jest.fn(), error: jest.fn() } }));
jest.mock("../../utils/services", () => ({
  getApiCall: jest.fn(), postApiData: jest.fn(),
  formatValue: (value) => value,
  handleProductAndServiceGst: (amount, products) => ({ updatedProducts: products, serviceSubTotal: amount, serviceTotal: amount, serviceGst: 0, productGstTotal: 0, productBaseAmountTotal: 0, productTotal: 0 }),
}));

beforeEach(() => {
  jest.clearAllMocks();
  getApiCall.mockImplementation((endpoint, success) => {
    if (endpoint === "owner/getStaff") return success([{ _id: "staff", name: "Stylist", isActive: true }]);
    success({
      _id: "appointment", appointmentDate: "2026-12-06T12:00:00.000Z", products: [],
      services: [{ _id: "first", miniSubcategory: "Hair colour", price: 100, staffId: "staff", staffName: "Stylist", productConsumption: [{ itemId: 7, name: "Colour cream", unit: "ml", sizeUsed: 60 }] }],
      productUsed: [{ itemId: 7, name: "Colour cream", unit: "ml", sizeUsed: 60 }],
      membershipUsed: false, customer: { _id: "customer", phoneNumber: "9999999999" },
    });
  });
  postApiData.mockImplementation((endpoint, data, success) => {
    if (endpoint === "/membership/getActiveMembershipOfUser") success([]);
  });
});

test("editing a saved service submits changed consumption using its already allocated stock", async () => {
  render(<Edit />);
  const quantity = await screen.findByRole("spinbutton", { name: "Custom quantity of Colour cream for Hair colour" });
  fireEvent.change(quantity, { target: { value: "90" } });
  fireEvent.click(screen.getByRole("button", { name: "Update Appointment" }));
  const request = postApiData.mock.calls.find(([endpoint]) => endpoint.includes("editAppointmentBookedFromCrm"));
  expect(request).toBeTruthy();
  expect(request[1].services[0].productConsumption[0].sizeUsed).toBe(90);
  expect(request[1].products).toEqual([]);
  expect(screen.queryByText(/Optional\. Deducted from available volume/)).toBeNull();
});

test("adding a service later opens its own professional product search", async () => {
  const { container } = render(<Edit />);
  await screen.findByText("Professional products used for Hair colour");
  fireEvent.change(container.querySelector('input[name="searchService"]'), { target: { value: "Spa" } });
  fireEvent.click(screen.getByRole("button", { name: "Add" }));
  const search = screen.getByRole("combobox", { name: "Products consumed for Spa" });
  await waitFor(() => expect(document.activeElement).toBe(search));
  fireEvent.click(await screen.findByText(/Colour cream.*100 ml available/));
  expect(screen.getByRole("spinbutton", { name: "Custom quantity of Colour cream for Spa" }).value).toBe("15");
});

function modifySavedAppointment(modify) {
  const original = getApiCall.getMockImplementation();
  getApiCall.mockImplementation((endpoint, success, failure) => original(endpoint, (data) => {
    success(endpoint.includes("getSingleAppointmentDetails") ? modify(data) : data);
  }, failure));
}

test.each([
  ["M", "Male"], ["male", "Male"], ["F", "Female"], ["female", "Female"],
])("prefills stored gender %s as %s", async (gender, label) => {
  modifySavedAppointment((data) => ({ ...data, customer: { ...data.customer, gender } }));
  render(<Edit />);
  await waitFor(() => expect(screen.getByRole("radio", { name: label }).checked).toBe(true));
  expect(screen.getByRole("radio", { name: label === "Male" ? "Female" : "Male" }).checked).toBe(false);
});

test("does not invent Female when the saved customer has no gender", async () => {
  render(<Edit />);
  await screen.findByRole("spinbutton", { name: "Custom quantity of Colour cream for Hair colour" });
  expect(screen.getByRole("radio", { name: "Male" }).checked).toBe(false);
  expect(screen.getByRole("radio", { name: "Female" }).checked).toBe(false);
});

test("retains service and product prices, quantities, discount and previously assigned staff", async () => {
  modifySavedAppointment((data) => ({
    ...data, discountPercentage: 20,
    services: data.services.map(({ staffName, ...row }) => ({ ...row, staffId: "old-staff", satffName: "Previous stylist" })),
    products: [{ _id: "retail", name: "Retail shampoo", price: 250, quantity: 2, gst: 18, staffId: "old-staff", satffName: "Previous stylist" }],
  }));
  const { container } = render(<Edit />);
  await screen.findByText("Retail shampoo");
  expect([...container.querySelectorAll('input[name="price"]')].map((input) => input.value)).toEqual(["100", "250"]);
  expect(container.querySelector('input[name="quantity"]').value).toBe("2");
  expect(container.querySelector('input[name="discount"]').value).toBe("20");
  const assignedStaff = [...container.querySelectorAll("select")].filter((select) => select.value === "old-staff-Previous stylist");
  expect(assignedStaff).toHaveLength(2);
  expect(screen.getByRole("spinbutton", { name: "Custom quantity of Colour cream for Hair colour" }).value).toBe("60");
});

test("removing membership reloads saved appointment details without a stale fetch function", async () => {
  modifySavedAppointment((data) => ({
    ...data, membershipUsed: true, membershipCreditUsed: 10,
    userMembership: { _id: "membership", name: "Member", creditsLeft: 100 },
    customer: { ...data.customer, gender: "M" },
  }));
  postApiData.mockImplementation((endpoint, data, success) => {
    if (endpoint === "/membership/getActiveMembershipOfUser") success([]);
    if (endpoint === "membership/applyMembership") success("done");
  });
  render(<Edit />);
  fireEvent.click((await screen.findAllByRole("button", { name: "Remove Membership" }))[0]);
  await waitFor(() => {
    expect(getApiCall.mock.calls.filter(([endpoint]) => endpoint.includes("getSingleAppointmentDetails"))).toHaveLength(2);
  });
  expect(screen.getByRole("radio", { name: "Male" }).checked).toBe(true);
});
