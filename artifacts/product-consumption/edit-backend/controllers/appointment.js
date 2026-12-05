const professionalConsumption = require("./appointmentConsumption");
const AppointmentModel = require("../models/appointment");
const UserModel = require("../models/user");
const parlorModel = require("../models/parlor");
const { isValidObjectId, default: mongoose } = require("mongoose");
const {
  getInvoiceNumber,
  mixNumberAndLetters,
} = require("../services/additionalService");
const { checkPaymentMethodTotal } = require("../services/appointment");
const {
  getStartDay,
  getEndDay,
  getISTTime,
} = require("../services/dateService");
const ParlorModel = require("../models/parlor");
const { default: axios } = require("axios");
const inventoryModel = require("../models/inventory");
const parlor = require("../models/parlor");
const { default: puppeteer } = require("puppeteer");
let ObjectId = mongoose.Types.ObjectId;
const path = require("path");
const { uploadFileToS3 } = require("../services/uploadService");
const fs = require("fs");
const {
  generateEmailTemplateForAppointmentInvoice,
} = require("../services/emailService");
const { debitAdvance, creditAdvance } = require("./advance");
const config = require("../config/config.js");
const {
  addLoyalityPoints,
  debitCashback,
  getRedeemableCashback,
  creditCashback,
  reverseLoyalityPoints,
} = require("./cashback.js");
const {
  sendWhatsAppUtilityMessage,
  sendWhatsAppUtilityMessageForMembership,
} = require("../services/msgService.js");
const MembershipSaleModel = require("../models/membershipSale.js");
const OwnerModel = require("../models/owner.js");
const { sendAppointmentNotification } = require("../services/notification.js");
const NotificationForAppointmentModel = require("../models/notificationForAppointment.js");
const SalonPaymentCredential = require("../models/salonPaymentCredential.js");
const { encrypt } = require("../utils/encryption-decryption.js");
const {
  getPlatformKeyId,
  getRazorpayForAppointment,
  getWebhookSecretForAppointment,
  getRefundParams,
  getRoutableLinkedAccount,
  getAppPaymentAccount,
  buildAppointmentTransfer,
  isRouteAppointment,
} = require("../services/razorpayRoute.js");
const {
  capturePayment,
  findSuccessfulOrderPayment,
} = require("../services/razorpayPayments.js");
const CashBackLog = require("../models/cashbackLogs");
const stableStringify = require("../utils/stableStringify");
const crypto = require("crypto");
const { verifyHmacSha256 } = require("../utils/webhookSignature");
const {
  buildFeedbackFieldsForCreate,
  rescheduleFeedback,
  cancelFeedback,
} = require("../services/feedbackService.js");
const {
  getActiveMembership,
  calculateMembershipDiscount,
} = require("../services/appMembership.js");

const updateLastVisitedDate = async (customerId, salonId, lastVisited) => {
  try {
    const customer = await UserModel.findById(customerId);
    if (!customer) return false;

    // Ensure salons array exists
    if (!Array.isArray(customer.salons)) {
      customer.salons = [];
    }

    // Find existing salon entry
    const salonIndex = customer.salons.findIndex(
      (salon) => salon.salonId.toString() === salonId.toString(),
    );

    if (salonIndex !== -1) {
      // If salon already exists in user data → update
      customer.salons[salonIndex].lastVisited = lastVisited;
      customer.salons[salonIndex].totalVisit =
        (customer.salons[salonIndex].totalVisit || 0) + 1;
    } else {
      // If salon not found → add new entry
      customer.salons.push({
        salonId,
        lastVisited,
        totalVisit: 1,
        firstVisit: lastVisited,
      });
    }

    await customer.save();
    return true;
  } catch (error) {
    console.error("Error updating last visited date:", error);
    return false;
  }
};

exports.bookAppointmentFromCrm = async (req, res) => {
  if (Array.isArray(req.body.services) && req.body.services.some((service) => service.productConsumption?.length)) {
    return professionalConsumption.book(req, res);
  }
  let salonId = req.salon.salonId;
  let {
    customer,
    services,
    products,
    subTotal,
    total,
    appointmentDate,
    membershipUsed,
    membershipCreditUsed,
    discount,
    discountPercentage,
    membershipId,
    isMembershipApplied = false,
  } = req.body;
  try {
    // let plan = await ParlorModel.findOne({_id: salonId},{planExist: 1})
    // if(!plan.planExist) return res.status(401).send({message: "user plan not exist"})
    let customers = await UserModel.findOne({
      phoneNumber: customer.phoneNumber,
    });

    if (!customers || !salonId) {
      return res
        .status(401)
        .send({ message: "customer is not registered", data: "false" });
    }
    let updateGst = !customers?.gstNumber && customer?.gstNumber;
    let updateNote = !customers?.note && customer?.note;
    if (updateGst || updateNote) {
      let obj = {};
      if (updateGst) obj.gstNumber = customer?.gstNumber;
      if (updateNote) obj.note = customer?.note;
      customers = await UserModel.findOneAndUpdate(
        { _id: customers?._id },
        { $set: obj },
      );
    }
    if (membershipUsed) {
      if (isMembershipApplied) {
        let memberships = customers.activeMembership;
        let filteredData = memberships.filter(
          (item) => item._id == membershipId,
        );
        let creditsLeft = 0;
        if (filteredData[0].creditsLeft < membershipCreditUsed) {
          creditsLeft = 0;
        } else {
          creditsLeft = filteredData[0].creditsLeft - membershipCreditUsed;
        }

        await UserModel.findOneAndUpdate(
          {
            phoneNumber: customer.phoneNumber,
            "activeMembership._id": membershipId,
          },
          { $set: { "activeMembership.$.creditsLeft": creditsLeft } },
        );
      }
      let userData = await UserModel.findOne(
        {
          phoneNumber: customer.phoneNumber,
          "activeMembership._id": membershipId,
        },
        { "activeMembership.$": 1 },
      );
      userMembership = userData.activeMembership[0];
    }
    let paymentMethod = [
      { name: "Cash", amount: 0 },
      { name: "Upi", amount: 0 },
      { name: "Card", amount: 0 },
      { name: "Online", amount: 0 },
      { name: "Pending", amount: 0 },
    ];
    let obj = {};
    obj.advanceUsed = 0;
    if (customers) obj.customer = customers;
    if (salonId) obj.salonId = salonId;
    if (services?.length > 0) {
      obj.services = services.map((elm) => ({
        ...elm,
        price: parseFloat(elm.price),
        quantity: parseInt(elm.quantity || 1),
      }));
    }
    if (products?.length > 0) {
      obj.products = products.map((elm) => ({
        ...elm,
        price: parseFloat(elm.price),
        quantity: parseInt(elm.quantity),
      }));
    }
    if (appointmentDate) obj.appointmentDate = appointmentDate;
    obj.subTotal = subTotal || 0;
    obj.total = total || 0;
    if (membershipId) obj.membershipId = membershipId;
    obj.status = 1;
    obj.appointmentType = "crm";
    if (membershipUsed) obj.userMembership = userMembership;
    obj.membershipUsed = membershipUsed || false;
    obj.membershipCreditUsed = membershipCreditUsed || 0;
    obj.discount = discount || 0;
    obj.discountPercentage = discountPercentage || 0;
    obj.paymentMethod = paymentMethod;
    ((obj.serviceSubTotal = req.body.serviceSubTotal || 0),
      (obj.serviceGst = req.body.serviceGst || 0),
      (obj.serviceTotal = req.body.serviceTotal || 0),
      (obj.productGst = req.body.productGst || 0),
      (obj.productSubTotal = req.body.productSubTotal || 0),
      (obj.productTotal = req.body.productTotal || 0));
    // Schedule the delayed WhatsApp feedback message (appointmentDate + FEEDBACK_DELAY_HOURS).
    Object.assign(obj, buildFeedbackFieldsForCreate(obj.appointmentDate));
    await AppointmentModel.create(obj);
    res
      .status(201)
      .send({
        message: "successful",
        data: "appointment created successfully",
      });
  } catch (err) {
    console.log(err);
    res.status(401).send({ message: "something went wrong" });
  }
};

// Appointment times are stored as IST wall-clock time labelled UTC (a 3 PM
// booking is saved as 15:00Z). Anything compared against appointmentDate has
// to use "now" on the same clock, or it is 5h30m behind.
const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;
const nowOnAppointmentClock = () => new Date(Date.now() + IST_OFFSET_MS);

const formatAppointmentDateForStaff = (appointmentDate) =>
  new Date(new Date(appointmentDate).getTime() - IST_OFFSET_MS).toLocaleString(
    "en-IN",
    {
      timeZone: "Asia/Kolkata",
      day: "numeric",
      month: "short",
      year: "numeric",
      hour: "numeric",
      minute: "2-digit",
    },
  );

async function NotificationForOwner(services, appointmentData) {
  try {
    const staffServiceMap = {};
    for (const service of services) {
      if (!service.staffId) continue;
      const key = service.staffId.toString();
      if (!staffServiceMap[key]) {
        staffServiceMap[key] = {
          staffName: service.staffName || "",
          services: [],
        };
      }
      staffServiceMap[key].services.push(service.name);
    }

    const staffIds = Object.keys(staffServiceMap);
    if (staffIds.length === 0) return;

    const staffMembers = await OwnerModel.find({
      _id: { $in: staffIds.map((id) => new ObjectId(id)) },
      isActive: true,
    });

    if (staffMembers.length === 0) return;

    const formattedDateTime = formatAppointmentDateForStaff(
      appointmentData.appointmentDate,
    );

    const notificationDocs = staffMembers.map((staff) => {
      const assignedServices = staffServiceMap[staff._id.toString()].services;
      return {
        recipientId: staff._id,
        sender: appointmentData.customer?.phoneNumber || null,
        type: "NEW_APPOINTMENT",
        title: "New Appointment Assigned",
        body: `${appointmentData.customer?.name || "Customer"} booked you for ${assignedServices.join(", ")} on ${formattedDateTime}.`,
        data: {
          appointmentId: appointmentData._id,
          services: assignedServices,
        },
      };
    });

    const INVALID_TOKEN_CODES = new Set([
      "messaging/invalid-registration-token",
      "messaging/registration-token-not-registered",
      "messaging/invalid-argument",
      "messaging/quota-exceeded",
      "messaging/sender-id-mismatch",
    ]);

    const RETRYABLE_CODES = new Set([
      "messaging/unavailable",
      "messaging/internal-error",
      "messaging/too-many-topics",
    ]);

    const staffWithInvalidTokens = [];
    const pushPromises = staffMembers
      .filter((staff) => staff.fcmToken)
      .map((staff) =>
        sendPushWithRetry(
          staff,
          staffServiceMap,
          appointmentData,
          formattedDateTime,
          INVALID_TOKEN_CODES,
          RETRYABLE_CODES,
          staffWithInvalidTokens,
        ),
      );

    await Promise.allSettled(pushPromises);

    if (staffWithInvalidTokens.length > 0) {
      await OwnerModel.updateMany(
        { _id: { $in: staffWithInvalidTokens } },
        { $unset: { fcmToken: "" } },
      );
    }

    const savedNotifications =
      await NotificationForAppointmentModel.insertMany(notificationDocs);
    return savedNotifications;
  } catch (err) {
    console.error("Error in NotificationForOwner:", err);
    throw err;
  }
}

async function sendPushWithRetry(
  staff,
  staffServiceMap,
  appointmentData,
  formattedDateTime,
  INVALID_TOKEN_CODES,
  RETRYABLE_CODES,
  staffWithInvalidTokens,
) {
  const assignedServices = staffServiceMap[staff._id.toString()].services;
  const payload = {
    appointmentId: appointmentData._id.toString(),
    type: "NEW_APPOINTMENT",
    services: JSON.stringify(assignedServices),
    customerContact: appointmentData.customer?.phoneNumber ?? "",
  };
  const title = "New Appointment Assigned";
  const body = `${appointmentData.customer?.name || "Customer"} booked you for ${assignedServices.join(", ")} on ${formattedDateTime}.`;

  // The push goes out before this notification is saved, so count it too
  const unreadCount =
    (await NotificationForAppointmentModel.countDocuments({
      recipientId: staff._id,
      isRead: false,
    }).catch(() => 0)) + 1;

  let attempt = 0;
  const maxAttempts = 3;
  const baseDelay = 1000;

  while (attempt < maxAttempts) {
    try {
      await sendAppointmentNotification(
        staff.fcmToken,
        title,
        body,
        payload,
        unreadCount,
      );
      return;
    } catch (pushErr) {
      const code = pushErr?.code;
      console.warn(
        `Push failed for staff ${staff._id} (attempt ${attempt + 1}/${maxAttempts}):`,
        code || pushErr?.message,
      );

      if (INVALID_TOKEN_CODES.has(code)) {
        staffWithInvalidTokens.push(staff._id);
        return;
      }

      if (!RETRYABLE_CODES.has(code) || attempt === maxAttempts - 1) {
        return;
      }

      attempt++;
      await new Promise((r) =>
        setTimeout(r, baseDelay * Math.pow(2, attempt - 1)),
      );
    }
  }
}

/**
 * Tell the staff who were assigned a booking that the customer cancelled it.
 *
 * The recipients are whoever got the NEW_APPOINTMENT notification, so a
 * booking that was never paid (and so never announced) sends nothing. Their
 * original notification is flagged isCancelled, and each gets a separate
 * APPOINTMENT_CANCELLED push and notification. Failures are logged and
 * swallowed: the cancellation and refund have already happened.
 */
