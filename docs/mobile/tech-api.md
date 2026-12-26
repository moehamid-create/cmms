# Phone app: server contract

What `public/app.js` and `public/app-sw.js` (served at `/app`) expect from `mobile.js`, `push.js`, `push-events.js` and `server.js`. The Android package in `android/` only opens `/app`, so there is no second API.

## Sign-in

| | Website | Phone app |
|---|---|---|
| Cookie | `cmms_session`, 12 h | `cmms_app`, 30 days, renewed once a day while the app is used |
| Marker | none | every request carries `X-App: 1` |

- Both cookies can live in the same browser. Signing in on the website never shortens the app session.
- Writes need `X-CSRF-Token`. It comes from `POST /api/login`, `GET /api/tech/sync` or `GET /api/csrf`.
- An account still on the default password gets `403 PW_CHANGE` until `POST /api/password {current, next}`.
- Changing a password, a role, or removing a user ends that user's other sessions on every device.
- `POST /api/tech/web` turns an app session into a website session, for "Open the full website". If somebody else is signed in to the website in that browser the answer is `409 OTHER_USER` with their `name`; the app asks, then repeats with `{force:true}`.
- While the database is still waking up every `/api` request answers `503 {error:'DB'}`, never `401`: the phone keeps working from its own copy and nobody is asked to sign in again.

## Who can use it

`admin`, `engineer`, `sitemgr`, `supervisor`, `planner`, `tech`, `viewer`. Other roles get `403 ROLE` and the app sends them to the website.

- `tech`: orders assigned to them or to one of their teams. No cost figures.
- `admin`: every compound. Everyone else: the compounds in `cmpIds`.
- An order outside the caller's scope answers `404`, never `403`, so the API does not reveal that it exists.

## Reading

| Request | Answer |
|---|---|
| `GET /api/tech/sync?ver=` | Everything the app keeps on the phone: `{ver, build, push, csrf, me, set, compounds, buildings, units, assets, inv, users, teams, prs, wos}`, or `{same:true, build, push}` when `ver` is current. Closed orders are `slim` and only recent ones are included. |
| `GET /api/tech/wos?q=` | Search on the server, for orders that are not on the phone. |
| `GET /api/tech/wos/:no` | One full order and its history: `{wo, log:[{at, by, k, d}]}`. |
| `GET /api/tech/wos/:no/photos/:pid` | A photo stored inside the order itself (older orders). New ones are `/api/files/F…`. |
| `GET /api/tech/place?c=&b=` | A villa's page: `{total, wos, spend, residents}`. |
| `GET /api/pulse` | For the open website: what changed since the last look. |

`build` is a fingerprint of the app's files. When it changes the app updates itself.

## Writing: one endpoint

`POST /api/tech/act {cid, no, act, ago, day, …}`

- `cid` is made on the phone. The same `cid` sent twice is applied once, so a lost answer can always be repeated.
- `ago` is how many milliseconds before sending the user pressed the button, and `day` is the date on the phone. The server uses its own clock minus `ago`.
- Orders are named by `no`, because old orders have no `id`.
- The rules are in `public/wo-acts.js` and run in both places: the phone shows the result at once, and the server decides.

| `act` | Extra fields |
|---|---|
| `new` | `compoundId, placeId, placeText, title, desc, priority, photos, assign` |
| `start`, `resume`, `claim`, `approve`, `review` | none |
| `timer` | `on` |
| `wait`, `note`, `reject`, `return` | `text` |
| `photo` / `unphoto` | `photos:[{d, tag}]` / `pid` |
| `assign` | `kind` (`u`, `t` or empty), `id` |
| `place` / `priority` | `placeId` / `priority` |
| `close` | `notes, photos, checklist, parts, meter, gauge, assetUp, cost, followUp` |
| `pr` | `pr, ok` |

Answer: `{ok, wo, same?, follow?, other?, reopened?}`. A refusal is `{error, …}` with the reason (`ALREADY_CLOSED` or `TAKEN` with `by`, `STATE`, `FORBIDDEN`, `NOTES`, `PHOTO_AFTER`, `CHECKLIST` with `items`, `STOCK`, …). The app keeps a refused change in "Not sent yet" with the text the user wrote.

Photos are uploaded first with `POST /api/uploads` (raw image body), then named by their `/api/files/F…` address.

## Notifications

Web Push written in `push.js` (RFC 8291 and 8292, no library). The key pair is made on first use and kept in the database, encrypted when the server has a fixed secret (`AI_KEY_SECRET` or `SESSION_SECRET`) and as it is otherwise. It must not change: phones would stay silent until each one opens the app again. So a failed read answers `500` and never makes a new pair.

- `GET /api/tech/push` → `{key}`. `POST /api/tech/push {sub, lang, test}` adds this phone, `{off: endpoint}` removes it.
- `push-events.js` compares the orders before and after every save, whether it came from the app, the website or a resident. It decides who is told: the assignee, the team, the managers of that compound. The person who made the change is never notified.
- A phone whose delivery service answers `403`, `404` or `410` is forgotten, and signing out removes it. `push` in the next sync answer is then `false`, and an app with notifications turned on signs up again by itself. One session keeps one phone: a new subscription replaces the old one.
- With `test:true` the answer is `{ok, gone}`. `gone` means the subscription was already dead; the app makes a new one and tries once more.

## On the phone

- `app-sw.js` opens the app from the phone and fetches a new copy when `build` changes. It never stores `/api/*` answers except photos.
- `app-queue.js` keeps the last data, unfinished forms and unsent changes in IndexedDB, separately for each user. Signing out deletes them.
- `/tech` (the old technician page) redirects to `/app`. `tech-sw.js` only removes the old page's worker.

## Residents (public, no login)

`POST /api/public/requests` accepts, besides the text fields, `urgent: true` and up to 4 `photos` (data URLs, JPEG, PNG or WebP, 2 MB each). Bodies under `/api/public` are limited to 12 MB.
