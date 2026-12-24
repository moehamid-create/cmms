# Technician mobile API (phase 1)

Contract between `server.js` and `public/tech.html` / `public/tech.js`.

## Common rules

- **Auth:** the same session cookie as the website.
  - Writes need the `X-CSRF-Token` header. The value comes from the `/api/login` response, or from `GET /api/csrf` after a page reload.
  - Accounts still on the default password get `403 {error:'PW_CHANGE'}` until they call `POST /api/password {current, next}`. `next` must be 6–200 characters.
- **Order id in URLs:** `:id` accepts either the internal id (`W…`) or the work-order number (`WO-2026-0012`). The WhatsApp link is `/tech#WO-2026-0012`.
- **Who sees what:**
  - `tech`: orders where `assigneeId` is the caller, or whose `teamId` is one of the caller's teams. Teams are found the same way as for the `tech` role in `/api/search`.
  - `supervisor`, `sitemgr`, `planner`, `engineer`: every order in the compounds listed in the user's `cmpIds`.
  - `admin`: every order.
  - `viewer`: may read but not write (`403 READONLY`).
  - Market roles (`owner`, `contractor`, `supplier`): `403 FORBIDDEN`.
  - An order outside the caller's scope gets `404 NOT_FOUND`, never `403`, so the API doesn't reveal that it exists.
- **Errors:** always `{error:'CODE'}`:
  - `400 BAD_INPUT`, plus a `field` naming the bad input
  - `401` not logged in
  - `403` as above
  - `404 NOT_FOUND`
  - `409 CONFLICT`: the state changed underneath; the client retries once
  - `409 FULL_CLOSE`
  - `409 ALREADY_CLOSED`
  - `429 TOO_MANY`
  - From the existing auth endpoints the app also calls:
    - `POST /api/login` → `429 LOCKED` (with `retryAfterSec`) after repeated wrong passwords for that account;
    - `POST /api/password` → `400 BAD_CURRENT` when the current password is wrong.
- **Every write:**
  - sets `w.updatedAt = Date.now()`;
  - adds an `audit` entry `{id, at, by, byId, role, action, entity:'wo', ref:w.no, details, compoundId}`;
  - runs inside `serialized()` with compare-and-swap `setState`.

## Shapes

The order summary returned by the list (`slim`):

```js
{ id, no, title, status /* open|inprog|wait|planned|closed */, priority /* low|normal|high|urgent */,
  dueDate /* 'YYYY-MM-DD' */, compoundId, compoundName, bname, assetName, unitCode, tenantName,
  source /* ''|'portal'|'tech'|... */, startedAt, closedAt, review /* ''|'pending'|... */,
  photoCount, updatedAt }
```

The full order (`detail`) is `slim` plus:

```js
{ desc, requester:{name, phone} | null,
  techNotes:[{text, by, at}],
  photos:[{id, tag /* before|during|after */, url, at, by}],
  closeNotes,
  canFinish /* boolean */,
  fullCloseReason /* null | 'pm' | 'checklist' | 'gauge' */ }
```

## Endpoints

| Method and path | Body | 200 response |
|---|---|---|
| `GET /api/tech/wos` | — | `{me:{id, name, role}, compounds:[{id, name}], wos:[slim]}`: open, in-progress, waiting and planned orders, plus orders closed in the last 7 days. Sorted by urgency, then due date. |
| `GET /api/tech/wos/:id` | — | `{wo: detail}` |
| `POST /api/tech/wos/:id/start` | `{}` | `{ok:true, wo: detail}`. `open`/`wait`/`planned` → `inprog`, and sets `startedAt` if it is empty. |
| `POST /api/tech/wos/:id/note` | `{text}` (1–1000 characters) | `{ok:true, wo}`. Appends to `w.techNotes`. |
| `POST /api/tech/wos/:id/photo` | `{url, tag}` | `{ok:true, wo}`. `url` must match `^/api/files/F[0-9a-f]+$` and come from `POST /api/uploads`. Stored in `w.photos` as `{id:'PH…', tag, d:url, n:'', at, by}`. At most 30 photos per order. |
| `POST /api/tech/wos/:id/finish` | `{notes}` (0–2000 characters) | `{ok:true, wo}`. Sets `status:'closed'`, `closedAt`, `startedAt` if empty, `closeNotes`, `review:'pending'`, `closedBy`. Refused with `409 FULL_CLOSE` plus a `reason` when the order has a `pmId`, a non-empty `checklist` or a `gaugeId`. Refused with `409 ALREADY_CLOSED` when it is already closed. |
| `POST /api/tech/requests` | `{compoundId, tenantName, unit, phone, details, photos:[url]}` | `{ok:true, id, no}`. Creates an order: `type:'fault'`, `source:'tech'`, `status:'open'`, assigned to the caller, `title` = the first line of `details` (up to 140 characters), `requester:{name, phone}`, `unitCode`. Adds a notification. |
| `GET /api/pulse?since=<ms>` | — | `{ver, now, items:[{id, no, title, source, priority, compoundId, at}]}`: orders with `source` `portal` or `tech` created after `since`, in the caller's scope, newest first, at most 20. |

## Uploading photos (existing endpoint)

`POST /api/uploads` with the JSON body `{data:'data:image/jpeg;base64,…', name, compoundId}` returns `{ok, id, url:'/api/files/F…'}`. The client resizes each image to at most 1600 px on the long side, as JPEG at quality 0.8, before uploading. `GET /api/files/F…` needs the session cookie, so `<img src>` works on the same origin.

## Tenant portal (public, no login)

`POST /api/public/requests` accepts, besides the text fields:

- `urgent: true`: creates the order with `priority:'urgent'` and a due date of tomorrow instead of 7 days. Its notification uses the key `urg:<compoundId>:<no>`, the same one the website generates for open urgent orders, so staff see one alert.
- `photos: ['data:image/jpeg;base64,…']`: at most 4, each at most 2 MB decoded. The type is read from the file's bytes; only JPEG, PNG and WebP are accepted, otherwise `400 BAD_PHOTO`. Stored in `w.photos` with `tag:'before'`, and readable only by signed-in staff.

Bodies under `/api/public` are limited to 12 MB.

## Notifications

Created by the server for a portal request and for a technician request. Pushed with `unshift` onto `data.notifs`:

```js
{ id:'N…', icon:'', text, tab:'wos', key:'', at, read:false, resolved:false, compoundId }
```

## Sessions

Sessions are written through to a `sessions` table, so they survive a server restart. The rules don't change: 12 h TTL, `mustChange`, and logout deletes the session.

When an admin save through `POST /api/state` changes a user's role or password, or removes the user, every open session of that user is deleted (memory and table), so the phone gets `401` and shows the login screen. The admin's own current session is kept. Re-sending the same password unchanged does not count as a change.

The tech app files (`/tech`, `tech.js`, `tech.webmanifest`, `tech-sw.js`, `request.html`) are served `Cache-Control: no-cache`, so phones pick up a new version on the next open instead of after the usual 1 h cache.

## Home-screen install

`tech.webmanifest` lists PNG icons (192, 512, and 512 maskable) plus the SVG, and `tech-sw.js` is a service worker scoped to `/tech` only. It is network-first: the stored copy of the app's screens is used only when the network fails, and it never stores `/api/*` responses (orders, photos, session). With no network at startup the app shows "can't reach the server" with a retry button, which also runs automatically when the phone comes back online, instead of the login form.
