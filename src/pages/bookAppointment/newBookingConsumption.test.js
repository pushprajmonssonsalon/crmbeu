import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { Provider } from "react-redux";
import { createStore } from "redux";
import { toast } from "react-hot-toast";
import { getApiCall, postApiData } from "../../utils/services";
import NewBookAppointment from "./NewBookAppointment";
import EditAppointment from "../EditAppointmentSalon/EditAppointment";

jest.mock("react-router", () => ({ useParams: () => ({ id: "appointment" }), useNavigate: () => jest.fn() }));
jest.mock("../../redux/reducers", () => ({ fetchParlors: () => ({ type: "REFRESH" }) }));
jest.mock("../../utils/hooks/useProfessionalProducts", () => ({ __esModule: true, default: jest.fn() }));
jest.mock("react-hot-toast", () => ({ toast: { success: jest.fn(), error: jest.fn() } }));
jest.mock("../../utils/services", () => ({
  getApiCall: jest.fn(), postApiData: jest.fn(), formatValue: (v) => v,
  formatDateWOYear: () => null, getDayOfToday: () => 0, getBirthDayAndAnniversary: () => ({}),
  handleProductAndServiceGst: (amount, products) => ({ updatedProducts: products, serviceSubTotal: amount, serviceTotal: amount, serviceGst: 0, productGstTotal: 0, productBaseAmountTotal: 0, productTotal: 0 }),
}));
const useProfessionalProducts = require("../../utils/hooks/useProfessionalProducts").default;
const staff = { _id: "staff", name: "Stylist", isActive: true };
const service = { uniqueCode: "colour", name: "Hair colour", miniSubcategory: "Hair colour", price: 100, quantity: 2, staffId: "staff", staffName: "Stylist", productConsumption: [{ itemId: 7, name: "Colour cream", unit: "ml", sizeUsed: 15 }] };

function renderPage(Page, lines = [service]) {
  const initial = {
    parlorReducer: { parlorData: { services: [{ uniqueCode: "spa", name: "Spa", price: 200 }], products: [
      { itemId: 8, name: "Professional bottle", type: "Professional", price: 100 },
      { itemId: 9, name: "Retail shampoo", type: "Retail", price: 100 },
    ] } }, serviceAddReducer: { serviceData: lines }, ProductAddReducer: { ProductData: [] },
  };
  const store = createStore((state = initial, action) => {
    if (typeof action === "function") return state;
    if (action.type === "Update_ServicesAmount") return { ...state, serviceAddReducer: { serviceData: action.payload } };
    if (action.type === "SERVICE_DATA_ADDED") return { ...state, serviceAddReducer: { serviceData: [...state.serviceAddReducer.serviceData, action.payload] } };
    if (action.type === "REMOVE_PRODUT_APPOINT") return { ...state, serviceAddReducer: { serviceData: [] }, ProductAddReducer: { ProductData: [] } };
    return state;
  });
  // The real action creators dispatch thunks; preserve their dispatch semantics.
  const originalDispatch = store.dispatch;
  store.dispatch = (action) => typeof action === "function" ? action(store.dispatch, store.getState) : originalDispatch(action);
  return render(<Provider store={store}><Page onTabChange={jest.fn()} /></Provider>);
}

beforeEach(() => {
  jest.clearAllMocks();
  useProfessionalProducts.mockReturnValue({ products: [{ itemId: 7, name: "Colour cream", type: "Professional", totalSize: 100, unit: "ml" }], loading: false, error: "", refresh: jest.fn() });
  getApiCall.mockImplementation((endpoint, success) => {
    if (endpoint === "owner/getStaff") return success([staff]);
    success({ _id: "appointment", appointmentDate: "2026-12-06T12:00:00.000Z", services: [{ ...service, quantity: 1, productConsumption: [{ ...service.productConsumption[0], sizeUsed: 60 }] }],
      products: [], productUsed: [{ ...service.productConsumption[0], sizeUsed: 60 }], customer: { _id: "client", name: "Saved client", phoneNumber: "9999999999", gender: "male" }, discountPercentage: 20 });
  });
  postApiData.mockImplementation((endpoint, data, success) => {
    if (endpoint === "user/searchUser") success([{ _id: "client", name: "Saved client", phoneNumber: "9999999999", gender: "male" }]);
    if (endpoint === "/membership/getActiveMembershipOfUser") success([]);
  });
});

