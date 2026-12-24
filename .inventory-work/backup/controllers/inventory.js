const { getInventoryReport } = require("../services/inventoryReport");
const { addInventoryBalances } = require("../utils/inventoryBalances");
const inventoryModel = require("../models/inventory");
const itemCounterModel = require("../models/itemCounter");
const parlorModel = require("../models/parlor");
const { isValidObjectId, default: mongoose } = require("mongoose");
const PurchaseOrder = require("../models/purchaseOrder");
const inventorySnapModel = require("../models/inventorySnap");
const parlor = require("../models/parlor");
const AppointmentModel = require("../models/appointment");
let ObjectId = mongoose.Types.ObjectId;

exports.addproduct = async (req, res) => {
  let {
    name,
    volume,
    price,
    brand,
    category,
    mrp,
    skucode,
    type,
    description,
    unit,
    stockQuantity,
  } = req.body;
  let salonId = req.salon.salonId;
  try {
    if (!name || !quantity || !brand || !price || !mrp || !type)
      return res.status(201).send({
        message: "name / quantity / brand / price / mrp / type is missing",
      });
    let product = await parlorModel.findOne({
      _id: salonId,
      "products.name": name,
    });
    if (product)
      return res
        .status(401)
        .send({ message: "product is already added", data: "false" });
    let obj = {};
    if (name) obj.name = name;
    if (volume) obj.volume = volume;
    if (unit) obj.unit = unit;
    if (stockQuantity) obj.stockQuantity = stockQuantity;
    if (price) obj.price = price;
    if (brand) obj.brand = brand;
    if (category) obj.category = category;
    if (mrp) obj.mrp = mrp;
    if (skucode) obj.skucode = skucode;
    if (type) obj.type = type;
    if (description) obj.description = description;
    obj.salonId = salonId;
    let updated = await inventoryModel.findOneAndUpdate(
      { _id: salonId },
      { $push: { products: obj } },
      { new: true },
    );
    console.log(updated);
    return res
      .status(201)
      .send({ message: "product added successfully", data: "true" });
  } catch (err) {
    return res.status(401).send({ message: "something is wrong" });
  }
};

exports.getProductSuggestion = async (req, res) => {
  let { name } = req.body;
  try {
    let products = await inventoryModel.find({ name: /${name}/i });
    return res
      .status(201)
      .send({ message: "products suggestion", data: products });
  } catch (err) {
    return res.status(201).send({ message: "something went wrong" });
  }
};

exports.getFilteredProducts = async (req, res) => {
  let { brand, name, type } = req.body;
  try {
    let query = {};
    if (name) query.name = { $regex: new RegExp(name, "i") };
    if (brand) query.brand = brand;
    if (type) query.type = type;
    let data = await inventoryModel.find(query);
    res.status(201).send({ message: "filtered products", data: data });
  } catch (err) {
    res.status(401).send({ message: "something went wrong" });
  }
};

exports.getAllProducts = async (req, res) => {
  let { name, brand, type } = req.body;
  const page = parseInt(req.query.page) || 1;
  const limit = parseInt(req.query.limit) || 10;
  const skip = (page - 1) * limit;
  try {
    let obj = {};
    if (name) obj.name = { $regex: name, $options: "i" };
    if (brand) obj.brand = brand;
    if (type) obj.type = type;
    let totalCount = await inventoryModel.find(obj).countDocuments();
    let products = await inventoryModel.find(obj).skip(skip).limit(limit);
    // if(brand && type) discount = getDiscount(brand, type)
    res.status(201).send({
      message: "getting Products",
      data: { products: products, total: totalCount },
    });
  } catch (err) {
    res.status(401).send({ message: "something went wrong" });
  }
};

exports.getAllProductsData = async (req, res) => {
  let { name, brand, brands, type } = req.body;
  const page = parseInt(req.query.page) || 1;
  const limit = parseInt(req.query.limit) || 10;
  const skip = (page - 1) * limit;
  try {
    let obj = {};
    if (name) obj.name = { $regex: name, $options: "i" };
    obj.brand = brand === "" ? { $in: brands } : brand;
    if (type) obj.type = type;
    let totalCount = await inventoryModel.find(obj).countDocuments();
    let products = await inventoryModel.find(obj).skip(skip).limit(limit);
    // if(brand && type) discount = getDiscount(brand, type)
    res.status(201).send({
      message: "getting Products",
      data: { products: products, total: totalCount },
    });
  } catch (err) {
    console.log(err);
    res.status(401).send({ message: "something went wrong" });
  }
};

exports.addProductToSalons = async (req, res) => {
  let { id, quantity, price, itemId } = req.body;
  let salonId = req.salon.salonId;
  try {
    let parlor = await parlorModel.findOne(
      { _id: new ObjectId(salonId) },
      { products: 1, name: 1 },
    );
    if (!parlor)
      return res
        .status(401)
        .send({ message: "product not found", data: "false" });
    const salonName = parlor?.name;
    let addedProduct = parlor.products.find((prod) => prod.itemId === itemId);
    // let addedProduct = await parlorModel.findOne({_id: new ObjectId(salonId), "products.itemId": itemId})
    if (addedProduct)
      return res
        .status(401)
        .send({ message: "Product already added", data: "done" });
    let product = await inventoryModel.findOne({ _id: id });
    if (!product)
      return res
        .status(401)
        .send({ message: "product not found", data: "false" });
    let obj = {};
    if (price) obj.price = price;
    if (quantity) obj.stockQuantity = quantity;
    obj.name = product.name;
    obj.brand = product.brand;
    obj.mrp = product.mrp;
    obj.itemId = product.itemId;
    obj.type = product.type;
    obj.gst = product.gst;

    // console.log(addedProduct)
    obj.reqLimit =
      salonName === "Monsoon Salon"
        ? product.limit["m"]
        : salonName === "Monsoon Salon Pro"
          ? product.limit["mp"]
          : salonName === "Smart Salon"
            ? product.limit["pp"]
            : 1;
    if (product.type === "Professional") {
      obj.totalSize = quantity * product.size;
      obj.unit = product?.unit || "ml";
    }
    let updated = await parlorModel.findOneAndUpdate(
      { _id: salonId },
      { $push: { products: obj } },
    );
    res
      .status(201)
      .send({ message: "product added successfully", data: "done" });
  } catch (err) {
    console.log(err);
    res.status(401).send({ message: "something went wrong" });
  }
};

