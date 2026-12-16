// FoodBridge database code, mongosh style.
// Run: mongosh "mongodb://127.0.0.1:27017/FoodBridge" --file mongosh_foodbridge.js
// First run as an admin because validators, indexes, roles and users are created here.

use("FoodBridge");


// Just a few little helpers. Nothing fancy.
function cleanText(value) {
  return String(value).trim()
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#x27;");
}

function toId(value, field) {
  if (value && typeof value === "object" && typeof value.toHexString === "function") {
    return value;
  }
  // Some mongosh versions do not expose ObjectId.isValid, so just check the hex string.
  if (typeof value !== "string" || !/^[0-9a-fA-F]{24}$/.test(value)) {
    throw new Error(field + " must be a valid ObjectId");
  }
  return ObjectId(value);
}

function checkLatLng(lat, lng) {
  if (typeof lat !== "number" || !Number.isFinite(lat) || lat < -90 || lat > 90) {
    throw new Error("lat must be between -90 and 90");
  }
  if (typeof lng !== "number" || !Number.isFinite(lng) || lng < -180 || lng > 180) {
    throw new Error("lng must be between -180 and 180");
  }
}

function pageInfo(page, limit) {
  if (page === undefined) page = 1;
  if (limit === undefined) limit = 20;
  if (typeof page === "boolean" || typeof limit === "boolean") {
    throw new Error("page and limit must be integers");
  }

  page = Number(page);
  limit = Number(limit);

  if (!Number.isInteger(page) || page < 1) throw new Error("page must be at least 1");
  if (!Number.isInteger(limit) || limit < 1) throw new Error("limit must be at least 1");
  if (limit > 50) limit = 50;

  return {page: page, limit: limit, skip: (page - 1) * limit};
}

function checkKeys(value, allowed) {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new Error("input object required");
  }
  for (let key in value) {
    if (allowed.indexOf(key) === -1) throw new Error("unknown field: " + key);
  }
}

function requireActiveUser(userId) {
  userId = toId(userId, "user_id");
  let user = db.users.findOne({_id: userId}, {role: 1, is_active: 1});
  if (!user || !user.is_active) throw new Error("Authentication required.");
  return user;
}

function requireAdmin(userId) {
  let user = requireActiveUser(userId);
  if (user.role !== "admin") throw new Error("You do not have permission.");
  return user;
}


// 1) Validators
// These run on insert and update. Unknown fields are rejected too.
let userSchema = {
  bsonType: "object",
  required: ["name", "email", "password_hash", "role", "is_active", "created_at"],
  additionalProperties: false,
  properties: {
    _id: {bsonType: "objectId"},
    name: {bsonType: "string", minLength: 2, maxLength: 80},
    email: {bsonType: "string", maxLength: 254, pattern: "^[^@\\s]+@[^@\\s]+\\.[^@\\s]+$"},
    password_hash: {bsonType: "string", minLength: 20, maxLength: 100},
    role: {enum: ["user", "admin"]},
    is_active: {bsonType: "bool"},
    created_at: {bsonType: "date"},
    bio: {bsonType: "string", maxLength: 200},
    avatar: {bsonType: ["string", "null"], maxLength: 204900},
    location: {
      bsonType: ["object", "null"],
      additionalProperties: false,
      required: ["label", "coordinates"],
      properties: {
        label: {bsonType: "string", minLength: 1, maxLength: 80},
        coordinates: {
          bsonType: "array",
          minItems: 2,
          maxItems: 2,
          items: {bsonType: ["int", "long", "double", "decimal"]}
        }
      }
    }
  }
};

let listingSchema = {
  bsonType: "object",
  required: ["owner_id", "title", "description", "type", "qty", "qty_left", "location", "status", "created_at", "expires_at"],
  additionalProperties: false,
  properties: {
    _id: {bsonType: "objectId"},
    owner_id: {bsonType: "objectId"},
    title: {bsonType: "string", minLength: 3, maxLength: 80},
    description: {bsonType: "string", maxLength: 500},
    type: {enum: ["donate", "sell"]},
    price: {bsonType: ["int", "long", "double", "decimal"], minimum: 0},
    qty: {bsonType: "int", minimum: 1},
    qty_left: {bsonType: "int", minimum: 0},
    location: {
      bsonType: "object",
      additionalProperties: false,
      required: ["type", "coordinates", "label"],
      properties: {
        type: {enum: ["Point"]},
        coordinates: {
          bsonType: "array",
          minItems: 2,
          maxItems: 2,
          items: {bsonType: ["int", "long", "double", "decimal"]}
        },
        label: {bsonType: "string", minLength: 3, maxLength: 80}
      }
    },
    status: {enum: ["active", "sold_out", "expired"]},
    created_at: {bsonType: "date"},
    expires_at: {bsonType: "date"},
    seed: {bsonType: "bool"}
  }
};

