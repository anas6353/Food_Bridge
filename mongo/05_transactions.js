// 5. transactions
db = db.getSiblingDB("FoodBridge");
if (db.getCollectionNames().indexOf("listings") === -1) {
  db.createCollection("listings");
}

if (db.getCollectionNames().indexOf("orders") === -1) {
  db.createCollection("orders");
}

// transaction needs replica set or sharded cluster
var hello = db.adminCommand({ hello: 1 });
var txSupported = !!(hello.setName || hello.msg === "isdbgrid");
print("Transactions supported: " + txSupported);

var demoSeller = ObjectId("64b000000000000000000201");
var demoBuyer = ObjectId("64b000000000000000000202");
var demoListing = ObjectId("64b000000000000000000203");

db.orders.deleteMany({ listing_id: demoListing });
db.listings.deleteOne({ _id: demoListing });

db.listings.insertOne({
  _id: demoListing,
  owner_id: demoSeller,
  title: "Transaction demo food",
  description: "Transaction sample",
  type: "sell",
  price: 50,
  qty: NumberInt(2),
  qty_left: NumberInt(2),
  location: { type: "Point", coordinates: [74.3587, 31.5204], label: "Gulberg" },
  status: "active",
  created_at: new Date(),
  expires_at: new Date(Date.now() + 24 * 60 * 60 * 1000)
});

if (txSupported) {
  var session = db.getMongo().startSession();
  var txStarted = false;

  try {
    session.startTransaction();
    txStarted = true;

    var txDb = session.getDatabase("FoodBridge");

    var claimed = txDb.listings.findOneAndUpdate(
      {
        _id: demoListing,
        status: "active",
        qty_left: { $gte: NumberInt(1) }
      },
      {
        $inc: { qty_left: NumberInt(-1) }
      },
      {
        returnDocument: "after",
        projection: {
          title: 1,
          type: 1,
          price: 1,
          owner_id: 1,
          qty_left: 1,
          location: 1
        }
      }
    );

    if (!claimed) {
      throw new Error("Listing unavailable");
    }

    txDb.orders.insertOne({
      listing_id: claimed._id,
      buyer_id: demoBuyer,
      seller_id: claimed.owner_id,
      listing_title: claimed.title,
      listing_type: claimed.type,
      price_each: claimed.price,
      location: {
        label: claimed.location.label,
        coordinates: claimed.location.coordinates
      },
      seller_name: "Demo Seller",
      qty: NumberInt(1),
      total_price: claimed.price * 1,
      status: "confirmed",
      created_at: new Date()
    });

    if (claimed.qty_left == 0) {
      txDb.listings.updateOne(
        { _id: claimed._id, qty_left: NumberInt(0) },
        { $set: { status: "sold_out" } }
      );
    }

    session.commitTransaction();
    print("Transaction committed.");
  } catch (e) {
    if (txStarted) {
      session.abortTransaction();
    }
    print("Transaction aborted: " + e.message);
  } finally {
    session.endSession();
  }
} else {
  print("Standalone MongoDB: transaction skipped. Use 06_concurrency.js fallback.");
}

printjson(db.listings.find(
  { _id: demoListing },
  { title: 1, qty: 1, qty_left: 1, status: 1 }
).toArray());

printjson(db.orders.find(
  { listing_id: demoListing },
  {
    listing_id: 1,
    buyer_id: 1,
    seller_id: 1,
    qty: 1,
    total_price: 1,
    status: 1,
    created_at: 1
  }
).toArray());

// Compass: listings and orders collections