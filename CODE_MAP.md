# FoodBridge Code Map

Read-only map of the current working tree, generated from the real source on 2026-12-15. The active page shells are `templates/login.html`, `templates/signup.html`, `templates/app.html`, and `templates/profile.html`; `templates/index.html` still exists but is not served by the current Flask routes. Line references are 1-based. `NOT IMPLEMENTED` means no source path, route, decorator, or UI path was found.

## API endpoint table

| Method | Path | Auth / role | Validation model / source | Collections touched |
|---|---|---|---|---|
| GET | `/` | Public page; client-side token guard in `static/js/app.js:1104-1137` | None | None |
| GET | `/login` | Public page; logged-in users redirected by `static/js/login.js:11` | None | None |
| GET | `/signup` | Public page; logged-in users redirected by `static/js/signup.js:12` | None | None |
| GET | `/profile` | Public page shell; client-side guard in `static/js/profile.js:269-278` | None | None |
| GET | `/health` | Public | None; Mongo `ping` at `app.py:37-53` | MongoDB admin command |
| POST | `/api/auth/register` | Public; `routes/auth.py:22`; limit 3/min | `UserCreate` (`schemas.py:138-162`), called at `routes/auth.py:29-32` | `users` |
| POST | `/api/auth/login` | Public; `routes/auth.py:55`; limit 5/min | `UserLogin` (`schemas.py:165-167`), called at `routes/auth.py:62-65` | `users` |
| GET | `/api/auth/me` | Bearer user; `routes/auth.py:83` | Current user reloaded by `utils/auth.py:71-75` | `users` |
| PATCH | `/api/auth/me` | Bearer user; `routes/auth.py:89`; limit 10/min | `ProfileUpdate` (`schemas.py:247-289`), called at `routes/auth.py:97-100` | `users` |
| POST | `/api/listings` | Bearer user; `routes/listings.py:19` | `ListingCreate` (`schemas.py:68-135`), called at `routes/listings.py:26-29` | `listings` |
| GET | `/api/listings/nearby` | Public; `routes/listings.py:62` | Manual query checks: lat/lng/type/page/limit at `routes/listings.py:64-85` | `listings` |
| DELETE | `/api/listings/<listing_id>` | Bearer user; owner or admin; `routes/listings.py:136` | `to_object_id` (`utils/objectid.py:4-7`) at `routes/listings.py:139-142` | `listings` |
| POST | `/api/orders` | Bearer user; `routes/orders.py:24` | `OrderCreate` (`schemas.py:181-183`), called at `routes/orders.py:31-34`; ObjectId at `routes/orders.py:36-39` | `listings`, `orders`, `users` |
| GET | `/api/orders/mine` | Bearer user; `routes/orders.py:236` | Manual pagination (`utils/pagination.py:22-25`) | `orders` |
| GET | `/api/admin/users` | Bearer admin; `routes/admin.py:19-20` | Manual pagination at `routes/admin.py:22-28` | `users` |
| PATCH | `/api/admin/users/<user_id>/active` | Bearer admin; `routes/admin.py:54-55` | `UserActiveUpdate` (`schemas.py:186-187`), called at `routes/admin.py:61-64`; ObjectId at `routes/admin.py:66-69` | `users` |
| GET | `/api/admin/stats` | Bearer admin; `routes/admin.py:86-87` | None; aggregation at `routes/admin.py:100-170` | `listings`, `orders`, `users` |
| POST | `/api/ai/describe` | Bearer user; `routes/ai.py:149-151`; 10/min per user | `AiTitleInput` (`schemas.py:190-204`), called at `routes/ai.py:157-160` | No app collection; Gemini call |
| POST | `/api/ai/price` | Bearer user; `routes/ai.py:182-184`; 10/min per user | `AiPriceRequest` (`schemas.py:207-208`), called at `routes/ai.py:190-193` | No app collection; Gemini call |

Blueprint registration is in `routes/__init__.py:8-13`; the app factory and page routes are in `app.py:11-58`.

## Index table

The current `list_indexes()` result is exactly: `users._id_`, `users.email_1` (unique), `listings._id_`, `listings.location_2dsphere`, `listings.expires_at_1` (TTL), `orders._id_`, and `orders.buyer_id_1_created_at_-1`. No other custom indexes exist.

| Collection | Index | Type | Exact query / use |
|---|---|---|---|
| `users` | `email_1` | Unique B-tree | `db.users.find_one({'email': data.email}, {'_id': 1})` at `routes/auth.py:35`; `db.users.find_one({'email': data.email})` at `routes/auth.py:67` |
| `listings` | `location_2dsphere` | 2dsphere | `$geoNear` with `near`/`distanceField`/`maxDistance` at `routes/listings.py:101-107`; reproduced by `explain_nearby.py:30-62` |
| `listings` | `expires_at_1` | TTL, `expireAfterSeconds=0` | Created at `db_setup.py:11-12`; MongoDB's TTL monitor deletes documents when `expires_at` is reached. There is no application query for this index. |
| `orders` | `buyer_id_1_created_at_-1` | Compound B-tree | `{'buyer_id': ...}` plus `.sort('created_at', -1)` at `routes/orders.py:248-267` |
| all | `_id_` | Implicit unique | Point lookups/updates at `routes/listings.py:145`, `routes/orders.py:42`, `routes/orders.py:169/204`, `routes/admin.py:72`, and `utils/auth.py:71` |

Read-only evidence from the current database: `transactions_supported=False`, `listings=51,757`, `orders=5`, `users=4`. `python explain_nearby.py` currently prints `Index used: location_2dsphere`, `totalDocsExamined: 85`, `nReturned: 20`, `executionTimeMillis: 5`.

## Missing or partial items