// JSON Schema checks the shape. This little $expr checks lng/lat ranges
// and the price rules for donate/sell. (MongoDB jsonSchema is draft 4,
// so no if/then here.)
let listingValidator = {
  $and: [
    {$jsonSchema: listingSchema},
    {
      $expr: {
        $and: [
          {
            $cond: [
              {$isArray: "$location.coordinates"},
              {
                $and: [
                  {$eq: [{$size: "$location.coordinates"}, 2]},
                  {$gte: [{$arrayElemAt: ["$location.coordinates", 0]}, -180]},
                  {$lte: [{$arrayElemAt: ["$location.coordinates", 0]}, 180]},
                  {$gte: [{$arrayElemAt: ["$location.coordinates", 1]}, -90]},
                  {$lte: [{$arrayElemAt: ["$location.coordinates", 1]}, 90]}
                ]
              },
              false
            ]
          },
          {
            $cond: [
              {$eq: ["$type", "sell"]},
              {$gt: [{$ifNull: ["$price", 0]}, 0]},
              {$lte: [{$ifNull: ["$price", 0]}, 0]}
            ]
          }
        ]
      }
    }
  ]
};

let orderSchema = {
  bsonType: "object",
  required: ["listing_id", "buyer_id", "seller_id", "qty", "total_price", "status", "created_at"],
  additionalProperties: false,
  properties: {
    _id: {bsonType: "objectId"},
    listing_id: {bsonType: "objectId"},
    buyer_id: {bsonType: "objectId"},
    seller_id: {bsonType: "objectId"},
    listing_title: {bsonType: "string", maxLength: 80},
    listing_type: {enum: ["donate", "sell"]},
    price_each: {bsonType: ["int", "long", "double", "decimal"], minimum: 0},
    location: {
      bsonType: "object",
      additionalProperties: false,
      properties: {
        label: {bsonType: "string", maxLength: 80},
        coordinates: {
          bsonType: "array",
          maxItems: 2,
          items: {bsonType: ["int", "long", "double", "decimal"]}
        }
      }
    },
    seller_name: {bsonType: "string", maxLength: 80},
    qty: {bsonType: "int", minimum: 1},
    total_price: {bsonType: ["int", "long", "double", "decimal"], minimum: 0},
    status: {bsonType: "string", minLength: 1},
    created_at: {bsonType: "date"}
  }
};

function applyValidator(name, validator) {
  let names = db.getCollectionNames();
  if (names.indexOf(name) === -1) {
    db.createCollection(name, {
      validator: validator,
      validationLevel: "strict",
      validationAction: "error"
    });
  } else {
    db.runCommand({
      collMod: name,
      validator: validator,
      validationLevel: "strict",
      validationAction: "error"
    });
  }
}

applyValidator("users", {$jsonSchema: userSchema});
applyValidator("listings", listingValidator);
applyValidator("orders", {$jsonSchema: orderSchema});


// 2) Indexes
// Only the indexes the project actually needs.

// Email is our login key, so duplicates must never happen.
db.users.createIndex({email: 1}, {unique: true, name: "email_unique"});

// $geoNear needs this.
db.listings.createIndex({location: "2dsphere"}, {name: "location_2dsphere"});

// TTL cleans up expired food listings.
db.listings.createIndex({expires_at: 1}, {expireAfterSeconds: 0, name: "expires_at_ttl"});

// Buyer order history + newest first.
db.orders.createIndex({buyer_id: 1, created_at: -1}, {name: "buyer_created"});

// No text index here. This app searches by location, not by text,
// and the project rules say no extra indexes. If text search is added later:
// db.listings.createIndex({title: "text", description: "text"});


// Transaction support is checked once when this script starts.
let txSupport = false;
try {
  let hello = db.getSiblingDB("admin").runCommand({hello: 1});
  txSupport = !!(hello.setName || hello.msg === "isdbgrid");
} catch (e) {
  print("Could not check transaction support: " + e.message);
}