exports.getSalonProducts = async (req, res) => {
  let salonId = req.salon.salonId;
  let { name, brand, type } = req.body; // Default to page 1 and limit 10
  let { page = 1, limit = 10 } = req.query;
  let obj = {};

  if (name) obj["products.name"] = { $regex: name, $options: "i" };
  if (brand) obj["products.brand"] = brand;
  if (type) obj["products.type"] = type;

  try {
    // Aggregate to get the total count
    let totalCountPipeline = [
      { $match: { _id: new ObjectId(salonId) } },
      { $unwind: { path: "$products" } },
      { $match: obj },
      { $count: "totalCount" },
    ];

    // Aggregate to get the paginated results
    let paginatedResultsPipeline = [
      { $match: { _id: new ObjectId(salonId) } },
      { $unwind: { path: "$products" } },
      { $project: { products: 1, _id: 0 } },
      { $match: obj },
      { $skip: (page - 1) * limit }, // Pagination: Skip the number of documents
      { $limit: parseInt(limit) }, // Limit the number of documents returned
    ];

    // Execute the aggregation pipelines
    let totalCountResult = await parlorModel.aggregate(totalCountPipeline);
    let products = await parlorModel.aggregate(paginatedResultsPipeline);
    if (req.body.includeStockSummary === true) {
      products = await addInventoryBalances({
        rows: products,
        salonId: new ObjectId(salonId),
        Appointment: AppointmentModel,
        Inventory: inventoryModel,
      });
    }

    // Extract the total count from the result
    let totalCount =
      totalCountResult.length > 0 ? totalCountResult[0].totalCount : 0;

    if (products.length > 0) {
      return res.status(200).send({
        message: "Products retrieved successfully",
        data: {
          products: products,
          totalCount: totalCount, // Include the total count in the response
          totalPages: Math.ceil(totalCount / limit), // Calculate total pages
          currentPage: page,
        },
      });
    } else {
      return res
        .status(201)
        .send({ message: "No products found", data: products, totalCount: 0 });
    }
  } catch (err) {
    console.log(err);
    return res.status(500).send({ message: "Something went wrong" });
  }
};

exports.editSalonProducts = async (req, res) => {
  let salonId = req.salon.salonId;
  let { price, mrp, id, gst } = req.body;
  try {
    let salon = await parlorModel.findOneAndUpdate(
      { _id: new ObjectId(salonId), "products._id": new ObjectId(id) },
      {
        $set: {
          "products.$.price": price,
          "products.$.mrp": mrp,
          "products.$.gst": gst,
        },
      },
    );
    res
      .status(201)
      .send({ message: "product edited successfully", data: "done" });
  } catch (err) {
    res.status(401).send({ message: "something went wrong" });
  }
};

exports.deleteSalonProducts = async (req, res) => {
  let salonId = req.salon.salonId;
  let { id } = req.body;
  try {
    let salon = await parlorModel.findOneAndUpdate(
      { _id: new ObjectId(salonId), "products._id": new ObjectId(id) },
      { $pull: { products: { _id: id } } },
    );
    res
      .status(201)
      .send({ message: "product edited successfully", data: "done" });
  } catch (err) {
    res.status(401).send({ message: "something went wrong" });
  }
};

exports.getSuggestedProductOfSalon = async (req, res) => {
  let salonId = req.salon.salonId;
  let { name } = req.body;
  let obj = {};
  if (name) obj["products.name"] = { $regex: name, $options: "i" };
  obj["products.type"] = "Retail";
  try {
    let myproducts = await parlorModel.aggregate([
      { $match: { _id: new ObjectId(salonId) } },
      { $unwind: { path: "$products" } },
      { $project: { products: 1, _id: 0 } },
      { $match: obj },
    ]);
    let products = [];
    let prod = myproducts.forEach((el) => {
      products.push(el.products);
    });
    let data = { products: products };
    if (products)
      return res
        .status(201)
        .send({ message: "product added successfully", data: data });
    else return res.status(401).send({ message: "salon is not present" });
  } catch (Err) {
    console.log(Err);
    res.status(401).send({ message: "something went wrong" });
  }
};

exports.addProductToInventory = async (req, res) => {
  let { products, brand, type, gst } = req.body;
  let newProducts = [];
  try {
    if (!brand || !type || !Array.isArray(products) || products.length === 0)
      return res.status(400).send({
        message: "brand / type / products is missing",
        success: false,
      });
    for (let i = 0; i < products.length; i++) {
      let obj = { ...products[i] };
      obj.name = typeof obj.name === "string" ? obj.name.trim() : obj.name;
      obj.unit = typeof obj.unit === "string" ? obj.unit.trim() : obj.unit;
      obj.size = Number(obj.size);
      if (!obj.name)
        return res
          .status(400)
          .send({ message: `Product at index ${i} is missing a name` });
      if (!obj.unit)
        return res
          .status(400)
          .send({ message: `Product at index ${i} is missing a unit` });
      if (!(obj.size > 0))
        return res
          .status(400)
          .send({ message: `Product at index ${i} is missing a size` });
      for (const key of ["mrp", "stock", "stockQuantity", "price"]) {
        if (obj[key] !== undefined && obj[key] !== "")
          obj[key] = Number(obj[key]);
      }
      // per-product gst (e.g. from csv) takes priority over the common gst
      let productGst = obj.gst !== undefined && obj.gst !== "" ? obj.gst : gst;
      if (productGst !== undefined && productGst !== "")
        obj.gst = Number(productGst);
      obj.brand = brand;
      obj.type = type;
      newProducts.push(obj);
    }
    let lastProduct = await inventoryModel
      .findOne({ itemId: { $ne: null } })
      .sort({ itemId: -1 })
      .select("itemId")
      .lean();
    await itemCounterModel.updateOne(
      {},
      { $max: { itemId: (lastProduct?.itemId ?? -1) + 1 } },
      { upsert: true },
    );
    // reserve a block of ids atomically, so parallel requests don't get the same ids
    let item = await itemCounterModel
      .findOneAndUpdate(
        {},
        { $inc: { itemId: newProducts.length } },
        { new: false },
      )
      .lean();
    newProducts.forEach((obj, i) => {
      obj.itemId = item.itemId + i;
    });
    let data = await inventoryModel.insertMany(newProducts);
    res.status(201).send({ message: "products added sucessfully", data: data });
  } catch (Err) {
    console.log(Err);
    res.status(402).send({ message: Err?.message || "something went wrong" });
  }
};

exports.editInventoryProduct = async (req, res) => {
  let { products } = req.body;
  try {
    for (let i = 0; i < products.length; i++) {
      let { _id, ...updateFields } = products[i];
      let data = await inventoryModel.findOneAndUpdate(
        { _id: _id },
        { $set: updateFields },
        { new: true },
      );
      if (!data)
        return res
          .status(402)
          .send({ message: `This product Id has issue ${id}` });
    }
    res
      .status(201)
      .send({ message: "Product updated successfully", data: "done" });
  } catch (err) {
    console.log(err);
    res.status(401).send({ message: "something went wrong" });
  }
};

exports.totalUsedQuantity = async (salonId, startDate, endDate) => {
  try {
    let data = await AppointmentModel.aggregate([
      {
        $match: {
          salonId: new ObjectId(salonId),
          appointmentDate: { $gte: startDate, $lt: endDate },
        },
      },
      // {$match: {salonId: new ObjectId(salonId),appointmentDate: {$gte: new Date(startDate),$lt: new Date(endDate)}}},
      { $unwind: "$products" },
      {
        $group: {
          _id: "$products.itemId",
          totalQuantity: { $sum: "$products.quantity" },
        },
      },
    ]);
    return data;
    // res.status(201).send({message: "total used quantity", data: data})
  } catch (err) {
    console.log(err);
    // res.status(401).send({message: "something went wrong"})
  }
};
exports.totalReceivedQuantity = async (salonId, startDate, endDate) => {
  try {
    console.log(salonId, startDate, endDate);
    let data = await PurchaseOrder.aggregate([
      {
        $match: {
          salonId: new ObjectId(salonId),
          receivedDate: { $gte: startDate, $lt: endDate },
        },
      },
      // {$match: {salonId: new ObjectId(salonId),receivedDate: {$gte: new Date(startDate),$lt: new Date(endDate)}}},
      { $unwind: "$products" },
      {
        $group: {
          _id: "$products.itemId",
          totalReceivedQuantity: { $sum: "$products.receivedQuantity" },
        },
      },
    ]);
    return data;
  } catch (err) {
    console.log(err);
    // res.status(401).send({message: "something went wrong"})
  }
};

