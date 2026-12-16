// 3. query optimization
db = db.getSiblingDB("FoodBridge");
// run 02_indexing.js first for best results
var page = 1;
var pageLimit = 20;
if (pageLimit > 50) {
  pageLimit = 50;
}
var pageSkip = (page - 1) * pageLimit;

// email lookup should use email_1
var emailExplain = db.users.find(
  { email: "ali@example.com" },
  { _id: 1, email: 1, password_hash: 1 }
).explain("executionStats");

printjson(emailExplain.executionStats);
printjson(emailExplain.queryPlanner.winningPlan);

// buyer orders should use buyer_id + created_at index
var buyerId = ObjectId("64b000000000000000000001");
var orderExplain = db.orders.find(
  { buyer_id: buyerId },
  {
    _id: 1,
    listing_id: 1,
    buyer_id: 1,
    seller_id: 1,
    qty: 1,
    listing_title: 1,
    listing_type: 1,
    price_each: 1,
    total_price: 1,
    status: 1,
    created_at: 1,
    seller_name: 1,
    location: 1
  }
).sort({ created_at: -1 }).skip(pageSkip).limit(pageLimit).explain("executionStats");

printjson(orderExplain.executionStats);
printjson(orderExplain.queryPlanner.winningPlan);

// nearby filter should use location_2dsphere
var lat = 31.5204;
var lng = 74.3587;
var geoExplain = db.listings.find(
  {
    status: "active",
    location: {
      $geoWithin: {
        $centerSphere: [[lng, lat], 10 / 6378.1]
      }
    }
  },
  {
    _id: 1,
    title: 1,
    type: 1,
    price: 1,
    qty_left: 1,
    location: 1,
    expires_at: 1
  }
).skip(pageSkip).limit(pageLimit).explain("executionStats");

printjson(geoExplain.executionStats);
printjson(geoExplain.queryPlanner.winningPlan);

// Compass: Explain Plan tab, look for IXSCAN