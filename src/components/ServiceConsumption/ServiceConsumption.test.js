import { fireEvent, render, screen } from "@testing-library/react";
import ServiceConsumption from ".";
import { useState } from "react";

const product = { itemId: 7, name: "Colour cream", brand: "Salon", unit: "ml", totalSize: 100 };
const props = { serviceName: "Hair colour", products: [product], rows: [], onChange: jest.fn(), loading: false };

test("selecting a professional product starts a usage row with a unit-based quantity", async () => {
  const onChange = jest.fn();
  render(<ServiceConsumption {...props} onChange={onChange} autoOpen />);
  expect(screen.queryByText(/Optional\. Deducted from available volume/)).toBeNull();
  fireEvent.click(await screen.findByText(/Colour cream.*100 ml available/));
  expect(onChange).toHaveBeenCalledWith([{ itemId: 7, name: "Colour cream", unit: "ml", sizeUsed: 15 }]);
});

test("quantity input and removing consumption update only that service", () => {
  const onChange = jest.fn();
  render(<ServiceConsumption {...props} onChange={onChange} rows={[{ itemId: 7, name: product.name, unit: "ml", sizeUsed: 15 }]} />);
  fireEvent.change(screen.getByRole("spinbutton", { name: /Custom quantity of Colour cream/ }), { target: { value: "60" } });
  expect(onChange).toHaveBeenLastCalledWith([{ itemId: 7, name: product.name, unit: "ml", sizeUsed: 60 }]);
  fireEvent.click(screen.getByRole("button", { name: /Remove Colour cream/ }));
  expect(onChange).toHaveBeenLastCalledWith([]);
});

test("does not allow selecting exhausted stock", async () => {
  render(<ServiceConsumption {...props} products={[{ ...product, totalSize: 0 }]} autoOpen />);
  const option = await screen.findByText(/Colour cream.*0 ml available/);
  fireEvent.click(option);
  expect(props.onChange).not.toHaveBeenCalled();
});

test("product loading errors have a retry action", () => {
  const onRetry = jest.fn();
  render(<ServiceConsumption {...props} error="Unable to load products." onRetry={onRetry} />);
  expect(screen.getByRole("alert").textContent).toContain("Unable to load products.");
  fireEvent.click(screen.getByRole("button", { name: "Retry" }));
  expect(onRetry).toHaveBeenCalledTimes(1);
});

test('typed 18 ml and fractional quantities retain the configured unit without a quantity dropdown', () => {
  const Stateful = () => {
    const [rows, setRows] = useState([{ itemId: 7, name: product.name, unit: 'ml', sizeUsed: 15 }]);
    return <ServiceConsumption {...props} products={[{ ...product, totalSize: 60 }]} rows={rows} onChange={setRows} />;
  };
  render(<Stateful />);
  const typed = screen.getByRole('spinbutton', { name: /Custom quantity of Colour cream/ });
  expect(screen.queryByRole('combobox', { name: /Quantity of Colour cream/ })).toBeNull();
  fireEvent.change(typed, { target: { value: '18' } });
  expect(typed.value).toBe('18');
  fireEvent.change(typed, { target: { value: '18.5' } });
  expect(typed.value).toBe('18.5');
  fireEvent.change(typed, { target: { value: '30' } });
  expect(typed.value).toBe('30');
  expect(typed.max).toBe('60');
});
