const { validateImportRows, identity } = require("../utils/inventoryImport");
const fail = (message, status = 400) => Object.assign(new Error(message), { status });
const round = value => Math.round(value * 1e6) / 1e6;
const validNumber = value => (typeof value === "string" || typeof value === "number") && String(value).trim() !== "" && Number.isFinite(Number(value)) && Number(value) >= 0 && Number(value) <= 1e9;

function packDetails(product, catalogue = {}) {
  if (product.unit && catalogue.unit && String(product.unit).toLowerCase() !== String(catalogue.unit).toLowerCase()) throw fail(`Product and catalogue units differ for ${product.name}. Correct the unit before changing stock.`);
  const size = [product.size, catalogue.size].map(Number).find(value => Number.isFinite(value) && value > 0);
  const unit = product.unit || catalogue.unit;
  if (!size || !unit) throw fail(`Pack size/unit is missing for ${product.name}. Configure this Professional product in the catalogue first.`);
  return { size, unit };
}

function matchCatalogue(row, catalogue) {
  // Catalogue reads are ordered by _id. Use the first complete triple match;
  // MRP and Size do not decide which duplicate catalogue id is selected.
  return catalogue.find(product => identity(product) === identity(row)) || null;
}

function buildImport(rows, current, catalogue) {
  const products = current.map(product => ({ ...product }));
  let added = 0, updated = 0;
  const touched = new Set(), matched = new Set(), others = new Set(), mrps = new Map();
  const aliases = new Map();
  const remember = (key, product) => {
    if (!aliases.has(key)) aliases.set(key, new Set());
    aliases.get(key).add(product);
  };
  products.forEach(product => remember(identity(product), product));
  for (const row of rows) {
    const key = identity(row);
    const namedMaster = matchCatalogue(row, catalogue);
    const matches = namedMaster ? products.filter(product => product.type === row.type && product.itemId != null && Number(product.itemId) === Number(namedMaster.itemId)) : [...(aliases.get(key) || [])];
    if (matches.length > 1) throw fail(`Row ${row.rowNumber}: multiple products match this name, brand and type. Resolve duplicates first.`);
    let product = matches[0];
    const master = namedMaster || (product && catalogue.find(entry => Number(entry.itemId) === Number(product.itemId)));
    if (!product) {
      product = { name: row.name, brand: row.brand, type: row.type, stockQuantity: 0 };
      // Copy only catalogue metadata. Never create/modify catalogue stock.
      for (const field of ["itemId", "price", "mrp", "gst", "size", "unit"]) if (master?.[field] !== undefined) product[field] = master[field];
      products.push(product);
      added++;
    } else if (!touched.has(product)) updated++;
    touched.add(product);
    remember(key, product);
    if (master) {
      product.name = master.name; product.brand = master.brand;
      product.itemId = master.itemId; product.catalogueId = master._id;
      product.inventorySource = "Catalogue"; matched.add(product);
    } else {
      product.inventorySource = "Others"; delete product.catalogueId; others.add(product);
    }
    remember(identity(product), product);
    if (row.size !== undefined) {
      const configuredSize = [product.size, master?.size].map(Number).find(value => Number.isFinite(value) && value > 0);
      if (configuredSize && Math.abs(configuredSize - row.size) > 0.0000001) throw fail(`Row ${row.rowNumber}: Size must match the configured pack size (${configuredSize}) for ${product.name}.`);
      product.size = row.size;
    }
    if (row.type === "Professional") {
      // New salon-local Professional products use the existing default unit, ml.
      product.unit = product.unit || master?.unit || "ml";
      const { size, unit } = packDetails(product, master || {});
      product.size = size; product.unit = unit;
      product.totalSize = round(Number(product.totalSize || 0) + row.qty * size);
      if (!Number.isFinite(product.totalSize) || product.totalSize > Number.MAX_SAFE_INTEGER) throw fail(`Row ${row.rowNumber}: total size is too large.`);
    }
    product.stockQuantity = round(Number(product.stockQuantity || 0) + row.qty);
    if (!Number.isFinite(product.stockQuantity) || product.stockQuantity < 0 || product.stockQuantity > Number.MAX_SAFE_INTEGER || (row.type === "Retail" && !Number.isSafeInteger(product.stockQuantity))) throw fail(`Row ${row.rowNumber}: resulting stock quantity is invalid.`);
    if (row.mrp !== undefined) {
      if (mrps.has(product) && mrps.get(product) !== row.mrp) throw fail(`Row ${row.rowNumber}: rows referring to the same product have conflicting MRPs.`);
      mrps.set(product, row.mrp);
      product.mrp = row.mrp;
    }
  }
  return { products, added, updated, matched: matched.size, others: others.size };
}