// Users
function addUser(name, email, passwordHash, role) {
  name = cleanText(name);
  email = String(email || "").trim();
  role = role || "user";

  if (name.length < 2 || name.length > 80) throw new Error("name must be 2-80 characters");
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw new Error("email is not valid");
  if (typeof passwordHash !== "string" || passwordHash.length < 20) {
    throw new Error("password_hash is required");
  }
  if (role !== "user" && role !== "admin") throw new Error("role must be user or admin");

  try {
    let result = db.users.insertOne({
      name: name,
      email: email,
      password_hash: passwordHash,
      role: role,
      is_active: true,
      created_at: new Date()
    });
    return result.insertedId;
  } catch (e) {
    if (e.code === 11000) throw new Error("Email is already registered.");
    throw e;
  }
}

function registerUser(name, email, passwordHash) {
  return addUser(name, email, passwordHash, "user");
}

function createAdminUser(name, email, passwordHash) {
  return addUser(name, email, passwordHash, "admin");
}

// Password checking is still done in Flask with bcrypt.
// mongosh only fetches the user record.
function findLoginUser(email) {
  let user = db.users.findOne(
    {email: String(email || "").trim()},
    {password_hash: 1, is_active: 1, role: 1, name: 1}
  );
  if (!user || !user.is_active) throw new Error("Invalid credentials.");
  return user;
}

function updateProfile(userId, changes) {
  requireActiveUser(userId);
  userId = toId(userId, "user_id");
  checkKeys(changes, ["name", "bio", "avatar", "location"]);

  let set = {};

  if (changes.name !== undefined) {
    if (typeof changes.name !== "string") throw new Error("name must be a string");
    let name = cleanText(changes.name);
    if (name.length < 2 || name.length > 60) throw new Error("name must be 2-60 characters");
    set.name = name;
  }

  if (changes.bio !== undefined) {
    if (changes.bio === null) {
      set.bio = "";
    } else {
      if (typeof changes.bio !== "string") throw new Error("bio must be a string");
      let bio = cleanText(changes.bio);
      if (bio.length > 200) throw new Error("bio must be at most 200 characters");
      set.bio = bio;
    }
  }

  if (changes.avatar !== undefined) {
    if (changes.avatar === null) {
      set.avatar = null;
    } else {
      if (typeof changes.avatar !== "string" || !/^data:image\/(jpeg|png);base64,/.test(changes.avatar)) {
        throw new Error("avatar must be a JPEG or PNG data URL");
      }
      if (changes.avatar.length > 204900) throw new Error("avatar is too large");
      set.avatar = changes.avatar;
    }
  }

  if (changes.location !== undefined) {
    if (changes.location === null) {
      set.location = null;
    } else {
      checkKeys(changes.location, ["label", "coordinates"]);
      if (typeof changes.location.label !== "string") throw new Error("location label must be a string");
      let label = cleanText(changes.location.label);
      if (label.length < 1 || label.length > 80) throw new Error("location label must be 1-80 characters");

      let coords = changes.location.coordinates;
      if (!Array.isArray(coords) || coords.length !== 2) throw new Error("coordinates must have lng and lat");
      let lng = Number(coords[0]);
      let lat = Number(coords[1]);
      checkLatLng(lat, lng);

      set.location = {label: label, coordinates: [lng, lat]};
    }
  }

  if (Object.keys(set).length === 0) throw new Error("Provide at least one profile field");

  db.users.updateOne({_id: userId}, {$set: set});
  return db.users.findOne({_id: userId}, {password_hash: 0});
}


