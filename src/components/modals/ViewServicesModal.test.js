import { render, screen, within } from "@testing-library/react";
import ViewServicesModal from "./ViewServicesModal";

test('service discounts stay beside their own service and staff', () => {
  render(<ViewServicesModal show setShow={() => {}} data={{ appointmentType: 'crm', products: [], services: [
    { miniSubcategory: 'Colour', staffName: 'Alice', price: 900, serviceOriginalPrice: 1000, serviceDiscountPercentage: 10, serviceDiscountAmount: 100 },
    { miniSubcategory: 'Cut', staffName: 'Bob', price: 500 },
  ] }} />);
  const alice = within(screen.getByRole('row', { name: /Colour.*Alice/ }));
  expect(alice.getByText('1000')).toBeTruthy();
  expect(alice.getByText('10% (₹100)')).toBeTruthy();
  expect(alice.getByText('900')).toBeTruthy();
  const bob = within(screen.getByRole('row', { name: /Cut.*Bob/ }));
  expect(bob.getByText('0% (₹0)')).toBeTruthy();
});

test.each([1, 2, 3, 4])('Retail consumption is hidden for status %s while ordinary sale quantities remain', status => {
  render(<ViewServicesModal show setShow={() => {}} data={{ status, services: [], products: [
    { name: 'Retail shampoo', type: 'Retail', quantity: 3, staffName: 'Alice', price: 100 },
    { name: 'Professional cream', type: 'Professional', quantity: 1, staffName: 'Bob' },
  ] }} />);
  expect(screen.queryByRole('region', { name: 'Retail Product Consumption' })).toBeNull();
  expect(screen.queryByRole('columnheader', { name: 'Consumed / Sold (units)' })).toBeNull();
  const cells = within(screen.getByRole('row', { name: /Retail shampoo/ })).getAllByRole('cell');
  expect(cells[4].textContent).toBe('3');
});

test("shows the consumed quantity under its service heading", () => {
  render(<ViewServicesModal show setShow={() => {}} data={{
    appointmentType: "crm", products: [],
    services: [
      { miniSubcategory: "Hair colouring", productConsumption: [{ itemId: 1, name: "Colour cream", sizeUsed: 30, unit: "ml" }] },
      { miniSubcategory: "Hair treatment", productConsumption: [{ itemId: 1, name: "Colour cream", sizeUsed: 15, unit: "ml" }] },
    ],
    productUsed: [{ itemId: 1, name: "Colour cream", sizeUsed: 45, unit: "ml" }],
  }} />);
  const colour = screen.getByRole("region", { name: "Consumption for Hair colouring" });
  const treatment = screen.getByRole("region", { name: "Consumption for Hair treatment" });
  expect(within(colour).getByText("30")).toBeTruthy();
  expect(within(treatment).getByText("15")).toBeTruthy();
  expect(within(colour).queryByText("45")).toBeNull();
  expect(screen.queryByText("Edit Quantity Used")).toBeNull();
});
