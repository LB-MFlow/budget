// Budget pending inbox: a tiny private drop box per phone.
// The iPhone Shortcut drops each card tap here in the background; the app collects and deletes them.
// Stores ONLY the amount text, merchant text and time. No accounts, no bank data, no logs.
import { DurableObject } from 'cloudflare:workers';

const KEY_RE = /^[A-Za-z0-9_-]{22,64}$/;   // random per-user secret (>=128 bits)
const WEEK = 7 * 864e5;
const MAX_ITEMS = 200;                       // per inbox
const MAX_ADDS_PER_HOUR = 60;                // per inbox
const clean = (s, n) => String(s ?? '').replace(/[\u0000-\u001f\u007f<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, n);

// Merchant is usually last and may hold an unencoded "&" (e.g. M&S): take the raw tail after merchant=
function readParams(url) {
  const p = url.searchParams, raw = url.search.match(/[?&]merchant=(.*)$/);
  let merchant = p.get('merchant') || '';
  if (raw && !/[?&](amount|k)=/.test(raw[1])) { try { merchant = decodeURIComponent(raw[1].replace(/\+/g, ' ')); } catch { merchant = raw[1]; } }
  return { amount: p.get('amount') || '', merchant };
}

function cors(req, env) {
  const o = req.headers.get('Origin') || '', ok = (env.ALLOWED_ORIGINS || '').split(',').map(s => s.trim()).includes(o);
  return ok ? { 'Access-Control-Allow-Origin': o, 'Access-Control-Allow-Methods': 'GET,POST,OPTIONS', 'Access-Control-Allow-Headers': 'Content-Type', 'Access-Control-Max-Age': '86400', Vary: 'Origin' } : { Vary: 'Origin' };
}
const reply = (body, status, h) => new Response(typeof body === 'string' ? body : JSON.stringify(body), {
  status, headers: { 'Content-Type': typeof body === 'string' ? 'text/plain; charset=utf-8' : 'application/json', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', ...h },
});

export default {
  async fetch(req, env) {
    const url = new URL(req.url), h = cors(req, env);
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: h });
    // Routes: /i/<key>/add  (Shortcut, GET or POST)   /i/<key>  (app: list)   /i/<key>/ack  (app: delete collected)
    const m = url.pathname.match(/^\/i\/([^/]+)(?:\/(add|ack))?\/?$/);
    if (!m) return reply(url.pathname === '/' ? 'Budget inbox is running.' : 'Not found', url.pathname === '/' ? 200 : 404, h);
    const [, key, action] = m;
    if (!KEY_RE.test(key)) return reply('Bad key', 400, h);
    const box = env.INBOX.get(env.INBOX.idFromName(key));

    if (action === 'add') {
      let { amount, merchant } = readParams(url);
      if (req.method === 'POST') {
        const t = (await req.text()).slice(0, 2000);
        try { const j = JSON.parse(t); amount = j.amount ?? amount; merchant = j.merchant ?? merchant; }
        catch { const f = new URLSearchParams(t); amount = f.get('amount') ?? amount; merchant = f.get('merchant') ?? merchant; }
      }
      amount = clean(amount, 32); merchant = clean(merchant, 100);
      if (!/\d/.test(amount)) return reply('Missing amount', 400, h);
      const r = await box.add(amount, merchant);
      return reply(r.ok ? 'Saved' : r.why, r.ok ? 200 : 429, h);
    }
    // Reading and deleting is only for the app (browser requests from the allowed origin).
    if (!h['Access-Control-Allow-Origin']) return reply('Forbidden', 403, h);
    if (action === 'ack' && req.method === 'POST') {
      let ids = [];
      try { ids = JSON.parse((await req.text()).slice(0, 20000)).ids || []; } catch {}
      ids = ids.filter(x => Number.isInteger(x)).slice(0, MAX_ITEMS);
      return reply({ deleted: await box.ack(ids) }, 200, h);
    }
    if (!action && req.method === 'GET') return reply({ items: await box.list() }, 200, h);
    return reply('Method not allowed', 405, h);
  },
};

export class Inbox extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.sql = ctx.storage.sql;
  }
  prune() { this.sql.exec('CREATE TABLE IF NOT EXISTS items (id INTEGER PRIMARY KEY AUTOINCREMENT, amount TEXT NOT NULL, merchant TEXT NOT NULL, at INTEGER NOT NULL)'); this.sql.exec('DELETE FROM items WHERE at < ?', Date.now() - WEEK); }
  async add(amount, merchant) {
    this.prune();
    const now = Date.now();
    const { n } = this.sql.exec('SELECT COUNT(*) AS n FROM items').one();
    if (n >= MAX_ITEMS) return { ok: false, why: 'Inbox full' };
    const { r } = this.sql.exec('SELECT COUNT(*) AS r FROM items WHERE at > ?', now - 36e5).one();
    if (r >= MAX_ADDS_PER_HOUR) return { ok: false, why: 'Too many payments this hour' };
    // Same tap sent twice within 60s (Shortcut retry) counts once
    const dup = this.sql.exec('SELECT id FROM items WHERE amount = ? AND merchant = ? AND at > ?', amount, merchant, now - 6e4).toArray();
    if (!dup.length) this.sql.exec('INSERT INTO items (amount, merchant, at) VALUES (?, ?, ?)', amount, merchant, now);
    await this.ctx.storage.setAlarm(now + WEEK + 6e4);
    return { ok: true };
  }
  async list() { this.prune(); return this.sql.exec('SELECT id, amount, merchant, at FROM items ORDER BY at').toArray(); }
  async ack(ids) {
    this.prune();
    for (const id of ids) this.sql.exec('DELETE FROM items WHERE id = ?', id);
    this.prune();
    const { n } = this.sql.exec('SELECT COUNT(*) AS n FROM items').one();
    if (!n) await this.ctx.storage.deleteAlarm();
    return ids.length;
  }
  async alarm() {
    this.prune();
    const { n } = this.sql.exec('SELECT COUNT(*) AS n FROM items').one();
    if (n) await this.ctx.storage.setAlarm(Date.now() + WEEK);
  }
}