// Listings
function createListing(ownerId, data) {
  requireActiveUser(ownerId);
  ownerId = toId(ownerId, "owner_id");
  checkKeys(data, ["title", "description", "location_label", "type", "price", "qty", "lat", "lng", "hours", "expires_at"]);

  if (typeof data.title !== "string") throw new Error("title must be a string");
  if (data.description !== undefined && typeof data.description !== "string") {
    throw new Error("description must be a string");
  }
  if (typeof data.location_label !== "string") throw new Error("location_label must be a string");

  let title = cleanText(data.title);
  let description = data.description === undefined ? "" : cleanText(data.description);
  let label = cleanText(data.location_label);

  if (title.length < 3 || title.length > 80) throw new Error("title must be 3-80 characters");
  if (description.length > 500) throw new Error("description must be at most 500 characters");
  if (label.length < 3 || label.length > 80) throw new Error("location_label must be 3-80 characters");

  if (data.type !== "donate" && data.type !== "sell") throw new Error("type must be donate or sell");
  if (!Number.isInteger(data.qty) || data.qty < 1) {
    throw new Error("qty must be an integer greater than or equal to 1");
  }

  let lat = Number(data.lat);
  let lng = Number(data.lng);
  checkLatLng(lat, lng);

  let price = 0;
  if (data.type === "donate") {
    if (data.price !== undefined && data.price !== null && Number(data.price) !== 0) {
      throw new Error("donate listings must omit price or use 0");
    }
  } else {
    price = Number(data.price);
    if (!Number.isFinite(price) || price <= 0) {
      throw new Error("sell listings must have a price greater than 0");
    }
  }

  let now = new Date();
  let expiresAt;

  if (data.expires_at !== undefined && data.expires_at !== null) {
    expiresAt = new Date(data.expires_at);
    if (isNaN(expiresAt.getTime())) throw new Error("expires_at is not a valid date");
    let maxDate = new Date(now.getTime() + 72 * 60 * 60 * 1000);
    if (expiresAt <= now || expiresAt > maxDate) {
      throw new Error("expires_at must be in the future and within 72 hours");
    }
  } else {
    let hours = data.hours === undefined ? 24 : Number(data.hours);
    if (!Number.isInteger(hours) || hours < 1 || hours > 72) {
      throw new Error("hours must be between 1 and 72");
    }
    expiresAt = new Date(now.getTime() + hours * 60 * 60 * 1000);
  }

  let listing = {
    owner_id: ownerId,
    title: title,
    description: description,
    type: data.type,
    price: price,
    qty: NumberInt(data.qty),
    qty_left: NumberInt(data.qty),
    location: {
      type: "Point",
      coordinates: [lng, lat],
      label: label
    },
    status: "active",
    created_at: now,
    expires_at: expiresAt
  };

  let result = db.listings.insertOne(listing);
  listing._id = result.insertedId;
  return listing;
}


// 3) Query optimization + 4) Aggregation
// $geoNear must be the first stage. We only pull the fields the page needs.
function nearbyListings(lat, lng, type, page, limit) {
  lat = Number(lat);
  lng = Number(lng);
  checkLatLng(lat, lng);

  if (type !== undefined && type !== null && type !== "" && type !== "donate" && type !== "sell") {
    throw new Error("type must be donate or sell");
  }

  let p = pageInfo(page, limit);
  let match = {status: "active"};
  if (type) match.type = type;

  let pipeline = [
    {
      $geoNear: {
        near: {type: "Point", coordinates: [lng, lat]},
        distanceField: "distanceMeters",
        maxDistance: 10000,
        query: match,
        spherical: true
      }
    },
    {$sort: {distanceMeters: 1}},
    {$skip: p.skip},
    {$limit: p.limit},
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
  ];

  return {
    items: db.listings.aggregate(pipeline).toArray(),
    page: p.page,
    limit: p.limit
  };
}

function explainNearby(lat, lng, type) {
  lat = Number(lat);
  lng = Number(lng);
  checkLatLng(lat, lng);

  let match = {status: "active"};
  if (type) match.type = type;

  let pipeline = [
    {
      $geoNear: {
        near: {type: "Point", coordinates: [lng, lat]},
        distanceField: "distanceMeters",
        maxDistance: 10000,
        query: match,
        spherical: true
      }
    },
    {$sort: {distanceMeters: 1}},
    {$limit: 20},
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
  ];

  return db.listings.explain("executionStats").aggregate(pipeline);
}


function deleteListing(listingId, currentUserId) {
  let user = requireActiveUser(currentUserId);
  listingId = toId(listingId, "listing_id");
  currentUserId = toId(currentUserId, "user_id");

  let listing = db.listings.findOne({_id: listingId}, {owner_id: 1});
  if (!listing) return {ok: false, error: "Listing not found."};

  if (user.role !== "admin" && !listing.owner_id.equals(currentUserId)) {
    return {ok: false, error: "You do not have permission."};
  }

  db.listings.deleteOne({_id: listingId});
  return {ok: true};
}


