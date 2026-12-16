// 7. access control
db = db.getSiblingDB("FoodBridge");
// needs admin rights

var userPrivileges = [
  {
    resource: { db: "FoodBridge", collection: "users" },
    actions: ["find", "update"]
  },
  {
    resource: { db: "FoodBridge", collection: "listings" },
    actions: ["find", "insert", "update", "remove"]
  },
  {
    resource: { db: "FoodBridge", collection: "orders" },
    actions: ["find", "insert"]
  }
];

var adminPrivileges = [
  {
    resource: { db: "FoodBridge", collection: "users" },
    actions: ["find", "update"]
  },
  {
    resource: { db: "FoodBridge", collection: "listings" },
    actions: ["find", "insert", "update", "remove", "createIndex", "dropIndex"]
  },
  {
    resource: { db: "FoodBridge", collection: "orders" },
    actions: ["find", "insert", "update", "remove"]
  }
];

if (db.getRole("foodbridgeUser") == null) {
  db.createRole({
    role: "foodbridgeUser",
    privileges: userPrivileges,
    roles: []
  });
} else {
  db.updateRole("foodbridgeUser", {
    privileges: userPrivileges,
    roles: []
  });
}

if (db.getRole("foodbridgeAdmin") == null) {
  db.createRole({
    role: "foodbridgeAdmin",
    privileges: adminPrivileges,
    roles: []
  });
} else {
  db.updateRole("foodbridgeAdmin", {
    privileges: adminPrivileges,
    roles: []
  });
}

if (db.getUser("foodbridge_app") != null) {
  db.dropUser("foodbridge_app");
}

if (db.getUser("foodbridge_admin") != null) {
  db.dropUser("foodbridge_admin");
}

// change these passwords before real use
db.createUser({
  user: "foodbridge_app",
  pwd: "ChangeMe_App_123!",
  roles: [{ role: "foodbridgeUser", db: "FoodBridge" }]
});

db.createUser({
  user: "foodbridge_admin",
  pwd: "ChangeMe_Admin_123!",
  roles: [{ role: "foodbridgeAdmin", db: "FoodBridge" }]
});

var normalUserId = ObjectId("64b000000000000000000501");
var normalListingId = ObjectId("64b000000000000000000502");

// user deletes only own listing
db.listings.deleteOne({
  _id: normalListingId,
  owner_id: normalUserId
});

// admin can delete any listing
db.listings.deleteOne({ _id: normalListingId });

// admin lists users
printjson(db.users.find(
  {},
  {
    _id: 1,
    name: 1,
    email: 1,
    role: 1,
    is_active: 1,
    created_at: 1
  }
).sort({ created_at: -1 }).skip(0).limit(20).toArray());

// admin deactivates a user
db.users.updateOne(
  { _id: normalUserId },
  { $set: { is_active: false } }
);

printjson(db.getUsers());
printjson(db.getRoles({ showPrivileges: true }));

// Compass: Database > Users & Roles