async function notifyStaffOfCancellation(appointment) {
  try {
    const existing = await NotificationForAppointmentModel.find(
      { "data.appointmentId": appointment._id, type: "NEW_APPOINTMENT" },
      { recipientId: 1, "data.services": 1 },
    ).lean();
    if (existing.length === 0) return;

    const cancelledAt = new Date();
    await NotificationForAppointmentModel.updateMany(
      { "data.appointmentId": appointment._id },
      { $set: { isCancelled: true, cancelledAt } },
    );

    const servicesByStaff = {};
    for (const n of existing) {
      servicesByStaff[String(n.recipientId)] = n.data?.services || [];
    }
    const staffMembers = await OwnerModel.find({
      _id: { $in: Object.keys(servicesByStaff).map((id) => new ObjectId(id)) },
      isActive: true,
    });
    if (staffMembers.length === 0) return;

    const formattedDateTime = formatAppointmentDateForStaff(
      appointment.appointmentDate,
    );
    const customerName = appointment.customer?.name || "Customer";
    const title = "Appointment Cancelled";

    const notificationDocs = [];
    await Promise.allSettled(
      staffMembers.map(async (staff) => {
        const services = servicesByStaff[String(staff._id)];
        const body = `${customerName} cancelled their booking for ${services.join(", ")} on ${formattedDateTime}.`;
        notificationDocs.push({
          recipientId: staff._id,
          sender: appointment.customer?.phoneNumber || null,
          type: "APPOINTMENT_CANCELLED",
          title,
          body,
          data: { appointmentId: appointment._id, services },
          isCancelled: true,
          cancelledAt,
        });
        if (!staff.fcmToken) return;
        const unreadCount =
          (await NotificationForAppointmentModel.countDocuments({
            recipientId: staff._id,
            isRead: false,
          }).catch(() => 0)) + 1;
        try {
          await sendAppointmentNotification(
            staff.fcmToken,
            title,
            body,
            {
              appointmentId: appointment._id.toString(),
              type: "APPOINTMENT_CANCELLED",
              isCancelled: "true",
              services: JSON.stringify(services),
              customerContact: appointment.customer?.phoneNumber ?? "",
            },
            unreadCount,
          );
        } catch (pushErr) {
          console.warn(
            `Cancellation push failed for staff ${staff._id}:`,
            pushErr?.code || pushErr?.message,
          );
        }
      }),
    );

    await NotificationForAppointmentModel.insertMany(notificationDocs);
  } catch (err) {
    console.error(
      `Staff cancellation notice failed for appointment ${appointment?._id}:`,
      err,
    );
  }
}

exports.getAppointmentsNotification = async (req, res) => {
  try {
    let notifications = await NotificationForAppointmentModel.find({
      recipientId: req.owner.id,
    }).sort({ createdAt: -1 });
    res
      .status(200)
      .send({
        message: "Notifications fetched successfully",
        data: notifications,
      });
  } catch (err) {
    console.log("Error in getAppointmentsNotification:", err);
    res.status(500).send({ message: "Something went wrong" });
  }
};

/**
 * Staff confirm, from the partner app, that an app booking's service was given.
 *
 * App bookings only - CRM appointments keep using changeAppointmentStatus. A
 * paid app booking is already status 3, so this sets appServiceCompleted rather
 * than touching status. Allowed for the staff member assigned to one of its
 * services, or an owner/manager of the salon, from the start of the
 * appointment day. Once set, the customer can no longer cancel.
 */
exports.markAppServiceCompleted = async (req, res) => {
  const { appointmentId } = req.body;
  try {
    if (!isValidObjectId(appointmentId))
      return res
        .status(400)
        .send({ message: "Invalid appointment id", success: false });

    const appointment = await AppointmentModel.findOne({
      _id: appointmentId,
      appointmentType: "app",
    });
    if (!appointment)
      return res
        .status(404)
        .send({ message: "Appointment not found", success: false });

    const staffId = String(req.owner?.id || "");
    const isAssignedStaff = (appointment.services || []).some(
      (service) => String(service?.staffId || "") === staffId,
    );
    if (!isAssignedStaff) {
      const owner = await OwnerModel.findById(staffId, {
        role: 1,
        salonId: 1,
      }).lean();
      const isSalonManager =
        ["admin", "owner", "manager"].includes(owner?.role) &&
        String(owner?.salonId || "") === String(appointment.salonId);
      if (!isSalonManager)
        return res
          .status(403)
          .send({
            message: "You are not assigned to this appointment",
            success: false,
          });
    }

    if (appointment.appServiceCompleted) {
      return res
        .status(200)
        .send({
          message: "Appointment is already marked completed",
          success: true,
          data: { appServiceCompleted: true },
        });
    }
    if (appointment.status === 2)
      return res
        .status(400)
        .send({ message: "This appointment was cancelled", success: false });
    if (!(appointment.isPaid && appointment.isCaptured))
      return res
        .status(400)
        .send({
          message: "This appointment has not been paid yet",
          success: false,
        });

    if (appointment.appointmentDate) {
      const dayStart = new Date(appointment.appointmentDate);
      dayStart.setUTCHours(0, 0, 0, 0);
      if (nowOnAppointmentClock() < dayStart) {
        return res
          .status(400)
          .send({
            message: "An appointment can only be completed on its day",
            success: false,
          });
      }
    }

    const completedAt = new Date();
    // Guarded on status so a cancellation racing this cannot be overwritten.
    const updated = await AppointmentModel.findOneAndUpdate(
      {
        _id: appointment._id,
        status: { $ne: 2 },
        appServiceCompleted: { $ne: true },
      },
      {
        $set: {
          appServiceCompleted: true,
          appServiceCompletedAt: completedAt,
          appServiceCompletedBy: new ObjectId(staffId),
        },
      },
      { new: true },
    );
    if (!updated)
      return res
        .status(409)
        .send({
          message: "Appointment changed, please refresh",
          success: false,
        });

    await NotificationForAppointmentModel.updateMany(
      { "data.appointmentId": appointment._id },
      { $set: { isCompleted: true, completedAt } },
    );

    return res
      .status(200)
      .send({
        message: "Appointment marked completed",
        success: true,
        data: { appServiceCompleted: true, appServiceCompletedAt: completedAt },
      });
  } catch (err) {
    console.error("Error in markAppServiceCompleted:", err);
    return res
      .status(500)
      .send({ message: "Something went wrong", success: false });
  }
};

exports.markAsReadNotification = async (req, res) => {
  try {
    const { notificationId } = req.params;

    const notification = await NotificationForAppointmentModel.findOneAndUpdate(
      {
        _id: notificationId,
        recipientId: req.owner.id,
      },
      {
        $set: {
          isRead: true,
          readAt: new Date(),
        },
      },
      {
        new: true,
      },
    );

    if (!notification) {
      return res.status(404).send({
        message: "Notification not found",
      });
    }

    res.status(200).send({
      message: "Notification marked as read",
      data: notification,
    });
  } catch (err) {
    console.log("Error in markAsReadNotification:", err);
    res.status(500).send({
      message: "Something went wrong",
    });
  }
};

// How long a repeated, still-unpaid booking request gets its existing order back.
const BOOKING_REUSE_WINDOW_MS = 15 * 60 * 1000;

/**
 * An unpaid app booking this customer made moments ago with exactly the same
 * request, so a double tap or a retried request does not book twice.
 * `paymentInProgress` means its order already has a payment that is not
 * confirmed yet - opening checkout for it again could only charge twice.
 */
async function findReusableAppBooking(
  razorpay,
  {
    phoneNumber,
    salonId,
    appointmentDate,
    services,
    total,
    cashbackUsed,
    payableAmount,
    isRoutePayment,
  },
) {
  const candidates = await AppointmentModel.find({
    "customer.phoneNumber": phoneNumber,
    salonId,
    appointmentType: "app",
    appointmentDate: appointmentDate ? new Date(appointmentDate) : null,
    status: 1,
    isCaptured: { $ne: true },
    razorpayOrderId: { $exists: true, $ne: null },
    isRoutePayment: isRoutePayment ? true : { $ne: true },
    total,
    cashbackUsed,
    razorPayOrderAmount: payableAmount,
    // createdAt is on the IST-shifted clock the model's pre-save writes.
    createdAt: {
      $gte: getISTTime(new Date(Date.now() - BOOKING_REUSE_WINDOW_MS)),
    },
  })
    .sort({ createdAt: -1 })
    .limit(5)
    .lean();

  const requested = stableStringify(services);
  const match = candidates.find(
    (candidate) => stableStringify(candidate.services) === requested,
  );
  if (!match) return null;

  let payment;
  try {
    payment = await findSuccessfulOrderPayment(razorpay, match.razorpayOrderId);
  } catch (err) {
    // The order is not on this account any more (the salon's keys changed).
    return null;
  }
  return {
    appointment: match,
    order: match.razorpayOrderData || match.razorPayObj,
    paymentInProgress: !!payment,
  };
}

exports.bookAppointmentFromApp = async (req, res) => {
  let phoneNumber = req.user.phoneNumber;
  const {
    services,
    salonId,
    appointmentDate,
    subTotal,
    total,
    cashbackUsed: requestedCashback = 0,
  } = req.body;
  try {
    const customerData = await UserModel.findOne({ phoneNumber });

    if (!customerData) {
      return res.status(404).send({
        success: false,
        message: "Customer not found",
      });
    }
    // `_id` is what addLoyalityPoints and updateLastVisitedDate key the
    // wallet and the visit history off. Without it both silently no-op, so
    // an app booking would never earn cashback the way a CRM one does.
    const customer = {
      _id: customerData._id,
      name: customerData.name,
      phoneNumber: customerData.phoneNumber,
    };

    const salon = await parlor.findById(salonId).lean();

    if (!salon) {
      return res.status(404).send({
        success: false,
        message: "Salon not found",
      });
    }

    const salonServices = salon.services || [];

    // The in-app membership takes its percentage off each service before
    // GST, so tax is charged on what the member actually pays. A user
    // without a membership gets 0 here and every figure below is unchanged.
    const appMembership = await getActiveMembership(customerData._id);
    const membershipDiscountPercentage = Number(
      appMembership?.discountPercentage || 0,
    );

    let calculatedSubTotal = 0;
    let calculatedTotal = 0;
    let membershipDiscount = 0;

    for (const requestedService of services) {
      const { serviceId } = requestedService;

      if (!serviceId) {
        return res.status(400).send({
          success: false,
          message: "Service ID is required",
        });
      }

      const dbService = salonServices.find(
        (service) => String(service.serviceId) === String(serviceId),
      );

      if (!dbService) {
        return res.status(400).send({
          success: false,
          message: `Service ${serviceId} is not available at this salon`,
        });
      }

      const appPrice = Number(dbService.appPrice || 0);
      const gstPercentage = Number(dbService.gst || 5);

      if (appPrice <= 0) {
        return res.status(400).send({
          success: false,
          message: "Invalid service pricing",
        });
      }

      // Membership discount, off the list price and before GST
      const { discount: serviceDiscount, payable: discountedPrice } =
        calculateMembershipDiscount(appPrice, membershipDiscountPercentage);

      // GST calculation
      const gstAmount = (discountedPrice * gstPercentage) / 100;

      // Final service amount
      const serviceTotal = discountedPrice + gstAmount;

      // `subTotal` stays the list price so the invoice can print what the
      // service costs and what the membership saved as separate lines.
      calculatedSubTotal += appPrice;
      membershipDiscount += serviceDiscount;
      calculatedTotal += serviceTotal;
    }

    calculatedSubTotal = Math.round(calculatedSubTotal * 100) / 100;

    membershipDiscount = Math.round(membershipDiscount * 100) / 100;

    calculatedTotal = Math.floor(calculatedTotal);

    // Cashback is a payment method, not a discount: `total` stays the full
    // price and redemption only reduces what Razorpay collects. That keeps
    // the invoice figures and the CRM's treatment of cashbackUsed identical.
    let cashbackUsed = Math.max(0, Math.floor(Number(requestedCashback) || 0));

    if (cashbackUsed > 0) {
      if (!salon.isCashback) {
        return res.status(400).send({
          success: false,
          message: "Cashback is not enabled for this salon",
        });
      }

      const redeemable = await getRedeemableCashback(customerData._id, salonId);

      if (cashbackUsed > redeemable) {
        return res.status(400).send({
          success: false,
          message: "Insufficient cashback balance",
          data: { redeemable },
        });
      }

      // Razorpay will not create an order below 1 rupee, so always leave
      // at least that much to be paid online.
      cashbackUsed = Math.min(cashbackUsed, Math.max(0, calculatedTotal - 1));
    }

    const payableAmount = Math.max(0, calculatedTotal - cashbackUsed);

    // Route salons are collected on the platform account with a transfer of
    // their share; every other salon on its own Razorpay account.
    const {
      linkedAccount,
      keyId,
      razorpay: instance,
    } = await getAppPaymentAccount(salonId);

    // Old app builds send no Idempotency-Key, so a double tap or a retried
    // request would book twice. The same unpaid request again within a few
    // minutes gets the booking and order it already has.
    const reusable = await findReusableAppBooking(instance, {
      phoneNumber: customer.phoneNumber,
      salonId,
      appointmentDate,
      services,
      total: calculatedTotal,
      cashbackUsed,
      payableAmount,
      isRoutePayment: !!linkedAccount,
    });

    if (reusable?.paymentInProgress) {
      return res.status(409).send({
        success: false,
        message: "A payment for this booking is already being confirmed",
        data: { appointment: reusable.appointment },
      });
    }

    if (reusable) {
      return res.status(200).send({
        success: true,
        message: "Appointment order created successfully",
        data: {
          appointment: reusable.appointment,
          order: reusable.order,
          keyId,
        },
      });
    }

    const appointmentData = await AppointmentModel.create({
      appointmentDate: appointmentDate ? new Date(appointmentDate) : undefined,
      customer,
      salonId,
      services,
      subTotal: calculatedSubTotal,
      total: calculatedTotal,
      cashbackUsed,
      status: 1,
      appointmentType: "app",
      membershipUsed: false,
      membershipCreditUsed: 0,
      // `discount`/`discountPercentage` are the fields the invoice and the
      // CRM already read, so the membership saving shows up there without
      // any extra plumbing. The appMembership* fields record which
      // membership earned it.
      discount: membershipDiscount,
      discountPercentage: membershipDiscountPercentage,
      appMembershipUsed: !!appMembership,
      appMembershipId: appMembership?._id,
      appMembershipDiscount: membershipDiscount,
      // Schedule the delayed WhatsApp feedback message (appointmentDate + FEEDBACK_DELAY_HOURS).
      ...buildFeedbackFieldsForCreate(
        appointmentDate ? new Date(appointmentDate) : undefined,
      ),
    });

    const amountPaise = payableAmount * 100;

    const options = {
      amount: amountPaise,
      currency: "INR",
      receipt: `appointment:${appointmentData._id}`,
    };

    let routeFields = {};
    if (linkedAccount) {
      const split = buildAppointmentTransfer({
        linkedAccount,
        amountPaise,
        appointmentId: appointmentData._id,
      });
      options.transfers = [split.transfer];
      routeFields = {
        isRoutePayment: true,
        routeLinkedAccountId: linkedAccount.accountId,
        routeTransferAmount: split.transferAmount,
        routeCommissionAmount: split.commissionAmount,
        routeCommissionPercentage: split.commissionPercentage,
        routeTransferStatus: "pending",
      };
    }

    instance.orders.create(options, async (err, order) => {
      try {
        if (err) {
          console.error(err);
          return res.status(500).send({
            success: false,
            message: "Failed to create Razorpay order",
          });
        }

        await AppointmentModel.findByIdAndUpdate(appointmentData._id, {
          razorpayOrderId: order.id,
          razorPayOrderAmount: order.amount / 100,
          razorPayObj: order,
          razorpayOrderData: order,
          ...routeFields,
        });

        return res.status(200).send({
          success: true,
          message: "Appointment order created successfully",
          data: {
            appointment: appointmentData,
            order,
            keyId,
          },
        });
      } catch (error) {
        console.error(error);

        return res.status(500).send({
          success: false,
          message: "Something went wrong",
        });
      }
    });
  } catch (err) {
    console.error(err);

    return res.status(500).send({
      success: false,
      message: "Something went wrong",
    });
  }
};

