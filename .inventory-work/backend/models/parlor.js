const { Schema, model } = require("mongoose");

const kycSchema = new Schema({
    name: { type: String, unique: true },
    url: { type: String },
})

const parlorSchema = new Schema({
    name:{type: String},
    address:{type: String},
    address2:{type: String},
    geoLocation:{type: [{long: {type: Number}, lat: {type: Number}}]},
    city:{type: String},
    landmark:{type: String},
    royaltyAmount:{type: Number, default: 0},
    active:{type: Boolean, default: false},
    gender:{type: String},
    rating:{type: Number},
    phoneNumber:{type: String, unique: true},
    contactNumber: {type: String},
    stateName:{type: String},
    images: {type: []},
    latitude: {type: Number},
    longitude: {type: Number},
    live: {type: String},
    trade: {type: String},
    email: {type: String},
    owner: {type: String},
    services: {type: [{}]},
    products: {type: [{
        price: {type: Number},
        stockQuantity: {type: Number},
        name: {type: String},
        brand: {type: String},
        mrp: {type: Number},
        itemId: {type: Number},
        catalogueId: {type: Schema.Types.ObjectId},
        inventorySource: {type: String, enum: ["Catalogue", "Others"]},
        type: {type: String},
        unit: {type: String},
        size: {type: Number},
        reqLimit: {type: Number},
        totalSize: {type: Number},
        gst: {type: Number}
    }]},
    membershipList: [{
        name : { type: String, required: true },
        credits : { type: Number, defaultsTo: 0 },
        price : { type: Number, defaultsTo: 0, required : true },
        discount : { type: Number, defaultsTo: 0 },
        active : { type: Boolean, default: true },
        dailyDiscount: {type: {}},
        anvDiscount: {type: Number},
        bdDiscount: {type: Number},
        expiry: {type: Number, default: 3},
    }],
    kyc:[kycSchema],
    invoiceCount: {type: Number, default: 1},
    gstNumber: {type: String},
    uniqueCode: { type: String, unique: true,required:true,trim:true },
    gstApplied: {type: String},
    num: {type: Number},
    prodNum: {type: Number},
    planExist: {type: Boolean, default: false},
    membershipShareEnabled: { type: Boolean, default: false },
    isCashback: {type: Boolean, default: false},
    // Percent of the service total earned back as loyalty cashback. 1 keeps the
    // original hardcoded 1% so salons that never touch this behave as before.
    cashbackPercentage: {type: Number, default: 1},
    // How long earned cashback stays usable, in months. 0 means it never
    // expires (the historical behaviour, when expiryDate was never set).
    cashbackValidity: {type: Number, default: 0},
    // Owner switch: lets the CRM book appointments on a date before today
    // (entering bills after the fact). Off by default.
    allowPastAppointments: {type: Boolean, default: false},
    createdAt: { type: Date},
    updatedAt: { type: Date}
}, {
    versionKey: false
});

parlorSchema.pre('save', function(next) {
    var currentDate = new Date();
    currentDate.setHours(currentDate.getHours() + 5);
    currentDate.setMinutes(currentDate.getMinutes() + 30);
    this.updatedAt = currentDate;

    if (!this.createdAt)
        this.createdAt = currentDate;

    next();
});

module.exports = model("salon", parlorSchema);
