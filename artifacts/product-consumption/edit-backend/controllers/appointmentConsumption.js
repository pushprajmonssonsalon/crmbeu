const mongoose = require("mongoose");
const Appointment = require("../models/appointment");
const Salon = require("../models/parlor");
const User = require("../models/user");
const { buildFeedbackFieldsForCreate } = require("../services/feedbackService");
const { fail, prepareServices, stockUpdate, aggregateUsage, round } = require("../utils/professionalConsumption");

async function transaction(work) {
  const session = await mongoose.startSession();
  try {
    let result;
    await session.withTransaction(async () => { result = await work(session); });
    return result;
  } finally {
    await session.endSession();
  }
}

async function adjustStock(salonId, previous, next, session) {
  const command = stockUpdate(salonId, previous, next);
  if (!command) return;
  const result = await Salon.updateOne(command.filter, command.update, { ...command.options, session });
  if (result.matchedCount !== 1) fail("Professional stock has changed or is insufficient. Refresh the products and try again.", 409);
}

function sendError(res, error) {
  console.error("Professional product consumption:", error.message);
  const unsupported = error.code === 20 || /Transaction numbers are only allowed|replica set/i.test(error.message);
  return res.status(unsupported ? 503 : error.status || 500).send({
    message: unsupported ? "Product consumption requires MongoDB transactions. Configure the database as a replica set before booking with consumption."
      : error.status ? error.message : "Could not save professional consumption. No inventory changes were committed.",
    success: false,
  });
}

exports.book = async (req, res) => {
  try {
    const body = req.body;
    const salonId = req.salon.salonId;
    if (!Array.isArray(body.services) || !body.services.length) fail("Select a service");
    if (body.products !== undefined && !Array.isArray(body.products)) fail("Products must be a list");
    if ((body.products || []).some((p) => p.type === "Professional")) fail("Professional products belong in service consumption, not retail sales");
    const appointmentDate = new Date(body.appointmentDate);
    if (Number.isNaN(appointmentDate.getTime())) fail("Choose a valid appointment date and time");
    await transaction(async (session) => {
      const salon = await Salon.findById(salonId).session(session);
      if (!salon) fail("Salon not found", 404);
      const usage = prepareServices(body.services, salon.products || []);
      let customer = await User.findOne({ phoneNumber: body.customer?.phoneNumber }).session(session);
      if (!customer) fail("Customer is not registered");
      const details = {};
      if (!customer.gstNumber && body.customer?.gstNumber) details.gstNumber = body.customer.gstNumber;
      if (!customer.note && body.customer?.note) details.note = body.customer.note;
      if (Object.keys(details).length) customer = await User.findOneAndUpdate({ _id: customer._id }, { $set: details }, { session, new: true });

      const credits = body.membershipUsed ? Number(body.membershipCreditUsed || 0) : 0;
      if (!Number.isFinite(credits) || credits < 0) fail("Invalid membership credit amount");
      let userMembership;
      if (body.membershipUsed) {
        userMembership = (customer.activeMembership || []).find((membership) => String(membership._id) === String(body.membershipId));
        if (!userMembership) fail("Membership not found");
        if (body.isMembershipApplied && credits > 0) {
          const updated = await User.updateOne({
            _id: customer._id,
            activeMembership: { $elemMatch: { _id: userMembership._id, creditsLeft: { $gte: credits } } },
          }, { $inc: { "activeMembership.$.creditsLeft": -credits } }, { session });
          if (updated.matchedCount !== 1) fail("Not enough membership credits", 409);
        }
      }
      await adjustStock(salonId, [], usage.productUsed, session);
      const obj = {
        customer, salonId, services: usage.services.map((s) => ({ ...s, price: parseFloat(s.price), quantity: parseInt(s.quantity || 1) })),
        products: (body.products || []).map((p) => ({ ...p, price: parseFloat(p.price), quantity: parseInt(p.quantity) })),
        productUsed: usage.productUsed, consumptionStockManaged: true,
        appointmentDate, appointmentType: "crm", status: 1,
        subTotal: body.subTotal || 0, total: body.total || 0,
        membershipUsed: body.membershipUsed || false, membershipCreditUsed: credits,
        ...(body.membershipId ? { membershipId: body.membershipId } : {}),
        ...(userMembership ? { userMembership } : {}),
        discount: body.discount || 0, discountPercentage: body.discountPercentage || 0,
        advanceUsed: 0,
        paymentMethod: ["Cash", "Upi", "Card", "Online", "Pending"].map((name) => ({ name, amount: 0 })),
        ...buildFeedbackFieldsForCreate(appointmentDate),
      };
      for (const key of ["serviceSubTotal", "serviceGst", "serviceTotal", "productGst", "productSubTotal", "productTotal"]) obj[key] = body[key] || 0;
      await Appointment.create([obj], { session });
    });
    return res.status(201).send({ message: "Appointment created and professional consumption deducted", data: "appointment created successfully" });
  } catch (error) {
    return sendError(res, error);
  }
};