- Seller order view and “mark collected/completed” flow: **NOT IMPLEMENTED**. `GET /api/orders/mine` is buyer-only (`routes/orders.py:248`), and there is no seller order route or status transition.
- Buyer order cancellation with stock restoration: **NOT IMPLEMENTED**. The only automatic restoration is the insert-failure compensation at `routes/orders.py:225-231`.
- View/edit/delete own listings from the UI: **PARTIAL / NOT IMPLEMENTED**. `DELETE /api/listings/<id>` exists at `routes/listings.py:136-155`, but no frontend listing-management screen calls it; no listing edit API exists.
- Expired listings are excluded from nearby by query: **PARTIAL**. Nearby filters only `status: 'active'` (`routes/listings.py:95`); expiration is left to the asynchronous TTL monitor (`db_setup.py:11-12`), so an expired-but-not-yet-deleted document can still be returned. The order filter also checks `status` and stock, not `expires_at` (`routes/orders.py:54-58`).
- Expired and sold-out listing treatment in the UI: **PARTIAL**. Sold-out rows disappear because nearby filters `status: 'active'`; returned expired rows show `timeLeft()` as “expired” (`static/js/api.js:204-221`) but are not removed client-side.
- Order lifecycle: **PARTIAL**. New orders are created with `status: 'confirmed'` (`routes/orders.py:120`); there are no cancel, collected, or completed endpoints.
- Password change: **NOT IMPLEMENTED**.
- Server-side logout/token revocation: **NOT IMPLEMENTED**. Logout only removes the browser token (`static/js/app.js:106-109`); the JWT remains valid until `exp` because `utils/auth.py:61-66` does not consult a revocation store.
- Seller dashboard: **NOT IMPLEMENTED**.
- Admin stats for orders whose listing was deleted: **PARTIAL**. The stats pipeline starts from `listings` and `$lookup`s orders (`routes/admin.py:100-108`), so orders with a missing listing are omitted from order totals/revenue.
- Admin user/stat query indexes and status/type indexes: **PARTIAL by design**. No index supports `users.sort('created_at', -1)` (`routes/admin.py:42`), `listings.status/type` filters, or the `$lookup` on `orders.listing_id` (`routes/admin.py:102-107`). The spec intentionally allows only four custom indexes.
- Transaction path on this local deployment: **PARTIAL deployment support**. The transaction implementation exists at `routes/orders.py:156-191`, but this standalone MongoDB reports `transactions_supported=False`, so the atomic fallback at `routes/orders.py:194-233` is the active path.
- Shared cache/limiter in multi-process production: **PARTIAL**. `SimpleCache` (`config.py:52`) and `memory://` (`config.py:54`) are per-process; they do not coordinate across workers.
- Seed-data cleanup: **PARTIAL**. `python seed.py --clear` deletes only `listings` with `seed: true` (`seed.py:119-123`), not the `seed@foodbridge.local` user.
- Legacy `templates/index.html`: **NOT USED by current routes**. `/` serves `app.html` at `app.py:21-23`; the old file remains in the tree.
- Automated tests: **NOT IMPLEMENTED**; no test suite is present in the project tree.
- `/` and `/profile` page shells are public at the Flask level: **PARTIAL server-page guard**. Access is guarded client-side by `requireAuth()` (`static/js/api.js:326-341`) and data APIs are still protected by `login_required`; the HTML shells themselves return 200 without a token.

## Table of contents