function createHandlers({ Salon, Inventory, Counter, ObjectId, serializeProducts }) {
  const prepareProducts = serializeProducts || (products => {
    const document = new Salon({ products });
    const error = document.validateSync(["products"]);
    if (error) throw fail("The imported products could not be validated.");
    return document.products.map(product => product.toObject());
  });
  const validId = value => typeof value === "string" && /^[a-f\d]{24}$/i.test(value);
  const salonId = req => {
    if (!validId(req.salon?.salonId)) throw fail("Salon session is invalid.", 403);
    return new ObjectId(req.salon.salonId);
  };
  const sendError = (res, error) => res.status(error.status || 500).send({ message: error.status ? error.message : "Inventory could not be saved. Please try again.", errors: error.errors });

  return {
    bulkImportSalonProducts: async (req, res) => {
      try {
        const id = salonId(req);
        const { rows, errors } = validateImportRows(req.body?.products);
        if (errors.length) throw Object.assign(fail("Fix the spreadsheet errors before importing."), { errors });
        const catalogue = await Inventory.find({ $or: rows.map(row => ({ name: { $regex: `^\\s*${row.name.split(/\s+/).map(word => word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("\\s+")}\\s*$`, $options: "i" } })) }).sort({ _id: 1 }).lean();
        for (let attempt = 0; attempt < 3; attempt++) {
          const salon = await Salon.findById(id, { products: 1 }).lean();
          if (!salon) throw fail("Salon not found.", 404);
          const before = salon.products || [];
          // Resolve existing salon products by their catalogue id too (renamed catalogue products).
          const ids = before.map(product => product.itemId).filter(Number.isFinite);
          const masters = await Inventory.find({ itemId: { $in: ids } }).sort({ _id: 1 }).lean();
          const allMasters = [...catalogue, ...masters.filter(product => !catalogue.some(entry => String(entry._id) === String(product._id)))];
          const result = buildImport(rows, before, allMasters);
          const newProducts = result.products.filter(product => product.itemId == null);
          if (newProducts.length) {
            const last = await Inventory.findOne({ itemId: { $ne: null } }).sort({ itemId: -1 }).select("itemId").lean();
            await Counter.updateOne({}, { $max: { itemId: Math.max(last?.itemId ?? -1, ...ids, -1) + 1 } }, { upsert: true });
            const counter = await Counter.findOneAndUpdate({}, { $inc: { itemId: newProducts.length } }, { new: false }).lean();
            if (!Number.isSafeInteger(counter?.itemId) || counter.itemId + newProducts.length > Number.MAX_SAFE_INTEGER) throw fail("Product identifiers could not be allocated.", 503);
            newProducts.forEach((product, index) => { product.itemId = counter.itemId + index; });
          }
          // Compare the complete stock snapshot: retry instead of overwriting a concurrent sale/receipt/edit.
          // Use the native collection for the filter: Mongoose reorders embedded
          // document fields during query casting, which breaks BSON equality.
          // Cast/validate the replacement through the schema before this write.
          const stockFilter = { _id: id, products: before };
          if (!Object.prototype.hasOwnProperty.call(salon, "products")) stockFilter.products = { $exists: false };
          const saved = await Salon.collection.updateOne(stockFilter, { $set: { products: prepareProducts(result.products) } });
          if (saved.matchedCount) return res.status(200).send({ message: "Inventory imported successfully", data: { added: result.added, updated: result.updated, matched: result.matched, others: result.others, rows: rows.length } });
        }
        throw fail("Inventory changed during upload. Refresh and upload again.", 409);
      } catch (error) { return sendError(res, error); }
    },

    deleteAllSalonProducts: async (req, res) => {
      try {
        if (req.salon?.role !== "owner") throw fail("Only the salon owner can delete all inventory.", 403);
        const id = salonId(req);
        if (req.body?.confirmation !== "DELETE") throw fail("Type DELETE to confirm clearing My Products.");
        const saved = await Salon.updateOne({ _id: id }, { $set: { products: [] } });
        if (!saved.matchedCount) throw fail("Salon not found.", 404);
        return res.status(200).send({ message: "My Products inventory cleared", data: { cleared: true } });
      } catch (error) { return sendError(res, error); }
    },

    editSalonProducts: async (req, res) => {
      try {
        const body = req.body || {};
        const hasQty = Object.prototype.hasOwnProperty.call(body, "quantity");
        // Reject attempted quantity changes, including null/blank, before reading or updating stock.
        if (hasQty && req.salon?.role !== "owner") throw fail("Only the salon owner can change quantity.", 403);
        const id = salonId(req);
        if (!validId(body.id)) throw fail("Choose a valid inventory product.");
        const salon = await Salon.findById(id, { products: 1 }).lean();
        const product = salon?.products?.find(entry => String(entry._id) === body.id);
        if (!product) throw fail("Product not found in this salon's inventory.", 404);
        const changes = {};
        for (const field of ["price", "mrp", "gst"]) {
          if (!Object.prototype.hasOwnProperty.call(body, field)) continue;
          if (!validNumber(body[field]) || (field === "gst" && Number(body[field]) > 100)) throw fail(`Enter a valid ${field}.`);
          changes[`products.$.${field}`] = Number(body[field]);
        }
        if (hasQty) {
          if (!validNumber(body.quantity)) throw fail("Quantity must be a non-negative number up to 1,000,000,000.");
          const quantity = Number(body.quantity);
          if (product.type === "Professional") {
            const master = await Inventory.findOne({ itemId: product.itemId }).lean();
            const { size, unit } = packDetails(product, master || {});
            const totalSize = round(quantity * size);
            if (!Number.isSafeInteger(Math.ceil(totalSize))) throw fail("Total size is too large.");
            changes["products.$.totalSize"] = totalSize;
            changes["products.$.size"] = size;
            changes["products.$.unit"] = unit;
          } else if (!Number.isSafeInteger(quantity)) throw fail("Retail quantity must be a whole number.");
          changes["products.$.stockQuantity"] = quantity;
        }
        if (!Object.keys(changes).length) throw fail("No changes supplied.");
        const match = { _id: new ObjectId(body.id) };
        if (hasQty) {
          match.stockQuantity = product.stockQuantity ?? null;
          if (product.type === "Professional") match.totalSize = product.totalSize ?? null;
        }
        const saved = await Salon.updateOne({ _id: id, products: { $elemMatch: match } }, { $set: changes }, { runValidators: true });
        if (!saved.matchedCount) throw fail("Inventory changed. Refresh the product before editing again.", 409);
        return res.status(200).send({ message: "Product updated successfully", data: "done" });
      } catch (error) { return sendError(res, error); }
    },
  };
}

module.exports = { createHandlers, buildImport, packDetails, matchCatalogue };