//save salon payment credentials
exports.savePaymentCredentials = async (req, res) => {
  try {
    const { salonId, keyId, keySecret, webhookSecret } = req.body;

    if (!salonId || !keyId || !keySecret) {
      return res.status(400).json({
        success: false,
        message: "salonId, keyId and keySecret are required",
      });
    }

    // Check if credentials already exist
    const existingCredential = await SalonPaymentCredential.findOne({
      salon: salonId,
    });

    if (existingCredential) {
      return res.status(400).json({
        success: false,
        message: "Payment credentials already exist for this salon",
      });
    }

    const credential = await SalonPaymentCredential.create({
      salon: salonId,
      provider: "razorpay",
      keyId,
      encryptedSecret: encrypt(keySecret),
      webhookSecret: encrypt(webhookSecret),
    });

    res.status(201).json({
      success: true,
      message: "Razorpay credentials saved successfully",
      data: {
        id: credential._id,
        salonId: credential.salon,
        provider: credential.provider,
      },
    });
  } catch (error) {
    console.error(error);

    res.status(500).json({
      success: false,
      message: "Server error",
    });
  }
};

// The app opens Razorpay checkout with this key, so it must be the key of the
// account bookAppointmentFromApp creates the order on: the platform key for a
// Route salon, otherwise the salon's own key.
exports.getPaymentCredentials = async (req, res) => {
  try {
    const { salonId } = req.params;

    if (!isValidObjectId(salonId)) {
      return res.status(400).json({
        success: false,
        message: "salonId is required",
      });
    }

    const linkedAccount = await getRoutableLinkedAccount(salonId);

    if (linkedAccount) {
      return res.status(200).json({
        success: true,
        message: "Payment credentials fetched successfully",
        data: {
          keyId: getPlatformKeyId(),
          provider: "razorpay",
        },
      });
    }

    const credential = await SalonPaymentCredential.findOne({
      salon: salonId,
      isActive: true,
    });

    if (!credential) {
      return res.status(404).json({
        success: false,
        message: "Payment credentials not found for this salon",
      });
    }

    res.status(200).json({
      success: true,
      message: "Payment credentials fetched successfully",
      data: {
        keyId: credential.keyId,
        provider: credential.provider,
      },
    });
  } catch (error) {
    console.error(error);

    res.status(500).json({
      success: false,
      message: "Server error",
    });
  }
};

/**
 * A payment that lands after the customer already cancelled (e.g. a slow UPI
 * approval) must not revive the booking. Both capture paths skip cancelled
 * appointments and hand the money back here instead. The refundStatus claim
 * keeps the webhook and the client capture from refunding it twice.
 */
async function refundLatePaymentForCancelledAppointment(
  appointmentId,
  paymentId,
  amountPaise,
  razorInstance,
) {
  const claimed = await AppointmentModel.findOneAndUpdate(
    {
      _id: appointmentId,
      status: 2,
      refundId: null,
      refundStatus: { $ne: "processing" },
    },
    { $set: { refundStatus: "processing" } },
  );
  if (!claimed) return;
  try {
    if (!razorInstance)
      razorInstance = await getRazorpayForAppointment(claimed);
    const refund = await razorInstance.payments.refund(paymentId, {
      amount: amountPaise,
      speed: "normal",
      notes: {
        appointmentId: String(appointmentId),
        reason: "Paid after cancellation",
      },
      ...getRefundParams(claimed),
    });
    await AppointmentModel.updateOne(
      { _id: appointmentId },
      {
        $set: {
          refundStatus: "initiated",
          refundId: refund.id,
          refundAmount: refund.amount / 100,
          refundedAt: new Date(),
          refundResponse: refund,
          refundError: null,
          ...(isRouteAppointment(claimed) && {
            routeTransferStatus: "reversed",
          }),
        },
      },
    );
  } catch (err) {
    console.error(
      `Late-payment refund failed for cancelled appointment ${appointmentId}:`,
      err,
    );
    await AppointmentModel.updateOne(
      { _id: appointmentId },
      {
        $set: {
          refundStatus: "failed",
          refundError:
            err?.error?.description || err?.message || "Refund failed",
        },
      },
    );
  }
}

/**
 * The app booking a Route transfer belongs to. The order's transfer carries the
 * appointment id in its notes; the source (the order, or the payment for a
 * transfer made after capture) is the fallback.
 */
async function findAppointmentForTransfer(transfer) {
  const appointmentId = transfer?.notes?.appointmentId;
  if (isValidObjectId(appointmentId)) {
    const appointment = await AppointmentModel.findOne({
      _id: appointmentId,
      isRoutePayment: true,
    });
    if (appointment) return appointment;
  }
  if (!transfer?.source) return null;
  return AppointmentModel.findOne({
    isRoutePayment: true,
    $or: [
      { razorpayOrderId: transfer.source },
      { "razorPayObj.id": transfer.source },
    ],
  });
}

/**
 * Record whether the salon's share reached its linked account. A transfer that
 * was already reversed by a cancellation refund keeps that status, even if a
 * delayed transfer.processed arrives afterwards.
 */
async function recordRouteTransferStatus(appointment, eventName, transfer) {
  const status =
    eventName === "transfer.processed"
      ? "processed"
      : eventName === "transfer.failed"
        ? "failed"
        : null;
  if (!status) return;
  if (status === "failed") {
    console.error(
      `Route transfer ${transfer.id} failed for appointment ${appointment._id}:`,
      transfer.error,
    );
  }
  await AppointmentModel.updateOne(
    { _id: appointment._id, routeTransferStatus: { $ne: "reversed" } },
    {
      $set: {
        routeTransferId: transfer.id,
        routeTransferStatus: status,
        routeTransferError:
          status === "failed"
            ? transfer.error?.description || "Transfer failed"
            : null,
      },
    },
  );
}

exports.handleAppointmentPaymentWebhook = async (req, res) => {
  try {
    const signature = req.headers["x-razorpay-signature"];

    if (!signature) {
      return res.status(400).send("Missing signature");
    }

    let event;
    try {
      event = JSON.parse(req.body);
    } catch (e) {
      return res.status(400).send("Invalid payload");
    }

    const payment = event.payload?.payment?.entity;
    // Route sends transfer.processed / transfer.failed for the salon's share.
    const transfer = String(event.event || "").startsWith("transfer.")
      ? event.payload?.transfer?.entity
      : null;

    if (!payment?.order_id && !transfer) {
      return res.status(400).send("Invalid payload");
    }

    const appointment = payment?.order_id
      ? await AppointmentModel.findOne({ razorpayOrderId: payment.order_id })
      : await findAppointmentForTransfer(transfer);

    if (!appointment && !transfer) {
      return res.status(404).send("Appointment not found");
    }

    // A transfer the platform account made for something other than an app
    // booking is not ours, but it is signed with the platform secret.
    // Acknowledge it once verified: a non-2xx only makes Razorpay retry it.
    const webhookSecret = appointment
      ? await getWebhookSecretForAppointment(appointment)
      : config.RZPSALONAPPOINTMENTWEBHOOKSECRET;

    if (!verifyHmacSha256(req.body, signature, webhookSecret)) {
      console.log("Invalid signature for webhook");
      return res.status(400).send("Invalid Signature");
    }

    if (transfer) {
      if (appointment)
        await recordRouteTransferStatus(appointment, event.event, transfer);
      return res.status(200).send("OK");
    }

    if (event.event !== "payment.captured") {
      return res.status(200).send("Ignored");
    }

    const expectedAmount = Math.round(appointment.razorPayOrderAmount * 100);

    if (payment.amount !== expectedAmount) {
      console.error(
        `Amount mismatch for order ${payment.order_id}: expected ${expectedAmount}, got ${payment.amount}`,
      );
      return res.status(400).send("Amount mismatch");
    }

    let paymentMethod = [
      { name: "Cash", amount: 0 },
      { name: "Upi", amount: 0 },
      { name: "Card", amount: 0 },
      {
        name: "Online",
        amount: Number(appointment.razorPayOrderAmount ?? appointment.total),
      },
      { name: "Pending", amount: 0 },
    ];
    if (appointment.status === 2) {
      await refundLatePaymentForCancelledAppointment(
        appointment._id,
        payment.id,
        payment.amount,
      );
      return res.status(200).send("OK");
    }

    const updatedAppointment = await AppointmentModel.findOneAndUpdate(
      { _id: appointment._id, isCaptured: false, status: { $ne: 2 } },
      {
        status: 3,
        appPaymentMethod: 2,
        isPaid: true,
        isCaptured: true,
        paymentMethod,
        isWebhoookReceived: true,
        razorPayObj: payment,
        razorPaycapturedAt: new Date(),
        ...newPostPaymentSteps(appointment),
      },
      { new: true },
    );

    if (updatedAppointment)
      await runPostPaymentFollowUps(updatedAppointment._id);

    return res.status(200).send("OK");
  } catch (error) {
    console.error("Webhook Error:", error);
    return res.status(500).send("Webhook Error");
  }
};

exports.captureCodPaymentForAppointment = async (
  orderId,
  orderAmount,
  customerAmount,
) => {
  try {
    let appointmentObj = await AppointmentModel.findOne({
      _id: orderId,
      status: 1,
    });
    if (appointmentObj) {
      if (parseInt(orderAmount) == parseInt(appointmentObj.total)) {
        let paymentMethods = [
          { name: "Cash", amount: 0 },
          { name: "Upi", amount: 0 },
          { name: "Card", amount: 0 },
          { name: "Online", amount: 0 },
          { name: "Pending", amount: 0 },
        ];
        let order = await AppointmentModel.findOneAndUpdate(
          { _id: orderId, status: 1 },
          {
            appPaymentMethod: 2,
            status: 1,
            isPaid: false,
            isCaptured: true,
            customerAmount: customerAmount,
            paymentMethod: paymentMethods,
          },
          { new: true },
        );
        return true;
      } else {
        return false;
      }
    } else {
      return false;
    }
  } catch (e) {
    console.log("error in captureCodPaymentForAppointment:", e);
    return false;
  }
};

