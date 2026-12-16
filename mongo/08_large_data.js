// 8. large data
db = db.getSiblingDB("FoodBridge");

var bulkOwner = ObjectId("64b000000000000000000401");
db.listings.deleteMany({
  owner_id: bulkOwner,
  title: { $regex: "^Bulk Demo " }
});

var bulkDocs = [];
for (var i = 1; i <= 250; i++) {
  bulkDocs.push({
    owner_id: bulkOwner,
    title: "Bulk Demo " + i,
    description: "large data demo",
    type: "donate",
    price: 0,
    qty: NumberInt(1),
    qty_left: NumberInt(1),
    location: { type: "Point", coordinates: [74.3587, 31.5204], label: "Gulberg" },
    status: "active",
    created_at: new Date(),
    expires_at: new Date(Date.now() + 24 * 60 * 60 * 1000)
  });
}

for (var start = 0; start < bulkDocs.length; start += 100) {
  db.listings.insertMany(bulkDocs.slice(start, start + 100), { ordered: false });
}

var page = 2;
var pageLimit = 20;
if (pageLimit > 50) {
  pageLimit = 50;
}
var pageSkip = (page - 1) * pageLimit;

var pageRows = db.listings.find(
  { owner_id: bulkOwner, title: { $regex: "^Bulk Demo " } },
  { _id: 1, title: 1, type: 1, price: 1, qty_left: 1, created_at: 1 }
).sort({ _id: 1 }).skip(pageSkip).limit(pageLimit).toArray();
printjson(pageRows);

// range pagination by _id
var firstPage = db.listings.find(
  { owner_id: bulkOwner, title: { $regex: "^Bulk Demo " } },
  { _id: 1, title: 1, created_at: 1 }
).sort({ _id: 1 }).limit(pageLimit).toArray();

var lastSeenId = firstPage[firstPage.length - 1]._id;
var nextPage = db.listings.find(
  {
    owner_id: bulkOwner,
    title: { $regex: "^Bulk Demo " },
    _id: { $gt: lastSeenId }
  },
  { _id: 1, title: 1, created_at: 1 }
).sort({ _id: 1 }).limit(pageLimit).toArray();

printjson(nextPage);

// cursor + batchSize
var cursor = db.listings.find(
  { owner_id: bulkOwner, title: { $regex: "^Bulk Demo " } },
  { _id: 1, title: 1 }
).sort({ _id: 1 }).batchSize(50);

var readCount = 0;
while (cursor.hasNext() && readCount < 100) {
  cursor.next();
  readCount++;
}
cursor.close();
print("Cursor rows read: " + readCount);

// bulkWrite
var bulkResult = db.listings.bulkWrite([
  {
    updateOne: {
      filter: { owner_id: bulkOwner, title: "Bulk Demo 1" },
      update: { $set: { description: "bulk update demo" } }
    }
  },
  {
    updateMany: {
      filter: { owner_id: bulkOwner, title: { $regex: "^Bulk Demo " } },
      update: { $set: { status: "active" } }
    }
  },
  {
    deleteOne: {
      filter: { owner_id: bulkOwner, title: "Bulk Demo 250" }
    }
  }
], { ordered: false });

printjson(bulkResult);

print("Bulk demo count: " + db.listings.countDocuments({
  owner_id: bulkOwner,
  title: { $regex: "^Bulk Demo " }
}));

printjson(db.listings.find(
  { owner_id: bulkOwner, title: { $regex: "^Bulk Demo " } },
  { _id: 1, title: 1, qty_left: 1, status: 1 }
).sort({ _id: 1 }).limit(5).toArray());

// Compass: listings collection, filter by bulk owner _id