exports.getInventorySnap = async (req, res) => {
  if (req.query.startDate !== undefined || req.query.endDate !== undefined) {
    try {
      const data = await getInventoryReport({
        salonId: new ObjectId(req.salon.salonId),
        startDate: req.query.startDate, endDate: req.query.endDate,
        Salon: parlorModel, Inventory: inventoryModel,
        Appointment: AppointmentModel, PurchaseOrder,
      });
      return res.status(200).send({ message: "successful", data });
    } catch (error) {
      return res.status(error.status || 500).send({
        message: error.status ? error.message : "Could not load the inventory report.",
      });
    }
  }
  let salonId = req.salon.salonId;
  let { date } = req.query;
  let startDate = date
    ? getISTStartDateOfMonth(date)
    : getISTStartDateOfMonth(new Date());
  let endDate = date
    ? getISTLastDateOfMonth(date)
    : getISTLastDateOfMonth(new Date());
  try {
    let data = await inventorySnapModel.findOne({
      salonId: salonId,
      createdAt: { $gt: startDate, $lt: endDate },
    });
    res.status(200).send({ message: "successful", data: data });
  } catch (err) {
    console.log(err);
    res.status(401).send({ message: "something went wrong" });
  }
};

exports.getOutOfStockProducts = async (req, res) => {
  let salonId = req.salon.salonId;

  try {
    // Aggregate to get the paginated results
    let pipeline = [
      {
        $match: { _id: new ObjectId(salonId) }, // Match the salon by ID
      },
      {
        $project: {
          filteredProducts: {
            $filter: {
              input: "$products", // The array to filter
              as: "product", // Alias for each element
              cond: { $lte: ["$$product.stockQuantity", "$$product.reqLimit"] }, // Condition: stock <= reqLimit
            },
          },
        },
      },
    ];

    //   let products = await parlorModel.aggregate(pipeline);

    let products = [];
    // Extract the total count from the result
    if (products[0]?.filteredProducts?.length > 0) {
      const prods = products[0]?.filteredProducts?.map((elm) => elm?.itemId);
      const invProds = await inventoryModel.find({ itemId: { $in: prods } });
      return res.status(200).send({
        message: "Products retrieved successfully",
        data: {
          // products: invProds,
          products: [],
          totalCount: products[0].length, // Include the total count in the response
        },
      });
    } else {
      return res.status(201).send({
        message: "No products found",
        data: {
          products: [],
          totalCount: 0, // Include the total count in the response
        },
      });
    }
  } catch (err) {
    console.log(err);
    return res.status(500).send({ message: "Something went wrong" });
  }
};

const createSnap = async () => {
  let salonId = "65c6e5d6eb3abd95ab763c7f";
  let startDate = new Date(
    new Date("11-02-2023").getTime() + 5.5 * 60 * 60 * 1000,
  )
    .toISOString()
    .replace("Z", "");
  let endDate = new Date(
    new Date("11-02-2025").getTime() + 5.5 * 60 * 60 * 1000,
  )
    .toISOString()
    .replace("Z", "");
  let receivedBal = await this.totalReceivedQuantity(
    salonId,
    startDate,
    endDate,
  );
  let usedBal = await this.totalUsedQuantity(salonId, startDate, endDate);
  let currentBal = await parlor.findById(
    { _id: "65c6e5d6eb3abd95ab763c7f" },
    { _id: 0, products: 1 },
  );
  console.log(receivedBal);
  let obj = {
    openingBal: currentBal.products,
    usedBal: usedBal,
    receivedBal: receivedBal,
    salonId: "65c6e5d6eb3abd95ab763c7f",
  };
  await inventorySnapModel.create(obj);
};
// createSnap()

function toIST(dateStr) {
  return new Date(new Date(dateStr).getTime() + 5.5 * 60 * 60 * 1000)
    .toISOString()
    .replace("Z", "");
}

// Example
const dateInput = "2015-10-31T18:30:00.000Z";
// console.log(toIST(dateInput)); // Output: "2015-11-01T00:00:00.000"

const addProductToInventory = async (products, brand, type) => {
  let newProducts = [];
  try {
    let item = await itemCounterModel.findOne({});
    let itemId = item.itemId;
    let total = 0;
    const requiredFields = ["name", "size", "unit"];
    const requiredType = ["string", "number", "string"];
    for (let i = 0; i < products.length; i++) {
      for (let j = 0; j < requiredFields.length; j++) {
        if (
          products[i][requiredFields[j]] === undefined ||
          products[i][requiredFields[j]] === null ||
          typeof products[i][requiredFields[j]] !== requiredType[j]
        ) {
          console.log(
            "hello world",
            requiredType[j],
            typeof products[i][requiredFields[j]],
          );
          return res
            .status(402)
            .send({ message: `Product at index ${i} is missing a ${field}` });
        }
      }
      let obj = {};
      obj = products[i];
      obj.itemId = i + itemId;
      obj.brand = brand;
      obj.type = type;
      newProducts.push(obj);
      total = i + itemId;
    }
    console.log(newProducts);
    // let data = await inventoryModel.insertMany(newProducts)
    // let itemUpdated = await itemCounterModel.findOneAndUpdate({},{$set: {itemId: total+1}})
    // res.status(201).send({message: "products added sucessfully", data: data})
  } catch (Err) {
    console.log(Err);
    // res.status(402).send({message: "something went wrong"})
  }
};
let productss = [
  {
    name: "Cream Lotion",
    size: 100,
    unit: "ML",
    price: 2500,
    mrp: 3000,
  },
];
// let brand = "Loreal"
// let type = "Professional"
// addProductToInventory(productss, brand, type)

// exports.getSuggestedProductOfSalon = async(req, res) => {
//     let {name} = req.body;
//     let salonId = req.salon.salonId
//     try{
//         let products = await parlorModel.findOne(
//             {
//               _id: salonId,
//               "products.name": { $regex: new RegExp(name, 'i') }
//             },
//             { products: 1, _id: 0 }
//           );
//         if(!products) return res.status(401).send({message: "product not found", data: "false"})
//         res.status(201).send({message: "suggestion of products of salons", data: products})
//     }catch(Err){
//         console.log(Err)
//         res.status(401).send({message: "something went wrong"})
//     }
// }

let productsData = [
  // {name: "Cold Cream Marine", price:3000, size: 50, unit: "ML"},
  // {name: "Purete Marine Ritual", price:2500, size: 50, unit: "ML"},
  // {name: "Source Marine Ritual", price:2500, size: 50, unit: "ML"},
  // {name: "Lumiere Marine", price:2500, size: 50, unit: "ML"},
  // {name: "Marine Infusion Mask", price:2500, size: 50, unit: "ML"},
  // {name: "Spiruline Boost", price:2500, size: 50, unit: "ML"},
  // {name: "Hyalu- Pro Collagene", price:2500, size: 50, unit: "ML"},
  // {
  //   "name": "Majirel 12.3",
  //   "size": 50,
  //   "mrp": 340,
  //   "unit": "ml",
  //   "brand": "Loreal",
  //   "type": "Professional"
  // }
  { name: "INOA 7.34", mrp: 485, size: 60, unit: "ml" },
  { name: "INOA 6.8", mrp: 485, size: 60, unit: "ml" },
  { name: "Majirel 7.31", mrp: 485, size: 60, unit: "ml" },
  { name: "Dia light booster - red", mrp: 485, size: 60, unit: "ml" },
  { name: "Dia light booster - blue", mrp: 485, size: 60, unit: "ml" },
  { name: "Dia light booster - voilet", mrp: 485, size: 60, unit: "ml" },
];