exports.captureOnlinePaymentForOrder = async (o, orderAmount) => {
  try {
    let orderId = o.appointmentId;
    let productOrder = await AppointmentModel.findOne({
      _id: new ObjectId(orderId),
    }).lean();
    if (productOrder && productOrder.razorpayOrderId) {
      const razorInstance = await getRazorpayForAppointment(productOrder);
      let rarzorPayResponse = await razorInstance.payments.fetch(o.razorPayId);
      if (
        rarzorPayResponse.id &&
        rarzorPayResponse.order_id &&
        rarzorPayResponse.order_id == productOrder.razorpayOrderId &&
        rarzorPayResponse.amount / 100 == productOrder.razorPayOrderAmount &&
        Number(orderAmount) == productOrder.razorPayOrderAmount
      ) {
        let capturedResponse;
        if (
          rarzorPayResponse.captured &&
          rarzorPayResponse.status === "captured"
        ) {
          capturedResponse = rarzorPayResponse;
        } else {
          capturedResponse = await capturePayment(
            razorInstance,
            o.razorPayId,
            Math.round(Number(orderAmount) * 100),
          );
        }
        if (capturedResponse) {
          if (productOrder.status === 2) {
            await refundLatePaymentForCancelledAppointment(
              orderId,
              o.razorPayId,
              rarzorPayResponse.amount,
              razorInstance,
            );
            return false;
          }
          let paymentMethod = [
            { name: "Cash", amount: 0 },
            { name: "Upi", amount: 0 },
            { name: "Card", amount: 0 },
            { name: "Online", amount: orderAmount },
            { name: "Pending", amount: 0 },
          ];
          let orderUpdated = await AppointmentModel.findOneAndUpdate(
            { _id: orderId, isCaptured: false, status: { $ne: 2 } },
            {
              status: 3,
              appPaymentMethod: 2,
              isPaid: true,
              isCaptured: true,
              paymentMethod: paymentMethod,
              razorPayObj: rarzorPayResponse,
              razorPayCaptureResponse: capturedResponse,
              razorPaycapturedAt: new Date(),
              customerAmount: o.customerAmount || 0,
              ...newPostPaymentSteps(productOrder),
            },
            { new: true },
          );
          // Same follow-ups as the webhook path - this route completes
          // the appointment on its own when the webhook has not (or
          // will not) arrive.
          if (orderUpdated) await runPostPaymentFollowUps(orderUpdated._id);
          return true;
        } else {
          return false;
        }
      } else {
        return false;
      }
    } else {
      return false;
    }
  } catch (e) {
    console.log("error in captureOnlinePaymentForOrder:", e);
    return false;
  }
};

exports.captureOnlinePaymentForAppointment = async (req, res) => {
  try {
    let appointmentId = req.body.appointmentId;
    let orderAmount = req.body.orderAmount;
    let customerAmount = req.body.customerAmount;
    let paymentMethod = req.body.paymentMethod;
    let razorPayId = req.body.razorPayId;
    let appointmentCaptured = false;
    let margin = 0;
    let total = 0;
    if (!appointmentId) {
      res.status(400).send({ message: "Please provide the appointmentId" });
    } else if (!orderAmount) {
      res.status(400).send({ message: "Please provide the orderAmount" });
    } else if (!customerAmount) {
      res.status(400).send({ message: "Please provide the customerAmount" });
    } else if (!paymentMethod) {
      res.status(400).send({ message: "Please provide the paymentMethod" });
    } else {
      let orderDetails = await AppointmentModel.findOne({
        _id: new ObjectId(appointmentId),
      });
      if (customerAmount && orderDetails && orderDetails.services) {
        let totalOrderValue = orderDetails.services.reduce(
          (total, el) => total + el.price,
          0,
        );
      }
      if (razorPayId) {
        const expectedCaptureAmount = Number(
          orderDetails?.razorPayOrderAmount ?? orderDetails?.total,
        );
        if (!orderDetails || Number(orderAmount) !== expectedCaptureAmount) {
          res
            .status(400)
            .send({ message: "Invalid order amount to capture", data: false });
        } else {
          let obj = {
            razorPayId,
            appointmentId,
            orderAmount,
            customerAmount,
          };
          let capture = await this.captureOnlinePaymentForOrder(
            obj,
            orderAmount,
            margin,
          );
          appointmentCaptured = true;
          if (capture)
            return res
              .status(201)
              .send({ message: "Data get successfully", data: "done" });
          res
            .status(400)
            .send({ message: "Payment not captured", data: "not booked" });
        }
      } else {
        res
          .status(400)
          .send({ message: "Please provide the razor pay Id", data: false });
      }
    }
  } catch (e) {
    console.log(e);
    res
      .status(500)
      .send({ message: "Error while capturing the payment for product order" });
  }
};

exports.getAppointments = async (req, res) => {
  let salonId = req.salon.salonId;
  let { type, startDate, endDate } = req.body;
  startDate = startDate ? getStartDay(startDate) : getStartDay(new Date());
  endDate = endDate ? getEndDay(endDate) : getEndDay(new Date());
  try {
    let appointments = await AppointmentModel.find({
      salonId: salonId,
      appointmentDate: { $gt: startDate, $lt: endDate },
      appointmentType: type,
    }).sort({ appointmentDate: -1 });
    res.status(201).send({ message: "today appointments", data: appointments });
  } catch (err) {
    console.log(err);
    res.status(401).send({ message: "something went wrong" });
  }
};

exports.getAppointmentsForApp = async (req, res) => {
  let phoneNumber = req.user.phoneNumber;
  let { status } = req.body;
  // startDate = startDate ? getStartDay(startDate) : getStartDay(new Date())
  // endDate = endDate ? getEndDay(endDate) : getEndDay(new Date())
  try {
    let obj = {};
    obj.appointmentType = "app";
    obj["customer.phoneNumber"] = phoneNumber;
    let now = nowOnAppointmentClock();
    let todayStart = new Date();
    todayStart.setHours(0, 0, 0, 0);
    if (status == 1) {
      obj.appointmentDate = { $gte: now };
      obj.status = 3;
      obj.appServiceCompleted = { $ne: true };
    } else if (status == 2) {
      obj.status = 2;
    } else if (status == 3) {
      obj.appointmentDate = { $lt: todayStart };
      obj.appServiceCompleted = { $ne: true };
    } else if (status == 4) {
      // Completed: staff confirmed the service in the partner app.
      obj.appServiceCompleted = true;
    }
    let pipeline = [
      { $match: obj },
      {
        $lookup: {
          from: "salons",
          localField: "salonId",
          foreignField: "_id",
          as: "result",
          pipeline: [{ $project: { name: 1 } }],
        },
      },
      { $addFields: { salonName: { $arrayElemAt: ["$result.name", 0] } } },
      { $project: { result: 0 } },
      { $sort: { appointmentDate: -1 } },
    ];
    let appointments = await AppointmentModel.aggregate(pipeline);
    res.status(201).send({ message: "today appointments", data: appointments });
  } catch (err) {
    console.log(err);
    res.status(401).send({ message: "something went wrong" });
  }
};

exports.getSingleAppointmentDetails = async (req, res) => {
  let appointmentId = req.query.id;
  try {
    let appointment = await AppointmentModel.findOne({
      _id: new ObjectId(appointmentId),
    });
    if (!appointment)
      res.status(401).send({ message: "Apointment not exist", data: "false" });
    res
      .status(201)
      .send({ message: "Getting appointment successfully", data: appointment });
  } catch (err) {
    res.status(401).send({ message: "something went wrong" });
  }
};

exports.editAppointmentBookedFromCrm = async (req, res) => {
  let id = req.query.id;
  let {
    services,
    products,
    membershipUsed,
    membershipCreditUsed,
    subTotal,
    total,
    discount,
    discountPercentage,
    membershipId,
    isMembershipApplied = false,
  } = req.body;
  try {
    const appointment = await AppointmentModel.findOne({ _id: id, salonId: req.salon.salonId });
    if (!appointment)
      return res
        .status(401)
        .send({ message: "appointment not found", success: false });
    if (appointment.status !== 1) return res.status(409).send({ message: "Only pending appointments can be edited", success: false });
    let customer = appointment.customer;
    let obj = {};
    if (services?.length > 0) {
      obj.services = services.map((elm) => ({
        ...elm,
        price: parseFloat(elm.price),
        quantity: parseInt(elm.quantity),
      }));
    }
    if (products?.length > 0) {
      obj.products = products.map((elm) => ({
        ...elm,
        price: parseFloat(elm.price),
        quantity: parseInt(elm.quantity),
      }));
    }
    if (subTotal) obj.subTotal = subTotal;
    if (total) obj.total = total;
    if (discount >= 0) obj.discount = discount;
    if (membershipUsed) {
      if (isMembershipApplied) {
        if (!appointment?.membershipCreditUsed) {
          let customers = await UserModel.findOne({
            phoneNumber: customer.phoneNumber,
            "activeMembership._id": membershipId,
          });

          let memberships = customers.activeMembership;
          let filteredData = memberships.filter(
            (item) => item._id == membershipId,
          );
          let creditsLeft = 0;
          if (filteredData[0].creditsLeft < membershipCreditUsed) {
            creditsLeft = 0;
          } else {
            creditsLeft = filteredData[0].creditsLeft - membershipCreditUsed;
          }
          await UserModel.findOneAndUpdate(
            {
              phoneNumber: customer.phoneNumber,
              "activeMembership._id": membershipId,
            },
            { $set: { "activeMembership.$.creditsLeft": creditsLeft } },
          );
        }
      }
      let userData = await UserModel.findOne(
        { _id: customer._id, "activeMembership._id": membershipId },
        { "activeMembership.$": 1 },
      );
      obj.userMembership = userData.activeMembership[0];
    }

    if (membershipId) obj.membershipId = membershipId;
    if (discountPercentage >= 0) obj.discountPercentage = discountPercentage;
    obj.membershipUsed = membershipUsed;
    if (membershipCreditUsed > 0)
      obj.membershipCreditUsed = membershipCreditUsed;
    if (!membershipUsed) {
      obj.membershipCreditUsed = 0;
      obj.membershipId = null;
    }
    ((obj.serviceSubTotal = req.body.serviceSubTotal || 0),
      (obj.serviceGst = req.body.serviceGst || 0),
      (obj.serviceTotal = req.body.serviceTotal || 0),
      (obj.productGst = req.body.productGst || 0),
      (obj.productSubTotal = req.body.productSubTotal || 0),
      (obj.productTotal = req.body.productTotal || 0));
    // If the appointment date/time changed, keep the feedback schedule in sync.
    if (req.body.appointmentDate) {
      obj.appointmentDate = new Date(req.body.appointmentDate);
    }
    const managesConsumption = appointment.consumptionStockManaged || (Array.isArray(services) && services.some((service) => service.productConsumption?.length));
    let data = managesConsumption
      ? await professionalConsumption.saveEdited(id, req.salon.salonId, obj, services)
      : await AppointmentModel.findOneAndUpdate({ _id: id, salonId: req.salon.salonId }, { $set: obj });
    if (req.body.appointmentDate) {
      await rescheduleFeedback(id, obj.appointmentDate);
    }
    res
      .status(201)
      .send({ message: "edited appointment successfully", data: "done" });
  } catch (err) {
    if (err.status || err.code === 20) return professionalConsumption.sendError(res, err);
    console.log(err);
    res.status(401).send({ message: "something went wrong" });
  }
};

exports.deleteAppointment = async (req, res) => {
  // let {id} = req.body;
  try {
    let data1 = await AppointmentModel.find({
      salonId: new ObjectId("65d88eb7a63145cf02a920f9"),
      createdAt: { $gt: "2024-01-01", $lte: "2024-03-31" },
    });
    // let data = await AppointmentModel.findOneAndDelete({_id: id})
    // console.log
    res.status(201).send({ message: "data deleted succesfully", data: "data" });
  } catch (Err) {
    res.status(401).send({ message: "something went wrong" });
  }
};

