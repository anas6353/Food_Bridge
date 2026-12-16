# FoodBridge

## 1. What FoodBridge is

FoodBridge is a local surplus-food marketplace for Lahore. People within 10 km can post leftover food as a donation or a low-price sale, and neighbours can claim it for pickup.

The backend is Flask + MongoDB; the frontend is plain HTML, CSS and JavaScript with no build step.

> Screenshots: add `docs/screenshots/login.png`, `docs/screenshots/nearby.png`, and `docs/screenshots/admin.png` here.

---

## 2. Features

### User

- Register and sign in with email and password.
- JWT session in `localStorage`; every API request sends `Authorization: Bearer <token>`.
- Edit profile: name, bio, pickup area label, coordinates, and a resized avatar.
- Browse active listings within 10 km using browser geolocation or manual coordinates.
- Filter nearby listings by All / Free / For sale.
- Claim food; stock is decremented atomically.
- View order history with food name, order number, quantity, total, status, seller, and pickup location.
- Open the pickup point in Google Maps.

### Seller

- Create donation or sale listings with title, description, quantity, price, expiry (1-72 hours), and a readable location name.
- Donations must have price `0` or no price; sales must have a price greater than `0`.
- Generate an AI-assisted description and suggested PKR price.
- Delete own listings through `DELETE /api/listings/<id>` (there is no listing-management screen yet).
- Order snapshots preserve seller and pickup details for buyers; a dedicated seller order dashboard is not implemented yet.

### Admin

- Created only through `create_admin.py`, never through the public API.
- List users with pagination; password hashes are never returned.
- Activate or deactivate users; an admin cannot deactivate their own account.
- View one `$facet` aggregation with listing type/status counts, order totals and revenue, top five donors, and a zero-filled seven-day listing series.

---

## 3. Tech stack

| Layer | Choice |
|---|---|
| Runtime | Python 3.14 |
| Web | Flask app factory, blueprints |
| Database | MongoDB, `pymongo` |
| Validation | pydantic v2 |
| Auth | PyJWT, bcrypt |
| Rate limiting | Flask-Limiter |
| Caching | Flask-Caching (`SimpleCache`) |
| Environment | python-dotenv |
| AI | `google-generativeai`, model from `GEMINI_MODEL` |
| Frontend | Plain HTML, CSS, JavaScript |

---

## 4. Folder structure

```text
app.py                  Flask app factory, page routes, /health, startup
config.py               Environment-backed configuration
extensions.py           MongoDB client, Flask-Limiter, Flask-Caching
errors.py               JSON error handlers and security headers
db_setup.py             Idempotent index creation and transaction detection
schemas.py              pydantic v2 request models and field validators
utils/auth.py           bcrypt hashing, JWT creation, login/RBAC decorators
utils/objectid.py       ObjectId parsing helpers
utils/pagination.py     Page/limit parsing and metadata (default 20, max 50)
utils/serializers.py    JSON-safe ObjectId/datetime/document serialization
routes/auth.py          Register, login, profile read/update
routes/listings.py      Create, nearby geo search, delete
routes/orders.py        Atomic claim, order snapshots, buyer order history
routes/admin.py         Admin users, activation, $facet stats
routes/ai.py            Gemini describe/price endpoints
routes/__init__.py      Blueprint registration
templates/app.html      Main application shell
templates/login.html    Split-screen login page
templates/signup.html   Split-screen signup page
templates/profile.html  Profile editor
templates/index.html    Legacy prototype, not served by the current app
static/css/style.css    All application styles
static/js/api.js        Shared API client, token handling, toasts
static/js/app.js        Nearby, add listing, orders, admin UI
static/js/login.js      Login form
static/js/signup.js     Signup form
static/js/profile.js    Profile form and avatar resizing
seed.py                 Generate seeded listings in batches
backfill.py             Add missing location labels and refresh old order snapshots
explain_nearby.py       Print executionStats for the nearby geo pipeline
create_admin.py         Create an admin account from the command line
ai_check.py             Diagnose Gemini key/model access from the command line
requirements.txt        Python dependencies
.env.example            Environment template
AGENTS.md               Local implementation instructions
```

---

## 5. Database design

Database name: `FoodBridge`.

### `users`

```text
{
  _id: ObjectId,
  name: string,
  email: string (unique),
  password_hash: string,
  role: "user" | "admin",
  is_active: boolean,
  created_at: datetime (UTC),
  bio?: string,                       // max 200
  avatar?: string | null,             // JPEG/PNG data URL, <= 150 KB decoded
  location?: { label: string, coordinates: [lng, lat] }
}
```