// 5) Transactions + 6) Concurrency
function makeOrder(listing, buyerId, qty, now, sellerName) {
  let priceEach = Number(listing.price || 0);
  let location = listing.location || {};
  let coords = Array.isArray(location.coordinates) ? location.coordinates : [];

  return {
    listing_id: listing._id,
    buyer_id: buyerId,
    seller_id: listing.owner_id,
    listing_title: listing.title || "Unknown item",
    listing_type: listing.type,
    price_each: priceEach,
    location: {
      label: location.label || "Location not recorded",
      coordinates: coords
    },
    seller_name: sellerName || "Unknown seller",
    qty: NumberInt(qty),
    total_price: priceEach * qty,
    status: "confirmed",
    created_at: now
  };
}

function createOrder(listingId, buyerId, qty) {
  requireActiveUser(buyerId);
  listingId = toId(listingId, "listing_id");
  buyerId = toId(buyerId, "buyer_id");

  if (!Number.isInteger(qty) || qty < 1) {
    throw new Error("qty must be an integer greater than or equal to 1");
  }

  let listing = db.listings.findOne({_id: listingId}, {owner_id: 1});
  if (!listing) return {ok: false, error: "Listing not found."};
  if (listing.owner_id.equals(buyerId)) {
    return {ok: false, error: "You cannot buy your own listing."};
  }

  let seller = db.users.findOne({_id: listing.owner_id}, {name: 1});
  let sellerName = seller ? seller.name : "Unknown seller";
  let now = new Date();

  // This is the important bit. Two buyers can hit this at the same time,
  // but only one update can take the stock.
  let orderFilter = {
    _id: listingId,
    status: "active",
    qty_left: {$gte: NumberInt(qty)}
  };
  let qtyUpdate = {$inc: {qty_left: NumberInt(-qty)}};
  let projection = {
    title: 1,
    type: 1,
    price: 1,
    owner_id: 1,
    qty_left: 1,
    location: 1
  };

  if (txSupport) {
    let session = db.getMongo().startSession();
    try {
      session.startTransaction();
      let sdb = session.getDatabase("FoodBridge");

      let updated = sdb.listings.findOneAndUpdate(orderFilter, qtyUpdate, {
        returnDocument: "after",
        projection: projection
      });

      if (!updated) {
        session.abortTransaction();
        return {ok: false, error: "Listing is unavailable."};
      }

      let order = makeOrder(updated, buyerId, qty, now, sellerName);
      let result = sdb.orders.insertOne(order);
      order._id = result.insertedId;

      if (updated.qty_left === 0) {
        sdb.listings.updateOne(
          {_id: updated._id, qty_left: 0},
          {$set: {status: "sold_out"}}
        );
      }

      session.commitTransaction();
      return {ok: true, order: order};
    } catch (e) {
      try { session.abortTransaction(); } catch (ignore) {}
      throw e;
    } finally {
      session.endSession();
    }
  }

  // Standalone MongoDB has no transactions, so we do the atomic update
  // and undo it if the order insert fails.
  let updated = db.listings.findOneAndUpdate(orderFilter, qtyUpdate, {
    returnDocument: "after",
    projection: projection
  });

  if (!updated) return {ok: false, error: "Listing is unavailable."};

  let order = makeOrder(updated, buyerId, qty, now, sellerName);
  let orderId = null;

  try {
    let result = db.orders.insertOne(order);
    orderId = result.insertedId;
    order._id = orderId;

    if (updated.qty_left === 0) {
      db.listings.updateOne(
        {_id: updated._id, qty_left: 0},
        {$set: {status: "sold_out"}}
      );
    }
  } catch (e) {
    if (orderId) db.orders.deleteOne({_id: orderId});
    db.listings.updateOne(
      {_id: updated._id},
      {$inc: {qty_left: NumberInt(qty)}, $set: {status: "active"}}
    );
    throw e;
  }

  return {ok: true, order: order};
}


function myOrders(buyerId, page, limit) {
  requireActiveUser(buyerId);
  buyerId = toId(buyerId, "buyer_id");
  let p = pageInfo(page, limit);
  let filter = {buyer_id: buyerId};

  let total = db.orders.countDocuments(filter);
  let cursor = db.orders.find(filter, {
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
  }).sort({created_at: -1}).skip(p.skip).limit(p.limit).batchSize(p.limit);

  return {
    items: cursor.toArray(),
    page: p.page,
    limit: p.limit,
    total: total,
    pages: Math.ceil(total / p.limit)
  };
}