// Owner-only correction of a completed CRM bill: the client's name, each
// service's name/price/staff, each product's price/staff, the discount and the
// payment split. The CRM recomputes the totals and GST split the same way it
// does when booking and sends them; the payment split must still add up to the
// new total. Quantities are locked because stock was already deducted, and the
// row count is fixed so a bill can't gain or lose lines here.
exports.editAppointmentBill = async (req, res) => {
  const salonId = req.salon.salonId;
  const {
    id,
    customerName,
    services = [],
    products = [],
    paymentMethod,
  } = req.body;
  try {
    if (!isValidObjectId(id))
      return res
        .status(400)
        .send({ message: "invalid appointment", success: false });
    const appointment = await AppointmentModel.findOne({
      _id: id,
      salonId: new ObjectId(salonId),
    });
    if (!appointment)
      return res
        .status(404)
        .send({ message: "appointment not found", success: false });
    if (
      appointment.appointmentType !== "crm" ||
      ![3, 4].includes(appointment.status)
    ) {
      return res
        .status(400)
        .send({
          message: "Only completed CRM bills can be edited",
          success: false,
        });
    }
    if (
      !Array.isArray(services) ||
      services.length !== (appointment.services || []).length ||
      !Array.isArray(products) ||
      products.length !== (appointment.products || []).length
    ) {
      return res
        .status(400)
        .send({
          message: "services/products don't match the bill",
          success: false,
        });
    }

    const toAmount = (value) => {
      const n = Number(value);
      return value !== "" && value !== null && Number.isFinite(n) && n >= 0
        ? n
        : null;
    };
    const numbers = {};
    for (const key of [
      "subTotal",
      "total",
      "discount",
      "discountPercentage",
      "serviceSubTotal",
      "serviceGst",
      "serviceTotal",
      "productGst",
      "productSubTotal",
      "productTotal",
    ]) {
      if (req.body[key] === undefined) continue;
      const n = toAmount(req.body[key]);
      if (n === null)
        return res
          .status(400)
          .send({ message: `invalid ${key}`, success: false });
      numbers[key] = n;
    }
    if (numbers.total === undefined)
      return res
        .status(400)
        .send({ message: "total is required", success: false });

    // A changed staff pick has to be someone from this salon; an unchanged
    // one is kept even if that person has since been removed.
    const changedStaffIds = [
      ...services.map((row, i) => [
        row?.staffId,
        appointment.services[i]?.staffId,
      ]),
      ...products.map((row, i) => [
        row?.staffId,
        appointment.products[i]?.staffId,
      ]),
    ]
      .filter(([next, prev]) => next && String(next) !== String(prev || ""))
      .map(([next]) => String(next));
    if (!changedStaffIds.every(isValidObjectId))
      return res.status(400).send({ message: "invalid staff", success: false });
    const staff = await OwnerModel.find(
      {
        _id: { $in: [...new Set(changedStaffIds)] },
        salonId: new ObjectId(salonId),
      },
      { name: 1 },
    );
    const staffNames = new Map(staff.map((s) => [String(s._id), s.name]));
    if (changedStaffIds.some((sid) => !staffNames.has(sid)))
      return res
        .status(400)
        .send({ message: "staff not found in this salon", success: false });

    const editRow = (stored, sent, fields) => {
      const row = { ...stored };
      for (const field of fields)
        if (sent[field] !== undefined) row[field] = sent[field];
      const price = toAmount(sent.price);
      if (price === null) return null;
      row.price = price;
      if (
        sent.staffId &&
        String(sent.staffId) !== String(stored.staffId || "")
      ) {
        row.staffId = String(sent.staffId);
        row.staffName = staffNames.get(String(sent.staffId));
      }
      return row;
    };
    const nextServices = appointment.services.map((stored, i) =>
      editRow(stored, services[i] || {}, ["miniSubcategory", "name"]),
    );
    const nextProducts = appointment.products.map((stored, i) =>
      editRow(stored, products[i] || {}, ["gstAmount", "baseAmount"]),
    );
    if (nextServices.includes(null) || nextProducts.includes(null))
      return res
        .status(400)
        .send({ message: "every price must be 0 or more", success: false });
    if (
      nextServices.some(
        (row) => !String(row.miniSubcategory || row.name || "").trim(),
      )
    )
      return res
        .status(400)
        .send({ message: "service name is required", success: false });

    const obj = { ...numbers, services: nextServices, products: nextProducts };
    if (customerName !== undefined) {
      if (!String(customerName).trim())
        return res
          .status(400)
          .send({ message: "client name is required", success: false });
      obj["customer.name"] = String(customerName).trim();
    }
    if (paymentMethod !== undefined) {
      if (
        !Array.isArray(paymentMethod) ||
        paymentMethod.some((m) => !m?.name || toAmount(m.amount) === null)
      ) {
        return res
          .status(400)
          .send({ message: "invalid payment split", success: false });
      }
      obj.paymentMethod = paymentMethod.map((m) => ({
        name: m.name,
        amount: Number(m.amount),
      }));
      // Same rule as completing the appointment: anything left pending
      // makes it half completed.
      const pending =
        obj.paymentMethod.find((m) => m.name === "Pending")?.amount || 0;
      obj.status = pending > 0 ? 4 : 3;
    }
    const payments = obj.paymentMethod || appointment.paymentMethod || [];
    const paid =
      payments.reduce((sum, m) => sum + Number(m.amount || 0), 0) +
      Number(appointment.membershipCreditUsed || 0) +
      Number(appointment.advanceUsed || 0) +
      Number(appointment.cashbackUsed || 0);
    if (Math.abs(paid - numbers.total) > 0.01) {
      return res
        .status(400)
        .send({
          message: `payment split (${paid}) doesn't match the bill total (${numbers.total})`,
          success: false,
        });
    }

    const data = await AppointmentModel.findOneAndUpdate(
      { _id: appointment._id },
      { $set: obj },
      { new: true },
    );
    res
      .status(201)
      .send({ message: "bill updated successfully", data, success: true });
  } catch (err) {
    console.log(err);
    res.status(401).send({ message: "something went wrong", success: false });
  }
};

// Owner-only: undo a completed CRM bill, either cancelling it or reopening it
// as pending so it can be edited and completed again. Completing a bill
// (changeAppointmentStatus + generateAndSendAppointmentInvoice) deducts product
// stock, debits the advance and cashback used and credits loyalty cashback;
// both actions give those back. Cancel also returns the membership credits and
// used-product quantities taken at booking, the same as cancelling a pending
// appointment. Reopen keeps those (a pending appointment holds them) and clears
// the invoice, so completing it again runs the whole completion flow afresh.
exports.reverseCompletedAppointment = async (req, res) => {
  const salonId = req.salon.salonId;
  const { id, action } = req.body;
  try {
    if (!isValidObjectId(id))
      return res
        .status(400)
        .send({ message: "invalid appointment", success: false });
    if (!["cancel", "reopen"].includes(action))
      return res
        .status(400)
        .send({ message: "invalid action", success: false });

    // Claim the bill first so a double click can't reverse it twice. This
    // returns the bill as it was, which the reversal below works from.
    const update =
      action === "cancel"
        ? { $set: { status: 2, cancelledAt: new Date(), cancelledBy: "salon" } }
        : {
            $set: { status: 1, paymentMethod: [] },
            $unset: {
              invoiceId: "",
              appUnique: "",
              invoiceUrl: "",
              advanceUsed: "",
              cashbackUsed: "",
              cashback: "",
            },
          };
    const appointment = await AppointmentModel.findOneAndUpdate(
      {
        _id: id,
        salonId: new ObjectId(salonId),
        appointmentType: "crm",
        status: { $in: [3, 4] },
      },
      update,
    );
    if (!appointment)
      return res
        .status(404)
        .send({
          message: "Only completed CRM bills can be cancelled or reopened",
          success: false,
        });

    const userId = appointment.customer?._id;
    const failed = [];
    const step = async (name, fn) => {
      try {
        await fn();
      } catch (err) {
        console.log(`reverseCompletedAppointment ${name}:`, err);
        failed.push(name);
      }
    };
    await step("stock", async () => {
      for (const product of appointment.products || []) {
        const quantity = Number(product?.quantity || 0);
        if (
          !product?._id ||
          !isValidObjectId(String(product._id)) ||
          quantity <= 0
        )
          continue;
        await parlorModel.updateOne(
          {
            _id: new ObjectId(salonId),
            "products._id": new ObjectId(String(product._id)),
          },
          { $inc: { "products.$.stockQuantity": quantity } },
        );
      }
    });
    await step("advance", () =>
      creditAdvance(appointment.advanceUsed, userId, salonId, appointment),
    );
    // Refund what was redeemed before taking back what was earned, so the
    // wallet has the most to take the loyalty cashback back from.
    await step("cashback", () =>
      creditCashback(appointment.cashbackUsed, userId, salonId, appointment),
    );
    await step("loyalty", () => reverseLoyalityPoints(salonId, appointment));
    if (action === "cancel") {
      await step("membership", async () => {
        if (
          !(appointment.membershipCreditUsed > 0) ||
          !appointment.membershipId
        )
          return;
        await UserModel.updateOne(
          {
            phoneNumber: appointment.customer?.phoneNumber,
            "activeMembership._id": new ObjectId(
              String(appointment.membershipId),
            ),
          },
          {
            $inc: {
              "activeMembership.$.creditsLeft":
                appointment.membershipCreditUsed,
            },
          },
        );
      });
      await step("productUsed", async () => {
        for (const used of appointment.productUsed || []) {
          const size = Number(used?.sizeUsed || 0);
          if (!used?.itemId || size <= 0) continue;
          await parlorModel.updateOne(
            { _id: new ObjectId(salonId), "products.itemId": used.itemId },
            { $inc: { "products.$.totalSize": size } },
          );
        }
      });
      await step("feedback", () => cancelFeedback(appointment._id));
    }
    res.status(201).send({
      message: action === "cancel" ? "bill cancelled" : "bill reopened",
      data: { failed },
      success: true,
    });
  } catch (err) {
    console.log(err);
    res.status(401).send({ message: "something went wrong", success: false });
  }
};

exports.updatePaymentMethod = async (req, res) => {
  let { id, paymentMethod } = req.body;
  try {
    let appointment = await AppointmentModel.findById(id);
    if (!appointment)
      return res
        .status(401)
        .send({ message: "appointment not found", success: false });
    if (appointment.status !== 1)
      return res
        .status(401)
        .send({ message: "Payment Method can't be changed", success: false });
    let appointmentUpdated = await AppointmentModel.findByIdAndUpdate(
      { _id: id },
      { $set: { paymentMethod: paymentMethod } },
    );
    res
      .status(201)
      .send({ message: "Payment Method successfully updated", success: true });
  } catch (Err) {
    console.log(Err);
    res.status(401).send({ message: "something went wrong", success: false });
  }
};
exports.applyLoyalityPoints = async (salonId, servicesTotal, appointment) => {
  try {
    let applicable = true;
    if (applicable) {
      await addLoyalityPoints(salonId, servicesTotal, appointment);
    }
  } catch (error) {
    throw new Error("Not Applicable");
  }
};
exports.changeAppointmentStatus = async (req, res) => {
  let {
    id,
    status,
    paymentMethod,
    advanceUsed = 0,
    userId,
    comment,
    cashbackUsed = 0,
  } = req.body;
  let salonId = req.salon.salonId;
  try {
    let appointment = await AppointmentModel.findOne({ _id: id, salonId });

    if (!appointment)
      return res
        .status(401)
        .send({ message: "appointment not found", success: false });
    if (
      status === 3 &&
      appointment.status === 4 &&
      paymentMethod[4].amount === 0
    ) {
      let data = await AppointmentModel.findOneAndUpdate(
        { _id: id },
        { $set: { status: status, paymentMethod: paymentMethod } },
      );
      return res
        .status(201)
        .send({ message: "mark appointment completed", data: "done" });
    }
    if (status == 2 && appointment.status == 1 && appointment.consumptionStockManaged) {
      return professionalConsumption.cancelPending(req, res);
    }
    if (status == 2 && appointment.status == 1) {
      let data = await AppointmentModel.findOneAndUpdate(
        { _id: id },
        { $set: { status: status } },
      );
      // Cancelled appointment -> do not send the feedback message.
      await cancelFeedback(id);
      let refundAmount = appointment?.membershipCreditUsed;
      let advanceAmount = appointment?.advanceUsed;
      let membershipId = appointment?.membershipId;
      let clientPhone = appointment?.customer?.phoneNumber;
      if (refundAmount > 0) {
        let refund = await UserModel.findOneAndUpdate(
          {
            phoneNumber: clientPhone,
            "activeMembership._id": new ObjectId(membershipId),
          },
          { $inc: { "activeMembership.$[elem].creditsLeft": refundAmount } },
          { arrayFilters: [{ "elem._id": new ObjectId(membershipId) }] },
        );
      }
      if (advanceAmount > 0) {
        let refund = await UserModel.findOneAndUpdate(
          {
            phoneNumber: clientPhone,
            "advance.salonId": new ObjectId(salonId),
          },
          { $inc: { "advance.$.balance": advanceAmount } },
          { new: true },
        );
      }
      let productUsed = data.productUsed;
      if (productUsed.length > 0) {
        productUsed.forEach(async (product) => {
          let myproduct = await parlorModel.findOneAndUpdate(
            { _id: new ObjectId(salonId), "products.itemId": product.itemId },
            { $inc: { "products.$.totalSize": product.sizeUsed } },
          );
        });
      }
      return res
        .status(201)
        .send({ message: "mark appointment canceled", data: "done" });
    }
    let haveProducts = false;
    let products = [];
    if (appointment.products.length > 0) {
      haveProducts = true;
      products = appointment.products;
    }
    // console.log()
    let paymentCondition = await checkPaymentMethodTotal(
      paymentMethod,
      appointment.total,
      appointment.membershipCreditUsed,
      advanceUsed,
      cashbackUsed,
    );
    if (!paymentCondition)
      return res
        .status(401)
        .send({ message: "payment total mismatched", success: false });
    if (appointment && appointment.status == 1) {
      let obj = {};
      if (status) obj.status = paymentMethod[4].amount > 0 ? 4 : status;
      if (paymentMethod) obj.paymentMethod = paymentMethod;
      if (haveProducts) {
        for (let i = 0; i < products.length; i++) {
          let stockQuant = products[i].stockQuantity - products[i].quantity;
          let updated = await parlorModel.findOneAndUpdate(
            { _id: salonId, "products._id": new ObjectId(products[i]._id) },
            { $set: { "products.$.stockQuantity": stockQuant } },
          );
        }
      }
      let data = await AppointmentModel.findOneAndUpdate(
        { _id: id },
        { $set: obj },
        { new: true },
      );
      if (status === 3 && !appointment.invoiceId) {
        if (advanceUsed > 0) {
          await debitAdvance(advanceUsed, userId, salonId, paymentMethod, data);
        }
        if (cashbackUsed > 0) {
          await debitCashback(
            cashbackUsed,
            userId,
            salonId,
            paymentMethod,
            data,
          );
        }
        // Shared with the app flow (handleAppointmentPaymentWebhook) so a
        // visit completed in the CRM and one paid in the app produce the
        // same invoice.
        await generateAndSendAppointmentInvoice(id, salonId, {
          advanceUsed,
          cashbackUsed,
          comment,
        });
        // let invoiceHtml = await generateEmailTemplateForAppointmentInvoice('appointmentInvoice', details)
        // const outputPdfPath = `../../appointInvoice/${id}.pdf`;
        // let filePath = await convertHtmlToPdf(invoiceHtml, outputPdfPath)
        // let key = `pdfs/${id}.pdf`;
        // let bucketName = "smartsaloncrm"
        // let s3Url = await uploadPdfToS3(filePath, bucketName, key)
        // // await deleteLocalFile(filePath)
        // // let appointmentId = "65bb2c43aaa9f15694325b70";
        // let invoiceUrl = s3Url;
        // this.printAndSendInvoiceOfAppointment(id, invoiceUrl, salonName)
        return res
          .status(201)
          .send({ message: "mark appointment completed", data: "done" });
      }
      return res
        .status(201)
        .send({ message: "mark appointment completed", data: "done" });
    }
    res
      .status(401)
      .send({ message: "appointment updation failed", data: "false" });
  } catch (err) {
    console.log(err);
    res.status(401).send({ message: "something went wrong" });
  }
};