### `listings`

```text
{
  _id: ObjectId,
  owner_id: ObjectId -> users._id,
  title: string,                      // 3-80, at least 2 letters
  description: string,                // max 500
  type: "donate" | "sell",
  price: number,                      // 0 for donate, > 0 for sell
  qty: integer,                       // >= 1
  qty_left: integer,
  location: {
    type: "Point",
    coordinates: [lng, lat],
    label: string                     // readable pickup area
  },
  status: "active" | "sold_out" | "expired",
  created_at: datetime (UTC),
  expires_at: datetime (UTC),
  seed?: true                         // only on seeded demo listings
}
```

### `orders`

```text
{
  _id: ObjectId,
  listing_id: ObjectId -> listings._id,
  buyer_id: ObjectId -> users._id,
  seller_id: ObjectId -> users._id,
  qty: integer,
  total_price: number,
  status: string,                     // currently "confirmed"
  created_at: datetime (UTC),

  // Snapshot copied from the claimed listing and seller:
  listing_title: string,
  listing_type: "donate" | "sell",
  price_each: number,
  location: { label: string, coordinates: [lng, lat] },
  seller_name: string
}
```

### Associations

- `users` 1-N `listings` through `listings.owner_id`.
- `listings` 1-N `orders` through `orders.listing_id`.
- `users` 1-N `orders` through `orders.buyer_id` and `orders.seller_id`.

### Why orders keep a snapshot

The order copies the listing title, type, unit price, pickup label/coordinates, and seller name at claim time. The TTL index can delete an expired listing later, and owners can delete listings. Without a snapshot, order history would lose the food name and pickup location. Older orders without snapshot fields still render as "Unknown item" and "Location not recorded".

---

## 6. Indexes

Only the indexes below are created by `db_setup.py`. MongoDB always has the implicit `_id_` index.

| Index | Collection | Query it serves | Why it exists |
|---|---|---|---|
| `email_1` (unique) | `users` | `users.find_one({email: ...})` in login and duplicate-email checks | Enforces one account per email and makes login lookup O(log n). |
| `location_2dsphere` | `listings` | `$geoNear` in the nearby pipeline | Required for the 10 km geospatial search and distance calculation. |
| `expires_at_1` (TTL, `expireAfterSeconds=0`) | `listings` | MongoDB's TTL monitor | Removes expired listings automatically. |
| `buyer_id_1_created_at_-1` | `orders` | `orders.find({buyer_id: ...}).sort({created_at: -1})` | Serves the buyer's paginated order history without an in-memory sort. |

No other indexes are created. Writes, deletes, and admin user listing use `_id` or deliberately small admin scans. Adding more indexes would increase write cost without serving a measured query in this project.

---

## 7. Advanced database concepts

### Validation on the backend

`schemas.py` defines the request models. The routes call pydantic before touching MongoDB.

- `schemas.py::ListingCreate` (line 68): title/label rules, price-by-type, integer quantity, coordinate ranges, description length, unknown-field rejection.
- `schemas.py::validate_food_title` (line 32) and `validate_location_label` (line 43): 3-80 characters after trim, at least two Unicode letters, restricted character set.
- `schemas.py::ProfileUpdate` (line 247): name/bio/avatar/location validation, including the 150 KB avatar limit.
- Called from `routes/listings.py::create_listing`, `routes/auth.py::register`, `routes/auth.py::update_me`, `routes/orders.py::create_order`, and the admin/AI routes.

The frontend duplicates some checks for fast feedback, but the API rejects invalid data even when the browser is bypassed.

### Indexing

`db_setup.py::create_indexes` creates the four indexes listed above. `db_setup.py::init_db` calls it during app startup and records `db_ready`, `indexes_ready`, and `transactions_supported` in `app.extensions`.

### Query optimization

- Nearby: `routes/listings.py::nearby_listings` uses `$geoNear` with `maxDistance: 10000`, a projection limited to the fields the UI needs, and `$skip`/`$limit`.
- Order history: `routes/orders.py::my_orders` filters by `buyer_id`, sorts by `created_at`, and paginates on the compound index.
- Login: `routes/auth.py::login` looks up by the unique email index.
- Pagination: `utils/pagination.py::parse_pagination` defaults to 20 and caps every list at 50.
- Projections exclude `password_hash` from user responses and avoid returning full listing/order documents.

Real `executionStats` from `python explain_nearby.py` on 2026-12-15, against the local database with 51,977 listings (51,973 seeded):

