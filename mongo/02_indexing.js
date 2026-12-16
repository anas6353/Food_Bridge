// 2. indexing
db = db.getSiblingDB("FoodBridge");
// login lookup + no duplicate emails
db.users.createIndex({ email: 1 }, { unique: true, name: "email_1" });

// nearby 10 km search
db.listings.createIndex({ location: "2dsphere" }, { name: "location_2dsphere" });

// TTL removes expired listings
db.listings.createIndex({ expires_at: 1 }, { expireAfterSeconds: 0, name: "expires_at_1" });

// buyer order history
db.orders.createIndex(
  { buyer_id: 1, created_at: -1 },
  { name: "buyer_id_1_created_at_-1" }
);

// no text index because project only allows these 4 indexes

printjson(db.users.getIndexes());
printjson(db.listings.getIndexes());
printjson(db.orders.getIndexes());

// Compass: collection > Indexes tab