/**
 * Customer cancels their own upcoming app booking.
 *
 * A paid app booking is already status 3 (payment capture completes it), so
 * "upcoming" is decided by appointmentDate, not status. For a paid booking the
 * online amount is refunded through the same Razorpay account that collected
 * it, the cashback redeemed at checkout goes back to the wallet and the loyalty
 * cashback it earned is taken back. `refundStatus` is claimed atomically first
 * so a double tap can never issue two refunds.
 */
exports.cancelAppointmentFromApp = async (req, res) => {
  const { id, reason } = req.body;
  const phoneNumber = req.user?.phoneNumber;
  try {
    if (!isValidObjectId(id))
      return res
        .status(400)
        .send({ message: "Invalid appointment id", success: false });

    const appointment = await AppointmentModel.findOne({
      _id: id,
      "customer.phoneNumber": phoneNumber,
      appointmentType: "app",
    });
    if (!appointment)
      return res
        .status(404)
        .send({ message: "Appointment not found", success: false });
    if (appointment.status === 2)
      return res
        .status(400)
        .send({ message: "Appointment is already cancelled", success: false });
    if (appointment.appServiceCompleted)
      return res
        .status(400)
        .send({
          message: "This appointment is completed, so it can't be cancelled",
          success: false,
        });
    // Once the slot has started the service may already have been given,
    // so the booking can no longer be cancelled or refunded.
    if (
      appointment.appointmentDate &&
      new Date(appointment.appointmentDate) <= nowOnAppointmentClock()
    ) {
      return res
        .status(400)
        .send({
          message:
            "This appointment has already started, so it can't be cancelled",
          success: false,
        });
    }

    const paymentId = appointment?.razorPayObj?.id;
    const isPaidOnline = !!(
      appointment.isPaid &&
      appointment.isCaptured &&
      paymentId &&
      appointment.razorPayOrderAmount > 0
    );

    // Claim the cancellation. Only one request can win this update.
    const claimed = await AppointmentModel.findOneAndUpdate(
      {
        _id: id,
        status: { $ne: 2 },
        appServiceCompleted: { $ne: true },
        refundStatus: { $in: [null, "failed"] },
      },
      { $set: { refundStatus: isPaidOnline ? "processing" : "not_required" } },
      { new: true },
    );
    if (!claimed)
      return res
        .status(409)
        .send({ message: "Cancellation already in progress", success: false });

    let refund = null;
    if (isPaidOnline) {
      const razorInstance = await getRazorpayForAppointment(appointment);
      try {
        refund = await razorInstance.payments.refund(paymentId, {
          amount: Math.round(appointment.razorPayOrderAmount * 100),
          speed: "normal",
          notes: {
            appointmentId: String(id),
            reason: reason || "Cancelled by customer",
          },
          ...getRefundParams(appointment),
        });
      } catch (refundErr) {
        const msg =
          refundErr?.error?.description ||
          refundErr?.message ||
          "Refund failed";
        console.error(`Refund failed for appointment ${id}:`, refundErr);
        await AppointmentModel.updateOne(
          { _id: id },
          { $set: { refundStatus: "failed", refundError: msg } },
        );
        return res
          .status(502)
          .send({
            message: "Could not process the refund, please try again",
            success: false,
          });
      }
    }

    const update = {
      status: 2,
      cancelledAt: new Date(),
      cancelledBy: "customer",
      comment: reason || appointment.comment,
    };
    if (refund) {
      Object.assign(update, {
        refundStatus: "initiated",
        refundId: refund.id,
        refundAmount: refund.amount / 100,
        refundedAt: new Date(),
        refundResponse: refund,
        refundError: null,
      });
      if (isRouteAppointment(appointment))
        update.routeTransferStatus = "reversed";
    }
    await AppointmentModel.updateOne({ _id: id }, { $set: update });
    await skipPostPaymentSteps(id);
    await cancelFeedback(id);
    await notifyStaffOfCancellation(appointment);

    // Wallet reversals only apply once the booking was actually paid online:
    // that is the only path that debits cashback and earns loyalty points.
    const walletTouched = !!(appointment.isPaid && appointment.isCaptured);
    if (walletTouched) {
      const userId = appointment?.customer?._id;
      const salonId = appointment.salonId;
      try {
        if (appointment.cashbackUsed > 0) {
          // Only what the payment actually debited goes back. Bookings
          // paid before the follow-up steps existed were always debited.
          if (appointment.postPaymentSteps?.cashbackDebit)
            await returnCashbackIfCancelled(id);
          else
            await creditCashback(
              appointment.cashbackUsed,
              userId,
              salonId,
              appointment,
            );
        }
        if (appointment.cashback > 0) {
          const redeemable = await getRedeemableCashback(userId, salonId);
          const takeBack = Math.min(appointment.cashback, redeemable);
          if (takeBack > 0)
            await debitCashback(takeBack, userId, salonId, [], appointment);
        }
      } catch (walletErr) {
        console.error(
          `Wallet reversal failed for cancelled appointment ${id}:`,
          walletErr,
        );
      }
    }

    return res.status(201).send({
      message: refund
        ? "Appointment cancelled. Your refund has been initiated."
        : "Appointment cancelled successfully",
      success: true,
      data: {
        status: "cancelled",
        refundStatus: refund ? "initiated" : "not_required",
        refundAmount: refund ? refund.amount / 100 : 0,
        cashbackReturned: walletTouched
          ? Number(appointment.cashbackUsed || 0)
          : 0,
      },
    });
  } catch (err) {
    console.error(err);
    res.status(500).send({ message: "something went wrong", success: false });
  }
};

const sendAppInvoiceToUser = async (details, salonName, id, salonId) => {
  let invoiceHtml = await generateEmailTemplateForAppointmentInvoice(
    "appointmentInvoice",
    details,
  );
  const outputPdfPath = `../../appointInvoice/${id}.pdf`;
  let filePath = await convertHtmlToPdf(invoiceHtml, outputPdfPath);
  let key = `pdfs/${id}.pdf`;
  let bucketName = "smartsaloncrm";
  let contentType = "application/pdf";
  let s3Url = await uploadFileToS3(filePath, bucketName, key, contentType);
  let invoiceUrl = `https://smartsaloncrm.s3.ap-south-1.amazonaws.com/${key}`;
  this.printAndSendInvoiceOfAppointment(id, invoiceUrl, salonName, salonId);
};

/**
 * Work that follows an app booking's payment: tell the assigned staff, spend
 * the cashback redeemed at checkout, and send the invoice.
 *
 * A booking's payment is confirmed through either of two independent routes:
 *   - handleAppointmentPaymentWebhook   (Razorpay server-to-server webhook)
 *   - captureOnlinePaymentForOrder      (client-driven capture from the app)
 * Both update on `{ isCaptured: false }`, so only the winner writes the
 * pending steps (newPostPaymentSteps) and runs them. Each step is then claimed
 * on its own, so a step that throws - or a process that dies halfway - leaves
 * the others alone and is retried by the payment reconciler
 * (retryPostPaymentFollowUps) instead of being lost. Nothing here throws: the
 * money is already captured, so a follow-up problem must not fail the payment.
 */
const POST_PAYMENT_STEPS = ["ownerNotification", "cashbackDebit", "invoice"];
const POST_PAYMENT_MAX_ATTEMPTS = 5;
// A step still "processing" after this long died mid-run and may run again.
const POST_PAYMENT_STALE_MS = 10 * 60 * 1000;
// The reconciler leaves a just-confirmed payment to the request confirming it.
const POST_PAYMENT_RETRY_AFTER_MS = 2 * 60 * 1000;

const stepPath = (step) => `postPaymentSteps.${step}`;

/** Fields the capture update writes: every step pending, nothing run yet. */
const newPostPaymentSteps = (appointment) => ({
  postPaymentPending: true,
  postPaymentSteps: {
    ownerNotification: { status: "pending", attempts: 0 },
    cashbackDebit: {
      status:
        Number(appointment?.cashbackUsed || 0) > 0 ? "pending" : "skipped",
      attempts: 0,
    },
    invoice: { status: "pending", attempts: 0 },
  },
});

/**
 * Spend the cashback an app booking redeemed at checkout. Throws when the
 * wallet was not debited, so the step is retried.
 */
async function debitRedeemedCashback(appointment) {
  const amount = Number(appointment?.cashbackUsed || 0);
  if (amount <= 0) return;
  // An earlier attempt may have debited the wallet and died before the step
  // was marked done; its log entry is the record of that.
  const alreadyDebited = await CashBackLog.exists({
    type: "debit",
    "appointment.appointmentId": appointment._id,
    amount,
  });
  if (alreadyDebited) return;
  const result = await debitCashback(
    amount,
    appointment?.customer?._id,
    appointment?.salonId,
    appointment?.paymentMethod,
    appointment,
  );
  if (!result?.success)
    throw new Error(result?.message || "Cashback debit failed");
}

const postPaymentStepRunners = {
  ownerNotification: (appointment) =>
    NotificationForOwner(appointment.services, appointment),
  cashbackDebit: debitRedeemedCashback,
  // Payment captured -> the visit is complete, so it gets the same invoice a
  // CRM-completed visit gets. An invoiceId means an earlier run issued it.
  invoice: async (appointment) => {
    if (appointment.invoiceId) return;
    await generateAndSendAppointmentInvoice(
      appointment._id,
      appointment.salonId,
    );
  },
};

function claimPostPaymentStep(appointmentId, step) {
  const path = stepPath(step);
  return AppointmentModel.findOneAndUpdate(
    {
      _id: appointmentId,
      status: { $ne: 2 },
      [`${path}.attempts`]: { $lt: POST_PAYMENT_MAX_ATTEMPTS },
      $or: [
        { [`${path}.status`]: { $in: ["pending", "failed"] } },
        {
          [`${path}.status`]: "processing",
          [`${path}.processingAt`]: {
            $lte: new Date(Date.now() - POST_PAYMENT_STALE_MS),
          },
        },
      ],
    },
    {
      $set: {
        [`${path}.status`]: "processing",
        [`${path}.processingAt`]: new Date(),
      },
      $inc: { [`${path}.attempts`]: 1 },
    },
    { new: true },
  );
}

function finishPostPaymentStep(appointmentId, step, error) {
  const path = stepPath(step);
  return AppointmentModel.updateOne(
    { _id: appointmentId, [`${path}.status`]: "processing" },
    {
      $set: {
        [`${path}.status`]: error ? "failed" : "done",
        [`${path}.error`]: error ? String(error?.message || error) : null,
      },
    },
  );
}

/**
 * Put back the cashback a cancelled booking's payment debited. Both the
 * cancellation and a debit that was still running when it happened call this;
 * the "done" -> "reversed" claim makes sure only one of them credits it.
 */
async function returnCashbackIfCancelled(appointmentId) {
  const path = stepPath("cashbackDebit");
  const claimed = await AppointmentModel.findOneAndUpdate(
    { _id: appointmentId, status: 2, [`${path}.status`]: "done" },
    { $set: { [`${path}.status`]: "reversed" } },
    { new: true },
  );
  if (!claimed) return false;
  await creditCashback(
    claimed.cashbackUsed,
    claimed.customer?._id,
    claimed.salonId,
    claimed,
  );
  return true;
}

/** A cancelled booking needs none of the steps that have not run yet. */
async function skipPostPaymentSteps(appointmentId) {
  const staleBefore = new Date(Date.now() - POST_PAYMENT_STALE_MS);
  for (const step of POST_PAYMENT_STEPS) {
    const path = stepPath(step);
    await AppointmentModel.updateOne(
      {
        _id: appointmentId,
        $or: [
          { [`${path}.status`]: { $in: ["pending", "failed"] } },
          {
            [`${path}.status`]: "processing",
            [`${path}.processingAt`]: { $lte: staleBefore },
          },
        ],
      },
      { $set: { [`${path}.status`]: "skipped" } },
    );
  }
}

