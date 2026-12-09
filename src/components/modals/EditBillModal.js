import { useEffect, useState } from "react";
import Modal from "react-modal";
import toast from "react-hot-toast";
import { consumptionGroups } from "../../utils/productConsumption";
import ServiceDiscountInput from "../ServiceDiscountInput";
import { SERVICE_DISCOUNT_INPUT_ENABLED } from "../../utils/featureFlags";
import OverallDiscountInput from "../OverallDiscountInput";
import ProductDiscountInput from '../ProductDiscountInput';
import { bulkProductDiscount, hydrateProductDiscount, setProductDiscount, rebaseProductDiscount, productTotals, productDiscountEnabled, productPayload, productDraft } from '../../utils/productDiscount';
import { bulkDiscount, setServiceDiscount, rebaseServiceDiscount, v2Financials } from "../../utils/serviceDiscount";
import { hydrateServiceDiscount, serializeServiceDiscount, serviceDiscountAmounts, validServiceDiscount } from "../../utils/serviceDiscount";
import {
  formatDateToFull,
  formatValue,
  getApiCall,
  handleProductAndServiceGst,
  postApiData,
} from "../../utils/services";

const PAYMENT_METHODS = ["Cash", "Upi", "Card", "Online", "Pending"];

const inputClass =
  "w-full min-w-0 bg-gray-50 border border-primaryGray text-black text-sm rounded-[10px] py-[10px] px-[15px] disabled:opacity-60";
const labelClass = "text-xs uppercase tracking-wide text-gray-500";

// CRM service rows show `miniSubcategory || name`; edit whichever one the bill
// actually prints.
const nameKeyFor = (row) => (row?.miniSubcategory ? "miniSubcategory" : "name");

const ConsumptionSummary = ({ rows, label }) => (
  <section aria-label={label} className="rounded-lg border border-lightGray bg-gray-50 p-3 text-gray-900">
    <h3 className="mb-2 text-left text-sm font-semibold">Professional products consumed</h3>
    <ul className="space-y-2 text-sm">
      {rows.map((product, index) => <li key={`${product.itemId}-${index}`} className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <span className="min-w-0 break-words">{product.name}</span>
        <span className="whitespace-nowrap font-medium">{product.sizeUsed} {product.unit}</span>
      </li>)}
    </ul>
  </section>
);

// appointmentDate holds the salon's wall-clock time labelled UTC (a 3 PM
// booking is "...T15:00:00.000Z"), the same way BookAppointment builds it, so
// the date and time are read and written straight from the ISO string.
const splitAppointmentDate = (value) => {
  const iso = value ? new Date(value).toISOString() : "";
  return { date: iso.slice(0, 10), time: iso.slice(11, 16) };
};
// Today's date in the browser's (salon's) time zone, as YYYY-MM-DD.
const todayLocal = () => new Date().toLocaleDateString("en-CA");

