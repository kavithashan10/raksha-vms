// RAKSHA-VMS shared state API.
// GET  /api/db                      -> { hazards, vehicles, deliveries, config, storage }
// POST /api/db { op, col, id, data } -> op: "put" | "del" | "wipe"
// Storage: Upstash Redis (add it from the Vercel Marketplace) or, without it,
// this function's memory, which is lost whenever Vercel restarts the function.

const URL = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL;
const TOKEN = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN;
const COLS = ['hazards', 'vehicles', 'deliveries', 'config'];
const KEY = (col) => 'raksha:' + col;
const ID = /^[A-Za-z0-9_-]{1,100}$/;
const mem = globalThis.__raksha || (globalThis.__raksha = { hazards: {}, vehicles: {}, deliveries: {}, config: {} });

async function redis(cmds) {
  const r = await fetch(URL + '/pipeline', {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + TOKEN, 'Content-Type': 'application/json' },
    body: JSON.stringify(cmds)
  });
  if (!r.ok) throw new Error('Redis ' + r.status);
  const out = await r.json();
  const bad = out.find((x) => x.error);
  if (bad) throw new Error('Redis: ' + bad.error);
  return out.map((x) => x.result);
}

const parse = (s) => { try { return JSON.parse(s); } catch (e) { return null; } };
function fromHash(flat) {
  const o = {};
  for (let i = 0; i + 1 < (flat || []).length; i += 2) { const v = parse(flat[i + 1]); if (v && typeof v === 'object') o[flat[i]] = v; }
  return o;
}

async function readAll() {
  if (!URL || !TOKEN) return { ...mem, storage: 'memory' };
  const [h, v, d, c] = await redis([
    ['HGETALL', KEY('hazards')], ['HGETALL', KEY('vehicles')], ['HGETALL', KEY('deliveries')], ['HGETALL', KEY('config')]
  ]);
  return { hazards: fromHash(h), vehicles: fromHash(v), deliveries: fromHash(d), config: fromHash(c).main || {}, storage: 'redis' };
}

module.exports = async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  try {
    if (req.method === 'GET') {
      const all = await readAll();
      const now = Date.now();
      const stale = Object.keys(all.vehicles).filter((k) => now - (all.vehicles[k].at || 0) > 120000);
      for (const k of stale) delete all.vehicles[k];
      if (stale.length) {
        if (all.storage === 'redis') await redis([['HDEL', KEY('vehicles'), ...stale]]);
        else for (const k of stale) delete mem.vehicles[k];
      }
      if (all.storage === 'memory') all.config = mem.config.main || {};
      return res.status(200).json(all);
    }
    if (req.method !== 'POST') return res.status(405).json({ error: 'Use GET or POST' });

    const body = typeof req.body === 'string' ? parse(req.body) : req.body;
    if (!body || typeof body !== 'object') return res.status(400).json({ error: 'Send JSON' });
    const { op, col, id, data } = body;

    if (op === 'wipe') {
      if (URL && TOKEN) await redis(COLS.filter((c) => c !== 'config').map((c) => ['DEL', KEY(c)]));
      else { mem.hazards = {}; mem.vehicles = {}; mem.deliveries = {}; }
      return res.status(200).json({ ok: true });
    }
    if (!COLS.includes(col) || typeof id !== 'string' || !ID.test(id)) return res.status(400).json({ error: 'Bad collection or id' });

    if (op === 'put') {
      if (!data || typeof data !== 'object' || Array.isArray(data)) return res.status(400).json({ error: 'data must be an object' });
      const json = JSON.stringify(data);
      if (json.length > 20000) return res.status(413).json({ error: 'Too large' });
      if (URL && TOKEN) {
        const cmds = [['HSET', KEY(col), id, json]];
        if (col === 'deliveries') cmds.push(['HLEN', KEY(col)]);
        const out = await redis(cmds);
        if (col === 'deliveries' && out[1] > 2000) return res.status(507).json({ error: 'Storage is full: press Clear everything in Control centre.' });
      } else {
        if (col === 'deliveries' && Object.keys(mem.deliveries).length > 2000) return res.status(507).json({ error: 'Storage is full: press Clear everything in Control centre.' });
        mem[col][id] = data;
      }
      return res.status(200).json({ ok: true });
    }
    if (op === 'del') {
      if (URL && TOKEN) await redis([['HDEL', KEY(col), id]]);
      else delete mem[col][id];
      return res.status(200).json({ ok: true });
    }
    return res.status(400).json({ error: 'Unknown op' });
  } catch (e) {
    return res.status(500).json({ error: String(e.message || e).slice(0, 200) });
  }
};
