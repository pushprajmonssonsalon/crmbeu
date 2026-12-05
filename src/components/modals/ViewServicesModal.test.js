import { render, screen, within } from "@testing-library/react";
import ViewServicesModal from "./ViewServicesModal";

test("shows the consumed quantity under its service heading", () => {
  render(<ViewServicesModal show setShow={() => {}} data={{
    appointmentType: "crm", products: [],
    services: [
      { miniSubcategory: "Hair colouring", productConsumption: [{ itemId: 1, name: "Colour cream", sizeUsed: 30, unit: "ml" }] },
      { miniSubcategory: "Hair treatment", productConsumption: [{ itemId: 1, name: "Colour cream", sizeUsed: 15, unit: "ml" }] },
    ],
    productUsed: [{ itemId: 1, name: "Colour cream", sizeUsed: 45, unit: "ml" }],
  }} />);
  const colour = screen.getByRole("heading", { name: "Service: Hair colouring" }).closest("section");
  const treatment = screen.getByRole("heading", { name: "Service: Hair treatment" }).closest("section");
  expect(within(colour).getByText("30")).toBeTruthy();
  expect(within(treatment).getByText("15")).toBeTruthy();
  expect(within(colour).queryByText("45")).toBeNull();
  expect(screen.queryByText("Edit Quantity Used")).toBeNull();
});