const updateProductsList = async () => {
  let item = await itemCounterModel.findOne({});
  console.log(item, "-------++");
  try {
    let itemId = item.itemId;
    let total = 0;
    for (let i = 0; i < productsData.length; i++) {
      let obj = {};
      obj.name = productsData[i].name;
      obj.brand = "SpringH2O";
      obj.type = "Retail";
      obj.mrp = productsData[i].mrp;
      obj.unit = productsData[i].unit;
      obj.stock = 10;
      obj.invTag = productsData[i].name;
      obj.itemId = i + itemId;
      obj.size = productsData[i].size;
      obj.limit = { m: 1, mp: 1, pp: 1 };
      total = i + itemId;
      let data = await inventoryModel.create(obj);
    }
    let itemUpdated = await itemCounterModel.findOneAndUpdate(
      {},
      { $set: { itemId: total + 1 } },
    );
    console.log(total);
  } catch (err) {
    console.log(err);
    // res.status(401).send({message: "something went wrong"})
  }
};
// updateProductsList()
let data = [
  { name: "SE HS CONCENTRATE HYDRAT 6x8ML AS" },
  { name: "SE HS CONCENTRATE PURIFY 6x8ML AS" },
  { name: "LP SE Scalp A-Discf P.T 10X15ML" },
  { name: "Majirel Classique Red Majirouge Mix+Red" },
  { name: "Majirel Cool Cover 4.3" },
  { name: "Majirel Cool Cover 5.1" },
  { name: "Majirel Cool Cover 7.1" },
  { name: "Majirel Cool Cover 7.11" },
  { name: "Majirel Cool Cover 9.11" },
  { name: "Majirel Cool Cover 7.17" },
  { name: "Majirel Cool Cover 6.11" },
  { name: "LP DIA LIGHT 10.22 50ML V049" },
  { name: "LP DIA LIGHT 6.28 50ML V049" },
  { name: "LP DIA LIGHT 8.11 50ML V049" },
  { name: "LP DIA LIGHT 7.8 50ML V049" },
  { name: "LP DIA LIGHT 9.13 50ML V049" },
  { name: "LP DIA LIGHT 7.12 50ML V049" },
  { name: "LP DIA LIGHT 6.35 50ML V049" },
  { name: "Majirel Classique Fundamental 1" },
  { name: "Argatin keratin Sulfate free system repair lasting shampoo" },
  { name: "Majirel Classique Fundamental 5" },
  { name: "Majirel Classique Fundamental 6" },
  { name: "Majirel Classique Cool Brown 5.15" },
  { name: "Majirel Classique Gold 4.3" },
  { name: "Majirel Classique Gold 5.3" },
  { name: "Majirel Classique Gold 6.3" },
  { name: "Majirel Classique Warm Brown 6.34" },
  { name: "Majirel Classique Gold 8.3" },
  { name: "Majirel Classique Warm Brown 8.31" },
  { name: "Majirel Classique Iridiscent 4.26" },
  { name: "Majirel Classique Copper 4.45" },
  { name: "Majirel Classique Red 4.56" },
  { name: "Majirel Classique Red 5.5" },
  { name: "Majirel Classique Red 5.60" },
  { name: "Majirel Classique Red 6.62" },
  { name: "Majirel Classique Copper 7.4" },
  { name: "Majirel Classique Cool Brown 4.15" },
  { name: "Majirel Classique Warm Brown 5.35" },
  { name: "Majirel Classique Red 5.62" },
  { name: "Majirel Classique Warm Brown 4.35" },
  { name: "Majirel Classique Fundamental 7" },
  { name: "Majirel HighLift 900S" },
  { name: "Maji Class Red Majicontrast Magenta Red" },
  { name: "Majirel Classique Red Majicontrast Red" },
  { name: "Majirel Lift 11.06" },
  { name: "Majirel Lift 12.1" },
  { name: "Majirel Lift 12.3" },
  { name: "Majirel Lift 12.5" },
  { name: "Majirel Lift 12.7" },
  { name: "Majirel Lift 13" },
  { name: "Majirel Classique Cool Brown 5.52" },
  { name: "Majirel Classique Cool Brown 6.13" },
  { name: "Majirel Classique Copper 6.45" },
  { name: "Majirel Classique Cool Brown 6.52" },
  { name: "Majirel Classique Cool Brown 7.23" },
  { name: "Majirel Classique Gold 7.3" },
  { name: "Majirel Classique Warm Brown 7.35" },
  { name: "Majirel Classique Fundamental 8" },
  { name: "Majirel Classique Warm Brown 8.34" },
  { name: "Majirel Classique Iridiscent 4.20" },
  {
    name: "Argatin Keratin Sulfate-free system repair lasting conditioner-500ML",
  },
  { name: "LP DIA LIGHT 8.1 50ML V049" },
  { name: "LP iNOA 6.23 60G VJ13" },
  { name: "INOA 2 parts SHADE 4.15" },
  { name: "LOreal Professional Inoa 7.18 60ML" },
  { name: "LP iNOA 5.25 60G VJ13" },
  { name: "LP iNOA 6.32 60G VJ13" },
  { name: "LP iNOA 5.32 60G VJ13" },
  { name: "LP iNOA 5.5 60G VJ13" },
  { name: "LP iNOA 5.62 CARMILANE 60G VJ13" },
  { name: "LP INOA 5.60 DM5 60G VJ13" },
  { name: "LP iNOA 4.56 60G VJ13" },
  { name: "LP iNOA 6.34 60G VJ13" },
  { name: "INOA 2 parts SHADE 5.35" },
  { name: "INOA 2 parts SHADE 6.3" },
  { name: "LP iNOA 7.34 60G VJ13 Reno." },
  { name: "INOA 2 parts SHADE 5.3" },
  { name: "LP iNOA 7.35 60G VJ13" },
  { name: "INOA 2 parts SHADE 4.35" },
  { name: "INOA 2 parts SHADE 4.3" },
  { name: "LP iNOA 8.21 60G VJ13" },
  { name: "INOA 2 parts SHADE 4.20" },
  { name: "LP iNOA 9.2 60G VJ13" },
  { name: "LP iNOA 8.1 60G VJ13" },
  { name: "LP iNOA 5.12 60G VJ13" },
  { name: "LP INOA 6.11 60G VJ13" },
  { name: "INOA 2 parts SHADE 5.0" },
  { name: "INOA 2 parts Shade 1" },
  { name: "INOA 2 parts SHADE 4.0" },
  { name: "INOA 2 parts Shade 2" },
  { name: "LP iNOA 7.8 60G VJ13 Reno." },
  { name: "LOreal Professional Inoa 4.8 60ML" },
  { name: "LP iNOA 5.17 60G VJ13" },
  { name: "INOA 2 parts SHADE 4.45" },
  { name: "INOA 2 parts SHADE 6" },
  { name: "LP iNOA 7 60G VJ13" },
  { name: "INOA 2 parts SHADE 5" },
  { name: "INOA 2 parts SHADE 4.26" },
  { name: "LP iNOA 5.26 60G VJ13" },
  { name: "Homme-Clay strong hold 50ml" },
  { name: "INOA 2 parts SHADE 3.0" },
  { name: "LP iNOA 5.15 60G VJ13" },
  { name: "Majirel Classique Fundamental 5 100ML" },
  { name: "Majirel Classique Fundamental 4 100ML" },
  { name: "XTENSO OS RDCR RSST 125ml AS" },
  { name: "HAIR SPA SCRUB MASK 150ML AS" },
  { name: "LP ACIDIC GLOSS CLEAR 250ML V049" },
  { name: "LP SE Scalp Advanced ANTI-Inconfort Discomfort 300ML" },
  { name: "LP SE PRO LONG CONCENTRAT 400ML A16" },
  { name: "Hair Spa Detox Creambath 490 g" },
  { name: "LP SE MRVL LIQ DX 500 ML" },
  { name: "LP SE MRVL TREAT SPR DX 500 ML I33" },
  { name: "LP SE Metal MSQ DX 500ml" },
  { name: "LAQUE ELNETT 500ML FORTE VM" },
  { name: "LP SE Scalp A-Oily Msq 500 ML T I16" },
  { name: "Blond Studio 9 Bonder Inside" },
  { name: "SE AOX VITAMINO COLOR MASQUE 490G" },
  { name: "SE PRO LISS UNLIMITED MASQUE 490G" },
  { name: "SE B6+BIOTIN INFORCER MASQUE 490G" },
  { name: "Hair Spa Repairing Creambath 490 g" },
  { name: "Hair Spa Smoothing Creambath 490 g" },
  { name: "LP iNOA 20VOL OXYDANT 1L V034" },
  { name: "INOA 2 parts 30 VOL OXYDANT" },
  { name: "XTENSO OS Neutrls straight 1L AS" },
  { name: "DIACTIVATEUR 9Vol 1000ML" },
  { name: "OREOR DEVELOPER-20VOL-1000ML" },
  { name: "OREOR DEVELOPER-30VOL-1000ML" },
  { name: "OREOR DEVELOPER-40 VOL-1000ML" },
  { name: "DIA Activateur 20 Vol 1000 ml" },
  { name: "LP SE MARVEL SHP DX 1500 ML I33" },
  { name: "LP SE Scalp A-Discf Shp 1500 T VA16" },
  { name: "LP SE SCALP A-OILY SHP 1500 T VA16" },
  { name: "LP SE ARM SHP 1500ML T CSR VI62" },
  { name: "Xtenso Care Reno Shampoo 1500 ml" },
  { name: "SE AOX VITAMINO COLOR SHAMPOO 1500ML" },
  { name: "SE PRO LISS UNLIMITED SHAMPOO 1500ML" },
  { name: "SE B6 BIOTIN INFORCER SHAMPOO 1500ML" },
  { name: "SE SCALP ADV. ANTI-DANDRUFF SHP 1500" },
  { name: "SER EXP DENSITY ADV. SH 1.5L" },
  { name: "XTENSO CARE SULF FREE SHAMPOO 1.5L" },
  { name: "LP SE PRO LONGER MASQUE 500ML" },
  { name: "LP SE PRO LONGER SHP 1500ML" },
  { name: "INOA OXYDANT 10 VOL 1L" },
  { name: "TNA Reno Density Material 100ML" },
  { name: "Argatin Professional Hair Neutralizing cream" },
  { name: "Argatin Professional Developer 6% 20 Volume Naturalis" },
  { name: "Argatin Naurishing Hair Oil" },
  { name: "TNA Reno Liss Control 150ML" },
  { name: "Argatin Keratin Botox Treatment (Green)" },
  { name: "Argatin Keratin clarifying shampoo Pre-treatment" },
  { name: "Argatin keratin Damage Repair Sulfate free Conditioner Keratin" },
  { name: "Argatin keratin Damage Repair Sulfate free Shampoo Keratin" },
  { name: "Argatin Nanoplastia Treatment" },
  { name: "Argatin Thermoplastia Treatment" },
  { name: "TNA Reno Volume Lift 250ML" },
  { name: "LP SE MRVL MASK DX 250 ML I33" },
  { name: "SPRING H2O Rosemary Organic Essential Oil" },
  { name: "LP SE Scalp A-Oily Msq 250 ML R I22" },
  { name: "SE AOX VITAMINO COLOR MASQUE 250ML" },
  { name: "SE PRO LISS UNLIMITED MASQUE 250ML" },
  { name: "SE B6+BIOTIN INFORCER MASQUE 250ML" },
  { name: "Absoult Repair Molecular 190 ML" },
  { name: "Xtenso Care Sulfate Free Masque 196 gm" },
  { name: "Argatin botox Damage Repair Moisturizing Sulfate-Free Hair Mask" },
  { name: "SPRING H2O Rosemary Hair Growth Oil" },
  { name: "Xtenso Care Reno Masque 196gm" },
  { name: "Homme-Mat sculpting pomade 80ml" },
  { name: "Argatin botox Damage Repair Sulphate Free Shampoo" },
  { name: "Argatin botox Damage Repair Sulphate Free Conditioner" },
  { name: "Argatin keratin Repair Sulfate free Shampoo Cosmoplex" },
  { name: "Argatin keratin Repair Sulfate free Conditioner Cosmoplex" },
  { name: "SPRING H2O Rosemary Hair Growth Shampoo" },
  { name: "SPRING H2O Rosemary Hair Growth Conditioner" },
  { name: "DIA LIGHT 7.11 50 V049" },
  { name: "LP DIA COLOR 6.1 60ML VI65" },
  { name: "LP DIA COLOR 8.31 60ML VI65" },
  { name: "LP DIA COLOR 3 60ML VI65" },
  { name: "LP DIA COLOR 4 60ML VI65" },
  { name: "LP DIA COLOR 6 60ML VI65" },
  { name: "LP DIA COLOR 6.23 60ML VI65" },
  { name: "SPRING H2O Gold Bleach Cream" },
  { name: "SPRING H2O Diamond Bleach Cream" },
  { name: "SE MAGNESIUM SILVER SHAMPOO 300ML" },
  { name: "Majirel Classique Fundamental 3" },
  { name: "LP SE SCALP A-OILY SHP 300ML R VG61" },
  { name: "SE PRO LISS UNLIMITED SHAMPOO 300ML" },
  { name: "SE B6 BIOTIN INFORCER SHAMPOO 300ML" },
  { name: "SE SCALP ADV. ANTI-DANDRUFF SHP 300ML" },
  { name: "SE DENSITY ADVANCED SHAMPOO 300ML" },
  { name: "SE LIP ABS REP SHAMPOO 300ML" },
  { name: "LP SE PRO LONGER SHP 300ML" },
  { name: "SE AOX VITAMINO COLOR SHAMPOO 300ML" },
  { name: "SKIN CO. NYC Detoxifying Brightening Glow" },
  { name: "SKIN CO. NYC Brighteing Radiance with Vitamin E & B3" },
  { name: "SKIN CO. NYC Soothing And Refreshing Pedicure/ Manicure Spa Kit" },
  { name: "SPRING H2O Charcoal Facial Kit" },
  { name: "SPRING H2O D-Tan Facial Kit" },
  { name: "SKIN CO. NYC Brightening & Tan Removal Pedicure/ Manicure Spa Kit" },
  { name: "DIA LIGHT 7.11 50 V049" },
  { name: "DIA LIGHT 6.1" },
  { name: "LP SE MRVL OIL 50mL R VI51" },
  { name: "SPRING H2O Aqua Broad Spectrum Sunscreen Gel" },
  { name: "Xtenso Care Reno Serum 50 ml" },
  { name: "SPRING H2O D-Tan Pack" },
  { name: "Argatin Morocco Argan Oil Elixir" },
  { name: "SPRING H2O Gold Facial Kit" },
  { name: "SPRING H2O Diamond Facial Kit" },
  {
    name: "SKIN CO. NYC Ultra Hydrating and Softening Pedicure/ Manicure Spa Kit",
  },
  { name: "DIA COLOUR 6.23" },
  { name: "DIA COLOUR 8.31" },
  { name: "DIA COLOUR 5.35" },
  { name: "DIA COLOUR 6.34" },
  { name: "DIA COLOUR 5.18" },
  { name: "DIA COLOUR BLACK 1" },
  { name: "Argatin keratin treatment Monodose" },
  { name: "SPRING H2O Bridal Facial Kit" },
  { name: "SPRING H2O 24 Carat Gold Facial Kit" },
  { name: "SKIN CO. NYC Dermaglow Organic Hydrating" },
  { name: "SKIN CO. NYC Dermaglow Anti Tan Nourishing with Vitamin E &B3" },
  { name: "SKIN CO. NYC Dermapro Skin Renewal with Organic Turmeric & Honey" },
  {
    name: "Argatin Professional Nourishing Hair Colourant Cream Naturalis (1-Black)",
  },
  {
    name: "Argatin Professional Nourishing Hair Colourant Cream Naturalis (2-Darkest Black)",
  },
  {
    name: "Argatin Professional Nourishing Hair Colourant Cream Naturalis (3-Dark Brown)",
  },
  {
    name: "Argatin Professional Nourishing Hair Colourant Cream Naturalis (4-Brown)",
  },
  {
    name: "Argatin Professional Nourishing Hair Colourant Cream Naturalis (5-Light Brown)",
  },
  { name: "Aloevera Wax" },
  { name: "SKIN CO. NYC Hydrating Glow Facial Kit" },
  { name: "SKIN CO. NYC Regenerating Brightening Facial kit" },
  { name: "Aloevera After Waxing Lotion" },
  { name: "Classic Brazilian Wax" },
  { name: "ADVANCED NACAR TREATMENT (6 PH) 2TT" },
  { name: "Rgnerin Treatment (6PH) - 2TT ( Monodose )" },
  { name: "Eye Correct" },
  { name: "Pure Oxygen Cream 01- A20001" },
  { name: "Balance Cleanser- A90001" },
  { name: "Reaffirming Mask 2020" },
  { name: "Vitamin Veg. Mask -2030" },
  { name: "Sensitive Mask -2040" },
  { name: "Goji Mask 2070" },
  { name: "Skin Sensation Treatment - ( Monodose )" },
  { name: "Ocean Miracle Treatment (6 PH) - A10000N" },
  { name: "Ikonic Hair Dryer - Pro 2500" },
  { name: "Ikonic Blow Dry Brush 25mm" },
  { name: "Ikonic Blow Dry Brush 32mm" },
  { name: "Ikonic Blow Dry Brush 52mm" },
  { name: "Ikonic Artistic Paddle Brush" },
  { name: "Ikonic Carbon Comb cc-002" },
  { name: "Ikonic Carbon Comb cc-003" },
  { name: "Ikonic Carbon Comb cc-005" },
  { name: "Ikonic J-55 Scissor" },
  { name: "Ikonic Slim Titanium Shine" },
  { name: "Ikonic Carbon Comb cc-001" },
  { name: "Ikonic Section Clip" },
  { name: "Ikonic Measuring Scale" },
  { name: "Purifying Treatment (6ph) 2TT" },
  { name: "Argatin Professional Hair Straightening cream" },
  { name: "Argatin Professional Developer 6% 20 Volume Refecto" },
  { name: "Argatin keratin Sulfate free system repair lasting shampoo-500ml" },
  { name: "Argatin Keratin Sulfate-free system repair lasting conditioner" },
  { name: "LP SE PRO LONGER MASQUE 250ML VH60" },
  { name: "LP SE METAL DX PRE- SHP TR 250 ML J23" },
  { name: "LP SE21 ABSO REPAIR OIL 90ML R VA16" },
  { name: "SE LIP ABS REP MASQUE 250ML" },
  { name: "S HOMME SCULPTE 150ML" },
  { name: "TNA Reno Web 150ML" },
  { name: "SE PRIMROSE OIL LISS UNLIM SERUM 125ML" },
  { name: "Xtenso Care Sulfate Free Shampoo 250 ml" },
  { name: "LP SE MRVL SHP DX 300 ML I33" },
  {
    name: "Argatin Damage Repair Sulfate-Free Shampoo Get Conditioner Free 250Ml250Ml",
  },
  {
    name: "Argatin Keratin Repair Sulfate Free Cosmoplex shampoo Get Conditioner Free 250Ml250Ml",
  },
  {
    name: "Skin Co. New York Detoxifying Brightening Glow Facial Kit- Buy One Get One Free",
  },
  {
    name: "fresh launch offer  rosemary shampoo, conditioner and oil - buy 3 items   rs999 -",
  },
  {
    name: "Fresh Launch Offer Rosemary Shampoo, Conditioner and Oil - Buy 3 Items  Rs999/-",
  },
  {
    name: "ARGATIN Professional Hair Color Developer 1000ml  Hair Color Tube Ammonia Free Black - Darkest Brown",
  },
  { name: "spring h2o pure rosemary essential oil  buy 1 get 1 free" },
  { name: "Argatin Damage Repair Sulfate-Free Shampoo   Get Conditioner Free" },
  { name: "Spring H2O Pure Rosemary Essential Oil  Buy 1 Get 1 Free  499 -" },
  {
    name: "SKIN CO. New York Brightening Radiance Facial Kit With Vitamin B3 For Nourishing and Skin Cleansing 4 In 1 Facial Kit- Buy One Get One Free",
  },
  {
    name: "Argatin Damage Repair Sulfate-Free Shampoo  Get Conditioner Free  250Ml 250Ml",
  },
  {
    name: "Skin Co Regenerating Brightening Facial kit For Dull Skin  Buy 1 Get 1 Free 2 2",
  },
  {
    name: "Skin Co Dermaglow Organic Hydrating Facial Kit Buy One Get One Free",
  },
  { name: "Goji Treatment" },
  { name: "Rica White Chocolate Wax" },
  { name: "SE LIP ABS REP SHAMPOO 1500ML" },
  { name: "SE LIP ABS REP MASQUE 490G" },
  { name: "Skin Co Dermaglow Organic Hydrating Facial Kit" },
  { name: "Skin Co Regenerating Brightening Facial kit For Dull Skin" },
  { name: "SPRING H2O Rosemary Hair Growth Conditioner" },
  {
    name: "Argatin Damage Repair Sulfate-Free Shampoo Get Conditioner Free (250Ml+250Ml)",
  },
  { name: "Argatin Forte Argan Elixir Oil with Vitamin E" },
  { name: "L'oreal Professional Volumetry Salicylic Shampoo 300ml" },
  {
    name: "L'Oreal Professionnel Metal Dx Anti-Metal Cleansing Cream Shampoo For Hair Breakage (300ml)",
  },
  {
    name: "L'Oral Professionnel Serie Expert Liss Unlimited Blow Dry Serum 125 Ml",
  },
  { name: "L'Oreal Professionnel Serie Expert Magnesium Silver Shampoo 300ml" },
  { name: "Xtenso Care Reno Shampoo 250 ml" },
  { name: "L'oreal Professionnel Xtenso Care Sulfate Free Masque" },
  {
    name: "L'Oreal Professionnel Xtenso Care Sulfate-Free Shampoo For Frizz-Free, Shiny & Manageable Hair (250ml)",
  },
  {
    name: "LOreal Professionel Hair Spa Scalp Re  Balancing Scrub (Enriched With Tea Tree Oil)",
  },
  { name: "LOreal Professionnel Mythic Oil Argan Oil Rich Shampoo" },
  { name: "Absoult Repair Molecular SHP -CSR 300 Ml" },
  { name: "DIA COLOUR 5" },
  { name: "Hair Spa Noursing Creambath 490 g" },
  { name: "INOA 2 parts SHADE 3" },
  { name: "LP DIA LIGHT 9.11 50ML V049" },
  { name: "Aminexil Full & Strng 90ML" },
  { name: "LP SE ARM RINSE OF MASQ-Molecular -490gram" },
  { name: "Majirel Classique Mocha 5.8" },
  { name: "Majirel Classique Mocha 6.8" },
  { name: "Majirel Classique Fundamental 3 - 100 ML" },
  { name: "Mythic Oil Shampoo - 250 Ml" },
  { name: "TNA Reno Volume Mousse 250ML" },
  { name: "VITAMINO COLOR TREATMENT 400 ML" },
  { name: "Xtenso Care Reno Masque 490 gm" },
  { name: "Xtenso OS RDCR RSST 400ML AS" },
  { name: "XTENSO OS RDCR E RSST 400ml AS" },
  { name: "LP DIA COLOR 4.15 60ML VI65" },
  { name: "Majirel Classique Fundamental 4" },
  { name: "INOA 2 parts Shade 4" },
  { name: "Casmara Nourishing Facial Massage Cream 200ml" },
  { name: "Casmara Hydro-Nourishing Massage Cream | 200 ML" },
  { name: "Casmara Urban Protect Micellar Water Anti-Pollution 400 ml" },
  { name: "Casmara Three Action Peel Renewal Serum 150ml" },
  { name: "IKONIC PRO LINE HAIR CUTTING SCISSOR 5.5 IKTK-118W" },
  { name: "Ikonic Pro Cut Hair Clipper â€“ Black & Silver" },
  { name: "Casmara Hyal Complex Nature Ampoules 5X4 Ml | 1 Pack" },
  { name: "Ikonic Carbon Croc Clips - Black" },
  { name: "Ikonic Neck Dusting Brush Black" },
  { name: "IKONIC HIAR TRIMMER PRO TRIM RED" },
  { name: "spray bottle transparent 300ml" },
  { name: "Spring H2O Bridal Manicure & Pedicure Kit" },
  { name: "The Spring H2O 24 Carat Gold Manicure & Pedicure Kit" },
  { name: "Spring H2O Coco Malai Body lotion" },
];
const deleteProductData = async () => {
  try {
    let count = 0;
    let count1 = 0;
    let arr = [];
    for (let i = 200; i < data.length; i++) {
      let data1 = await inventoryModel.aggregate([
        {
          $match: {
            $or: [
              {
                name: data[i].name,
              },
              {
                invTag: data[i].name,
              },
            ],
          },
        },
      ]);
      if (data1.length > 0) {
        count++;
      } else {
        count1++;
        arr.push(data[i].name);
      }
    }
    console.log(count, count1);
    console.log(arr);
  } catch (err) {
    console.log(err);
  }
};
// 393,  41
// deleteProductData()