// A step that can still run: not started, running, or failed with retries left.
const openPostPaymentStepConditions = () =>
  POST_PAYMENT_STEPS.flatMap((step) => {
    const path = stepPath(step);
    return [
      { [`${path}.status`]: { $in: ["pending", "processing"] } },
      {
        [`${path}.status`]: "failed",
        [`${path}.attempts`]: { $lt: POST_PAYMENT_MAX_ATTEMPTS },
      },
    ];
  });

async function runPostPaymentFollowUps(appointmentId) {
  try {
    const current = await AppointmentModel.findById(appointmentId, {
      status: 1,
    }).lean();
    if (!current) return;

    if (current.status === 2) {
      await skipPostPaymentSteps(appointmentId);
    } else {
      for (const step of POST_PAYMENT_STEPS) {
        const appointment = await claimPostPaymentStep(appointmentId, step);
        if (!appointment) continue;
        try {
          await postPaymentStepRunners[step](appointment);
          await finishPostPaymentStep(appointmentId, step);
          if (step === "cashbackDebit")
            await returnCashbackIfCancelled(appointmentId);
        } catch (err) {
          console.error(
            `Post-payment step ${step} failed for appointment ${appointmentId}:`,
            err,
          );
          await finishPostPaymentStep(appointmentId, step, err);
        }
      }
    }

    // Off the reconciler's queue once nothing is left that could run.
    await AppointmentModel.updateOne(
      {
        _id: appointmentId,
        postPaymentPending: true,
        $nor: openPostPaymentStepConditions(),
      },
      { $unset: { postPaymentPending: "" } },
    );
  } catch (err) {
    console.error(
      `Post-payment follow-ups failed for appointment ${appointmentId}:`,
      err,
    );
  }
}

/**
 * Re-run the post-payment steps that failed or were interrupted. Called by the
 * payment reconciler (controllers/paymentReconciler.js).
 */
exports.retryPostPaymentFollowUps = async ({ limit = 50 } = {}) => {
  const due = await AppointmentModel.find(
    {
      postPaymentPending: true,
      razorPaycapturedAt: {
        $lte: new Date(Date.now() - POST_PAYMENT_RETRY_AFTER_MS),
      },
    },
    { _id: 1 },
  )
    .sort({ razorPaycapturedAt: 1 })
    .limit(limit)
    .lean();

  for (const { _id } of due) await runPostPaymentFollowUps(_id);
  return due.length;
};

/**
 * Build the invoice for a completed appointment and push it to the customer
 * (PDF -> S3 -> WhatsApp), then apply loyalty points and the last-visit stamp.
 *
 * Shared by BOTH completion paths so an appointment completed in the CRM and one
 * paid through the app produce an identical invoice:
 *   CRM : changeAppointmentStatus, when the status moves to 3 (completed)
 *   App : handleAppointmentPaymentWebhook, on payment.captured
 *
 * `options` carries the CRM-only fields (advanceUsed / cashbackUsed / comment).
 * Anything left undefined is not written, so the app flow does not overwrite
 * values it knows nothing about.
 *
 * @returns {Promise<{invoiceId: any, appUnique: string}|null>} null when the
 *          appointment or the salon no longer exists.
 */
async function generateAndSendAppointmentInvoice(
  appointmentId,
  salonId,
  options = {},
) {
  const { advanceUsed, cashbackUsed, comment } = options;

  let appointment = await AppointmentModel.findOne({ _id: appointmentId });
  if (!appointment) return null;

  let invoiceId = await getInvoiceNumber(salonId);
  let randomWord = await mixNumberAndLetters(invoiceId);
  let salon = await parlorModel.findOne(
    { _id: salonId },
    {
      name: 1,
      address: 1,
      address2: 1,
      stateName: 1,
      contactNumber: 1,
      gstNumber: 1,
      isCashback: 1,
      uniqueCode: 1,
    },
  );
  if (!salon) return null;
  let appUnique = `${salon.uniqueCode}${randomWord}`;

  // Only write the CRM-supplied fields when they were actually supplied.
  let invoiceFields = { invoiceId: invoiceId, appUnique: appUnique };
  if (advanceUsed !== undefined) invoiceFields.advanceUsed = advanceUsed;
  if (comment !== undefined) invoiceFields.comment = comment;
  if (cashbackUsed !== undefined) invoiceFields.cashbackUsed = cashbackUsed;

  let appointmentDetail = await AppointmentModel.findOneAndUpdate(
    { _id: appointmentId },
    { $set: invoiceFields },
  );
  let appDate = new Date(appointmentDetail.appointmentDate);
  let months = [
    "January",
    "February",
    "March",
    "April",
    "May",
    "June",
    "July",
    "August",
    "September",
    "October",
    "November",
    "December",
  ];
  let formattedDate =
    appDate.getDate() +
    " " +
    months[appDate.getMonth()] +
    " " +
    appDate.getFullYear();
  // let owner = await owner.findOne({_id: salon.detail})
  // -----------------------------------------------------------------------
  // Everything from here to the staff lookup mirrors the bill the salon
  // prints from the CRM (crmbeu/src/components/bills/index.js), so the PDF
  // sent on WhatsApp is the same document. Helper names are kept identical
  // to that file so the two can be read side by side.
  // -----------------------------------------------------------------------
  let formatValue = (value) =>
    typeof value === "number" && value > 0
      ? parseFloat(value.toFixed(2))
      : value;

  // The CRM's checkZero: an explicit 0 is a real value, only a missing one
  // falls back.
  let checkZero = (value1, value2) => {
    if (value1 === 0) return value1;
    if (!value1) return value2;
    return value1;
  };

  // calculateGst() from crmbeu/src/utils/services.js. The CRM reads
  // `gstApplied` out of localStorage; on the server it comes off the salon.
  let calculateGst = (val, inputDate) => {
    if (!val || !inputDate)
      return { baseAmount: val || 0, gstAmount: 0, finalAmount: val || 0 };
    let referenceDate = new Date("2025-09-22");
    referenceDate.setHours(0, 0, 0, 0);
    let userDate = new Date(inputDate);
    userDate.setHours(0, 0, 0, 0);
    let gstRate = userDate < referenceDate ? 0.18 : 0.05;
    let baseAmount, gstAmount, finalAmount;
    if (salon?.gstApplied == "true") {
      baseAmount = val;
      gstAmount = val * gstRate;
      finalAmount = baseAmount + gstAmount;
    } else {
      baseAmount = val / (1 + gstRate);
      gstAmount = val - baseAmount;
      finalAmount = val;
    }
    return {
      baseAmount: formatValue(baseAmount),
      gstAmount: formatValue(gstAmount),
      finalAmount: formatValue(finalAmount),
    };
  };

  // App bookings are charged `appPrice`; the `price` on those same rows is the
  // walk-in rate and must never reach an app receipt. CRM rows carry only
  // `price`.
  let isAppBooking = appointment.appointmentType === "app";
  let getServiceRate = (service) => {
    let rate = isAppBooking
      ? (service?.appPrice ?? service?.price)
      : service?.price;
    return parseFloat(rate) || 0;
  };

  // An app booking carries a discount only when the customer holds an in-app
  // membership; default the percentage either way instead of letting
  // `undefined / 100` turn every downstream total into NaN.
  let discountPercentage = appointment.discountPercentage || 0;
  let productsTotal =
    appointmentDetail?.products?.reduce(
      (total, product) =>
        total + Number(product.price || 0) * Number(product.quantity || 0),
      0,
    ) || 0;

  // The invoice template prints {{miniSubcategory}} for each service row; app
  // bookings send the service as {{name}}, so fill it in when it is missing.
  // `rate` is the Rate column, exactly what the CRM bill puts there.
  let invoiceServices = (appointmentDetail.services || []).map((service) => {
    let row =
      service && typeof service.toObject === "function"
        ? service.toObject()
        : { ...service };
    if (!row.miniSubcategory)
      row.miniSubcategory =
        row.name || row.subCategory || row.subcategory || "Service";
    row.rate = getServiceRate(row);
    return row;
  });

  // Service Total on the bill: the sum of the Rate column, nothing else.
  let servicesTotal = invoiceServices.reduce(
    (total, row) => total + row.rate,
    0,
  );
  let discountAmount = Number(
    (servicesTotal * (discountPercentage / 100)).toFixed(2),
  );
  // The CRM prints the stored discount amount; fall back to the percentage
  // for older rows that only recorded that.
  let serviceDiscount = checkZero(appointment.discount, discountAmount) || 0;

  // An app booking was charged `total`: appPrice less any membership discount,
  // plus each service's own GST rate, floored at booking time. Re-deriving
  // that here would print a figure
  // the customer was never charged, so use the stored amount and let GST
  // absorb the sub-rupee flooring - exactly what the CRM bill does. Products
  // are backed out first; the app cannot sell any, so this is normally a
  // no-op, but it stops a CRM-added product being counted twice.
  let appServiceTotal = formatValue(
    Number(appointment.total || 0) - productsTotal,
  );
  // The taxable value is the list price less the membership discount, which
  // is what GST was actually charged on. A non-member's discount is 0, so
  // this is the plain service total exactly as before.
  let appServiceSubTotal = formatValue(
    Math.min(servicesTotal - serviceDiscount, appServiceTotal),
  );
  let appServiceGst = formatValue(appServiceTotal - appServiceSubTotal);

  // CRM bookings arrive with the GST split already computed by the CRM
  // front-end and those values are used as sent; older rows that predate the
  // split fall back to the same calculateGst the bill uses.
  // Mirrors the CRM verbatim, quirk included: it writes
  //   checkZero(data?.serviceSubTotal, serviceTotal || 0 - parseFloat(serviceDiscount))
  // and `||` binds looser than `-`, so the discount is only ever subtracted
  // when the service total is 0. Subtracting it here instead would print a
  // different taxable value than the salon sees on screen - and a negative
  // one whenever the discount exceeds the services.
  let serviceTaxable = checkZero(
    appointment.serviceSubTotal,
    servicesTotal || 0 - serviceDiscount,
  );
  let { baseAmount, gstAmount, finalAmount } = calculateGst(
    serviceTaxable,
    appointmentDetail.appointmentDate,
  );

  let serviceSubTotal = isAppBooking
    ? appServiceSubTotal
    : checkZero(appointment.serviceSubTotal, baseAmount || 0);
  let serviceGst = isAppBooking
    ? appServiceGst
    : checkZero(appointment.serviceGst, gstAmount || 0);
  let serviceTotal = isAppBooking
    ? appServiceTotal
    : checkZero(appointment.serviceTotal, finalAmount || 0);

  // Not printed, but applyLoyalityPoints and the GST columns key off these.
  // Cashback has always accrued on the percentage-derived discount, so that
  // stays as it was rather than switching to the displayed amount.
  let updatedServiceTotal = isAppBooking
    ? serviceTotal
    : servicesTotal - parseFloat(discountAmount);
  let taxableTotal = isAppBooking
    ? serviceSubTotal
    : salon?.gstApplied == "true"
      ? updatedServiceTotal
      : Number((updatedServiceTotal / 1.05).toFixed(2));
  let gstCharges = isAppBooking
    ? Number((serviceGst / 2).toFixed(2))
    : Number(((taxableTotal * 0.05) / 2).toFixed(2));

  // Product totals, with the CRM's fallbacks for rows saved before the split
  // was stored.
  let productSubTotal = appointment.productSubTotal
    ? appointment.productSubTotal
    : formatValue(productsTotal / 1.18);
  let productGst = appointment.productGst
    ? appointment.productGst
    : formatValue(productSubTotal * 0.18);

  // The WhatsApp invoice mirrors the CRM's printable bill, which resolves each
  // staffId against the salon's staff list. App rows already carry a name;
  // CRM rows carry only the id (and older ones a misspelled `satffName`).
  let staffList = await OwnerModel.find(
    { salonId: salonId },
    { name: 1 },
  ).lean();
  let staffById = new Map(
    (staffList || []).map((elm) => [String(elm._id), elm.name]),
  );
  let resolveStaffName = (row) =>
    staffById.get(String(row?.staffId)) ||
    row?.staffName ||
    row?.satffName ||
    "";

  invoiceServices = (invoiceServices || []).map((row) => ({
    ...row,
    staffDisplayName: resolveStaffName(row),
  }));

  let invoiceProducts = (appointmentDetail.products || []).map((product) => {
    let row =
      product && typeof product.toObject === "function"
        ? product.toObject()
        : { ...product };
    let price = Number(row.price || 0);
    let quantity = Number(row.quantity || 0);
    // CRM rows arrive with the split already computed; the bill falls back
    // to calculateProductGst(price), which always divides by 1.18, so a row
    // is never blank. Same fallback here.
    let prodBaseAmount = formatValue(price / 1.18);
    let baseAmount = row.baseAmount || prodBaseAmount || 0;
    let gstAmount = row.gstAmount || formatValue(price - prodBaseAmount) || 0;
    return {
      ...row,
      baseAmount,
      gstAmount,
      staffDisplayName: resolveStaffName(row),
      lineTotal: Number((price * quantity).toFixed(2)),
    };
  });

  // Payment options, exactly as the CRM bill lists them: what was collected,
  // plus the balances spent against the visit. Only non-zero rows are shown.
  let membershipCreditUsed = Number(appointment?.membershipCreditUsed || 0);
  let advanceSpent = Number(advanceUsed ?? appointmentDetail?.advanceUsed ?? 0);
  let cashbackSpent = Number(
    cashbackUsed ?? appointmentDetail?.cashbackUsed ?? 0,
  );

  let paymentMethods = [
    ...(appointmentDetail?.paymentMethod || []).map((elm) => ({
      name: elm?.name,
      amount: Number(elm?.amount || 0),
    })),
    { name: "Membership Used", amount: membershipCreditUsed },
    { name: "Advance Used", amount: advanceSpent },
    { name: "Cashback Used", amount: cashbackSpent },
  ].filter((elm) => elm.amount > 0);

  let netPayable = Math.round(
    Number(serviceTotal || 0) + Number(productsTotal || 0),
  );

  let userDetail = {};
  if (appointment?.membershipCreditUsed > 0) {
    let user = await UserModel.findOne(
      {
        phoneNumber: appointmentDetail?.customer?.phoneNumber,
        "activeMembership._id": new ObjectId(appointmentDetail?.membershipId),
      },
      { "activeMembership.$": 1 },
    );
    userDetail = user.toObject();
  }
  let details = {
    salonName:
      salon.name === "Smart Salon" ? "Pro Plus Smart Salon" : salon.name,
    salonAddress: salon.address,
    salonAddress2: salon.address2,
    salonStateName: salon.stateName,
    salonContactNumber: salon.contactNumber,
    salonGSTNumber: salon.gstNumber,
    invoiceNumber: invoiceId,
    appointmentDate: formattedDate,
    customerName: appointmentDetail?.customer?.name || null,
    customerNumber:
      appointmentDetail?.customer?.phoneNumber || salon.contactNumber,
    customerGSTNumber: appointmentDetail?.customer?.gstNumber || null,
    services: invoiceServices,
    products: invoiceProducts,
    hasProducts: invoiceProducts.length > 0,
    servicesTotal: servicesTotal || 0,
    productsTotal: productsTotal || 0,
    productSubTotal: productSubTotal || 0,
    productGst: productGst || 0,
    productTotal: appointment.productTotal || 0,
    serviceSubTotal: serviceSubTotal,
    serviceGst: serviceGst,
    serviceTotal: serviceTotal,
    taxableAmount: taxableTotal,
    gstCharges: gstCharges,
    total: appointment?.total || "NaN",
    // total: appointment.total,
    discount: serviceDiscount || 0,
    membershipCreditUsed: membershipCreditUsed,
    showMembership: membershipCreditUsed > 0,
    advanceUsed: advanceSpent,
    cashbackUsed: cashbackSpent,
    paymentMethods: paymentMethods,
    hasPaymentMethods: paymentMethods.length > 0,
    netPayable: netPayable,
    membership: userDetail?.activeMembership?.[0] || null,
  };
  let salonName = salon.name;
  let customerId = appointmentDetail?.customer?._id;
  if (salon?.isCashback)
    await module.exports.applyLoyalityPoints(
      salonId,
      updatedServiceTotal,
      appointment,
    );
  await updateLastVisitedDate(customerId, salonId, appDate);
  // salonId is a string from the CRM but an ObjectId on the app path, so
  // compare as strings – otherwise the opt-out salon would still be invoiced.
  if (String(salonId) !== "660551369b6fcd621c0caf71") {
    sendAppInvoiceToUser(details, salonName, appointmentId, salonId).catch(
      (err) => console.error("sendAppInvoiceToUser failed:", err),
    );
  }
  return { invoiceId, appUnique };
}