```text
Index used: location_2dsphere
totalDocsExamined: 85
nReturned: 20
executionTimeMillis: 3
```

These numbers vary with data and hardware; rerun the script after reseeding.

### Aggregation

- `$geoNear`: `routes/listings.py::nearby_listings` (pipeline starts at line 101). It produces `distanceMeters`, filters `status: "active"`, and limits to 10 km.
- `$facet`: `routes/admin.py::stats` (line 110) runs one aggregation with four branches:
  - listing counts grouped by type/status;
  - order totals and revenue from `$lookup` into `orders`;
  - top five donors grouped by `owner_id` and joined to `users`;
  - daily listing counts for the last seven days, zero-filled in Python.
- `backfill.py` also uses `$lookup` to rebuild missing order snapshots from listings that still exist.

### Transactions

- Detection: `db_setup.py::detect_transaction_support` reads `hello.setName` / `hello.msg` at startup. The local standalone MongoDB reports `setName: None`, so `transactions_supported` is `false` here.
- Transaction path: `routes/orders.py::_create_order_with_transaction` updates the listing and inserts the order in one session/transaction.
- Fallback path: `routes/orders.py::_create_order_atomic` performs the atomic stock update, inserts the order, and restores `qty_left` with a compensating update if the insert fails.
- `routes/orders.py::create_order` chooses the path from `current_app.extensions['transactions_supported']`.
- This deployment runs the atomic fallback path. A replica set enables the transaction path without code changes.

### Concurrency

`routes/orders.py::create_order` claims stock with one conditional atomic update:

```python
listing_filter = {
    "_id": listing_id,
    "status": "active",
    "qty_left": {"$gte": qty},
}
db.listings.find_one_and_update(
    listing_filter,
    {"$inc": {"qty_left": -qty}},
    return_document=ReturnDocument.AFTER,
)
```

No read-then-write gap exists. The returned document is used for the order snapshot.

Measured race results on the local standalone MongoDB:

- 10 threads buying 1 unit each from stock 3: exactly 3 successes, 7 conflicts, final `qty_left = 0`.
- 20 threads buying 1 unit each from stock 5: exactly 5 successes (`201`), 15 conflicts (`409`), final `qty_left = 0`, never negative.

### Access control and RBAC

- `utils/auth.py::login_required` reloads the user from MongoDB on every request and rejects missing/invalid/deactivated accounts with `401`.
- `utils/auth.py::roles_required("admin")` returns `403` for authenticated non-admins.
- Listing deletion: `routes/listings.py::delete_listing` allows the owner or an admin only.
- Orders: a seller cannot buy their own listing (`routes/orders.py::create_order`).
- Registration always writes `role: "user"`; only `create_admin.py` creates admins.
- Admin routes use `@roles_required("admin")` and never project `password_hash`.

### Large-data handling

- `seed.py` defaults to 50,000 listings and inserts in batches of 5,000.
- Nearby uses the geospatial index, projection, skip/limit, and a 30-second cache.
- Order history and admin users use pagination with a maximum of 50 rows.
- Admin stats uses one aggregation and caches it for 60 seconds.
- Explain results above show 85 documents examined for 20 returned rows on the seeded data set.

### Rate limiting

- Global default: 200 requests/hour per IP (`config.py::RATELIMIT_DEFAULT`).
- Register: 3/minute (`routes/auth.py`).
- Login: 5/minute (`routes/auth.py`).
- Profile update: 10/minute (`routes/auth.py`).
- AI: 10/minute per authenticated user via `routes/ai.py::_rate_limit_key`.
- Exceeded limits return `429` in the standard JSON error shape.

### Caching and invalidation

- `extensions.py` initializes Flask-Caching with `SimpleCache`.
- Nearby: `routes/listings.py::nearby_listings` caches for 30 seconds; the key rounds latitude/longitude to three decimals and includes type, page, and limit.
- Admin stats: `routes/admin.py::stats` caches for 60 seconds under `admin:stats:v1`.
- Listing create/delete and order create call `cache.clear()`, so nearby and stats results are invalidated on writes.

---

## 8. API reference

All API errors use:

```json
{"error": {"code": "VALIDATION_ERROR", "message": "..."}}
```

