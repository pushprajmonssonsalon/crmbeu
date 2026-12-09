import { useEffect, useState, useRef } from "react";
import { useLocation } from "react-router";
import { calculateGst, calculateProductGst, formatDateToFull, formatValue, getApiCall, postApiData } from "../../utils/services";
import { billMembershipDetails } from "../../utils/billMembership";
import { useReactToPrint } from "react-to-print";
import 'jspdf-autotable';
import salonLogo from "../../images/logo2.png";


const AppointmentBills = () => {
  const location = useLocation();
  const contentToPrint = useRef(null);

  const [parlorDetails, setParlorDetails] = useState([]);
  const [staffData, setStaffData] = useState([]);
  useEffect(() => {
    getApiCall(
      "owner/getStaff",
      (res) => {
        setStaffData(res);
      },
      (error) => {

      }
    );
  }, []);


  const data = location.state;
  const [currentMemberships, setCurrentMemberships] = useState([]);
  const membershipDetails = billMembershipDetails(data, currentMemberships);
  const savedMembership = billMembershipDetails(data);
  const needsMembershipLookup = data?.membershipCreditUsed > 0 &&
    (savedMembership.creditsLeft == null || !savedMembership.name || savedMembership.amount == null);
  const membershipPhone = data?.customer?.phoneNumber;
  const membershipId = data?.membershipId;
  useEffect(() => {
    let active = true;
    setCurrentMemberships([]);
    if (needsMembershipLookup && membershipPhone && membershipId) {
      postApiData("membership/getActiveMembershipOfUser", { phoneNumber: membershipPhone },
        response => { if (active) setCurrentMemberships(response?.[0]?.activeMembership || []); },
        () => {});
    }
    return () => { active = false; };
  }, [needsMembershipLookup, membershipPhone, membershipId]);


  const otherMethod = [
    {
      name: "Membership Used",
      amount: data?.membershipCreditUsed || 0,
    },
    {
      name: "Advance Used",
      amount: data?.advanceUsed || 0,
    },
    {
      name: "Cashback Used",
      amount: data?.cashbackUsed || 0,
    },
  ]
  const paymentMethodsValue = [...data?.paymentMethod, ...otherMethod]?.filter((item) => item.amount > 0);

  // App bookings are charged `appPrice`; the `price` on those same rows is the
  // walk-in rate and must never drive an app receipt. CRM bookings only carry
  // `price`.
  const isAppBooking = data?.appointmentType === "app";
  const isDiscountV2 = data?.discountCalculationVersion === 2;
  const serviceRowHasDiscount = row => Number(row.serviceRowDiscount ?? row.serviceDiscountAmount ?? ((Number(row.price) || 0) * (Number(row.serviceDiscountPercentage) || 0) / 100)) > 0;
  const productRowHasDiscount = row => Number(row.productRowDiscount ?? ((Number(row.productDiscountAmount) || 0) * (Number(row.quantity) || 0))) > 0;
  const showServiceDiscountColumn = (data.services || []).some(serviceRowHasDiscount);
  const showProductDiscountColumn = (data.products || []).some(productRowHasDiscount);
  const hasServiceDiscount = Number(data.discount || 0) > 0 || showServiceDiscountColumn;
  const hasProductDiscount = Number(data.productDiscount || 0) > 0 || showProductDiscountColumn;
  const getServiceRate = (service) => {
    const rate = isAppBooking
      ? service?.appPrice ?? service?.price
      : service?.price;
    return parseFloat(rate) || 0;
  };

  const serviceTotal = isDiscountV2 ? data.subTotal : data.services.reduce((accumulator, service) => {
    return accumulator + getServiceRate(service);
  }, 0);
  const checkZero = (value1, value2) => {
    if (value1 === 0) return value1;
    if (!value1) return value2
    return value1
  }


  const productTotalPrice = data.productDiscountCalculationVersion === 1 ? data.productTotal : data.products.reduce(
    (accumulator, { price, quantity }) => {
      return accumulator + parseInt(quantity) * parseFloat(price);
    },
    0
  );

  const serviceDiscount = data.discount || 0;
  const serviceTaxable = checkZero(data?.serviceSubTotal, serviceTotal - parseFloat(serviceDiscount || 0));
  const { baseAmount, finalAmount, gstAmount } = calculateGst(serviceTaxable, data?.appointmentDate)
  // An app booking was charged `total`: appPrice plus each service's own GST
  // rate, floored at booking time. Re-deriving that from the CRM's
  // date/localStorage GST rules would print a figure the customer was never
  // charged, so use the stored amount and let GST absorb the sub-rupee
  // flooring - exactly what the WhatsApp invoice does.
  // Products are backed out first so their value cannot land in the service GST
  // line, where it would also be double counted against productGst below. The
  // app cannot sell products, so this is normally a no-op.
  const appServiceTotal = formatValue(Number(data?.total || 0) - productTotalPrice);
  // The taxable value is the list price less the in-app membership discount,
  // which is what GST was actually charged on. Without the discount the taxable
  // base equals the total and the GST line prints 0. A non-member's discount is
  // 0, so this is unchanged for them.
  const appServiceSubTotal = formatValue(Math.min(serviceTotal - serviceDiscount, appServiceTotal));
  const appServiceGst = formatValue(appServiceTotal - appServiceSubTotal);

  let serviceSubTotal = isAppBooking
    ? appServiceSubTotal
    : checkZero(data?.serviceSubTotal, baseAmount || 0);
  const serviceGst = isAppBooking
    ? appServiceGst
    : checkZero(data?.serviceGst, gstAmount);
  const serviceFinalAmount = isAppBooking
    ? appServiceTotal
    : checkZero(data?.serviceTotal, finalAmount || 0);

  const productSubTotal = data.productDiscountCalculationVersion === 1 ? data.productSubTotal : data?.productSubTotal ? data?.productSubTotal : formatValue(productTotalPrice / 1.18);
  const productGstTotal = data.productDiscountCalculationVersion === 1 ? data.productGst : data?.productGst ? data?.productGst : formatValue((productSubTotal * 0.18));
  // const paytax = Math.ceil(data.total / 1.05);
  const productFinalPayable = productTotalPrice

  // const taxableTotalamountPay = Math.ceil((paytax + GST + SGST).toFixed());
  useEffect(() => {
    getApiCall(
      "parlor/getParlorDetail",
      (resp) => {

        setParlorDetails(resp);
        // parlorDetails(resp);
      },
      (error) => {

      }
    );
  }, []);

  // const GST = (paytax * 9) / 100;
  // const SGST = (paytax * 9) / 100;

  // const totalPayableAmount =
  //   Math.ceil(serviceTaxable / 1.05) +
  //   Math.ceil(productTotalPrice / 1.05) +
  //   (productTotalPrice - Math.ceil(productTotalPrice / 1.05)) +
  //   (serviceTaxable - Math.ceil(serviceTaxable / 1.05));
  // console.log(serviceFinalAmount,productFinalPayable,"total")
  const totalPayableAmount = Math.round(serviceFinalAmount + productFinalPayable)


  const handlePrint = useReactToPrint({
    documentTitle: "Apointment Bill",

    removeAfterPrint: true,
  });
  console.log("data-", data.services);
  return (
    <>
      <div
        className="px-5 py-4 flex flex-col w-full mx-auto"
        ref={contentToPrint}
      >
        <div className=" bg-white mb-5  flex h-full justify-center items-center">
          <img
            src={salonLogo}
            alt=""
            className="h-[100px] w-[150px]    text-white"
          />
        </div>
        <div className="flex relative items-center border-b-2 border-dotted border-black">

          <div className="mx-auto">
            <h1 className="text-center text-2xl font-bold text-black mb-4">
              {parlorDetails?.name === "Smart Salon" ? `Pro Plus Smart Salon` : parlorDetails?.name}
            </h1>
            <h2 className="text-lg font-semibold text-black">
              {parlorDetails.address}
            </h2>
            <h2 className="text-lg font-semibold text-black">
              {parlorDetails.address2}
            </h2>
            <h2 className="text-lg font-semibold text-black">
              {parlorDetails.stateName}
            </h2>
            <h2 className="text-lg font-bold text-black mb-2">
              Contact No. - {parlorDetails.contactNumber}
            </h2>
            <h2 className="text-lg font-bold text-black mb-2">
              GST No - {parlorDetails?.gstNumber}
            </h2>
          </div>
        </div>
        <div className="my-2 mx-4">
          <h1 className="text-center text-2xl font-bold text-black mb-4">
            TAX INVOICE
          </h1>


          <div className="grid grid-cols-2 gap-3">
            <div className="text-black font-medium">Invoice No:</div>
            <div className="text-black font-medium text-right">
              {data.invoiceId}
            </div>
            <div className="text-black font-medium">Date:</div>
            <div className="text-black font-medium text-right">
              {formatDateToFull(data.appointmentDate)}
            </div>
          </div>
        </div>
        {/* CUSTOMER DETAILS  */}
        <div className="mt-2">
          <h1 className="text-center text-2xl font-bold bg-black text-white mb-4 p-2">
            CUSTOMER DETAILS
          </h1>
          <div className="grid grid-cols-2 gap-3">
            <div className="text-black font-medium">Name:</div>
            <div className="text-black font-medium text-right">
              {data?.customer?.name}
            </div>
            <div className="text-black font-medium">Contact No:</div>
            <div className="text-black font-medium text-right">
              {data.customer.phoneNumber}
            </div>
            {data?.customer?.gstNumber && <><div className="text-black font-medium">GSTIN:</div>
              <div className="text-black font-medium text-right">
                {data.customer.gstNumber}
              </div></>}
          </div>
        </div>
        {/* Membership  */}
        {
          data?.membershipCreditUsed > 0 && (
            <div className="mt-2">
              <h1 className="text-center text-2xl font-bold bg-black text-white mb-4 p-2">
                MEMBERSHIP DETAILS
              </h1>
              <div className="grid grid-cols-2 gap-3">
                <div className="text-black font-medium">Name:</div>
                <div className="text-black font-medium text-right">
                  {membershipDetails.name || "Unavailable"}
                </div>
                <div className="text-black font-medium">Amount:</div>
                <div className="text-black font-medium text-right">
                  {membershipDetails.amount ?? "Unavailable"}
                </div>
                <div className="text-black font-medium">Coins Left{membershipDetails.currentBalance ? " (current)" : ""}:</div>
                <div className="text-black font-medium text-right">
                  {membershipDetails.creditsLeft ?? "Unavailable"}
                </div>
              </div>
            </div>
          )
        }
        {/* SERVICES */}
        <div className="mt-2">
          <h1 className="text-center text-2xl font-bold bg-black text-white mb-4 p-2">
            SERVICES
          </h1>
          <div className="table-responsive">
            <table>
              <thead>
                <tr>
                  <th class="text-bold text-black">ServiceName</th>
                  <th class="text-bold text-black">Category</th>
                  <th class="text-bold text-black">Rate</th>
                  {showServiceDiscountColumn && <th className="text-bold text-black">Discount</th>}
                  <th class="text-bold text-black">Net Rate</th>
                  {isDiscountV2 && <th className="text-bold text-black">Qty / Net Total</th>}
                  <th class="text-bold text-black">Employee Name</th>
                </tr>
              </thead>
              <tbody className="text-black font-medium">
                {data.services.map((item, index) => (
                  <tr key={index}>
                    <td>{item.miniSubcategory || item.name}</td>
                    <td>{item.category}</td>
                    <td>Rs.{isAppBooking ? getServiceRate(item) : item.serviceOriginalPrice ?? getServiceRate(item)}</td>
                    {showServiceDiscountColumn && <td>{serviceRowHasDiscount(item) ? <>{Number(item.serviceDiscountPercentage) > 0 && <>{Number(item.serviceDiscountPercentage)}% </>}(Rs.{Number(item.serviceDiscountAmount) || 0})</> : null}</td>}
                    <td>Rs.{getServiceRate(item)}</td>
                    {isDiscountV2 && <td>{item.quantity || 1} / Rs.{item.serviceRowTotal}</td>}
                    <td class="">
                      {staffData?.find(staff => staff._id === item.staffId)?.name || item.staffName || item.satffName || ""}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="grid grid-cols-2 gap-3 mt-2">
            <div className="text-black font-medium ">Service Total:</div>
            <div className="text-black font-medium text-right">
              Rs.{serviceTotal}
            </div>
          </div>
          {/* SERVICE DISCOUNT */}
          <div className="mt-2">
            <h1 className="text-center text-2xl font-bold bg-black text-white mb-4 p-2 ">
              {hasServiceDiscount ? 'SERVICE DISCOUNT' : 'SERVICE SUMMARY'}
            </h1>
            <div className="grid grid-cols-2 gap-3">
              {Number(data.discount || 0) > 0 && <><div className="text-black font-medium">Discount:</div>
              <div className="text-black font-medium text-right">
                Rs {data.discount}
              </div></>}
              <div className="text-black font-medium">Taxable Service:</div>
              <div className="text-black font-medium text-right">
                Rs {serviceSubTotal}
              </div>
              <div className="text-black font-medium">GST </div>
              <div className="text-black font-medium text-right">
                Rs {serviceGst}
              </div>

              <div className="text-black font-medium">Total:</div>
              <div className="text-black font-medium text-right">
                Rs {serviceFinalAmount}
              </div>
              <div className="text-black font-medium">Membership Credit Used:</div>
              <div className="text-black font-medium text-right">
                - Rs {data.membershipCreditUsed}
              </div>
            </div>
          </div>
        </div>
        {/* PRODUCTS */}
        {data?.products.length > 0 && (
          <div className="mt-2">
            <h1 className="text-center text-2xl font-bold bg-black text-white mb-4 p-2">
              PRODUCTS
            </h1>
            <div className="table-responsive">
              <table>
                <thead>
                  <tr className="text-black">
                    <th class="text-bold">Name</th>
                    <th class="text-bold">Brand</th>
                    <th class="text-bold">Rate</th>
                    {showProductDiscountColumn && <><th className="text-bold">Original Rate</th><th className="text-bold">Discount</th></>}
                    <th class="text-bold">Gst</th>
                    <th class="text-bold">QTY</th>
                    <th class="text-bold">Staff</th>
                    <th class="text-bold">Total</th>
                  </tr>
                </thead>
                <tbody>
                  {data?.products.map((item, index) => {
                    // 
                    const totalPrice = item.productDiscountCalculationVersion === 1 ? item.productRowTotal : item.quantity * item.price;
                    const { prodBaseAmount, prodGstAmount } = calculateProductGst(item.price)
                    const rate = item.productDiscountCalculationVersion === 1 ? item.baseAmount : item?.baseAmount || prodBaseAmount || 0;
                    const gstAmount = item.productDiscountCalculationVersion === 1 ? item.gstAmount : item?.gstAmount || prodGstAmount || 0;
                    return (
                      <tr className="text-black font-semibold">
                        <td>{item.name}</td>
                        <td>{item.brand}</td>
                        <td>Rs.{rate}</td>
                        {showProductDiscountColumn && <><td>Rs.{item.productOriginalPrice ?? item.price}</td><td>{productRowHasDiscount(item) ? <>{Number(item.productDiscountPercentage) > 0 && <>{Number(Number(item.productDiscountPercentage).toFixed(6))}% </>}(Rs.{item.productRowDiscount || 0})</> : null}</td></>}
                        <td>Rs.{gstAmount}</td>
                        <td>{item.quantity}</td>
                        <td class="">
                          {staffData
                            ?.filter((staff) => staff._id === item.staffId)
                            ?.map((data) => (
                              <span>{data.name}</span>
                            ))}
                        </td>
                        <td class="text-end">{totalPrice}</td>
                      </tr>
                    );
                  })}

                </tbody>
              </table>
            </div>

            {/* PRODUCT DISCOUNT  */}
            <div className="mt-2">
              <h1 className="text-center text-2xl font-bold bg-black text-white mb-4 p-2">
                {hasProductDiscount ? 'PRODUCT DISCOUNT' : 'PRODUCT SUMMARY'}
              </h1>
              <div className="grid grid-cols-2 gap-3">
                {Number(data.productDiscount || 0) > 0 && <><div className="text-black font-medium">Original products:</div><div className="text-black font-medium text-right">Rs {data.productGrossSubtotal}</div>
                  <div className="text-black font-medium">Product discounts:</div><div className="text-black font-medium text-right">Rs {data.productDiscount}</div></>}
                <div className="text-black font-medium">Taxable Products:</div>
                <div className="text-black font-medium text-right">
                  Rs {productSubTotal}
                </div>
                <div className="text-black font-medium">GST </div>
                <div className="text-black font-medium text-right">
                  Rs {productGstTotal}
                </div>

                <div className="text-black font-medium">Total:</div>
                <div className="text-black font-medium text-right">
                  Rs {productTotalPrice}
                </div>
              </div>
            </div>
          </div>
        )}

        {/* PAYMENT DETIALS  */}
        <div className="my-2 ">
          <h1 className="text-center text-2xl font-bold bg-black text-white mb-4 p-2">
            PAYMENT DETAILS
          </h1>
          <div className="grid grid-cols-2 gap-3 mb-3">
            <div className="text-black font-medium">Net Payable Amount:</div>
            <div className="text-black font-medium text-right">
              Rs {totalPayableAmount}
            </div>
          </div>
          <div className="table-responsive">
            <table>
              <thead>
                <tr className="text-black">
                  <th>Payment Options</th>
                  <th>Amount</th>
                </tr>
              </thead>
              <tbody>
                {paymentMethodsValue.map((item, index) => {

                  return (
                    <tr className="text-black font-medium">
                      <td>{item.name}</td>
                      <td>{item.amount}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <div className="grid grid-cols-2 gap-3 my-3 text-lg">
            <div className="text-black font-semibold">Total Bill Value:</div>
            <div className="text-black font-semibold text-right">
              Rs {data?.total}
            </div>
          </div>
        </div>
        <div className="mt-2 border-t-2 border-black border-dotted">
          <h1 className="text-center text-lg font-bold  text-black mb-4">
            *** THANK YOU ***
          </h1>
          <h1 className="text-center text-lg font-bold  text-black mb-4">
            We Look Forward to Your Next Visit
          </h1>
          <h1 className="text-center text-lg font-bold  text-black mb-4">
            Now Shop Your Favorite Home Care
          </h1>
          <h1 className="text-center text-lg font-bold  text-black mb-4">
            Products at https://prosaloncart.com/
          </h1>
        </div>
      </div>
      <button
        onClick={() => {
          handlePrint(null, () => contentToPrint.current);
          // handleChange(contentToPrint.current);
        }}
        className="w-full bg-green-600 text-white my-4"
      >
        PRINT
      </button>
    </>
  );
};

export default AppointmentBills;