// let namesData = [{name: "Full Volume - Mousse + 250ML"	, correctName: "TNA Reno Volume Mousse 250ML"},
// {name: "Wild Stylers Depolish 100ML"	, correctName: "0"},
// {name: "TNA Beach Waves 150ML"	, correctName: "0"},
// {name: "LP INFINIUM XTR STR"	, correctName: "0"},
// {name: "LP TNA19 RING LIGHT 150ML V060"	, correctName: "0"},
// {name: "LP TNA19 PLI SHAPER 190ML VG89"	, correctName: "0"},
// {name: "LP TNA19 SAVAGE PANACHE 250ML VF27"	, correctName: "0"},
// {name: "TNA AIR FIX 250 ML"	, correctName: "0"},
// {name: "TNA SIREN WAVES 150ML"	, correctName: "0"},
// {name: "TNA ExTREME SPLASH 150ML"	, correctName: "0"},
// {name: "Scalp - Control Sensibalance Sh - 300 ML"	, correctName: "0"},
// {name: "Scalp - Pure Resource Shampoo - 300 ML"	, correctName: "0"},
// {name: "Scalp - Aminexel 6ML (Pack of 10 Units)"	, correctName: "0"},
// {name: "Instant Clear PURE Shampoo - 300 ML"	, correctName: "0"},
// {name: "LP SE PRO LONG CONCENTRAT 15ML V999"	, correctName: "0"},
// {name: "LP SE PRO LONGER LEAV IN 150ML V310"	, correctName: "0"},
// {name: "SE SCALP ADV. ANTI-DANDRUFF SHP 300ML"	, correctName: "SE SCALP ADV. ANTI-DANDRUFF SHP 300ML"},
// {name: "LP SE Scalp A-Oily Msq 250 ML R I22"	, correctName: "LP SE Scalp A-Oily Msq 250 ML R I22"},
// {name: "LP SE SCALP A-OILY SHP 300ML R VG61"	, correctName: "LP SE SCALP A-OILY SHP 300ML R VG61"},
// {name: "DIA LIGHT 10.22 50 V049"	, correctName: "LP DIA LIGHT 10.22 50ML V049"},
// {name: "DIA LIGHT 6.1 50 V049"	, correctName: "DIA LIGHT 6.1"},
// {name: "DIA LIGHT 7.12 50 V049"	, correctName: "LP DIA LIGHT 7.12 50ML V049"},
// {name: "LP DIA LIGHT 6.28 50 V049"	, correctName: "LP DIA LIGHT 6.28 50ML V049"},
// {name: "DIA LIGHT 7.23 50 V049"	, correctName: "0"},
// {name: "DIA LIGHT 7.8 50 V049"	, correctName: "LP DIA LIGHT 7.8 50ML V049"},
// {name: "DIA LIGHT 8.1 50 V049"	, correctName: "LP DIA LIGHT 8.1 50ML V049"},
// {name: "LP DIA LIGHT 6.35 50 V049"	, correctName: "LP DIA LIGHT 6.35 50ML V049"},
// {name: "DIA LIGHT 9.02 50 V049"	, correctName: "0"},
// {name: "DIA LIGHT MILKSHAKE 9.11 V049"	, correctName: "LP DIA LIGHT 9.11 50ML V049"},
// {name: "DIA LIGHT 9.12 50 V049"	, correctName: "0"},
// {name: "DIA LIGHT 9.13 50 V049"	, correctName: "LP DIA LIGHT 9.13 50ML V049"},
// {name: "LP DIA LIGHT 8.28 50 V049"	, correctName: "0"},
// {name: "DIA LIGHT CLEAR 50 V049"	, correctName: "0"},
// {name: "Majirel CC 6.11 50 Ml"	, correctName: "Majirel Cool Cover 6.11"},
// {name: "LP MAJI GLOW DARK BASE .01 V049"	, correctName: "0"},
// {name: "LP MAJI GLOW DARK BASE .11 V049"	, correctName: "0"},
// {name: "LP MAJI GLOW DARK BASE .12 V049"	, correctName: "0"},
// {name: "LP MAJI GLOW DARK BASE .13 V049"	, correctName: "0"},
// {name: "LP MAJI GLOW DARK BASE .17 V049"	, correctName: "0"},
// {name: "LP MAJI GLOW DARK BASE .21 V049"	, correctName: "0"},
// {name: "LP MAJI GLOW DARK BASE .22 V049"	, correctName: "0"},
// {name: "LP SE PRO LONG CONCENTRAT 400 A16"	, correctName: "LP SE PRO LONG CONCENTRAT 400ML A16"},
// {name: "SE SCALP ADV. ANTI-DANDRUFF SHP 1500"	, correctName: "SE SCALP ADV. ANTI-DANDRUFF SHP 1500"},
// {name: "LP SE SCALP A-OILY SHP 1500 T VA16"	, correctName: "LP SE SCALP A-OILY SHP 1500 T VA16"},
// {name: "LP SE Scalp A-Oily Msq 500 ML T I16"	, correctName: "LP SE Scalp A-Oily Msq 500 ML T I16"},
// {name: "LP SE Scalp A-Discf Shp 1500 T VA16"	, correctName: "LP SE Scalp A-Discf Shp 1500 T VA16"},
// {name: "LP SE Scalp A-Discf P.T 10X15ML"	, correctName: "LP SE Scalp A-Discf P.T 10X15ML"},
// {name: "LP SE Scalp A-Discf Treat 200 ML I22"	, correctName: "0"},
// {name: "Absolut Repair Molecular Mask"	, correctName: "Absoult Repair Molecular 190 ML"},
// {name: "Vitamino Color Treatment"	, correctName: "VITAMINO COLOR TREATMENT 400 ML"},
// {name: "Tecni Art Super Dust Powder"	, correctName: "0"},
// {name: "Absolut Repair Molecular Serum"	, correctName: "0"},
// {name: "Tecnic Art Web"	, correctName: "TNA Reno Web 150ML"}]

