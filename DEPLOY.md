# Free secure deployment

## Render + Neon

Set these exact Render environment variables:

- `NODE_ENV=production`
- `DATABASE_URL`: Neon Postgres connection string
- `SESSION_SECRET`: random value of at least 32 characters
- `ALLOWED_ORIGINS`: comma-separated exact origins, or leave empty for same-origin only

Optional:

- `AI_KEY_SECRET`: optional secret used to encrypt each user's own AI key (falls back to `SESSION_SECRET`). Receipt reading with AI uses the key each user adds for themselves (the **AI** button at the bottom of the side menu: Claude, OpenAI or Gemini). The key is checked with the provider, stored encrypted, never sent back to the browser, and used only for receipts that user uploads, billed to that user's provider account. Users without a key keep the PDF text / OCR reading. Changing `AI_KEY_SECRET` or `SESSION_SECRET` makes saved keys unreadable, so users would have to enter them again.
- `RBAC_GUARD`: server-side write permissions per role on `POST /api/state`. `enforce` (default) drops changes to data outside the role's scope; `log` only writes `[rbac] would drop …` lines to the server log; `off` disables the check. `render.yaml` and `fly.toml` ship with `log` for a trial period: search the logs for `[rbac]`, and once real workflows produce no lines, remove the variable so it falls back to `enforce`. If Render manages env vars in the dashboard rather than from `render.yaml`, add `RBAC_GUARD=log` there too.

Without a `SESSION_SECRET` of at least 32 characters the server still starts, with a temporary secret that changes at every restart (a free server restarts whenever it wakes up). People stay signed in and phone notifications keep working, but each user's saved AI key is lost at the next restart, so set it. After first login (`admin / 1234`), change the password immediately from the Users screen — anyone with the default password can sign in until you do.

The app uses secure HttpOnly session cookies, CSRF headers for mutations, same-origin defaults, bounded JSON payloads, rate limits, strict browser security headers, and privacy-safe tenant tracking tokens.

For local Docker or Node use, SQLite remains available when `DATABASE_URL` is not set. Use a unique `SESSION_SECRET` outside production as well.