exports.sendMemInvoiceToUser = async (details, salonName, id, salonId) => {
  let invoiceHtml = await generateEmailTemplateForAppointmentInvoice(
    "membershipInvoice",
    details,
  );
  const outputPdfPath = `../../appointInvoice/${id}.pdf`;
  let filePath = await convertHtmlToPdf(invoiceHtml, outputPdfPath);
  let key = `pdfs/${id}.pdf`;
  let bucketName = "smartsaloncrm";
  let s3Url = await uploadFileToS3(filePath, bucketName, key);
  let invoiceUrl = `https://smartsaloncrm.s3.ap-south-1.amazonaws.com/${key}`;
  this.printAndSendInvoiceOfMembership(id, invoiceUrl, salonName, salonId);
};

const convertHtmlToPdf = async (htmlContent, outputPdfPath) => {
  let browser;
  try {
    browser = await puppeteer.launch({
      headless: true,
      args: ["--no-sandbox", "--disable-setuid-sandbox"],
    });
    const page = await browser.newPage();
    await page.setContent(htmlContent, { waitUntil: "networkidle0" });

    const pdfPath = path.join(__dirname, outputPdfPath);
    fs.mkdirSync(path.dirname(pdfPath), { recursive: true });
    await page.pdf({ path: pdfPath, format: "A4", printBackground: true });
    console.log("PDF successfully created at:", pdfPath);
    return pdfPath;
  } catch (err) {
    console.error("Error:", err);
    throw err;
  } finally {
    if (browser) await browser.close();
  }
};

const deleteLocalFile = (filePath) => {
  fs.unlink(filePath, (err) => {
    if (err) {
      console.error("Failed to delete file:", err);
      throw err;
    }
    console.log("File deleted successfully:", filePath);
  });
};

exports.generateInvoice = async (req, res) => {
  let salonId = req.salon.salonId;
  try {
    let data = await AppointmentModel.findOne({ _id: salonId });
    let appointment = await AppointmentModel.find({ salonId: salonId })
      .sort({ invoiceId: 1 })
      .limit(1);
    res
      .status(201)
      .send({ message: "print current invoice", data: appointment });
  } catch (err) {
    res.status(401).send({ message: "something went wrong", data: data });
  }
};

exports.printAndSendInvoiceOfAppointment = async (
  appointmentId,
  invoiceUrl,
  salonName,
  salonId,
) => {
  // let {appointmentId, invoiceUrl, salonName} = req.body;
  try {
    let data = await AppointmentModel.findOneAndUpdate(
      { _id: new ObjectId(appointmentId) },
      { $set: { invoiceUrl: invoiceUrl } },
    );
    let name = data?.customer?.name?.split(" ")[0] || "user";
    let phoneNumbers = [data?.customer?.phoneNumber];
    sendWhatsAppUtilityMessage(data, salonName);
    // if(salonId === "660551369b6fcd621c0caf4d") phoneNumbers = [...phoneNumbers, 8601314000]
    // let recipients = phoneNumbers.map(c => ({
    //     "mobiles": `91${c}`,
    //     "name": name || "User",
    //     "amount": data.total,
    //     "uniqueId": data.appUnique
    // }));
    // let body = {
    //     "template_id": salonName === "Smart Salon" ? config.SMART_SALON_INVOICE : config.MONSOON_SALON_INVOICE,
    //     "short_url": "0",
    //     "recipients": recipients
    // }
    // await axios.post('https://control.msg91.com/api/v5/flow/',  body,
    //     {"headers": {
    //       "authkey": config.AUTHKEY,
    //       "content-type": "application/JSON"
    // }})
    console.log("done");
  } catch (Err) {
    console.log(Err);
  }
};
exports.printAndSendInvoiceOfMembership = async (
  appointmentId,
  invoiceUrl,
  salonName,
  salonId,
) => {
  // let {appointmentId, invoiceUrl, salonName} = req.body;
  try {
    let data = await MembershipSaleModel.findOneAndUpdate(
      { _id: new ObjectId(appointmentId) },
      { $set: { invoiceUrl: invoiceUrl } },
    );
    sendWhatsAppUtilityMessageForMembership(data, salonName);
    // if(salonId === "660551369b6fcd621c0caf4d") phoneNumbers = [...phoneNumbers, 8601314000]
    // let recipients = phoneNumbers.map(c => ({
    //     "mobiles": `91${c}`,
    //     "name": name || "User",
    //     "amount": data.total,
    //     "uniqueId": data.appUnique
    // }));
    // let body = {
    //     "template_id": salonName === "Smart Salon" ? config.SMART_SALON_INVOICE : config.MONSOON_SALON_INVOICE,
    //     "short_url": "0",
    //     "recipients": recipients
    // }
    // await axios.post('https://control.msg91.com/api/v5/flow/',  body,
    //     {"headers": {
    //       "authkey": config.AUTHKEY,
    //       "content-type": "application/JSON"
    // }})
    console.log("done");
  } catch (Err) {
    console.log(Err);
  }
};
// exports.getSingleAppointment = async(req, res) => {
//     let id = req.params.id
//     try{
//         let data1 = await AppointmentModel.findOne({_id: id})
//         res.status(201).send({message: "appointment get successfully", data: appointment})
//     }catch(Err){
//         console.log(Err)
//         res.status(401).send({message: "something went wrong"})
//     }
// }

exports.getAppointmentInvoice = async (req, res) => {
  let id = req.query.id;
  try {
    let data = await AppointmentModel.findOne(
      { _id: new ObjectId(id) },
      { invoiceUrl: 1, _id: 0 },
    );
    res.redirect(data.invoiceUrl);
  } catch (err) {
    console.log(err);
    res.status(401).send("something went wrong");
  }
};

exports.usedProductInAppointment = async (req, res) => {
  let salonId = req.salon.salonId;
  let { appointmentId, productUsed } = req.body;
  try {
    const appointment = await AppointmentModel.findOne({ _id: appointmentId, salonId });
    if (!appointment) return res.status(404).send({ message: "Appointment not found" });
    if (appointment.consumptionStockManaged) return res.status(409).send({ message: "Consumption is managed by the appointment services; the old quantity editor is disabled" });
    let inventory = await AppointmentModel.findOneAndUpdate(
      { _id: new ObjectId(appointmentId) },
      { $set: { productUsed: productUsed } },
    );
    let productExist = true;
    productUsed.forEach(async (product) => {
      let myproduct = await parlorModel.findOne({
        _id: salonId,
        "product.itemId": product.itemId,
      });
      if (!myproduct) {
        productExist = false;
      }
    });
    if (!productExist)
      return res
        .status(401)
        .send({ message: "product not found in your inventory" });
    productUsed.forEach(async (product) => {
      let myproduct = await parlorModel.findOneAndUpdate(
        { _id: new ObjectId(salonId), "products.itemId": product.itemId },
        { $inc: { "products.$.totalSize": -product.sizeUsed } },
      );
    });
    res
      .status(201)
      .send({ message: "product used in appointment", data: "done" });
  } catch (err) {
    res.status(401).send({ message: "something went wrong" });
  }
};

const deleteAppoint = async (req, res) => {
  // let {id} = req.body;
  try {
    let data1 = await AppointmentModel.find({
      salonId: new ObjectId("65d88eb7a63145cf02a920f9"),
      createdAt: { $gt: "2024-01-01", $lte: "2024-03-31" },
    });
    console.log(data1);
    for (let i = 0; i < data1.length; i++) {
      console.log(data1[i]._id);
      let data = await AppointmentModel.findOneAndDelete({ _id: data1[i] });
    }
  } catch (Err) {
    console.log(Err);
    // res.status(401).send({message: "something went wrong"})
  }
};
// deleteAppoint()

const changeAppointmentMonth = async () => {
  try {
    let data = await AppointmentModel.find({
      salonId: new ObjectId("65d85719a78d9240282add95"),
      appointmentDate: { $gt: "2024-03-01", $lt: "2024-04-01" },
    });
    for (let i = 0; i < data.length; i++) {
      const dateString = data[i].appointmentDate;
      const date = new Date(dateString);
      date.setUTCMonth(3);
      const updatedDateString = date.toISOString();
      // let data1 = await AppointmentModel.findOneAndUpdate({_id: new ObjectId(data[i]._id)},{$set: {appointmentDate: updatedDateString}});
    }
  } catch (err) {
    console.log(err);
  }
};
// changeAppointmentMonth()

function convertStringNumbers(array) {
  return array.map((item) => {
    const newItem = {};
    for (const [key, value] of Object.entries(item)) {
      // Check if the value is a string that can be converted to a number
      if (typeof value === "string" && !isNaN(value) && value.trim() !== "") {
        newItem[key] = parseFloat(value);
      } else {
        newItem[key] = value; // Keep original value if not convertible
      }
    }
    return newItem;
  });
}

const changeStringToNumber = async () => {
  // let appts = await AppointmentModel.find({"services.price":{$type: "string"}})
  // for(let i = 0; i < appts)
  // let data1 = await AppointmentModel.findOne({_id: new ObjectId("67efabd1653d6da33222cc13")})
  // console.log(data1.services)
  // let services = convertStringNumbers(data1.services)
  // console.log(services)
  //     let data = AppointmentModel.findOneAndUpdate({_id: ObjectId("")}, {$set: {

  //     }})

  const appts = await AppointmentModel.find({
    "services.price": { $type: "string" },
  });

  // console.log(`Found ${appts.length} appointments with string prices to update`);

  // Process each appointment
  for (const appointment of appts) {
    // Convert string prices to numbers
    const updatedServices = convertStringNumbers(appointment.services);
    console.log(updatedServices);
    // Update the document
    const result = await AppointmentModel.findOneAndUpdate(
      { _id: appointment._id },
      { $set: { services: updatedServices } },
      { new: true }, // Return the updated document
    );

    // console.log(result)
  }
};
// changeStringToNumber()
