// 4. aggregation
db = db.getSiblingDB("FoodBridge");
// $geoNear needs this index
db.listings.createIndex({ location: "2dsphere" }, { name: "location_2dsphere" });

var demoOwner = ObjectId("64b000000000000000000001");
var demoListingIds = [
  ObjectId("64b000000000000000000101"),
  ObjectId("64b000000000000000000102"),
  ObjectId("64b000000000000000000103"),
  ObjectId("64b000000000000000000104"),
  ObjectId("64b000000000000000000105")
];

db.listings.deleteMany({ _id: { $in: demoListingIds } });

db.listings.insertMany([
  {
    _id: demoListingIds[0],
    owner_id: demoOwner,
    title: "Fresh bread box",
    description: "Bread from today",
    type: "donate",
    price: 0,
    qty: NumberInt(5),
    qty_left: NumberInt(5),
    location: { type: "Point", coordinates: [74.3587, 31.5204], label: "Gulberg" },
    status: "active",
    created_at: new Date(),
    expires_at: new Date(Date.now() + 24 * 60 * 60 * 1000)
  },
  {
    _id: demoListingIds[1],
    owner_id: demoOwner,
    title: "Rice and curry",
    description: "Two fresh boxes",
    type: "donate",
    price: 0,
    qty: NumberInt(2),
    qty_left: NumberInt(2),
    location: { type: "Point", coordinates: [74.3650, 31.5250], label: "Gulberg" },
    status: "active",
    created_at: new Date(),
    expires_at: new Date(Date.now() + 12 * 60 * 60 * 1000)
  },
  {
    _id: demoListingIds[2],
    owner_id: demoOwner,
    title: "Fruit pack",
    description: "Seasonal fruit",
    type: "donate",
    price: 0,
    qty: NumberInt(3),
    qty_left: NumberInt(3),
    location: { type: "Point", coordinates: [74.3480, 31.5100], label: "Model Town" },
    status: "active",
    created_at: new Date(),
    expires_at: new Date(Date.now() + 18 * 60 * 60 * 1000)
  },
  {
    _id: demoListingIds[3],
    owner_id: demoOwner,
    title: "Samosa box",
    description: "Small snack box",
    type: "sell",
    price: 120,
    qty: NumberInt(4),
    qty_left: NumberInt(4),
    location: { type: "Point", coordinates: [74.3700, 31.5300], label: "Cantt" },
    status: "active",
    created_at: new Date(),
    expires_at: new Date(Date.now() + 8 * 60 * 60 * 1000)
  },
  {
    _id: demoListingIds[4],
    owner_id: demoOwner,
    title: "Old bread",
    description: "Expired demo",
    type: "donate",
    price: 0,
    qty: NumberInt(1),
    qty_left: NumberInt(0),
    location: { type: "Point", coordinates: [74.3800, 31.5400], label: "DHA" },
    status: "sold_out",
    created_at: new Date(),
    expires_at: new Date(Date.now() + 6 * 60 * 60 * 1000)
  }
], { ordered: false });

var lat = 31.5204;
var lng = 74.3587;
var page = 1;
var pageLimit = 20;
if (pageLimit > 50) {
  pageLimit = 50;
}
var pageSkip = (page - 1) * pageLimit;
var listingType = "donate"; // "" rakho to all types

var geoQuery = { status: "active" };
if (listingType !== "") {
  geoQuery.type = listingType;
}

var nearby = db.listings.aggregate([
  {
    $geoNear: {
      near: { type: "Point", coordinates: [lng, lat] },
      distanceField: "distanceMeters",
      maxDistance: 10000,
      query: geoQuery,
      spherical: true
    }
  },
  { $sort: { distanceMeters: 1 } },
  { $skip: pageSkip },
  { $limit: pageLimit },
  {
    $project: {
      _id: 1,
      title: 1,
      type: 1,
      price: 1,
      qty_left: 1,
      "location.label": 1,
      "location.coordinates": 1,
      expires_at: 1,
      distanceMeters: 1
    }
  }
], { allowDiskUse: true }).toArray();

printjson(nearby);

var sevenDaysStart = new Date();
sevenDaysStart.setUTCHours(0, 0, 0, 0);
sevenDaysStart.setUTCDate(sevenDaysStart.getUTCDate() - 6);

var statsRows = db.listings.aggregate([
  {
    $lookup: {
      from: "orders",
      localField: "_id",
      foreignField: "listing_id",
      as: "_orders"
    }
  },
  {
    $facet: {
      listing_counts: [
        {
          $group: {
            _id: { type: "$type", status: "$status" },
            count: { $sum: 1 }
          }
        }
      ],
      order_totals: [
        {
          $project: {
            order_count: { $size: "$_orders" },
            revenue: { $sum: "$_orders.total_price" }
          }
        },
        {
          $group: {
            _id: null,
            total_orders: { $sum: "$order_count" },
            revenue: { $sum: "$revenue" }
          }
        }
      ],
      top_donors: [
        { $match: { type: "donate" } },
        { $group: { _id: "$owner_id", donations: { $sum: 1 } } },
        { $sort: { donations: -1, _id: 1 } },
        { $limit: 5 },
        {
          $lookup: {
            from: "users",
            localField: "_id",
            foreignField: "_id",
            as: "user"
          }
        },
        { $unwind: "$user" },
        { $project: { _id: 0, name: "$user.name" } }
      ],
      daily_listings: [
        { $match: { created_at: { $gte: sevenDaysStart } } },
        {
          $group: {
            _id: {
              $dateToString: {
                format: "%Y-%m-%d",
                date: "$created_at",
                timezone: "UTC"
              }
            },
            count: { $sum: 1 }
          }
        },
        { $sort: { _id: 1 } }
      ]
    }
  }
], { allowDiskUse: true }).toArray();

printjson(statsRows);

// Compass: listings collection > Aggregations tab