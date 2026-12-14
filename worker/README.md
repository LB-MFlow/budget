# Budget inbox (Cloudflare Worker)

Private drop box so card taps are never lost when the app can't open.

- `GET|POST /i/<key>/add?amount=&merchant=` — called by the iPhone Shortcut (Get Contents of URL).
- `GET /i/<key>` — app lists pending items (CORS: app origin only).
- `POST /i/<key>/ack` `{"ids":[..]}` — app deletes collected items.

Stores only amount text, merchant text and time, one Durable Object (SQLite) per secret key.
Items expire after 7 days. Max 200 items and 60 adds/hour per key. Logs off.

Deploy: Cloudflare dashboard › Workers & Pages › Create › Import a repository › `budget`, root directory `worker`.
Every push to `main` redeploys. Local: `npm i && npx wrangler dev`.