// Admin stuff
function listUsers(adminId, page, limit) {
  requireAdmin(adminId);
  let p = pageInfo(page, limit);
  let total = db.users.countDocuments({});

  let cursor = db.users.find({}, {
    _id: 1,
    name: 1,
    email: 1,
    role: 1,
    is_active: 1,
    created_at: 1
  }).sort({created_at: -1}).skip(p.skip).limit(p.limit).batchSize(p.limit);

  return {
    items: cursor.toArray(),
    page: p.page,
    limit: p.limit,
    total: total,
    pages: Math.ceil(total / p.limit)
  };
}

function setUserActive(adminId, userId, isActive) {
  requireAdmin(adminId);
  adminId = toId(adminId, "admin_id");
  userId = toId(userId, "user_id");

  let target = db.users.findOne({_id: userId}, {_id: 1});
  if (!target) return {ok: false, error: "User not found."};
  if (target._id.equals(adminId) && !isActive) {
    return {ok: false, error: "You cannot deactivate your own account."};
  }

  db.users.updateOne({_id: userId}, {$set: {is_active: !!isActive}});
  return {ok: true, user: db.users.findOne({_id: userId}, {password_hash: 0})};
}

function adminStats(adminId) {
  requireAdmin(adminId);

  let start = new Date();
  start.setUTCHours(0, 0, 0, 0);
  start.setUTCDate(start.getUTCDate() - 6);

  let listingRows = db.listings.aggregate([
    {
      $facet: {
        listing_counts: [
          {$group: {_id: {type: "$type", status: "$status"}, count: {$sum: 1}}}
        ],
        top_donors: [
          {$match: {type: "donate"}},
          {$group: {_id: "$owner_id", donations: {$sum: 1}}},
          {$sort: {donations: -1, _id: 1}},
          {$limit: 5},
          {$lookup: {from: "users", localField: "_id", foreignField: "_id", as: "user"}},
          {$unwind: "$user"},
          {$project: {_id: 0, name: "$user.name"}}
        ],
        daily_listings: [
          {$match: {created_at: {$gte: start}}},
          {
            $group: {
              _id: {$dateToString: {format: "%Y-%m-%d", date: "$created_at", timezone: "UTC"}},
              count: {$sum: 1}
            }
          },
          {$sort: {_id: 1}}
        ]
      }
    }
  ]).toArray();

  let orderRows = db.orders.aggregate([
    {$group: {_id: null, total_orders: {$sum: 1}, revenue: {$sum: "$total_price"}}}
  ]).toArray();

  let facets = listingRows.length ? listingRows[0] : {};
  let orderTotals = orderRows.length ? orderRows[0] : {};

  let byType = {donate: 0, sell: 0};
  let byStatus = {active: 0, sold_out: 0, expired: 0};

  (facets.listing_counts || []).forEach(function(item) {
    let key = item._id || {};
    if (byType[key.type] !== undefined) byType[key.type] += item.count;
    if (byStatus[key.status] !== undefined) byStatus[key.status] += item.count;
  });

  let dailyMap = {};
  (facets.daily_listings || []).forEach(function(item) {
    dailyMap[item._id] = item.count;
  });

  let daily = [];
  for (let i = 0; i < 7; i++) {
    let day = new Date(start.getTime() + i * 24 * 60 * 60 * 1000);
    let key = day.toISOString().slice(0, 10);
    daily.push({date: key, count: dailyMap[key] || 0});
  }

  return {
    listings: {by_type: byType, by_status: byStatus},
    orders: {
      total: orderTotals.total_orders || 0,
      revenue: Number(orderTotals.revenue || 0)
    },
    top_donors: facets.top_donors || [],
    listings_per_day: daily
  };
}


// 8) Large data helpers
function randomNearbyPoint(lat, lng) {
  let distance = 15000 * Math.sqrt(Math.random());
  let bearing = Math.random() * 2 * Math.PI;
  let latOffset = distance * Math.cos(bearing) / 111320;
  let lngScale = 111320 * Math.max(0.2, Math.cos(lat * Math.PI / 180));
  let lngOffset = distance * Math.sin(bearing) / lngScale;
  return [lng + lngOffset, lat + latOffset];
}