// async function getData () {
//     let data = await inventoryModel.find({})
//     for(let i = 0; i < data.length; i++){
//         let data1 = await inventoryModel.findOne({_id: data[i]._id})
//         if(data1 && !data1.invTag){
//             let data2 = await inventoryModel.findOneAndUpdate({_id: data[i]._id},{$set: {invTag: data1[i].name}})
//         }
//     }
// }
async function getData() {
  for (let i = 0; i < namesData.length; i++) {
    console.log(namesData[i].correctName !== "0");
    if (namesData[i].correctName !== "0") {
      let data2 = await inventoryModel.findOneAndUpdate(
        { name: namesData[i].name },
        { $set: { invTag: namesData[i].correctName } },
      );
    } else {
      let data2 = await inventoryModel.findOneAndUpdate(
        { name: namesData[i].name },
        { $set: { invTag: namesData[i].name } },
      );
    }
  }
}
async function updateStockQuantity() {
  let productsData = [];
  let result = [];
  for (let i = 0; i < productsData.length; i++) {
    let productData = await inventoryModel.findOne({
      $or: [{ name: productsData[i].name }, { invTag: productsData[i].name }],
    });
    if (!productData) result.push(productsData[i].name);
    let product = await inventoryModel.findOneAndUpdate(
      { name: productsData[i].name },
      { $set: { stock: productsData[i].stock } },
    );
  }
  console.log(result);
}
// updateStockQuantity()

