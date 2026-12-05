const { Schema, model } = require("mongoose")

// One step of the work done after an app booking is paid (see postPaymentSteps).
const postPaymentStepSchema = new Schema({
    status: { type: String, enum: ["pending", "processing", "done", "failed", "skipped", "reversed"] },
    attempts: { type: Number, default: 0 },
    processingAt: { type: Date },
    error: { type: String },
}, { _id: false })

const appointmentSchema = new Schema({
    customer: { type: {} },
    status: { type: Number },  //1) pending  2) cancelled 3) completed 4) Half Completed
    receptionist: { type: Schema.Types.ObjectId },
    salonId: { type: Schema.Types.ObjectId },
    services: { type: [{}] },
    products: { type: [{}] },
    subTotal: { type: Number },
    discount: { type: Number },
    appointmentType: { type: String },
    appointmentDate: { type: Date },
    total: { type: Number },
    place: { type: String, enum: ["salon", "home"], default: "salon" },
    membershipId: { type: Schema.Types.ObjectId },
    discountPercentage: { type: Number },
    paymentMethod: [{
        name: { type: String },
        amount: { type: Number },
    }],
    comment: { type: String },
    paymentOptionForApp: { type: Number },   //0-Cash  1-Online
    membershipUsed: { type: Boolean },
    membershipCreditUsed: { type: Number },
    // ---- In-app membership (models/appMembershipSale.js) ----
    // Separate from the salon's own CRM membership above.
    appMembershipUsed: { type: Boolean, default: false },
    appMembershipId: { type: Schema.Types.ObjectId },
    appMembershipDiscount: { type: Number, default: 0 },
    invoiceId: { type: String },
    razorPaycapturedAt: { type: Date },
    razorPayOrderAmount: { type: Number },
    razorPayCaptureResponse: {},
    razorPayObj: {},
    razorpayOrderData: {},
    userMembership: { type: {} },
    razorpayOrderId: { type: String },
    invoiceUrl: { type: String },
    isCaptured: { type: Boolean, default: false },
    razorPaycapturedAt: { type: Date },
    advanceUsed: { type: Number },
    cashbackUsed: { type: Number },
    cashback: { type: Number },
    // Professional usage was deducted atomically when this CRM booking was created.
    consumptionStockManaged: { type: Boolean, default: false },
    productUsed: {
        type: [{
            itemId: { type: Number },
            sizeUsed: { type: Number },
            name: { type: String },
            size: { type: Number },
            unit: { type: String }
        }]
    },
    serviceSubTotal: { type: Number },
    serviceGst: { type: Number },
    serviceTotal: { type: Number },
    productGst: { type: Number },
    productSubTotal: { type: Number },
    productTotal: { type: Number },
    isPaid: { type: Boolean },
    appUnique: { type: String },
    appPaymentMethod: { type: Number }, //1:COD  2:Online
    isWebhoookReceived: { type: Boolean, default: false },

    // ---- App-only "service given" flag (markAppServiceCompleted) ----
    // Paid app bookings are already status 3, which the CRM reads as
    // completed, so the staff confirmation lives in its own fields and the CRM
    // flow never sees it.
    appServiceCompleted: { type: Boolean, default: false },
    appServiceCompletedAt: { type: Date },
    appServiceCompletedBy: { type: Schema.Types.ObjectId },

    // ---- Cancellation / refund (cancelAppointmentFromApp) ----
    cancelledAt: { type: Date },
    cancelledBy: { type: String, enum: ["customer", "salon"] },
    refundStatus: { type: String, enum: ["processing", "initiated", "failed", "not_required"] },
    refundId: { type: String },
    refundAmount: { type: Number },
    refundedAt: { type: Date },
    refundResponse: {},
    refundError: { type: String },

    // ---- Razorpay Route split (app bookings, services/razorpayRoute.js) ----
    // Set when the order was created on the platform account with a transfer
    // to the salon's linked account. Unset means the order lives on the
    // salon's own Razorpay account (SalonPaymentCredential).
    isRoutePayment: { type: Boolean, default: false },
    routeLinkedAccountId: { type: String },
    routeTransferAmount: { type: Number },
    routeCommissionAmount: { type: Number },
    routeCommissionPercentage: { type: Number },
    routeTransferId: { type: String },
    routeTransferStatus: { type: String },  // pending | processed | failed | reversed
    routeTransferError: { type: String },

    // ---- Post-payment follow-ups (runPostPaymentFollowUps) ----
    // Written when an app booking's payment is confirmed. Each step is claimed
    // pending -> processing atomically so it runs once, whichever of the webhook
    // and the app's capture call confirmed the payment; a failed or interrupted
    // step is retried by the payment reconciler. cashbackDebit becomes
    // "reversed" once a cancellation has put the debited cashback back.
    // Absent on bookings paid before this existed.
    postPaymentSteps: {
        ownerNotification: { type: postPaymentStepSchema },
        cashbackDebit: { type: postPaymentStepSchema },
        invoice: { type: postPaymentStepSchema },
    },
    // Set while any step above can still run; the reconciler's work queue.
    postPaymentPending: { type: Boolean },

    // ---- WhatsApp feedback automation ----
    // When the feedback WhatsApp message should be sent (appointmentDate + FEEDBACK_DELAY_HOURS)
    feedbackScheduledAt: { type: Date, default: null },
    // When the feedback message was actually sent
    feedbackSentAt: { type: Date, default: null },
    // Lifecycle of the feedback job for this appointment
    feedbackStatus: {
        type: String,
        enum: ["pending", "processing", "sent", "failed", "cancelled"],
        default: null,
    },
    // Meta WhatsApp message id (wamid) of the sent feedback request – used as reference/idempotency key
    feedbackMessageId: { type: String, default: null },
    // Number of send attempts made by the worker
    feedbackAttempts: { type: Number, default: 0 },
    // Last error message when a send fails
    feedbackError: { type: String, default: null },
    // Timestamp the worker claimed the job (processing)
    feedbackProcessingAt: { type: Date, default: null },
    // Quick copy of the rating the customer selected (source of truth is the Feedback collection)
    feedbackRating: { type: String, default: null },

    createdAt: { type: Date },
    updatedAt: { type: Date }
})

// Index that powers the feedback worker's "due jobs" query.
appointmentSchema.index({ feedbackStatus: 1, feedbackScheduledAt: 1 })

appointmentSchema.index({ feedbackMessageId: 1 }, { sparse: true })

appointmentSchema.index({ feedbackStatus: 1, feedbackSentAt: -1 })

// A customer's recent bookings: the repeat-booking check in bookAppointmentFromApp
// (and the app's own appointment list).
appointmentSchema.index({ "customer.phoneNumber": 1, createdAt: -1 })

// The payment reconciler's "follow-ups still to run" query.
appointmentSchema.index({ postPaymentPending: 1, razorPaycapturedAt: 1 }, { sparse: true })

appointmentSchema.pre('save', function (next) {
    var currentDate = new Date();
    currentDate.setHours(currentDate.getHours() + 5);
    currentDate.setMinutes(currentDate.getMinutes() + 30);
    this.updatedAt = currentDate;
    if (!this.createdAt) {
        this.createdAt = currentDate;
    }

    next();
});

const AppointmentModel = model("appointment", appointmentSchema)

module.exports = AppointmentModel