function seedListings(ownerId, lat, lng, count, batchSize) {
  requireActiveUser(ownerId);
  ownerId = toId(ownerId, "owner_id");
  lat = Number(lat);
  lng = Number(lng);
  checkLatLng(lat, lng);

  count = Number(count);
  batchSize = batchSize === undefined ? 1000 : Number(batchSize);
  if (!Number.isInteger(count) || count < 0) throw new Error("count must be zero or greater");
  if (!Number.isInteger(batchSize) || batchSize < 1 || batchSize > 10000) {
    throw new Error("batchSize must be between 1 and 10000");
  }

  let titles = [
    "Chicken biryani", "Vegetable curry", "Fresh naan", "Rice and lentils",
    "Beef pulao", "Fruit platter", "Sandwich tray", "Chickpea salad",
    "Baked pasta", "Chicken karahi", "Assorted samosas", "Mutton stew",
    "Seasonal fruit", "Daal chawal", "Roast chicken"
  ];
  let descriptions = [
    "Fresh surplus food, packed and ready for pickup.",
    "Prepared today and kept covered before collection.",
    "Good quality surplus portions from a community kitchen.",
    "Please collect promptly and reheat thoroughly before eating."
  ];
  let labels = [
    "Gulberg, Lahore", "DHA Phase 5, Lahore", "Johar Town, Lahore",
    "Model Town, Lahore", "Bahria Town, Lahore", "Wapda Town, Lahore",
    "Garden Town, Lahore", "Iqbal Town, Lahore", "Cantt, Lahore",
    "Faisal Town, Lahore", "Samanabad, Lahore", "Township, Lahore"
  ];

  let batch = [];
  let inserted = 0;

  for (let i = 0; i < count; i++) {
    let type = Math.random() < 0.5 ? "donate" : "sell";
    let qty = 1 + Math.floor(Math.random() * 20);
    let point = randomNearbyPoint(lat, lng);
    let createdAt = new Date(Date.now() - Math.floor(Math.random() * 7 * 86400 * 1000));
    let expiresAt = new Date(Date.now() + Math.floor((1 + Math.random() * 71) * 3600 * 1000));

    batch.push({
      owner_id: ownerId,
      title: titles[Math.floor(Math.random() * titles.length)] + " #" + (1 + Math.floor(Math.random() * 9999)),
      description: descriptions[Math.floor(Math.random() * descriptions.length)],
      type: type,
      price: type === "donate" ? 0 : 50 + Math.floor(Math.random() * 1451),
      qty: NumberInt(qty),
      qty_left: NumberInt(qty),
      location: {
        type: "Point",
        coordinates: point,
        label: labels[Math.floor(Math.random() * labels.length)]
      },
      status: "active",
      created_at: createdAt,
      expires_at: expiresAt,
      seed: true
    });

    if (batch.length === batchSize) {
      db.listings.insertMany(batch, {ordered: false});
      inserted += batch.length;
      batch = [];
    }
  }

  if (batch.length > 0) {
    db.listings.insertMany(batch, {ordered: false});
    inserted += batch.length;
  }

  return inserted;
}

function backfillOrders(batchSize) {
  batchSize = batchSize === undefined ? 500 : Number(batchSize);
  if (!Number.isInteger(batchSize) || batchSize < 1) throw new Error("batchSize must be at least 1");

  let cursor = db.orders.aggregate([
    {$match: {listing_title: {$exists: false}}},
    {$lookup: {from: "listings", localField: "listing_id", foreignField: "_id", as: "listing"}},
    {$unwind: {path: "$listing", preserveNullAndEmptyArrays: true}},
    {$lookup: {from: "users", localField: "listing.owner_id", foreignField: "_id", as: "seller"}},
    {$unwind: {path: "$seller", preserveNullAndEmptyArrays: true}},
    {$project: {listing: 1, "seller.name": 1}}
  ], {allowDiskUse: true});

  let bulk = db.orders.initializeUnorderedBulkOp();
  let pending = 0;
  let updated = 0;
  let skipped = 0;

  cursor.forEach(function(order) {
    if (!order.listing) {
      skipped++;
      return;
    }

    let listing = order.listing;
    let location = listing.location || {};
    let coords = Array.isArray(location.coordinates) ? location.coordinates : [];

    bulk.find({_id: order._id}).updateOne({
      $set: {
        listing_title: listing.title || "Unknown item",
        listing_type: listing.type,
        price_each: Number(listing.price || 0),
        location: {
          label: location.label || "Location not set",
          coordinates: coords
        },
        seller_name: (order.seller && order.seller.name) || "Unknown seller"
      }
    });

    pending++;
    if (pending === batchSize) {
      let result = bulk.execute();
      updated += result.modifiedCount || result.nModified || 0;
      bulk = db.orders.initializeUnorderedBulkOp();
      pending = 0;
    }
  });

  if (pending > 0) {
    let result = bulk.execute();
    updated += result.modifiedCount || result.nModified || 0;
  }

  return {updated: updated, skipped: skipped};
}