async function updateHSNCode() {
  let productsData = [];
  let result = [];
  for (let i = 0; i < productsData.length; i++) {
    let product = await inventoryModel.findOneAndUpdate(
      { skucode: productsData[i].skucode },
      { $set: { hsncode: productsData[i].HSNCode } },
    );
  }
  console.log(result);
}
// updateHSNCode()

const waterContain = async () => {
  // let data = await
};

const fs = require("fs");
const {
  getStartDay,
  getEndDay,
  getISTLastDateOfMonth,
  getISTStartDateOfMonth,
} = require("../services/dateService");

function getData1() {
  fs.readFile("data1.csv", "utf8", async (err, data) => {
    if (err) {
      console.error("Error reading file:", err);
      return;
    }

    const lines = data.split("\n"); // Split file content by new lines
    const headers = lines[0].split(","); // Extract headers from the first line
    const result = [];

    for (let i = 1; i < lines.length; i++) {
      const values = lines[i].split(","); // Split row values by comma
      if (values.length === headers.length) {
        // Ensure row is not empty
        let obj = {};
        headers.forEach((header, index) => {
          obj[header.trim()] = values[index].trim();
        });
        //   console.log(obj['Qty'])
        let product = await inventoryModel.findOneAndUpdate(
          { $or: [{ name: obj["name"] }, { invTag: obj["name"] }] },
          { $set: { stock: obj["Qty"] } },
        );
        //   result.push(obj);
      }
    }
    console.log("done");
    //   console.log(result); // Output parsed CSV data as an array of objects
  });
}
// getData1()