async function selectClient() {
  fireEvent.change(screen.getByPlaceholderText("Search by phone or name"), { target: { value: "9999" } });
  fireEvent.click(await screen.findByText("Saved client"));
}

test("new booking expands per-unit consumption without adding it to the billed products", async () => {
  renderPage(NewBookAppointment);
  await selectClient();
  expect(screen.getByText("30 ml for 2 units")).toBeTruthy();
  fireEvent.click(screen.getAllByRole("button", { name: "Book Appointment" })[0]);
  const request = postApiData.mock.calls.find(([endpoint]) => endpoint === "appointment/bookAppointmentFromCrm");
  expect(request[1].services).toHaveLength(2);
  expect(request[1].services.map((s) => s.productConsumption[0].sizeUsed)).toEqual([15, 15]);
  expect(request[1].products).toEqual([]);
  expect(request[1].total).toBe(200);
  expect(request[1].awardCashback).toBe(true);
  expect(request[1].customer.gender).toBe("M");
});

test("new booking rejects combined service-unit usage above available inventory", async () => {
  useProfessionalProducts.mockReturnValue({ products: [{ itemId: 7, name: "Colour cream", type: "Professional", totalSize: 20, unit: "ml" }], loading: false, error: "", refresh: jest.fn() });
  renderPage(NewBookAppointment);
  await selectClient();
  fireEvent.click(screen.getAllByRole("button", { name: "Book Appointment" })[0]);
  expect(postApiData.mock.calls.some(([endpoint]) => endpoint === "appointment/bookAppointmentFromCrm")).toBe(false);
  expect(toast.error).toHaveBeenCalledWith(expect.stringContaining("30 ml selected"));
});

test("the new product-sale picker excludes professional inventory", () => {
  renderPage(NewBookAppointment, []);
  const typeSelect = screen.getByRole("option", { name: "Product" }).closest("select");
  fireEvent.change(typeSelect, { target: { value: "product" } });
  expect(screen.getByText("Retail shampoo")).toBeTruthy();
  expect(screen.queryByText("Professional bottle")).toBeNull();
});

test("the active editor prefills usage and gender and saves only the new allocation", async () => {
  useProfessionalProducts.mockReturnValue({ products: [{ itemId: 7, name: "Colour cream", type: "Professional", totalSize: 40, unit: "ml" }], loading: false, error: "", refresh: jest.fn() });
  renderPage(EditAppointment);
  const quantity = await screen.findByRole("combobox", { name: "Quantity of Colour cream for Hair colour" });
  expect(quantity.value).toBe("60");
  expect(screen.getByRole("button", { name: "Men" }).getAttribute("aria-pressed")).toBe("true");
  fireEvent.change(quantity, { target: { value: "90" } });
  fireEvent.click(screen.getAllByRole("button", { name: "Update Appointment" })[0]);
  const request = postApiData.mock.calls.find(([endpoint]) => endpoint.includes("editAppointmentBookedFromCrm"));
  expect(request[1].services[0].productConsumption[0].sizeUsed).toBe(90);
  expect(request[1].discountPercentage).toBe(20);
});

test("adding a service in the active editor opens its consumption search in the cart", async () => {
  renderPage(EditAppointment);
  await screen.findByRole("combobox", { name: "Quantity of Colour cream for Hair colour" });
  fireEvent.click(screen.getByRole("checkbox", { name: /Spa/ }));
  const search = await screen.findByRole("combobox", { name: "Products consumed for Spa" });
  await waitFor(() => expect(document.activeElement).toBe(search));
  fireEvent.click(await screen.findByText(/Colour cream.*160 ml available/));
  expect(screen.getByRole("combobox", { name: "Quantity of Colour cream for Spa" }).value).toBe("15");
});