// Skip-based paging is fine for the first few pages. For deep pages,
// this keyset version does not scan and throw away old rows.
function ordersAfter(buyerId, lastCreatedAt, lastId, limit) {
  requireActiveUser(buyerId);
  buyerId = toId(buyerId, "buyer_id");

  limit = limit === undefined ? 20 : Number(limit);
  if (!Number.isInteger(limit) || limit < 1) throw new Error("limit must be at least 1");
  if (limit > 50) limit = 50;

  let query = {buyer_id: buyerId};

  if (lastCreatedAt !== undefined && lastCreatedAt !== null) {
    let lastDate = new Date(lastCreatedAt);
    if (isNaN(lastDate.getTime())) throw new Error("lastCreatedAt is not a valid date");

    if (lastId) {
      let objectId = toId(lastId, "lastId");
      query.$or = [
        {created_at: {$lt: lastDate}},
        {created_at: lastDate, _id: {$lt: objectId}}
      ];
    } else {
      query.created_at = {$lt: lastDate};
    }
  }

  return db.orders.find(query, {
    _id: 1,
    listing_id: 1,
    listing_title: 1,
    qty: 1,
    total_price: 1,
    status: 1,
    created_at: 1
  }).sort({created_at: -1, _id: -1}).limit(limit).toArray();
}


// 7) Access control
// These are database users, different from the app's user/admin role field.
function setupAccessControl() {
  let appPassword = process.env.FB_APP_PASSWORD;
  let adminPassword = process.env.FB_ADMIN_PASSWORD;

  if (!appPassword || !adminPassword) {
    throw new Error("Set FB_APP_PASSWORD and FB_ADMIN_PASSWORD first.");
  }

  if (!db.getRole("foodbridgeApp")) {
    db.createRole({
      role: "foodbridgeApp",
      privileges: [
        {resource: {db: "FoodBridge", collection: "users"}, actions: ["find", "insert", "update"]},
        {resource: {db: "FoodBridge", collection: "listings"}, actions: ["find", "insert", "update", "remove"]},
        {resource: {db: "FoodBridge", collection: "orders"}, actions: ["find", "insert", "update", "remove"]}
      ],
      roles: []
    });
  }

  if (!db.getRole("foodbridgeAdmin")) {
    db.createRole({
      role: "foodbridgeAdmin",
      privileges: [
        {
          resource: {db: "FoodBridge", collection: ""},
          actions: [
            "find", "insert", "update", "remove",
            "createIndex", "dropIndex", "collMod",
            "createCollection", "dropCollection",
            "listCollections", "listIndexes"
          ]
        }
      ],
      roles: []
    });
  }

  if (!db.getUser("foodbridge_app")) {
    db.createUser({
      user: "foodbridge_app",
      pwd: appPassword,
      roles: [{role: "foodbridgeApp", db: "FoodBridge"}]
    });
  }

  if (!db.getUser("foodbridge_admin")) {
    db.createUser({
      user: "foodbridge_admin",
      pwd: adminPassword,
      roles: [
        {role: "foodbridgeAdmin", db: "FoodBridge"},
        {role: "userAdmin", db: "FoodBridge"}
      ]
    });
  }

  print("Access control setup done.");
}

if (typeof process !== "undefined" && process.env && process.env.FB_APP_PASSWORD && process.env.FB_ADMIN_PASSWORD) {
  try {
    setupAccessControl();
  } catch (e) {
    print("Access control setup failed: " + e.message);
  }
} else {
  print("Access control skipped. Set FB_APP_PASSWORD and FB_ADMIN_PASSWORD, then run setupAccessControl().");
}


// Quick usage examples:
// registerUser("Ali", "ali@example.com", bcryptHash)
// nearbyListings(31.5204, 74.3587, "donate", 1, 20)
// createOrder("<listing id>", "<buyer id>", 2)
// adminStats("<admin id>")
// seedListings("<owner id>", 31.5204, 74.3587, 50000, 1000)