const addProductToInventoryFunc = () => {
  fs.readFile("Book1.csv", "utf8", async (err, data) => {
    if (err) {
      console.error("Error reading file:", err);
      return;
    }

    const lines = data.split("\n"); // Split file content by new lines
    const headers = lines[0].split(","); // Extract headers from the first line
    const result = [];
    let item = await itemCounterModel.findOne({});
    let itemId = item.itemId;
    let total = 0;
    for (let i = 1; i < lines.length; i++) {
      const values = lines[i].split(","); // Split row values by comma
      if (values.length === headers.length) {
        // Ensure row is not empty
        let obj = {};
        headers.forEach((header, index) => {
          obj[header.trim()] = values[index].trim();
        });
        //   console.log(obj['Qty'])
        let obj1 = {
          name: obj["name"],
          brand: obj["brand"],
          mrp: +obj["mrp"],
          type: obj["type"],
          itemId: obj["itemId"],
          size: +obj["size"],
          unit: obj["unit"],
          stock: obj["stock"] || 0,
          invTag: obj["invTag"],
          skucode: obj["skucode"],
          limit: { m: 1, mp: 1, pp: 1 },
          itemId: itemId + i - 1,
        };
        console.log(obj1);
        let product = await inventoryModel.create(obj1);
        //   result.push(obj);
      }
      total = lines.length + itemId;
      let itemUpdated = await itemCounterModel.findOneAndUpdate(
        {},
        { $set: { itemId: total + 1 } },
      );
    }
    console.log("done");
    //   console.log(result); // Output parsed CSV data as an array of objects
  });
};
// addProductToInventoryFunc()