- [API endpoint table](#api-endpoint-table)
- [Index table](#index-table)
- [1. Validation](#1-validation)
- [2. Indexes](#2-indexes)
- [3. Query optimization](#3-query-optimization)
- [4. Aggregation](#4-aggregation)
- [5. Transactions](#5-transactions)
- [6. Concurrency](#6-concurrency)
- [7. Access control](#7-access-control)
- [8. Handling large data](#8-handling-large-data)

## 1. Validation

**A) What it is.** Validation is the server-side gate that rejects malformed or dangerous request data before any MongoDB write. Pydantic v2 owns the body rules; the browser repeats some rules only to give immediate feedback.

### B) Backend: every validation location

- `schemas.py:21-29` defines the allowed listing types, roles, email regex, title/label messages, allowed punctuation, and avatar limits.
- `schemas.py:32-40` `validate_food_title`: title must have at least two Unicode letters and may only contain Unicode letters, digits, and ` .,-#'&()/`; otherwise it raises a clear `ValueError`.
- `schemas.py:43-51` `validate_location_label`: same two-letter and character rules for a listing pickup-area name.
- `schemas.py:54-61` `normalize_email`: trims, lowercases, enforces a 254-character maximum, and applies `EMAIL_PATTERN`.
- `schemas.py:64-65` `StrictInput(extra='forbid')`: every request model rejects unknown JSON fields.
- `schemas.py:68-135` `ListingCreate`: title 3–80, description maximum 500, location label 3–80, type `donate|sell`, price finite, quantity strict integer >= 1, lat [-90,90], lng [-180,180], hours 1–72, optional `expires_at`; trims at `80-85`, escapes at `87-102`, rejects booleans for numeric fields at `104-109`, normalizes expiry to UTC at `111-118`, enforces donate/sell price rules at `120-127`, and builds the GeoJSON object at `129-135`.
- `schemas.py:138-162` `UserCreate`: name 2–80, normalized email, password minimum 8 characters and maximum 72 UTF-8 bytes; escapes the name.
- `schemas.py:165-167` `UserLogin`: normalized email and non-empty password.
- `schemas.py:181-183` `OrderCreate`: non-empty `listing_id` and strict integer `qty >= 1`.
- `schemas.py:186-187` `UserActiveUpdate`: strict boolean `is_active`.
- `schemas.py:190-208` `AiTitleInput` and `AiPriceRequest`: title 3–80 with the food-title rule; AI price quantity is a strict integer >= 1.
- `schemas.py:211-244` `ProfileLocation`: label 1–80 (escaped) and exactly two finite coordinates with lat/lng bounds.
- `schemas.py:247-289` `ProfileUpdate`: optional name 2–60, bio maximum 200, avatar maximum encoded length, optional location, at least one field, and non-null name if supplied. Avatar validation is at `267-281`: JPEG/PNG data-URL prefix, strict base64, decoded size <= 150 KB.
- `utils/objectid.py:4-7` `to_object_id`: invalid ObjectId strings raise `ValueError`, which routes convert to `INVALID_ID` 400.
- `errors.py:8-21` `api_error` and `validation_error`: standard `{"error":{"code","message"}}`; `register_error_handlers` maps Pydantic `ValidationError` to JSON at `errors.py:25-27`.

Excerpts from the actual rules:

```python
# schemas.py:32-40
if sum(1 for char in value if char.isalpha()) < 2:
    raise ValueError(FOOD_TITLE_MESSAGE)
for char in value:
    if char.isalpha() or char.isdigit() or char in FOOD_TITLE_CHARACTERS:
        continue
```

```python
# schemas.py:120-127
if self.type == 'donate':
    if self.price is not None and self.price != 0:
        raise ValueError('donate listings must omit price or use 0')
elif self.price is None or self.price <= 0:
    raise ValueError('sell listings must have a price greater than 0')
```

```python
prefix = next((item for item in AVATAR_PREFIXES if value.startswith(item)), None)
if prefix is None:
    raise ValueError('Avatar must be a JPEG or PNG data URL')
if len(base64.b64decode(value[len(prefix):], validate=True)) > AVATAR_MAX_BYTES:
    raise ValueError('Avatar must be 150 KB or smaller')
```

Route integration points (the model is instantiated from the JSON body, not trusted from the UI):

- `routes/auth.py:29-32` register uses `UserCreate`.
- `routes/auth.py:62-65` login uses `UserLogin`.
- `routes/auth.py:97-100` profile update uses `ProfileUpdate`.
- `routes/listings.py:26-29` create listing uses `ListingCreate`.
- `routes/orders.py:31-34` create order uses `OrderCreate`; `routes/orders.py:36-39` converts the listing id.
- `routes/admin.py:61-64` active flag uses `UserActiveUpdate`; `routes/admin.py:66-69` converts the user id.
- `routes/ai.py:157-160` and `routes/ai.py:190-193` validate AI inputs.
- Every route calls `request.get_json(silent=True)` and rejects a non-object body with 400, for example `routes/listings.py:22-24` and `routes/orders.py:27-29`.

### C) Frontend: checks and user experience

| Page / JS | Frontend checks that duplicate backend rules | Trigger and visible result |
|---|---|---|
| `templates/login.html:33-65`, `static/js/login.js:33-48` | Email present + single `@`/dot shape; password present. Backend `UserLogin` still rechecks email and non-empty password. | Sign in button; invalid fields get `setFieldError`; a 401 shows “Email or password is incorrect”; a 429 shows a wait message at `login.js:63-70`. |
| `templates/signup.html:33-82`, `static/js/signup.js:46-68` | Name >= 2, email pattern, password >= 8 and <= 72 UTF-8 bytes. Backend `UserCreate` independently enforces name 2–80, email normalization, password 8/72, and unknown-field rejection. | Create account button; inline errors before the fetch; 409 highlights the email, 422 is routed by `routeValidationError` (`signup.js:29-40`), 429 shows a rate-limit message. Success auto-logs in and redirects (`signup.js:95-102`). |
| `templates/app.html:94-184`, `static/js/app.js:651-710` | Title 3–80, at least two letters, allowed punctuation (`static/js/api.js:268-283`); location label 3–80 and two letters (`api.js:285-300`); description <= 500; qty integer >= 1; hours 1–72; finite lat/lng bounds; sell price > 0; donate price field hidden and cleared (`app.js:478-487`). | Publish listing button; `routeListingError` maps server messages to inline fields (`app.js:629-649`); success toast, switch to Nearby and reload (`app.js:736-738`); 422/429/other errors stay on the form with a field or form error. |
| `templates/profile.html:38-88`, `static/js/profile.js:199-236` | Name 2–60, bio <= 200, coordinates present as a pair and in range, label required when coordinates exist. Backend `ProfileUpdate` also validates avatar data and rejects unknown fields. | Save profile button; invalid fields are inline; 422 maps to the relevant field through `routeProfileError` (`profile.js:112-129`); 429 shows a rate-limit message; success toast and refreshed profile (`profile.js:251-255`). |
| `templates/profile.html:23-27`, `static/js/profile.js:62-109, 131-152` | The browser checks JPEG/PNG and 10 MB input, resizes to 256x256 JPEG, and keeps the encoded image under 150 KB. The server independently checks prefix, strict base64, and decoded size. | Choose photo/Remove; preview happens locally; the actual PATCH is sent only by Save profile. Server errors are shown under the avatar field. |

The backend does **not** depend on these frontend checks. The routes receive any JSON body directly and always instantiate the Pydantic model before the DB operation. Unknown fields (for example `"role": "admin"` on register) are rejected only by the backend's `extra='forbid'`; the UI does not send or enforce that rule. Values are escaped on the backend with `html.escape` and rendered with `textContent`/`createElement` on the front end.

### D) Database: collections, fields, indexes

- `users`: `name`, `email` (unique index), `password_hash`, `role`, `is_active`, `created_at`, plus profile `bio`, `avatar`, and nested `location {label, coordinates}`.
- `listings`: `owner_id`, `title`, `description`, `type`, `price`, `qty`, `qty_left`, nested `location {type:'Point', coordinates:[lng,lat], label}`, `status`, `created_at`, `expires_at`.
- `orders`: `listing_id`, `buyer_id`, `seller_id`, `qty`, `total_price`, `status`, `created_at`, and the listing snapshot fields.
- Validation does not create an index. The only relevant index is `users.email_1` for the uniqueness check at `routes/auth.py:35` and lookup at `routes/auth.py:67`.

### E) Connection chain

`Sign up form (templates/signup.html:33, static/js/signup.js:76) -> POST /api/auth/register -> routes/auth.py:22 register -> UserCreate (schemas.py:138-162) -> users.insert_one -> 201 public user -> setToken + redirect to /`.

### F) Demo: 3 steps

1. Send a raw `POST /api/auth/register` with `password: "short"`: the response is `422` with `VALIDATION_ERROR`; the frontend is not involved.
2. Send a raw `POST /api/listings` with `type: "donate"` and `price: 50`: the response is `422`; repeat with `type: "sell"` and no price or price `0`, also `422`.
3. In Add listing type `12345`: `checkFoodTitle`/`submitListing` shows the inline “Food name must contain letters” message, and a direct API request with the same title still returns `422`. Add an unknown field such as `role` to a request and the backend returns `422` even though the UI has no such check.

## 2. Indexes

**A) What it is.** An index is a MongoDB access path that avoids scanning the whole collection for a known lookup or geo query. FoodBridge deliberately creates only four custom indexes, plus MongoDB's implicit `_id` indexes.

### B) Backend: creation and every consumer

- `db_setup.py:4-15` `create_indexes`: creates `users.email` unique, `listings.location` 2dsphere, `listings.expires_at` TTL, and `orders (buyer_id, created_at descending)`.
- `db_setup.py:23-48` `init_db`: pings MongoDB, calls `create_indexes`, sets `indexes_ready`, and detects transaction support. Startup calls it from `app.py:55-56`.
- `app.py:37-53` `/health` reports `indexes: ok` only when the index step succeeded.
- `routes/auth.py:35` `register` and `routes/auth.py:67` `login` use the unique email index for duplicate detection and login lookup.
- `routes/listings.py:101-107` in `nearby_listings` is the only application `$geoNear`; it requires the `listings.location_2dsphere` index.
- `explain_nearby.py:30-71` builds the same geospatial pipeline and prints the winning index and execution statistics.
- `routes/orders.py:248-267` in `my_orders` uses the compound buyer/date index for the query and sort on `/api/orders/mine`.
- `db_setup.py:11-12` creates the TTL index. No Flask route queries `expires_at`; MongoDB's TTL monitor consumes it.

```python
# db_setup.py:4-15
db.users.create_index('email', unique=True)
db.listings.create_index([('location', '2dsphere')])
db.listings.create_index('expires_at', expireAfterSeconds=0)
db.orders.create_index([('buyer_id', 1), ('created_at', -1)])
```

The actual current `list_indexes()` output matches the table above exactly:

```text
users:    _id_, email_1 (unique)
listings: _id_, location_2dsphere, expires_at_1 (expireAfterSeconds=0)
orders:   _id_, buyer_id_1_created_at_-1
```

There is no index on `listings.status`, `listings.type`, `listings.created_at`, `users.created_at`, `orders.listing_id`, or `orders.seller_id`. Those are intentional omissions in this lab design; their query impact is called out in the missing/partial list.

### C) Frontend: where index-backed work is triggered

Indexes are invisible to the user, but these UI controls choose the queries:

| Page / control | JS function and endpoint | Success / error the user sees |
|---|---|---|
| Nearby, filter chips All/Free/For sale (`templates/app.html:72-75`) | `app.js:117-124` sets the filter and calls `loadNearby(true)` -> `GET /api/listings/nearby?...` (`app.js:321-332`) | Rows with title, Free/Rs tag, distance, quantity and expiry; an empty state or an error message in the list plus toast. |
| Nearby, Use my location / Change search location (`templates/app.html:50-70`) | `app.js:146-149`, `app.js:228-265`; calls the same nearby endpoint | Location note changes, list reloads, or a geolocation error appears inline and in a toast. |
| My orders tab (`templates/app.html:18, 188-199`) | `activateTab` -> `loadOrders` (`app.js:199-200, 813-848`) -> `GET /api/orders/mine` | Order rows with title, order number, quantity, total, status, seller, pickup label and map link; empty/error states otherwise. |
| Admin, People table (`templates/app.html:228-250`) | `loadAdminUsers` (`app.js:1004-1044`) -> `GET /api/admin/users` | User rows without password hashes; previous/next paging; errors are shown in the table and a toast. |
| Admin, Stats (`templates/app.html:211-226`) | `loadAdminStats` (`app.js:942-960`) -> `GET /api/admin/stats` | Stats cards, 7-day bars, and donor names; an inline error card and toast on failure. |

### D) Database: collections, fields, indexes

| Collection | Fields actually queried/sorted | Index |
|---|---|---|
| `users` | `email` equality at login/register | `email_1` unique |
| `listings` | `location` as GeoJSON Point in `$geoNear`; `expires_at` for TTL | `location_2dsphere`; `expires_at_1` TTL |
| `orders` | `buyer_id` equality plus `created_at` descending sort | `buyer_id_1_created_at_-1` |
| all | `_id` point access for ownership/delete/update | implicit `_id_` |

### E) Connection chain

``Nearby filter chip (templates/app.html:72-75, static/js/app.js:117-124) -> GET /api/listings/nearby?lat=..&lng=..&type=..&page=..&limit=20 -> routes/listings.py:62 nearby_listings -> $geoNear -> listings.location_2dsphere -> JSON rows -> buildListingRow (app.js:364-411)``

### F) Demo: 3 steps

1. Run `python explain_nearby.py`: it must print `Index used: location_2dsphere`, not `COLLSCAN`; the current measured output is `totalDocsExamined: 85`, `nReturned: 20`, `executionTimeMillis: 5`.
2. Run a read-only `db.users.list_indexes()` / `db.listings.list_indexes()` / `db.orders.list_indexes()` script: only `_id`, `email_1`, `location_2dsphere`, `expires_at_1`, and `buyer_id_1_created_at_-1` appear.
3. Open `/`, press a Nearby filter and Load more: the list changes and pages cleanly at `limit=20`; the network request contains the filter and page parameters, proving the frontend is using the geo query rather than a client-side scan.

## 3. Query optimization

**A) What it is.** Query optimization means returning only the needed fields and only a bounded page of rows, using indexes for the access pattern. The goal is to keep latency predictable when listings grow from tens to tens of thousands.

### B) Backend: pagination, projections, index-backed queries

- `utils/pagination.py:4-5` defines `DEFAULT_PER_PAGE = 20` and `MAX_PER_PAGE = 50`; `utils/pagination.py:22-25` parses `page` and caps `per_page/limit` at 50; `utils/pagination.py:28-35` computes `total` and `pages`.
- `routes/listings.py:79-85` in `nearby_listings` parses nearby pagination from `page` and `limit`; `routes/listings.py:87-93` reads a rounded-coordinate cache entry; `routes/listings.py:95-97` builds the active/type filter; `routes/listings.py:99-125` uses `$geoNear`, `$sort`, `$skip`, `$limit`, and a projection; `routes/listings.py:126-133` serializes only the projected fields and caches for 30 seconds.
- `routes/orders.py:239-245` in `my_orders` parses pagination; `routes/orders.py:248-249` uses `count_documents` for page metadata; `routes/orders.py:250-267` uses the buyer query plus a projection, `sort('created_at', -1)`, `skip`, and `limit`.
- `routes/admin.py:22-28` in `list_users` parses user pagination; `routes/admin.py:31-42` counts, projects without `password_hash`, sorts newest first, skips, and limits.
- `routes/auth.py:67` `login` performs the login lookup by the unique email field. `utils/auth.py:71` `_current_user_from_request` reloads the current user with `{'password_hash': 0}`.
- `routes/orders.py:42` reads only `owner_id` for the permission check; `routes/orders.py:50` reads only the seller name once. `routes/orders.py:60-67` projects only the listing fields needed for the order snapshot.
- No route calls an unbounded `find()` that returns documents: the two `.find()` calls are `routes/orders.py:250` and `routes/admin.py:32`, both with `.skip().limit()`. `count_documents` and the admin stats aggregate are intentionally aggregate scans with bounded output.
- There are no N+1 read loops: nearby results are one aggregation; orders use the stored snapshot; admin stats is one `$facet` aggregation; the only per-order lookup is the single seller-name lookup at `routes/orders.py:50`.

Representative excerpts:

```python
# routes/listings.py:109-124
{'$sort': {'distanceMeters': 1}},
{'$skip': pagination.skip},
{'$limit': pagination.limit},
{'$project': {'_id': 1, 'title': 1, 'type': 1, 'price': 1,
              'location': 1, 'expires_at': 1, 'distanceMeters': 1}},
```

```python
# routes/orders.py:248-267
query = {'buyer_id': g.current_user['_id']}
orders = db.orders.find(query, {
    '_id': 1, 'listing_title': 1, 'total_price': 1,
    'status': 1, 'created_at': 1, 'location': 1,
}).sort('created_at', -1).skip(pagination.skip).limit(pagination.limit)
```

Read-only `explain("executionStats")` results from the current database:

| Query | Winning index | totalDocsExamined | nReturned | executionTimeMillis |
|---|---|---:|---:|---:|
| Nearby `$geoNear`, 10 km, 20 rows | `location_2dsphere` | 85 | 20 | 5 |
| `orders` by buyer + `created_at` sort | `buyer_id_1_created_at_-1` | 1 | 1 | 0 |
| Login by email | `email_1` | 1 | 1 | 0 |

### C) Frontend: where bounded queries are visible

- Nearby always sends `limit: '20'` (`static/js/app.js:321-326`) and shows Load more only when a full page appears (`app.js:347`). The button triggers `loadNearby(false)` at `app.js:127-129`; the next page is appended rather than replacing the list.
- My orders sends `limit: '20'` (`app.js:819`), appends rows, and hides Load more at the end (`app.js:846-848`). Empty state: “No orders yet” (`app.js:825-840`). Errors show an inline list error plus toast (`app.js:849-854`).
- Admin users sends `limit: '20'`, displays “Page N of M”, and disables the previous/next buttons at the ends (`app.js:1004-1043`).
- The user-visible benefit is a short first paint and bounded network payloads; a slow/erroring query is shown as an inline error and toast rather than leaving stale rows.

### D) Database: collections, fields, indexes

| Collection | Fields read/written | Index used |
|---|---|---|
| `listings` | `location`, `status`, `type`, `title`, `price`, `qty_left`, `expires_at`, `distanceMeters` | `location_2dsphere`; status/type filtering is applied inside `$geoNear.query` |
| `orders` | `buyer_id`, `created_at`, snapshot fields | `buyer_id_1_created_at_-1` |
| `users` | `email` for login; `_id` for current-user reload | `email_1`; `_id_` |

The nearby projection intentionally omits `owner_id`, `description`, `qty`, `created_at`, and the full `location.type`; the orders projection includes only the fields the My Orders row renders. No extra index was added for admin pagination or status/type; those scans are the documented tradeoff.

### E) Connection chain

`Load more (templates/app.html:80, static/js/app.js:127-129) -> GET /api/listings/nearby?page=2&limit=20 -> routes/listings.py:62 nearby_listings -> parse_pagination (utils/pagination.py:22-25) -> $geoNear + $skip + $limit + $project -> serialize_doc -> render rows with textContent`.

### F) Demo: 3 steps

1. Run `python explain_nearby.py`; confirm the index name is `location_2dsphere` and `nReturned` is the 20-row page limit.
2. Run a read-only explain for `db.orders.find({'buyer_id': ...}).sort('created_at', -1).limit(20)`; the current output is `buyer_id_1_created_at_-1`, `1` examined, `1` returned, `0 ms`.
3. Open My orders after creating a few orders and press Load more; the requests contain `page=1`, `page=2`, `limit=20`, and the UI shows a bounded page rather than all orders.

## 4. Aggregation

**A) What it is.** Aggregation is MongoDB's pipeline language for filtering, sorting, grouping, joining, and shaping data on the server. FoodBridge uses it for geospatial nearby search, one admin statistics request, and the one-off order backfill.

### B) Backend: every aggregation location

- `routes/listings.py:99-126` in `nearby_listings` builds the nearby aggregation: `$geoNear` at `101-107` (near point, `distanceField`, 10,000 m maximum, query filter, spherical), `$sort` by distance at `109`, `$skip`/`$limit` at `110-111`, and `$project` at `112-124`. The aggregate is executed at `126`.
- `routes/admin.py:100-170` in `stats` builds one admin pipeline. The order `$lookup` is at `102-107`; the single `$facet` at `110` contains `listing_counts` (`111-118`), `order_totals` (`119-133`), `top_donors` (`134-149`), and `daily_listings` (`150-165`). Execution is `db.listings.aggregate(pipeline)` at `170`.
- `routes/admin.py:171-199` in `stats` shapes the facet result into `listings.by_type`, `listings.by_status`, `orders.total`, `orders.revenue`, `top_donors`, and the zero-filled seven-day `listings_per_day` series. The cache write is `routes/admin.py:200`.
- `backfill.py:28-55` in `main` performs the one-off migration aggregation for old orders: listing `$lookup` at `31-36`, seller `$lookup` at `40-45`, projection at `48`, and `orders.aggregate` at `55`; bulk writes are at `75-80`.
- `explain_nearby.py:30-62` reconstructs the nearby pipeline and executes MongoDB `explain` with `executionStats`; output formatting is `explain_nearby.py:63-71`.

Representative excerpts:

```python
# routes/listings.py:101-107
{'$geoNear': {
    'near': {'type': 'Point', 'coordinates': [lng, lat]},
    'distanceField': 'distanceMeters', 'maxDistance': 10000,
    'query': query, 'spherical': True,
}}
```

```python
# routes/admin.py:110-118
{'$facet': {
    'listing_counts': [{'$group': {
        '_id': {'type': '$type', 'status': '$status'},
        'count': {'$sum': 1},
    }}],
```

The `$facet` sub-pipelines are fed from the same `$lookup`ed listing documents. `order_totals` is `{'$size': '$_orders'}` and `{'$sum': '$_orders.total_price'}` (`routes/admin.py:121-131`); `top_donors` groups donate listings by `owner_id`, sorts, limits to 5, `$lookup`s `users`, unwinds the user, and projects only `name` (`routes/admin.py:134-149`); `daily_listings` filters the last seven days and groups by UTC `%Y-%m-%d` (`routes/admin.py:150-165`). The Python zero-fill loop is `routes/admin.py:182-189`.

### C) Frontend: what the user sees

- Nearby: `static/js/app.js:304-362` calls `/api/listings/nearby`; `buildListingRow` at `364-411` creates each row with `textContent` for title, type tag, location label, distance, stock, and expiry. A successful aggregation produces the Nearby rows; an empty result produces “Nothing within 10 km yet. Be the first to post.” (`app.js:336-340`); an error produces an inline retry state and toast (`app.js:348-357`).
- Admin stats: `static/js/app.js:942-960` calls `/api/admin/stats` when the Admin tab is activated (`app.js:169-205`). `statCard` renders the four count cards (`app.js:929-940`), `renderChart` renders the seven-day div bar chart from `listings_per_day` (`app.js:962-981`), and `renderDonors` renders the top five names or an empty message (`app.js:983-1002`). A failed request shows an inline stats error and toast (`app.js:956-958`).
- No frontend aggregation is performed over server data; the browser only renders the response. All server-provided strings are inserted with `textContent`/`createElement`.

### D) Database: collections, fields, indexes

| Pipeline | Collections / fields | Index |
|---|---|---|
| Nearby | `listings.location`, `status`, `type`, `title`, `price`, `qty_left`, `expires_at` | `location_2dsphere` |
| Admin stats | `listings.type`, `status`, `owner_id`, `created_at`; `orders.listing_id`, `total_price`; `users._id`, `name` | No dedicated admin index; `listings._id_` is implicit; `orders.listing_id` is not indexed |
| Backfill | `orders.listing_id`, `orders._id`; `listings.*`; `users._id/name` | `_id_` point lookups only |

The admin stats `$lookup` starts at `listings`, so an order whose listing has been deleted is not included in the totals/revenue facet. This is correct for the current “stats over existing listings” design but is called out as a partial item.

### E) Connection chain

`Nearby filter/search (static/js/app.js:304-347) -> GET /api/listings/nearby -> routes/listings.py:62 -> $geoNear -> $sort/$skip/$limit/$project -> JSON -> buildListingRow (app.js:364-411)`.

### F) Demo: 3 steps

1. Seed or use the current listings, open `/`, allow location, and confirm the Nearby list shows rows ordered by distance; each row contains `distanceMeters` converted to km by `formatDistance` (`static/js/api.js:223-232`).
2. Log in as an admin, open Admin: the single `/api/admin/stats` request returns listing counts, order totals/revenue, top five donor names, and seven daily bars; the chart has a zero-height/3px minimum bar for days with no listings (`app.js:964-979`).
3. Run `python explain_nearby.py`; the current result is `location_2dsphere`, 85 docs examined, 20 returned, 5 ms. In Compass, compare the stats cards with `db.listings.group`/`count` on a few documents: the `$facet` response should match.

## 5. Transactions

**A) What it is.** A transaction makes the listing stock change and the order insert commit or roll back together. Because transactions require a replica set or mongos, FoodBridge detects support at startup and has an atomic update plus compensating rollback for a standalone MongoDB.

### B) Backend: detection and both paths

- `db_setup.py:18-20` `detect_transaction_support`: reads MongoDB `hello`; true when `setName` exists (replica set) or `msg == 'isdbgrid'` (mongos).
- `db_setup.py:23-48` `init_db`: initializes `transactions_supported=False` at `27`, pings at `30`, creates indexes at `37`, and sets the detected boolean at `44`.
- `routes/orders.py:69-94` `create_order` dispatches based on `current_app.extensions.get('transactions_supported')`; both branches return a 409 `CONFLICT` when the conditional claim returns `None`.
- `routes/orders.py:156-191` `_create_order_with_transaction`: opens `db.client.start_session()` at `167`, starts `session.start_transaction()` at `168`, calls `find_one_and_update` with `session=session` at `169-175`, inserts the order with the same session at `180`, and changes a zero-stock listing to `sold_out` at `183-188`.
- `routes/orders.py:194-233` `_create_order_atomic` is the standalone path. It first performs the same conditional `find_one_and_update` without a session at `204-209`; if it matched, it inserts the order at `216`, updates status to `sold_out` at `220-224`, and on `PyMongoError` deletes an already-inserted order and restores stock/status at `225-232`.
- `routes/orders.py:20-21` defines `OrderConflict`; the transaction branch catches it at `190-191` and returns `None` so the route emits 409 at `80-81`.
- `routes/orders.py:54-67` builds the conditional stock filter and the snapshot projection before either path; the stock claim is never a read-then-write.

```python
# db_setup.py:18-20
def detect_transaction_support(client):
    hello = client.admin.command('hello')
    return bool(hello.get('setName') or hello.get('msg') == 'isdbgrid')
```

```python
with db.client.start_session() as session:
    with session.start_transaction():
        updated = db.listings.find_one_and_update(
            order_filter, quantity_update, projection=projection,
            return_document=ReturnDocument.AFTER, session=session)
```

```python
except PyMongoError:
    if inserted_id is not None:
        db.orders.delete_one({'_id': inserted_id})
    db.listings.update_one(
        {'_id': updated['_id']},
        {'$inc': {'qty_left': qty}, '$set': {'status': 'active'}})
```

### C) Frontend: where this path is triggered

- `templates/app.html:255-269` contains the order dialog and `order-submit` button. `static/js/app.js:413-426` opens it from the Get/Buy button; `static/js/app.js:428-470` submits `POST /api/orders` with `{listing_id, qty}`.
- The button is disabled and labeled “Confirming...” while the request is in flight (`app.js:446`, `api.js:160-176`), preventing double submission. The dialog quantity is capped at the displayed `qty_left` (`app.js:420-421`), but the backend remains authoritative.
- Success: the dialog closes, the toast names the quantity and pickup label, and Nearby reloads (`app.js:452-459`). A 409 removes/closes the dialog and refreshes the list with “Those portions were just taken” (`app.js:460-464`). A 422 shows the qty field error; other failures use a toast (`app.js:465-469`). There is no transaction-specific UI, which is correct: the API hides the deployment detail.

### D) Database: collections, fields, indexes

| Collection | Fields involved | Index / access |
|---|---|---|
| `listings` | `_id`, `status`, `qty_left`, `owner_id`, `price`, `title`, `type`, `location` | `_id_` point update; geospatial index is not used here |
| `orders` | inserted snapshot: `listing_id`, `buyer_id`, `seller_id`, `qty`, `total_price`, `status`, `created_at`, title/type/price/location/seller_name | `_id_` and buyer/date index |
| `users` | seller name lookup only | `_id_` |

### E) Connection chain

`Confirm order (templates/app.html:255-269, static/js/app.js:428-458) -> POST /api/orders -> routes/orders.py:24 create_order -> OrderCreate -> find_one_and_update({status:'active', qty_left >= qty}) -> transaction path or compensating atomic path -> order insert -> 201 order snapshot -> toast + Nearby reload`.

### F) Demo: 3 steps

1. Run `db.adminCommand({hello: 1})` or inspect `/health`; this local standalone server reports `transactions_supported: false`, so the fallback at `routes/orders.py:194-233` is the active path.
2. Buy one portion as a second user with normal stock: the request returns `201`, the order document exists, and `listings.qty_left` decreases by exactly the order quantity.
3. In a throwaway test, monkeypatch `orders.insert_one` to raise `PyMongoError` during `_create_order_atomic`; the catch at `routes/orders.py:225-231` deletes any inserted order and restores `qty_left`/`status`. On a replica set, start MongoDB with replica-set support and repeat step 2; `transactions_supported` becomes true and the session path at `156-191` runs.

## 6. Concurrency

**A) What it is.** Concurrency control prevents two buyers from taking the same remaining portions when requests arrive at the same time. FoodBridge makes stock consumption one conditional MongoDB update, so the database decides which request wins.

### B) Backend: the atomic claim and transitions

- `routes/orders.py:54-58` builds the authoritative filter: matching `_id`, `status: 'active'`, and `qty_left >= requested qty`.
- `routes/orders.py:59` decrements the matching document with `{'$inc': {'qty_left': -data.qty}}`. The conditional filter and increment execute as one MongoDB atomic operation.
- `routes/orders.py:169-175` performs the same conditional update inside a transaction when supported; `return_document=ReturnDocument.AFTER` returns the post-decrement document.
- `routes/orders.py:204-209` performs the standalone atomic update. If no document matches, `updated is None` and the route returns 409 (`routes/orders.py:210-211`, then `93-94`).
- `routes/orders.py:183-188` and `routes/orders.py:220-224` change the listing to `sold_out` only when the post-update `qty_left` is exactly zero.
- `routes/orders.py:100-122` builds the order from the returned document, not a second racy listing read; `routes/orders.py:50-51` gets the seller name once before the claim.
- `routes/orders.py:46-48` rejects a buyer whose `buyer_id` equals the listing's `owner_id` before any stock change.

```python
order_filter = {
    '_id': listing_id,
    'status': 'active',
    'qty_left': {'$gte': data.qty},
}
quantity_update = {'$inc': {'qty_left': -data.qty}}
```

```python
updated = db.listings.find_one_and_update(
    order_filter, quantity_update, projection=projection,
    return_document=ReturnDocument.AFTER)
if updated is None:
    return None
```

MongoDB serializes competing updates to the same document. A request whose `qty_left >= qty` is no longer true after another request wins cannot match the filter; it gets `None` and then HTTP 409. This is stronger than checking the quantity in the UI because the UI snapshot can be stale.

### C) Frontend: where the user races

- The Get/Buy button is created per row in `static/js/app.js:400-407`; clicking it opens the order dialog through `openOrderDialog` (`app.js:413-426`).
- `submitOrder` (`app.js:428-470`) validates the requested quantity against the last-rendered `qty_left` only as a UX shortcut; the server repeats the check atomically.
- The confirm button is disabled while the request is pending (`app.js:446`), and the dialog is closed on success (`app.js:452-453`). A 409 closes the dialog, tells the user the portions were just taken, and reloads Nearby (`app.js:461-464`). The user never sees a negative stock value.

### D) Database: collections, fields, indexes

| Collection | Fields | Index / reason |
|---|---|---|
| `listings` | `_id`, `status`, `qty_left` | `_id_` point update; no separate status/stock index is needed because the update targets one listing |
| `orders` | `listing_id`, `buyer_id`, `seller_id`, `qty`, `total_price`, snapshot fields | `buyer_id_1_created_at_-1` for My Orders |
| `users` | `owner_id` lookup, seller name | `_id_` |

### E) Connection chain

`Get/Buy button (static/js/app.js:400-407) -> order dialog -> submitOrder (app.js:428-458) -> POST /api/orders -> routes/orders.py:24 create_order -> OrderCreate -> atomic find_one_and_update (orders.py:169-175 or 204-209) -> qty_left decrement -> order insert -> 201 snapshot or 409 -> toast + Nearby reload`.

### F) Demo: 3 steps

1. Create a listing with `qty: 5`, `qty_left: 5`, and `status: "active"`; fire 20 concurrent one-unit buys with 20 threads. The recorded project result is exactly 5 successes, 15 conflicts (409), and final `qty_left: 0`; it must never be negative.
2. Repeat with `qty: 3` and 10 concurrent buyers: exactly 3 successes, 7 conflicts, final `qty_left: 0`.
3. Try two buyers requesting 3 units each against stock 5: exactly one request can claim 3, the other receives 409, and the successful order count equals the units removed.

## 7. Access control

**A) What it is.** Access control proves who the caller is, what role they have, and whether they own the object they are changing. Authentication uses bcrypt plus a short-lived JWT; authorization uses database-backed decorators and owner checks on every protected route.

### B) Backend: authentication, JWT, RBAC, owner checks

- `utils/auth.py:14-15` `hash_password`: bcrypt with a fresh salt. `utils/auth.py:18-22` `verify_password`: returns false for malformed hashes instead of leaking an exception.
- `config.py:44-46` reads `JWT_SECRET` and `JWT_EXPIRY_SECONDS` (default 3600 seconds = 1 hour). `app.py:67-75` refuses to start with a missing/default placeholder secret.
- `utils/auth.py:25-34` `create_access_token`: HS256 payload contains `sub` (user ObjectId string), `role`, `iat`, and `exp`.
- `utils/auth.py:51-69` `_current_user_from_request`: parses `Authorization: Bearer <token>`, requires `sub` and `exp`, decodes with the configured secret, and returns `None` for missing/malformed/expired/wrong-signature tokens.
- `utils/auth.py:71-76` reloads the user from `users` with `password_hash` excluded and rejects a missing or inactive account. This means a deactivated user's still-valid JWT is rejected.
- `utils/auth.py:79-86` `login_required`: returns 401 `UNAUTHORIZED` when the request has no valid active user.
- `utils/auth.py:89-100` `roles_required(*roles)`: first authenticates, then returns 403 `FORBIDDEN` when the DB user's role is not in the allowed roles.
- `utils/auth.py:37-48` `public_user`: returns id, name, email, role, is_active, created_at, bio, avatar, and location, but never `password_hash`.
- `routes/auth.py:38-45` register hardcodes `role: 'user'`; `UserCreate` also rejects an extra `role` because of `schemas.py:64-65`.
- `routes/auth.py:67-73` login checks inactive status and bcrypt, then returns the generic “Invalid credentials.” for either a missing user or bad password.
- `routes/auth.py:120-121` profile update is scoped to `g.current_user['_id']`; the response is rebuilt from a projection without `password_hash`.
- `routes/listings.py:145-151` delete first loads `owner_id`, then allows only an owner or an admin; `routes/orders.py:46-48` rejects buying one's own listing.
- `routes/admin.py:75-76` blocks an admin from deactivating their own account; admin endpoints are protected at `routes/admin.py:19-20`, `54-55`, and `86-87`.
- `routes/ai.py:149-151` and `routes/ai.py:182-184` require a logged-in user and use a per-user rate-limit key.
- `create_admin.py:33-40` is the only creation path that writes `role: 'admin'`; it hashes the password and checks duplicate email first at `create_admin.py:29-31`.
- `errors.py:56-68` adds `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: no-referrer`, a geolocation permissions policy, and `Cache-Control: no-store` for JSON. CORS is not enabled anywhere in the app.

```python
payload = {'sub': str(user['_id']), 'role': user['role'],
           'iat': now, 'exp': now + timedelta(seconds=expiry)}
return jwt.encode(payload, current_app.config['JWT_SECRET'], algorithm='HS256')
```

```python
user = _current_user_from_request()
if user is None:
    return api_error('UNAUTHORIZED', 'Authentication required.', 401)
if user.get('role') not in roles:
    return api_error('FORBIDDEN', 'You do not have permission.', 403)
return view(*args, **kwargs)
```

```python
# routes/listings.py:149-151
user = g.current_user
if user.get('role') != 'admin' and listing['owner_id'] != user['_id']:
    return api_error('FORBIDDEN', 'You do not have permission.', 403)
```

### C) Frontend: hiding admin features and handling auth failures

- `static/js/api.js:4` stores the token key; `api.js:15-25` gets/sets/clears localStorage; `api.js:32-36` adds `Authorization: Bearer <token>` to every API request.
- `api.js:64-69` clears the token and redirects to `/login` on a 401. `api.js:326-341` `requireAuth()` performs `GET /api/auth/me` on page load and redirects if the token is absent or invalid.
- `login.js:11` and `signup.js:12` redirect an already-authenticated visitor to `/`; `signup.js:95-102` logs in after registration and saves the JWT.
- `app.js:1104-1122` is the main-page guard: it binds controls, calls `requireAuth`, sets the name/avatar, and hides the Admin tab with `els.tabAdmin.hidden = user.role !== 'admin'`. The HTML starts with the tab hidden at `templates/app.html:19`.
- `app.js:185-188` also blocks direct activation of the Admin tab; `app.js:942-945` and `app.js:1004-1007` return early if the current user is not an admin. These are UX guards only: the server still enforces the admin role at `routes/admin.py:19-20`, `54-55`, and `86-87`.
- `app.js:106-109` logout only clears the local token and returns to `/login`. The backend remains the authority; a valid unexpired JWT is not revoked by this action.
- The profile page has its own client guard at `static/js/profile.js:269-278`; the API calls it makes are still covered by `login_required` and the profile route's ownership check.

### D) Database: collections, fields, indexes

| Collection | Fields involved | Purpose |
|---|---|---|
| `users` | `_id`, `email`, `password_hash`, `role`, `is_active` | bcrypt verification, role authorization, active-account reload; `email_1` unique prevents duplicate accounts |
| `listings` | `owner_id` | owner-or-admin delete check and ownership check for orders |
| `orders` | `buyer_id`, `seller_id` | buyer history and order ownership; no password or token data is stored |
| JWT | Not stored in MongoDB | stateless bearer token carrying `sub`, `role`, `iat`, `exp` |

### E) Connection chain

`Login form (templates/login.html:33, static/js/login.js:56) -> POST /api/auth/login -> routes/auth.py:55 login -> UserLogin -> users.find_one(email) -> bcrypt verify -> create_access_token -> JSON token + public user -> localStorage -> Authorization Bearer on later calls -> login_required/roles_required reload the active DB user -> protected route`.

### F) Demo: 3 steps

1. Call `/api/auth/me` or `/api/orders/mine` with no token: both return `401` in `{"error":{"code":"UNAUTHORIZED",...}}`. Call it with a malformed/expired token: also `401`.
2. Log in as a normal user and call `/api/admin/users` and `/api/admin/stats`: both return `403`. Log in as an admin or use `python create_admin.py <email> <password>`: both return `200`, and the Admin tab becomes visible at `app.js:1122`.
3. Have user A try to delete user B's listing: `403`; have the owner delete it: `200`; have an admin delete any listing: `200`. Try to buy your own listing: `403`. Deactivate a user and reuse their still-unexpired token: `401`. Register with a `role` field: `422`, and inspect every response for the absence of `password_hash`.

## 8. Handling large data

**A) What it is.** FoodBridge keeps large-data behavior predictable with seeded volume, bounded pagination, field projections, short-lived caches, and rate limits. The goal is a usable lab demo with tens of thousands of listings without returning the collection in one response.

### B) Backend: seed, pagination, projection, cache, limits

**Seed data.** `seed.py:102-108` defines defaults `--lat 31.5204`, `--lng 74.3587`, `--count 50000`, and `--clear`. `seed.py:52-58` generates random points within roughly 15 km; `seed.py:61-75` creates/reuses `seed@foodbridge.local` with a bcrypt hash; `seed.py:78-99` builds listings with donate price 0 or sell price 50–1500, qty 1–20, `qty_left=qty`, active status, a Lahore-area label, a random creation time in the last 7 days, expiry 1–72 hours ahead, and `seed: true`. `seed.py:119-123` clears only seed listings; `seed.py:127-137` inserts in batches of 5,000, with a final partial batch.

```python
for _ in range(args.count):
    batch.append(build_listing(owner_id, args.lat, args.lng, now))
    if len(batch) == 5000:
        db.listings.insert_many(batch, ordered=False)
        inserted += len(batch)
        batch.clear()
```

**Pagination.** The shared helper is `utils/pagination.py:4-5` (default 20, max 50), `22-25` (parse and cap), and `28-35` (metadata). Nearby applies it at `routes/listings.py:79-85, 109-111`; orders at `routes/orders.py:239-245, 267`; admin users at `routes/admin.py:22-28, 42`.

**Projection.** Nearby returns only title/type/price/qty/location label+coordinates/expiry/distance at `routes/listings.py:112-124`. Orders returns the fields the My Orders cards need at `routes/orders.py:250-266`. Admin users omits `password_hash` at `routes/admin.py:32-42`. Login user reload omits `password_hash` at `utils/auth.py:71`.

**Cache.** `config.py:52-55` selects `SimpleCache`, sets the default timeout, and defaults the rate limiter to `memory://` / 200 requests per hour. Nearby builds a cache key with latitude/longitude rounded to three decimals plus filter/page/limit (`routes/listings.py:87-93`) and caches the response for 30 seconds (`routes/listings.py:132`). Admin stats checks and writes a 60-second cache at `routes/admin.py:89-91, 200`. Cache invalidation is explicit: listing create `routes/listings.py:58`, listing delete `routes/listings.py:154`, and order create `routes/orders.py:96` call `cache.clear()`.

**Request size and rate limits.** `config.py:51` sets `MAX_CONTENT_LENGTH` to 1 MiB by default. The global limiter default is `200 per hour` at `config.py:55`; limiter initialization is `extensions.py:10, 28`. Strict auth limits are at `routes/auth.py:22-23` (3/min register), `routes/auth.py:55-56` (5/min login), and `routes/auth.py:89-91` (10/min profile update). AI limits are 10/min per user at `routes/ai.py:149-151, 182-184`; `_rate_limit_key` safely uses the user id or remote address at `routes/ai.py:31-35`.

No route returns an unbounded document list: the only document `find()` calls are bounded by `.skip().limit()`; `count_documents` and the stats aggregate are the only collection-wide operations, and the aggregate is cached. The legacy `index.html` is not used by these routes.

### C) Frontend: large-data UX

- Nearby requests `limit=20` and uses Load more instead of requesting all results (`static/js/app.js:321-347`). It shows four skeleton rows while loading (`app.js:268-281, 314-317`), an empty state (`app.js:336-340`), and an inline retry state on error (`app.js:348-357`). The request URL includes the current filter and page.
- My Orders requests 20 rows, appends pages, and has an empty state plus an error state (`app.js:813-854`). It never renders a whole orders collection at once.
- Admin users requests 20 rows and disables previous/next at the boundaries (`app.js:1004-1043`); stats are a single cached server response rendered as four cards, a seven-column div chart, and donor lines (`app.js:929-1002`).
- All rendered server strings use `textContent`/`createElement`, not `innerHTML`; see the row builders at `app.js:364-411`, `860-925`, and `1046-1081`.
- Request buttons use `FB.setButtonLoading` (`static/js/api.js:160-176`), disabling them during a request to prevent duplicate submissions.

### D) Database: collections, fields, indexes

| Concern | Collection / field | Index or mechanism |
|---|---|---|
| Volume generation | `listings` with `seed: true`, random `location`, timestamps | batched `insert_many`; `location_2dsphere` |
| Nearby page | `listings.location`, `status`, `type`, `expires_at` | `location_2dsphere`; optional `status`/`type` query filter |
| Buyer history page | `orders.buyer_id`, `orders.created_at` | `buyer_id_1_created_at_-1` |
| Admin user page | `users.created_at` | no dedicated index; bounded scan/sort |
| TTL growth control | `listings.expires_at` | `expires_at_1` TTL |
| Cache | Flask `SimpleCache` keys `nearby:*` and `admin:stats:v1` | 30 s / 60 s TTL, explicit `cache.clear()` on writes |

The current database has 51,757 listings, 5 orders, and 4 users. The 50k seed is intentionally larger than a normal demo dataset so the nearby explain plan is meaningful.

### E) Connection chain

``Load more (templates/app.html:80, static/js/app.js:127-129) -> loadNearby(false) -> GET /api/listings/nearby?lat=..&lng=..&page=2&limit=20 -> routes/listings.py:62 nearby_listings -> parse_pagination -> cached $geoNear + $skip/$limit/$project -> JSON page -> append textContent rows``

### F) Demo: 3 steps

1. Run `python seed.py --count 50000` once (or `python seed.py --count 2000` for a quick check). The script reports the inserted count and elapsed time; `python seed.py --clear` deletes only `seed: true` listings.
2. Run `python explain_nearby.py`; the current read-only run reports `location_2dsphere`, 85 documents examined, 20 returned, 5 ms. This is the large-data proof for the nearby page.
3. Open `/` and page through Nearby, My orders, and Admin: each request carries `limit=20` (or the admin page limit), Load more/previous-next stay bounded, and repeating the same Nearby request within 30 seconds or Admin stats within 60 seconds is served from the cache. Exceeding a strict auth/AI limit returns 429 instead of doing more work.

