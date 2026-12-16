// 1. validations
db = db.getSiblingDB("FoodBridge");

// $jsonSchema cannot do app defaults, trim/escape, future date checks,
// or allow_inf_nan. Those stay app-side. No fake rules added.

var userValidator = {
  $and: [
    {
      $jsonSchema: {
        bsonType: "object",
        required: ["name", "email", "password_hash", "role", "is_active", "created_at"],
        additionalProperties: false,
        properties: {
          _id: { bsonType: "objectId" },
          name: { bsonType: "string", minLength: 2, maxLength: 80 },
          email: {
            bsonType: "string",
            maxLength: 254,
            pattern: "^[^@\\s]+@[^@\\s]+\\.[^@\\s]+$"
          },
          password_hash: { bsonType: "string", minLength: 20, maxLength: 100 },
          role: { enum: ["user", "admin"] },
          is_active: { bsonType: "bool" },
          created_at: { bsonType: "date" },
          bio: { bsonType: ["string", "null"], maxLength: 200 },
          avatar: {
            bsonType: ["string", "null"],
            maxLength: 204900,
            pattern: "^data:image/(jpeg|png);base64,"
          },
          location: {
            bsonType: ["object", "null"],
            additionalProperties: false,
            required: ["label", "coordinates"],
            properties: {
              label: { bsonType: "string", minLength: 1, maxLength: 80 },
              coordinates: {
                bsonType: "array",
                minItems: 2,
                maxItems: 2,
                items: { bsonType: ["int", "long", "double", "decimal"] }
              }
            }
          }
        }
      }
    },
    { $expr: { $eq: [{ $toLower: "$email" }, "$email"] } },
    {
      $or: [
        { location: { $exists: false } },
        { location: null },
        {
          $and: [
            { "location.coordinates.0": { $gte: -180, $lte: 180 } },
            { "location.coordinates.1": { $gte: -90, $lte: 90 } }
          ]
        }
      ]
    }
  ]
};

var listingValidator = {
  $and: [
    {
      $jsonSchema: {
        bsonType: "object",
        required: ["owner_id", "title", "description", "type", "qty", "qty_left", "location", "status", "created_at", "expires_at"],
        additionalProperties: false,
        properties: {
          _id: { bsonType: "objectId" },
          owner_id: { bsonType: "objectId" },
          title: { bsonType: "string", minLength: 3, maxLength: 80 },
          description: { bsonType: "string", maxLength: 500 },
          type: { enum: ["donate", "sell"] },
          price: { bsonType: ["int", "long", "double", "decimal"], minimum: 0 },
          qty: { bsonType: ["int", "long"], minimum: 1 },
          qty_left: { bsonType: ["int", "long"], minimum: 0 },
          location: {
            bsonType: "object",
            additionalProperties: false,
            required: ["type", "coordinates", "label"],
            properties: {
              type: { enum: ["Point"] },
              coordinates: {
                bsonType: "array",
                minItems: 2,
                maxItems: 2,
                items: { bsonType: ["int", "long", "double", "decimal"] }
              },
              label: { bsonType: "string", minLength: 3, maxLength: 80 }
            }
          },
          status: { enum: ["active", "sold_out", "expired"] },
          created_at: { bsonType: "date" },
          expires_at: { bsonType: "date" },
          seed: { bsonType: "bool" }
        }
      }
    },
    {
      $or: [
        { type: "donate", price: { $exists: false } },
        { type: "donate", price: 0 },
        { type: "sell", price: { $gt: 0 } }
      ]
    },
    { "location.coordinates.0": { $gte: -180, $lte: 180 } },
    { "location.coordinates.1": { $gte: -90, $lte: 90 } },
    { $expr: { $lte: ["$qty_left", "$qty"] } }
  ]
};

if (db.getCollectionNames().indexOf("users") === -1) {
  db.createCollection("users", {
    validator: userValidator,
    validationLevel: "strict",
    validationAction: "error"
  });
} else {
  db.runCommand({
    collMod: "users",
    validator: userValidator,
    validationLevel: "strict",
    validationAction: "error"
  });
}

if (db.getCollectionNames().indexOf("listings") === -1) {
  db.createCollection("listings", {
    validator: listingValidator,
    validationLevel: "strict",
    validationAction: "error"
  });
} else {
  db.runCommand({
    collMod: "listings",
    validator: listingValidator,
    validationLevel: "strict",
    validationAction: "error"
  });
}

var orderValidator = {
  $jsonSchema: {
    bsonType: "object",
    required: ["listing_id", "buyer_id", "seller_id", "qty", "total_price", "status", "created_at"],
    additionalProperties: false,
    properties: {
      _id: { bsonType: "objectId" },
      listing_id: { bsonType: "objectId" },
      buyer_id: { bsonType: "objectId" },
      seller_id: { bsonType: "objectId" },
      qty: { bsonType: ["int", "long"], minimum: 1 },
      total_price: { bsonType: ["int", "long", "double", "decimal"], minimum: 0 },
      status: { bsonType: "string", minLength: 1, maxLength: 30 },
      created_at: { bsonType: "date" },
      listing_title: { bsonType: "string", maxLength: 80 },
      listing_type: { enum: ["donate", "sell"] },
      price_each: { bsonType: ["int", "long", "double", "decimal"], minimum: 0 },
      location: {
        bsonType: "object",
        additionalProperties: false,
        required: ["label", "coordinates"],
        properties: {
          label: { bsonType: "string", minLength: 1, maxLength: 80 },
          coordinates: {
            bsonType: "array",
            minItems: 0,
            maxItems: 2,
            items: { bsonType: ["int", "long", "double", "decimal"] }
          }
        }
      },
      seller_name: { bsonType: "string", maxLength: 80 }
    }
  }
};

if (db.getCollectionNames().indexOf("orders") === -1) {
  db.createCollection("orders", {
    validator: orderValidator,
    validationLevel: "strict",
    validationAction: "error"
  });
} else {
  db.runCommand({
    collMod: "orders",
    validator: orderValidator,
    validationLevel: "strict",
    validationAction: "error"
  });
}

printjson(db.getCollectionInfos({ name: "users" })[0].options.validator);
printjson(db.getCollectionInfos({ name: "listings" })[0].options.validator);
printjson(db.getCollectionInfos({ name: "orders" })[0].options.validator);

// Compass: collection > Validation tab