// Owner-only correction of a completed CRM bill. The totals are worked out the
// same way booking/editing an appointment does (bookAppointment,
// EditAppointmentSalon/Edit.js), so the printed bill reads exactly as if it had
// been booked with these values.
const EditBillModal = ({ appointment, onClose, onSaved }) => {
  const isOpen = Boolean(appointment);
  const [customerName, setCustomerName] = useState("");
  const [services, setServices] = useState([]);
  const [products, setProducts] = useState([]);
  const [discountPer, setDiscountPer] = useState(0);
  const [overallDiscountType, setOverallDiscountType] = useState('percentage');
  const [overallProductDiscountType, setOverallProductDiscountType] = useState('percentage');
  const [overallProductDiscountValue, setOverallProductDiscountValue] = useState(0);
  const [productDiscountVersion, setProductDiscountVersion] = useState();
  const isV2 = appointment?.discountCalculationVersion === 2;
  const [payments, setPayments] = useState([]);
  const [staffData, setStaffData] = useState([]);
  const [saving, setSaving] = useState(false);
  const [billDate, setBillDate] = useState("");
  const [billTime, setBillTime] = useState("");

  useEffect(() => {
    if (!appointment) return;
    const { date, time } = splitAppointmentDate(appointment.appointmentDate);
    setBillDate(date);
    setBillTime(time);
    const rows = appointment.services || [];
    const subTotal = rows.reduce((acc, s) => acc + (Number(s.price) || 0), 0);
    setCustomerName(appointment.customer?.name || "");
    setServices(
      rows.map((s) => ({
        ...hydrateServiceDiscount(s),
        nameKey: nameKeyFor(s),
        staffName: s.staffName || s.satffName || "",
      }))
    );
    setProducts((appointment.products || []).map(hydrateProductDiscount));
    setOverallProductDiscountType(appointment.overallProductDiscountType || 'percentage');
    setOverallProductDiscountValue(appointment.overallProductDiscountValue || 0);
    setProductDiscountVersion(appointment.productDiscountCalculationVersion);
    setDiscountPer(
      appointment.discountCalculationVersion === 2 ? appointment.overallDiscountValue || 0 : appointment.discountPercentage ??
        (subTotal ? formatValue(((appointment.discount || 0) * 100) / subTotal) : 0)
    );
    setOverallDiscountType(appointment.overallDiscountType || 'percentage');
    const stored = appointment.paymentMethod || [];
    setPayments(
      stored.length
        ? stored.map((m) => ({ name: m.name, amount: m.amount || 0 }))
        : PAYMENT_METHODS.map((name) => ({ name, amount: 0 }))
    );
  }, [appointment]);

  useEffect(() => {
    if (!isOpen) return;
    getApiCall("owner/getStaff", (res) => setStaffData(res || []), () => {});
  }, [isOpen]);

  if (!appointment) return null;
  const unassignedConsumption = consumptionGroups({ ...appointment, services }).find((group) => group.key === "unassigned");

  // Active staff, plus whoever is already on the bill so the pick still shows
  // even if that person has since been switched off.
  const staffOptions = staffData.filter((s) => s.isActive);
  [...services, ...products].forEach((row) => {
    if (row.staffId && !staffOptions.some((s) => s._id === row.staffId)) {
      staffOptions.push({ _id: row.staffId, name: row.staffName || row.satffName || "Previous staff" });
    }
  });

  const updateService = (index, patch) => setServices(prev => prev.map((row, i) => {
    if (i !== index) return row;
    if (!isV2) return { ...row, ...patch };
    if (patch.serviceDiscountPercentage !== undefined) return setServiceDiscount(row, 'percentage', patch.serviceDiscountPercentage);
    if (patch.serviceDiscountAmount !== undefined) return setServiceDiscount(row, 'fixed', patch.serviceDiscountAmount);
    if (patch.price !== undefined) return rebaseServiceDiscount(row, { price: Math.max(0, Number(patch.price) || 0) });
    return { ...row, ...patch };
  }));
  const applyOverallDiscount = (type, value) => {
    try {
      setServices(bulkDiscount(services, type, value));
      setOverallDiscountType(type); setDiscountPer(value);
    } catch (error) { toast.error(error.message); }
  };
  const updateProduct = (index, patch) => setProducts(previous => previous.map((row, i) => {
    if (i !== index) return row;
    if (patch.productDiscountPercentage !== undefined) return setProductDiscount(productDraft(row), 'percentage', patch.productDiscountPercentage);
    if (patch.productRowDiscount !== undefined) return setProductDiscount(productDraft(row), 'fixed', patch.productRowDiscount);
    if (patch.price !== undefined && row.productDiscountCalculationVersion === 1) return rebaseProductDiscount(row, { price: patch.price });
    return { ...row, ...patch };
  }));
  const applyOverallProductDiscount = (type, value) => {
    try {
      setProducts(bulkProductDiscount(products.map(productDraft), type, value));
      setProductDiscountVersion(1); setOverallProductDiscountType(type); setOverallProductDiscountValue(value);
    } catch (error) { toast.error(error.message); }
  };
  const staffPatch = (staffId) => ({
    staffId,
    staffName: staffOptions.find((s) => s._id === staffId)?.name || "",
  });

  const gstApplied = isV2 ? appointment.serviceGstExclusive ?? localStorage.getItem("gstApplied") === "true" : localStorage.getItem("gstApplied") === "true";
  const productOptions = { overallProductDiscountType, overallProductDiscountValue: Number(overallProductDiscountValue) || 0, productDiscountCalculationVersion: productDiscountVersion };
  const billDateTime = `${billDate || splitAppointmentDate(appointment.appointmentDate).date}T${billTime || '00:00'}:00.000Z`;
  const v2 = isV2 ? v2Financials(services, products, billDateTime, gstApplied, overallDiscountType, discountPer, productOptions) : null;
  const productFin = productDiscountEnabled({ ...productOptions, products }) ? productTotals(products, billDateTime, productOptions) : null;
  const subTotalServices = services.reduce((acc, s) => acc + serviceDiscountAmounts(s).net, 0);
  const grossServices = isV2 ? v2.subTotal : services.reduce((acc, s) => acc + (Number(s.price) || 0), 0);
  const lineDiscount = isV2 ? v2.discount : services.reduce((acc, s) => acc + serviceDiscountAmounts(s).amount, 0);
  const serviceDiscount = isV2 ? 0 : Math.floor(subTotalServices * ((Number(discountPer) || 0) / 100));
  const totalService = formatValue(subTotalServices - serviceDiscount || 0);
  const serviceGst = isV2 ? v2.serviceGst : gstApplied ? formatValue(totalService * 0.05) : 0;
  const serviceTotal = isV2 ? v2.serviceTotal : Math.round(totalService + serviceGst);
  const productTotal = productFin ? productFin.productTotal : products.reduce(
    (acc, p) => acc + (Number(p.price) || 0) * (Number(p.quantity) || 0),
    0
  );
  const total = Math.round(serviceTotal + productTotal);

  const otherPayments = [
    { name: "Membership Used", amount: appointment.membershipCreditUsed || 0 },
    { name: "Advance Used", amount: appointment.advanceUsed || 0 },
    { name: "Cashback Used", amount: appointment.cashbackUsed || 0 },
  ].filter((m) => m.amount > 0);
  const paid =
    payments.reduce((acc, m) => acc + (Number(m.amount) || 0), 0) +
    otherPayments.reduce((acc, m) => acc + m.amount, 0);
  const remaining = formatValue(total - paid);

  // Only send a new date when the owner actually changed it, so the stored
  // value (with its seconds) is never rewritten by an unrelated edit.
  const original = splitAppointmentDate(appointment.appointmentDate);
  const dateChanged = billDate !== original.date || billTime !== original.time;
  const appointmentDate = dateChanged
    ? `${billDate}T${billTime}:00.000Z`
    : appointment.appointmentDate;

  const handleSave = () => {
    if (!billDate || !billTime) return toast.error("Choose the bill date and time");
    if (dateChanged && billDate > todayLocal()) {
      return toast.error("A completed bill can't be dated after today");
    }
    if (!customerName.trim()) return toast.error("Client name is required");
    if (services.some((s) => !String(s[s.nameKey] || "").trim())) {
      return toast.error("Every service needs a name");
    }
    if ([...services, ...products].some((r) => r.price === "" || !(Number(r.price) >= 0))) {
      return toast.error("Enter a valid price for every item");
    }
    if (services.some(s => !validServiceDiscount(s))) return toast.error("Service discounts must be between 0 and 100%.");
    const discount = Number(discountPer);
    if (!(discount >= 0 && ((isV2 && overallDiscountType === 'fixed') || discount <= 100))) return toast.error("Invalid discount");
    if (payments.some((m) => !(Number(m.amount) >= 0))) return toast.error("Payment amounts can't be negative");
    if (Math.abs(remaining) > 0.01) {
      return toast.error(
        remaining > 0
          ? `₹${remaining} of the bill isn't assigned to a payment method`
          : `Payments are ₹${-remaining} more than the bill`
      );
    }

    // GST rates depend on the bill date, so split it using the (new) date.
    const split = handleProductAndServiceGst(totalService, products, appointmentDate);
    const data = {
      id: appointment._id,
      ...(dateChanged && { appointmentDate }),
      customerName: customerName.trim(),
      services: services.map(({ nameKey, ...s }) => serializeServiceDiscount(s)),
      products: split.updatedProducts.map((p) => ({ ...p, price: Number(p.price) })),
      subTotal: subTotalServices,
      discount: serviceDiscount,
      discountPercentage: discount,
      serviceSubTotal: split.serviceSubTotal || 0,
      serviceGst: split.serviceGst || 0,
      serviceTotal: split.serviceTotal || 0,
      productGst: split.productGstTotal || 0,
      productSubTotal: split.productBaseAmountTotal || 0,
      productTotal: split.productTotal || 0,
      total,
      ...(v2 || {}),
      ...(productFin ? productPayload({ ...productFin, totalDiscount: (isV2 ? v2.discount : serviceDiscount) + productFin.productDiscount }) : {}),
      paymentMethod: payments.map((m) => ({ name: m.name, amount: Number(m.amount) || 0 })),
    };

    setSaving(true);
    postApiData(
      "appointment/editAppointmentBill",
      data,
      () => {
        setSaving(false);
        toast.success("Bill updated");
        onSaved?.();
      },
      (error) => {
        setSaving(false);
        toast.error(error?.response?.data?.message || "Could not update the bill");
      }
    );
  };

  const renderStaffSelect = (value, onChange) => (
    <select className={inputClass} value={value || ""} onChange={(e) => onChange(e.target.value)}>
      <option value="">Choose staff</option>
      {staffOptions.map((s) => (
        <option key={s._id} value={s._id}>
          {s.name}
        </option>
      ))}
    </select>
  );

  const summary = [
    { label: "Services", value: formatValue(grossServices) },
    (isV2 || lineDiscount > 0) && { label: isV2 ? "Actual total discount" : "Service discounts", value: formatValue(lineDiscount), minus: true },
    !isV2 && { label: "Discount", value: serviceDiscount, minus: true },
    gstApplied && { label: "Service GST", value: formatValue(serviceGst) },
    { label: "Service Total", value: serviceTotal },
    productFin && { label: 'Original products', value: productFin.productGrossSubtotal },
    productFin && { label: 'Product discounts', value: productFin.productDiscount, minus: true },
    products.length > 0 && { label: "Products", value: formatValue(productTotal) },
    { label: "Bill Total", value: total, strong: true },
  ].filter(Boolean);

  return (
    <Modal
      isOpen={isOpen}
      onRequestClose={saving ? undefined : onClose}
      className="w-[92%] sm:w-[85%] lg:w-[70%] relative top-[5%] z-30 mx-auto"
      contentLabel="Edit Bill"
      style={{
        content: {
          height: "fit-content",
          maxHeight: "90dvh",
          overflowY: "auto",
          border: "1px solid #ccc",
          borderRadius: "8px",
          boxShadow: "0 0 10px rgba(0, 0, 0, 0.1)",
          backgroundColor: "#fff",
          padding: "20px",
        },
        overlay: { backgroundColor: "rgba(0, 0, 0, 0.3)" },
      }}
    >
      <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-1 mb-5">
        <h1 className="text-2xl text-black text-start">Edit Bill</h1>
        <p className="text-sm text-gray-500">
          {appointment.invoiceId ? `Invoice ${appointment.invoiceId} · ` : ""}
          {formatDateToFull(appointment.appointmentDate)}
        </p>
      </div>

      <section className="grid grid-cols-1 sm:grid-cols-2 gap-3 mb-6">
        <label className="flex flex-col gap-1">
          <span className={labelClass}>Client Name</span>
          <input className={inputClass} value={customerName} onChange={(e) => setCustomerName(e.target.value)} />
        </label>
        <label className="flex flex-col gap-1">
          <span className={labelClass}>Mobile No.</span>
          <input className={inputClass} value={appointment.customer?.phoneNumber || ""} disabled />
        </label>
        <label className="flex flex-col gap-1">
          <span className={labelClass}>Bill Date</span>
          <input
            type="date"
            className={inputClass}
            value={billDate}
            max={todayLocal()}
            onChange={(e) => setBillDate(e.target.value)}
          />
        </label>
        <label className="flex flex-col gap-1">
          <span className={labelClass}>Time</span>
          <input
            type="time"
            className={inputClass}
            value={billTime}
            onChange={(e) => setBillTime(e.target.value)}
          />
        </label>
        {dateChanged && (
          <p className="sm:col-span-2 text-sm text-amber-600">
            Moving this bill to another date moves its sales, GST and staff
            totals to that date in reports. The invoice number and the PDF
            already sent stay the same.
          </p>
        )}
      </section>

      <h2 className="text-start text-base font-semibold text-black mb-2">Services</h2>
      <div className="flex flex-col gap-3 mb-6">
        {services.map((row, i) => (
          <div
            key={i}
            className={`grid grid-cols-1 ${SERVICE_DISCOUNT_INPUT_ENABLED ? "sm:grid-cols-[minmax(0,2fr)_minmax(0,1.5fr)_minmax(0,1fr)_minmax(0,1fr)]" : "sm:grid-cols-[minmax(0,2fr)_minmax(0,1.5fr)_minmax(0,1fr)]"} gap-2 rounded-xl border border-gray-200 p-3`}
          >
            <label className="flex flex-col gap-1">
              <span className={labelClass}>Service</span>
              <input
                className={inputClass}
                value={row[row.nameKey] || ""}
                onChange={(e) => updateService(i, { [row.nameKey]: e.target.value })}
              />
            </label>
            <label className="flex flex-col gap-1">
              <span className={labelClass}>Staff</span>
              {renderStaffSelect(row.staffId, (id) => updateService(i, staffPatch(id)))}
            </label>
            <label className="flex flex-col gap-1">
              <span className={labelClass}>Price</span>
              <input
                type="number"
                min="0"
                className={inputClass}
                value={row.price}
                onChange={(e) => updateService(i, { price: e.target.value })}
              />
            </label>
            <ServiceDiscountInput line={row} inputClassName="!h-[42px]" onChange={value => updateService(i, { serviceDiscountPercentage: value })} onAmountChange={isV2 ? value => updateService(i, { serviceDiscountAmount: value }) : undefined} />
            {row.productConsumption?.length > 0 && <div className={SERVICE_DISCOUNT_INPUT_ENABLED ? "sm:col-span-4" : "sm:col-span-3"}>
              <ConsumptionSummary rows={row.productConsumption} label={`Products consumed for ${row[row.nameKey] || `Service ${i + 1}`}`} />
            </div>}
          </div>
        ))}
      </div>

      {unassignedConsumption && <div className="mb-6">
        <h2 className="mb-2 text-left text-base font-semibold text-black">Earlier consumption (service not recorded)</h2>
        <ConsumptionSummary rows={unassignedConsumption.rows} label="Earlier consumption without a recorded service" />
      </div>}

      {products.length > 0 && (
        <>
          <h2 className="text-start text-base font-semibold text-black mb-1">Products</h2>
          <p className="text-xs text-gray-500 mb-2">
            Quantity is locked because stock was already deducted when the bill was completed.
          </p>
          <div className="flex flex-col gap-3 mb-6">
            {products.map((row, i) => (
              <div
                key={i}
                className="grid grid-cols-1 sm:grid-cols-[minmax(0,1.5fr)_minmax(0,.5fr)_minmax(0,1fr)_minmax(0,.8fr)_minmax(0,1.5fr)] gap-2 rounded-xl border border-gray-200 p-3"
              >
                <label className="flex flex-col gap-1">
                  <span className={labelClass}>Product</span>
                  <input className={inputClass} value={row.name || ""} disabled />
                </label>
                <label className="flex flex-col gap-1">
                  <span className={labelClass}>Qty (units sold)</span>
                  <input className={inputClass} value={row.quantity ?? ""} disabled />
                </label>
                <label className="flex flex-col gap-1">
                  <span className={labelClass}>Staff</span>
                  {renderStaffSelect(row.staffId, (id) => updateProduct(i, staffPatch(id)))}
                </label>
                <label className="flex flex-col gap-1">
                  <span className={labelClass}>Price (each)</span>
                  <input
                    type="number"
                    min="0"
                    className={inputClass}
                    value={row.price}
                    onChange={(e) => updateProduct(i, { price: e.target.value })}
                  />
                </label>
                <ProductDiscountInput line={row} inputClassName="!h-[42px]"
                  onChange={(type, value) => updateProduct(i, { [type === 'fixed' ? 'productRowDiscount' : 'productDiscountPercentage']: value })} />
              </div>
            ))}
          </div>
        </>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 mb-6">
        <section>
          {isV2 ? <OverallDiscountInput type={overallDiscountType} value={discountPer} onChange={applyOverallDiscount} /> : <label className="flex flex-col gap-1 mb-4 max-w-[200px]">
            <span className={labelClass}>Service Discount (%)</span>
            <input
              type="number"
              min="0"
              max="100"
              className={inputClass}
              value={discountPer}
              onChange={(e) => setDiscountPer(e.target.value)}
            />
          </label>}
          {products.length > 0 && <OverallDiscountInput label="Overall products discount" ariaPrefix="Overall products discount"
            type={overallProductDiscountType} value={overallProductDiscountValue} onChange={applyOverallProductDiscount} />}
          <dl className="rounded-xl bg-gray-50 p-4 text-sm flex flex-col gap-2">
            {summary.map((row) => (
              <div key={row.label} className={`flex justify-between ${row.strong ? "font-semibold text-black border-t border-gray-200 pt-2" : "text-gray-700"}`}>
                <dt>{row.label}</dt>
                <dd>{row.minus ? "− " : ""}₹{row.value}</dd>
              </div>
            ))}
          </dl>
        </section>

        <section>
          <h2 className="text-start text-base font-semibold text-black mb-2">Payment</h2>
          <div className="grid grid-cols-2 gap-2">
            {payments.map((m, i) => (
              <label key={m.name} className="flex flex-col gap-1">
                <span className={labelClass}>{m.name}</span>
                <input
                  type="number"
                  min="0"
                  className={inputClass}
                  value={m.amount}
                  onChange={(e) =>
                    setPayments((prev) => prev.map((p, idx) => (idx === i ? { ...p, amount: e.target.value } : p)))
                  }
                />
              </label>
            ))}
          </div>
          {otherPayments.length > 0 && (
            <ul className="mt-3 text-xs text-gray-500 flex flex-col gap-1">
              {otherPayments.map((m) => (
                <li key={m.name} className="flex justify-between">
                  <span>{m.name} (not editable here)</span>
                  <span>₹{m.amount}</span>
                </li>
              ))}
            </ul>
          )}
          <p
            className={`mt-3 text-sm font-medium ${Math.abs(remaining) > 0.01 ? "text-red-600" : "text-secondaryGreen"}`}
            aria-live="polite"
          >
            {Math.abs(remaining) <= 0.01
              ? "Payments match the bill total"
              : remaining > 0
              ? `₹${remaining} still to assign`
              : `₹${-remaining} more than the bill`}
          </p>
        </section>
      </div>

      <div className="flex items-center justify-end gap-4">
        <button
          className="rounded-[5px] w-[120px] text-sm border border-ternary text-ternary py-[5px] px-[24px]"
          onClick={onClose}
          disabled={saving}
        >
          Cancel
        </button>
        <button
          className="rounded-[5px] w-[120px] border border-transparent text-sm text-white bg-ternary py-[5px] px-[24px] disabled:opacity-60"
          onClick={handleSave}
          disabled={saving}
        >
          {saving ? "Saving..." : "Save"}
        </button>
      </div>
    </Modal>
  );
};

export default EditBillModal;