| Method | Path | Auth | Role | Body / query | Notable errors |
|---|---|---|---|---|---|
| GET | `/health` | No | - | - | `503` if DB/indexes unavailable |
| GET | `/login`, `/signup`, `/`, `/profile` | No | - | - | HTML pages |
| POST | `/api/auth/register` | No | - | `{name, email, password}` | `409` duplicate email, `422` validation, `429` limit |
| POST | `/api/auth/login` | No | - | `{email, password}` | `401` generic invalid credentials, `429` limit |
| GET | `/api/auth/me` | Bearer | user | - | `401` |
| PATCH | `/api/auth/me` | Bearer | user | `{name?, bio?, avatar?, location?}` | `401`, `422`, `429` |
| POST | `/api/listings` | Bearer | user | `{title, description, location_label, type, price?, qty, lat, lng, hours?}` | `422` donate price > 0, bad title/label/qty/coords |
| GET | `/api/listings/nearby` | No | - | `?lat&lng&type&page&limit` | `400` bad coordinates/type |
| DELETE | `/api/listings/<id>` | Bearer | owner/admin | - | `400` invalid id, `403`, `404` |
| POST | `/api/orders` | Bearer | user | `{listing_id, qty}` | `403` own listing, `409` insufficient stock, `422` |
| GET | `/api/orders/mine` | Bearer | user | `?page&limit` | `400`, `401` |
| GET | `/api/admin/users` | Bearer | admin | `?page&limit` | `401`, `403` |
| PATCH | `/api/admin/users/<id>/active` | Bearer | admin | `{is_active: bool}` | `400`, `403` self-deactivate, `404` |
| GET | `/api/admin/stats` | Bearer | admin | - | `401`, `403` |
| POST | `/api/ai/describe` | Bearer | user | `{title}` | `422`, `429`, `503` |
| POST | `/api/ai/price` | Bearer | user | `{title, qty}` | `422`, `429`, `503` |

ObjectIds are returned as strings. Datetimes are ISO-8601 UTC with a trailing `Z`.

---

## 9. Setup on Windows PowerShell

### 1. Open the project

```powershell
cd C:\Users\anass\food_bridge
```

### 2. Install dependencies

```powershell
python -m pip install -r requirements.txt
```

Optional virtual environment:

```powershell
python -m venv .venv
.\.venv\Scripts\Activate.ps1
python -m pip install -r requirements.txt
```

If PowerShell blocks activation, run this for the current terminal only:

```powershell
Set-ExecutionPolicy -Scope Process Bypass
```

### 3. Create `.env`

```powershell
Copy-Item .env.example .env
```

Edit `.env` and set at least:

```dotenv
MONGO_URI=mongodb://localhost:27017
DB_NAME=FoodBridge
JWT_SECRET=<long random value>
```

Generate a JWT secret:

```powershell
python -c "import secrets; print(secrets.token_hex(32))"
```

For AI features, also set:

```dotenv
GEMINI_API_KEY=<your Gemini API key>
GEMINI_MODEL=gemini-2.5-flash
```

`GEMINI_KEY` is also accepted. `GEMINI_API_KEY` takes precedence. Do not commit `.env`.

### 4. Start MongoDB

Use a local MongoDB service:

```powershell
Get-Service MongoDB
Start-Service MongoDB
```

Or open MongoDB Compass and connect to:

```text
mongodb://localhost:27017
```

### 5. Seed demo listings

```powershell
python seed.py --count 50000
```

For a faster demo:

```powershell
python seed.py --count 2000
```

Remove seeded listings only:

```powershell
python seed.py --clear
```

### 6. Create an admin

```powershell
python create_admin.py admin@example.com "a-strong-password"
```

The password must be at least 8 characters. Admin accounts cannot be created through the public API.

### 7. Run the app

```powershell
python app.py
```

Open:

- App: <http://127.0.0.1:5000>
- Login: <http://127.0.0.1:5000/login>
- Health: <http://127.0.0.1:5000/health>

Debug mode is off by default. It is enabled only with `FLASK_DEBUG=1`.

### 8. Check query performance

```powershell
python explain_nearby.py
```

This prints the index, documents examined, rows returned, and execution time for the nearby `$geoNear` pipeline.

---

## 10. Optional replica set for real transactions

The local standalone MongoDB does not support multi-document transactions. The app detects this and uses the atomic-update plus compensating-rollback path.

To enable transactions, run MongoDB as a single-node replica set:

```powershell
mongod --replSet rs0 --dbpath C:\data\db
mongosh --eval "rs.initiate()"
```

Restart `python app.py` after the replica set is ready. `GET /health` should then report:

```json
{"status": "ok", "database": "ok", "indexes": "ok", "transactions_supported": true}
```

With that flag true, `routes/orders.py::_create_order_with_transaction` runs instead of the fallback path.

