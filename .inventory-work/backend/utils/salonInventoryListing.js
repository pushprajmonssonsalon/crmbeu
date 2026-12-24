function salonInventoryPipelines({ salonId, filters = {}, page = 1, limit = 10, catalogueCollection }) {
  const match = {};
  if (filters.name) match["products.name"] = { $regex: filters.name, $options: "i" };
  if (filters.brand) match["products.brand"] = filters.brand;
  if (filters.type) match["products.type"] = filters.type;
  if (["Catalogue", "Others"].includes(filters.source)) match["products.inventorySource"] = filters.source;
  const base = [
    { $match: { _id: salonId } },
    { $unwind: "$products" },
    { $lookup: { from: catalogueCollection, let: { productItemId: "$products.itemId" }, pipeline: [
      { $match: { $expr: { $and: [
        { $ne: ["$$productItemId", null] }, { $eq: ["$itemId", "$$productItemId"] },
      ] } } }, { $project: { _id: 1 } },
    ], as: "catalogueMatches" } },
    { $addFields: {
      "products.inventorySource": { $cond: [{ $gt: [{ $size: "$catalogueMatches" }, 0] }, "Catalogue", "Others"] },
      "products.catalogueId": { $arrayElemAt: ["$catalogueMatches._id", 0] },
    } },
    { $match: match },
  ];
  return {
    count: [...base, { $count: "totalCount" }],
    rows: [...base, { $project: { products: 1, _id: 0 } }, { $skip: (Number(page) - 1) * Number(limit) }, { $limit: Number(limit) }],
  };
}

module.exports = { salonInventoryPipelines };
