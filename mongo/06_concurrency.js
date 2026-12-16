// 6. concurrency
db = db.getSiblingDB("FoodBridge");
var raceSeller = ObjectId("64b000000000000000000301");
var raceListing = ObjectId("64b000000000000000000302");

db.listings.deleteOne({ _id: raceListing });

db.listings.insertOne({
  _id: raceListing,
  owner_id: raceSeller,
  title: "Race condition food",
  description: "Concurrency demo",
  type: "sell",
  price: 30,
  qty: NumberInt(3),
  qty_left: NumberInt(3),
  location: { type: "Point", coordinates: [74.3587, 31.5204], label: "Gulberg" },
  status: "active",
  created_at: new Date(),
  expires_at: new Date(Date.now() + 24 * 60 * 60 * 1000)
});

// first buyer claims all 3
var firstClaim = db.listings.findOneAndUpdate(
  {
    _id: raceListing,
    status: "active",
    qty_left: { $gte: NumberInt(3) }
  },
  {
    $inc: { qty_left: NumberInt(-3) }
  },
  {
    returnDocument: "after",
    projection: { title: 1, qty_left: 1, status: 1 }
  }
);
printjson(firstClaim);

db.listings.updateOne(
  { _id: raceListing, qty_left: NumberInt(0) },
  { $set: { status: "sold_out" } }
);

// second buyer cannot oversell
var secondClaim = db.listings.findOneAndUpdate(
  {
    _id: raceListing,
    status: "active",
    qty_left: { $gte: NumberInt(1) }
  },
  {
    $inc: { qty_left: NumberInt(-1) }
  },
  {
    returnDocument: "after",
    projection: { title: 1, qty_left: 1, status: 1 }
  }
);
printjson(secondClaim);

// rollback demo
var rollbackListing = ObjectId("64b000000000000000000303");

db.listings.deleteOne({ _id: rollbackListing });

db.listings.insertOne({
  _id: rollbackListing,
  owner_id: raceSeller,
  title: "Rollback demo food",
  description: "Rollback sample",
  type: "sell",
  price: 20,
  qty: NumberInt(2),
  qty_left: NumberInt(2),
  location: { type: "Point", coordinates: [74.3500, 31.5150], label: "Model Town" },
  status: "active",
  created_at: new Date(),
  expires_at: new Date(Date.now() + 12 * 60 * 60 * 1000)
});

var rollbackClaim = db.listings.findOneAndUpdate(
  {
    _id: rollbackListing,
    status: "active",
    qty_left: { $gte: NumberInt(2) }
  },
  {
    $inc: { qty_left: NumberInt(-2) }
  },
  {
    returnDocument: "after",
    projection: { title: 1, qty_left: 1, status: 1 }
  }
);
printjson(rollbackClaim);

// order insert fail hua to stock wapas karo
db.listings.updateOne(
  { _id: rollbackListing },
  {
    $inc: { qty_left: NumberInt(2) },
    $set: { status: "active" }
  }
);

printjson(db.listings.find(
  { _id: { $in: [raceListing, rollbackListing] } },
  { title: 1, qty: 1, qty_left: 1, status: 1 }
).toArray());

// Compass: listings collection, filter demo _id