---

## 11. AI feature setup

1. Create a Gemini API key.
2. Add it to `.env` as `GEMINI_API_KEY` or `GEMINI_KEY`.
3. Set `GEMINI_MODEL` to a model that supports `generateContent`.
4. Run the diagnostic:

```powershell
python ai_check.py
```

`ai_check.py` loads `.env`, prints the key length and first four characters, prints the `google-generativeai` version, lists models that support `generateContent`, and calls the configured model with `Say OK`.

AI routes use a 15-second timeout and return `503` with safe messages such as:

- `AI key missing`
- `AI model not found`
- `AI quota exceeded`
- `AI request timed out`
- `AI service error`

The key is read only on the server and is never sent to the browser. Server logs redact the key before logging exceptions.

Troubleshooting:

- `AI key missing`: check the exact environment variable name in `.env`; remove quotes/spaces around the value.
- `AI model not found`: run `python ai_check.py`, then use one of the listed model names in `GEMINI_MODEL`.
- `AI quota exceeded`: wait, or check the Gemini plan/quota for the project.
- `AI request timed out`: retry; the route times out after 15 seconds.
- `AI service error`: check the server console for the logged exception type and message.

---

## 12. Five-minute lab demo

1. Start MongoDB and run `python app.py`.
2. Log in as the admin created with `create_admin.py`.
3. Open the Admin tab; show users, activation buttons, and the stats cards/chart.
4. Sign up as a new user in another browser window.
5. Set a profile pickup area and coordinates.
6. Add a donation listing and use AI Description; add a sale listing and use AI Price.
7. From the second account, search nearby, filter Free / For sale, and claim an item.
8. Show the success toast, the decremented stock, and My Orders with the order number and pickup label.
9. Return to the admin account and refresh stats; note that the 60-second cache is cleared automatically when a listing or order is written.
10. Run `python explain_nearby.py` and show the real index/execution numbers.

---

## Verification notes

There is no committed automated test suite. The project was verified with throwaway Flask test-client scripts against a temporary database, then the database and scripts were removed.

The five most valuable tests to add first:

1. Auth/RBAC matrix: no token, invalid token, expired token, deactivated user, normal user on admin routes, role escalation.
2. Listing validation: donate with price, sell without price, bad title, bad location label, unknown fields, invalid ObjectId, coordinate bounds.
3. Order concurrency and rollback: many threads on limited stock, forced order-insert failure, restored `qty_left`.
4. Order snapshot lifecycle: snapshot present after listing deletion, legacy order fallback, pagination and index use.
5. Nearby geo search: distance bounds, type filter, pagination cap, cache invalidation, explain plan on seeded data.

Latest working check results: 42/42 checks passed, including all page routes, profile update, validation failures, nearby search, stock decrement, 10-thread and 20-thread races, order snapshots, admin RBAC/stats, mocked AI responses, `429` rate limiting, security headers, and JS/API route consistency.

---

## 13. Known limitations and next steps

### P1 - should exist for a strong demo

- Sellers cannot view orders placed on their listings or mark them collected.
- Users cannot view, edit, or delete their own listings from the UI; only the delete API exists.
- Nearby filters only on `status: "active"`. An expired listing can remain visible and buyable until the TTL monitor removes it, usually within about a minute.
- No automated tests are committed.

### P2 - valuable next

- Buyer order cancellation with atomic stock restoration.
- Password change and JWT/session revocation on logout.
- Listing edit endpoint/UI with the same donate-price rules.
- HTML 404/500 pages in addition to JSON errors for API clients.
- Store money as integer paisa or `Decimal128` instead of float.
- Admin stats currently counts orders through `$lookup` from listings, so orders whose listing was deleted are excluded from totals and revenue.
- Server-side HTML escaping is combined with `textContent`, so characters such as `&` can render as `&amp;`. Prefer storing raw text and relying on output encoding.
- Add a Content-Security-Policy header.
- Remove the already-tracked `__pycache__/*.pyc` files from the Git index; `.gitignore` now prevents new ones.
- Run behind Waitress (or another production WSGI server) for non-demo use.

### P3 - later

- Avatar magic-byte validation (current check verifies data URL prefix, base64, and size, not image contents).
- Listing photos.
- Seed-owner cleanup on `seed.py --clear` (currently only listings with `seed: true` are removed).
- Request/access logging and metrics.
- Notifications for new orders.
- Refresh tokens and shorter access-token lifetimes.
- Further admin stats scaling beyond one `$lookup` over all listings.
