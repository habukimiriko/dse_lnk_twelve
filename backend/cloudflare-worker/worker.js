/**
 * Cloudflare Worker REST API backend (drop-in match for backend/server.js)
 *
 * Uses a single Cloudflare KV namespace binding `RECORDS_KV`.
 * Deploy with `wrangler deploy` -> gives a free HTTPS `*.workers.dev` URL
 * (no custom domain required). Paste that URL into `liuguolun/config.js`
 * and/or `xiaoyaoyou/config.js` as `apiBaseUrl`.
 */

const KV_KEY = "all_records_v1";

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, DELETE, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization"
};

function jsonResponse(payload, status = 200) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      ...CORS_HEADERS
    }
  });
}

async function readRecords(env) {
  const raw = await env.RECORDS_KV.get(KV_KEY);
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

async function writeRecords(env, records) {
  await env.RECORDS_KV.put(KV_KEY, JSON.stringify(records));
}

export default {
  async fetch(request, env) {
    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: CORS_HEADERS });
    }

    const url = new URL(request.url);
    const pathname = url.pathname.replace(/\/+$/, "") || "/";

    if (pathname === "/api/health" && request.method === "GET") {
      const records = await readRecords(env);
      return jsonResponse({ ok: true, backend: "cloudflare-worker", count: records.length, time: new Date().toISOString() });
    }

    if (pathname === "/api/records" && request.method === "GET") {
      const prose = url.searchParams.get("prose");
      let records = await readRecords(env);
      if (prose && prose !== "all") {
        records = records.filter((r) => r.proseId === prose);
      }
      return jsonResponse({ records });
    }

    if (pathname === "/api/records" && request.method === "POST") {
      try {
        const body = await request.json();
        const records = await readRecords(env);
        const id = body.id || `rec-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
        const entry = { ...body, id, savedAt: new Date().toISOString() };
        const idx = records.findIndex((r) => r.id === id);
        if (idx >= 0) records[idx] = entry;
        else records.unshift(entry);
        await writeRecords(env, records);
        return jsonResponse({ ok: true, record: entry }, 201);
      } catch (err) {
        return jsonResponse({ ok: false, error: String(err) }, 400);
      }
    }

    if (pathname === "/api/records/import" && request.method === "POST") {
      try {
        const body = await request.json();
        const incoming = Array.isArray(body) ? body : (Array.isArray(body.records) ? body.records : []);
        const existing = await readRecords(env);
        const map = new Map();
        [...existing, ...incoming].forEach((r) => {
          if (r && r.id) map.set(r.id, r);
        });
        const merged = Array.from(map.values()).sort((a, b) => new Date(b.timestamp || 0) - new Date(a.timestamp || 0));
        await writeRecords(env, merged);
        return jsonResponse({ ok: true, total: merged.length });
      } catch (err) {
        return jsonResponse({ ok: false, error: String(err) }, 400);
      }
    }

    if (pathname === "/api/records" && request.method === "DELETE") {
      await writeRecords(env, []);
      return jsonResponse({ ok: true });
    }

    if (pathname.startsWith("/api/records/") && request.method === "DELETE") {
      const id = decodeURIComponent(pathname.slice("/api/records/".length));
      const records = (await readRecords(env)).filter((r) => r.id !== id);
      await writeRecords(env, records);
      return jsonResponse({ ok: true, remaining: records.length });
    }

    return jsonResponse({ ok: false, error: "Not Found" }, 404);
  }
};
