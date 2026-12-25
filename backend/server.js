// Zero-dependency Node.js REST API + static file server (works on Linux / macOS / Windows)
// Run from repo root: `node backend/server.js` (default PORT=8080)
const http = require("http");
const fs = require("fs");
const path = require("path");
const os = require("os");

const PORT = Number(process.env.PORT || 8080);
const HOST = process.env.HOST || "0.0.0.0";
const STATIC_ROOT = path.resolve(__dirname, "..");
const DATA_DIR = path.join(__dirname, "data");
const RECORDS_FILE = path.join(DATA_DIR, "records.json");

const MIME_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon"
};

function ensureDataFile() {
  if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
  if (!fs.existsSync(RECORDS_FILE)) fs.writeFileSync(RECORDS_FILE, "[]", "utf-8");
}

function readRecords() {
  ensureDataFile();
  try {
    const raw = fs.readFileSync(RECORDS_FILE, "utf-8");
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeRecords(records) {
  ensureDataFile();
  fs.writeFileSync(RECORDS_FILE, JSON.stringify(records, null, 2), "utf-8");
}

function setCorsHeaders(res) {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "GET, POST, DELETE, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type, Authorization");
}

function sendJson(res, statusCode, payload) {
  setCorsHeaders(res);
  res.writeHead(statusCode, { "Content-Type": "application/json; charset=utf-8" });
  res.end(JSON.stringify(payload));
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let data = "";
    req.on("data", (chunk) => {
      data += chunk;
      if (data.length > 5 * 1024 * 1024) reject(new Error("Payload too large"));
    });
    req.on("end", () => resolve(data));
    req.on("error", reject);
  });
}

const server = http.createServer(async (req, res) => {
  setCorsHeaders(res);
  if (req.method === "OPTIONS") {
    res.writeHead(204);
    res.end();
    return;
  }

  const parsedUrl = new URL(req.url, `http://${req.headers.host || "localhost"}`);
  const pathname = parsedUrl.pathname;

  if (pathname === "/api/health" && req.method === "GET") {
    return sendJson(res, 200, { ok: true, backend: "node-http", time: new Date().toISOString(), count: readRecords().length });
  }

  if (pathname === "/api/records" && req.method === "GET") {
    const proseFilter = parsedUrl.searchParams.get("prose");
    let records = readRecords();
    if (proseFilter && proseFilter !== "all") {
      records = records.filter((r) => r.proseId === proseFilter);
    }
    return sendJson(res, 200, { records });
  }

  if (pathname === "/api/records" && req.method === "POST") {
    try {
      const body = JSON.parse(await readBody(req));
      const records = readRecords();
      const id = body.id || `rec-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
      const entry = { ...body, id, savedAt: new Date().toISOString() };
      const idx = records.findIndex((r) => r.id === id);
      if (idx >= 0) records[idx] = entry;
      else records.unshift(entry);
      writeRecords(records);
      return sendJson(res, 201, { ok: true, record: entry });
    } catch (err) {
      return sendJson(res, 400, { ok: false, error: err.message });
    }
  }

  if (pathname === "/api/records/import" && req.method === "POST") {
    try {
      const body = JSON.parse(await readBody(req));
      const incoming = Array.isArray(body) ? body : (Array.isArray(body.records) ? body.records : []);
      const existing = readRecords();
      const map = new Map();
      [...existing, ...incoming].forEach((r) => {
        if (r && r.id) map.set(r.id, r);
      });
      const merged = Array.from(map.values()).sort((a, b) => new Date(b.timestamp || 0) - new Date(a.timestamp || 0));
      writeRecords(merged);
      return sendJson(res, 200, { ok: true, total: merged.length });
    } catch (err) {
      return sendJson(res, 400, { ok: false, error: err.message });
    }
  }

  if (pathname === "/api/records" && req.method === "DELETE") {
    writeRecords([]);
    return sendJson(res, 200, { ok: true });
  }

  if (pathname.startsWith("/api/records/") && req.method === "DELETE") {
    const id = decodeURIComponent(pathname.slice("/api/records/".length));
    const records = readRecords().filter((r) => r.id !== id);
    writeRecords(records);
    return sendJson(res, 200, { ok: true, remaining: records.length });
  }

  // Static serving (blocks access to /backend/ and hidden files)
  let relPath = pathname.replace(/^\/+/, "");
  if (relPath === "" || relPath.endsWith("/")) relPath += "index.html";
  if (relPath.startsWith("backend/") || relPath.startsWith(".")) {
    res.writeHead(403);
    res.end("Forbidden");
    return;
  }

  let safePath = path.normalize(path.join(STATIC_ROOT, relPath));
  if (!safePath.startsWith(STATIC_ROOT)) {
    res.writeHead(403);
    res.end("Forbidden");
    return;
  }
  if (fs.existsSync(safePath) && fs.statSync(safePath).isDirectory()) {
    safePath = path.join(safePath, "index.html");
  }

  fs.readFile(safePath, (err, content) => {
    if (err) {
      res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
      res.end("Not Found");
      return;
    }
    const ext = path.extname(safePath).toLowerCase();
    res.writeHead(200, { "Content-Type": MIME_TYPES[ext] || "application/octet-stream" });
    res.end(content);
  });
});

server.listen(PORT, HOST, () => {
  ensureDataFile();
  console.log(`DSE Classical Chinese API + Static Server listening on http://${HOST}:${PORT}`);
  const nets = os.networkInterfaces();
  Object.values(nets).flat().forEach((info) => {
    if (info && info.family === "IPv4" && !info.internal) {
      console.log(`LAN URL: http://${info.address}:${PORT}`);
    }
  });
});