// Used by the existing pending-appointment editor. Re-saving unchanged services
// has no stock effect; removing a service returns only that service's allocation.
exports.saveEdited = async (id, salonId, fields, requestedServices) => transaction(async (session) => {
  const appointment = await Appointment.findOne({ _id: id, salonId, status: 1 }).session(session);
  if (!appointment) fail("This pending appointment has changed. Refresh and try again.", 409);
  const salon = await Salon.findById(salonId).session(session);
  if (!salon) fail("Salon not found", 404);
  const usage = prepareServices(requestedServices === undefined ? appointment.services : requestedServices, salon.products || []);
  // Preserve older usage for which no service was recorded. Only the change
  // in the service allocations affects stock, including when first enabling
  // consumption on a booking that originally had none.
  const previousAllocation = new Map(aggregateUsage((appointment.services || []).flatMap((s) => s.productConsumption || [])).map((row) => [row.itemId, row.sizeUsed]));
  const unassigned = aggregateUsage(appointment.productUsed || []).map((row) => ({
    ...row, sizeUsed: round(Math.max(0, row.sizeUsed - (previousAllocation.get(row.itemId) || 0))),
  })).filter((row) => row.sizeUsed > 0);
  const productUsed = aggregateUsage([...unassigned, ...usage.productUsed]);
  await adjustStock(salonId, appointment.productUsed, productUsed, session);
  return Appointment.findOneAndUpdate({ _id: id, salonId, status: 1 }, {
    $set: { ...fields, services: usage.services, productUsed, consumptionStockManaged: true },
  }, { session, new: true });
});

exports.cancelPending = async (req, res) => {
  try {
    const salonId = req.salon.salonId;
    await transaction(async (session) => {
      const appointment = await Appointment.findOne({ _id: req.body.id, salonId, status: 1, consumptionStockManaged: true }).session(session);
      if (!appointment) fail("Appointment is no longer pending. Refresh and try again.", 409);
      await adjustStock(salonId, appointment.productUsed, [], session);
      if (appointment.membershipCreditUsed > 0 && appointment.membershipId) {
        await User.updateOne({ phoneNumber: appointment.customer.phoneNumber, "activeMembership._id": appointment.membershipId }, {
          $inc: { "activeMembership.$.creditsLeft": appointment.membershipCreditUsed },
        }, { session });
      }
      if (appointment.advanceUsed > 0) {
        await User.updateOne({ phoneNumber: appointment.customer.phoneNumber, "advance.salonId": new mongoose.Types.ObjectId(String(salonId)) }, {
          $inc: { "advance.$.balance": appointment.advanceUsed },
        }, { session });
      }
      const fields = { status: 2, consumptionStockManaged: false, cancelledAt: new Date(), cancelledBy: "salon" };
      if (["pending", "processing"].includes(appointment.feedbackStatus)) {
        Object.assign(fields, { feedbackStatus: "cancelled", feedbackError: null, feedbackProcessingAt: null });
      }
      await Appointment.updateOne({ _id: appointment._id, salonId, status: 1 }, { $set: fields }, { session });
    });
    return res.status(201).send({ message: "Appointment cancelled and professional stock restored", data: "done" });
  } catch (error) {
    return sendError(res, error);
  }
};

exports.sendError = sendError;
