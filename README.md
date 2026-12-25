# dse_lnk_twelve — DSE Classical Chinese Interactive Learning Sites

Static frontend + interchangeable score-collection backends for two standalone Hong Kong DSE Classical Chinese learning games:

- **《六國論》（蘇洵）**: [`/liuguolun/`](./liuguolun/)
- **《逍遙遊（節錄）》（莊子）**: [`/xiaoyaoyou/`](./xiaoyaoyou/)

Both frontends are **pure HTML / CSS / vanilla JS** with zero build step and zero npm dependencies. GitHub Pages serves them directly out of the box (no custom domain required).

---

## 1. Repository Map (Maintainer Overview)

```text
.
├── index.html                        # Simple hub page linking to /liuguolun/ and /xiaoyaoyou/
├── liuguolun/                        # Standalone 《六國論》 static site (60 questions)
│   ├── index.html                    # UI markup (student quiz, study room, teacher dashboard)
│   ├── styles.css                    # Responsive vanilla CSS (no bundler/framework)
│   ├── config.js                     # ★ ONLY file you need to edit to point at an API backend
│   ├── studyData.js                  # Classical text, translations, single-char glossary, DSE notes
│   ├── questions.js                  # 60 questions (20 easy / 20 medium / 20 hard)
│   ├── storage.js                    # localStorage + REST/Google Apps Script sync + 5 Excel/CSV exporters
│   └── app.js                        # Quiz engine, timers, study room, teacher dashboard UI
├── xiaoyaoyou/                       # Standalone 《逍遙遊（節錄）》 static site (60 questions)
│   └── (identical 7-file layout; isolated localStorage keys & proseId="xiaoyaoyou")
├── backend/                          # Pick ANY ONE backend option below (or none for local-only mode)
│   ├── server.js                     # Zero-dependency Node.js REST API + static server (Linux/VPS/LAN)
│   ├── google-apps-script.gs         # Zero-ops Google Sheets Web App backend (free HTTPS)
│   ├── cloudflare-worker/            # Optional serverless Cloudflare Worker + KV backend (free *.workers.dev)
│   │   ├── worker.js
│   │   └── wrangler.toml
│   └── windows/                      # Optional Windows classroom launcher (server.ps1, start-server.bat)
├── .nojekyll                         # Disables Jekyll processing on GitHub Pages
├── .gitignore                        # Keeps runtime data (backend/data/) and wrangler state out of Git
└── LICENSE
```

**Rule of thumb for maintenance vs. content edits:**
- **Infra / deployment changes** only touch `config.js` (inside `liuguolun/` and `xiaoyaoyou/`) and `backend/`.
- **Pedagogical / game content changes** only touch `studyData.js` and `questions.js`.

---

## 2. Runtime Architecture & Data Flow

```text
Student Browser (GitHub Pages HTTPS)
  │
  ├── Reads window.APP_CONFIG.apiBaseUrl from ./config.js
  │
  ├── If apiBaseUrl is empty:
  │     └── Saves locally in browser localStorage (no cross-device sync; teacher can still test locally)
  │
  └── If apiBaseUrl is set:
        ├── Google Apps Script URL (script.google.com/macros/s/.../exec)
        │     └── storage.js auto-switches to CORS-safe GET ?action=... & text/plain POST
        └── REST API URL (backend/server.js OR backend/cloudflare-worker)
              └── storage.js uses standard JSON REST calls (/api/health, /api/records, ...)
```

**Sharing one backend between both games:** Both sites can point to the **same** backend URL. Every record carries `proseId` (`"liuguolun"` or `"xiaoyaoyou"`), and each site's `storage.js` automatically filters loaded records to its own `proseId` so the two teacher dashboards stay cleanly separated.

---

## 3. Frontend Hosting (GitHub Pages + `asahinayuumi.page`)

The repository includes a root [`CNAME`](./CNAME) set to **`asahinayuumi.page`** so it stays completely separate from `habukimiriko.xyz`:

- Hub page: `https://asahinayuumi.page/`
- 《六國論》 direct link: `https://asahinayuumi.page/liuguolun/`
- 《逍遙遊（節錄）》 direct link: `https://asahinayuumi.page/xiaoyaoyou/`

**DNS / Cloudflare checklist (for `asahinayuumi.page`):**
1. Remove any redirect rule (302) on `asahinayuumi.page`.
2. Point apex `asahinayuumi.page` to GitHub Pages using either Cloudflare CNAME flattening (`@ → habukimiriko.github.io`) or the four GitHub Pages `A` records (`185.199.108.153`, `185.199.109.153`, `185.199.110.153`, `185.199.111.153`).
3. Temporarily set the record to **DNS only (grey cloud)** until GitHub Pages provisions the TLS certificate and **Enforce HTTPS** is enabled (required for `.page`, which is HSTS-preloaded); afterward you can switch back to proxied (orange cloud) with Cloudflare SSL mode **Full (strict)**.

*(Note: Because the frontend is HTTPS, any backend API URL placed in `config.js` must also use HTTPS to avoid mixed-content blocking.)*

---

## 4. Backend Options (For Collecting Scores Across Devices)

Choose **one** of the three included backends, deploy it, and paste its HTTPS URL into `apiBaseUrl` inside `liuguolun/config.js` and `xiaoyaoyou/config.js` (then commit & push):

```js
// liuguolun/config.js and xiaoyaoyou/config.js
window.APP_CONFIG = {
  apiBaseUrl: "https://your-backend-url-here"
};
```

### Option A — Google Sheets Apps Script (Zero server / zero domain)
1. Create a Google Sheet → **Extensions → Apps Script**.
2. Paste the contents of [`backend/google-apps-script.gs`](./backend/google-apps-script.gs) and save.
3. Click **Deploy → New deployment → Web app**:
   - Execute as: **Me**
   - Who has access: **Anyone**
4. Copy the `/exec` HTTPS URL into both `config.js` files.
- Automatically maintains two tabs: `成績總表` (human-readable scores) and `RawData` (full JSON for the web Teacher Dashboard & Excel exports), guarded by `LockService`.

### Option B — Self-Hosted Node.js on Linux (`backend/server.js`)
Zero npm install needed (requires Node.js 18+):
```bash
git pull
PORT=8080 node backend/server.js
```
- Stores records in `backend/data/records.json` (git-ignored).
- Serves both `/api/*` and the static sites (blocks `/backend/` and dotfiles).
- Put behind Caddy/Nginx/Cloudflare Tunnel for HTTPS if serving students from GitHub Pages.
- **Note on domain redirects:** If you later redirect an old API domain to a new domain, use HTTP **`307` or `308`** (not `302`, which causes browsers to convert `POST` into `GET` and drop JSON payloads)—or simply update `config.js`.

### Option C — Cloudflare Worker + KV (`backend/cloudflare-worker/`)
Provides a free HTTPS `*.workers.dev` endpoint (no custom domain needed):
```bash
cd backend/cloudflare-worker
npx wrangler kv namespace create RECORDS_KV
# Paste the returned KV id into wrangler.toml
npx wrangler deploy
```
Paste the deployed `https://dse-lnk-twelve-api.<subdomain>.workers.dev` URL into `config.js`.

---

## 5. REST API Contract (`server.js` & `cloudflare-worker`)

All endpoints return JSON with `Access-Control-Allow-Origin: *`:

| Method | Endpoint | Purpose |
| :--- | :--- | :--- |
| `GET` | `/api/health` | Health check (`{ ok: true, backend, count, time }`) |
| `GET` | `/api/records?prose=<id\|all>` | Fetch all records (optionally filtered by `proseId`) |
| `POST` | `/api/records` | Upsert a single student attempt JSON record |
| `POST` | `/api/records/import` | Bulk merge records (`{ records: [...] }`) deduplicated by `id` |
| `DELETE` | `/api/records/:id` | Delete one record by `id` |
| `DELETE` | `/api/records` | Clear all stored records |

### Record Schema (Privacy-Preserving)
Students **never** enter their names—only **Year** (blank required input, e.g. `2026`), **Class** (e.g. `5A`), and **Class No.** (e.g. `12`):

```json
{
  "id": "rec-1735140000000-ab12cd",
  "proseId": "liuguolun",
  "proseTitle": "六國論",
  "year": "2026",
  "className": "5A",
  "studentNo": "12",
  "difficulty": "easy",
  "completed": true,
  "score": 1800,
  "correctCount": 18,
  "totalQuestions": 20,
  "accuracy": 90,
  "totalTimeSec": 145,
  "categoryStats": { "字詞解釋": { "correct": 5, "total": 5 } },
  "answers": [],
  "timestamp": "2026-12-25T17:00:00.000Z"
}
```

---

## 6. Teacher Dashboard & Exports Summary

- **Auth:** Protected by a client-side PIN stored in `storage.js` (editable per-browser in Teacher Settings; default PIN is intentionally omitted from UI and docs).
- **Views:** Per-student score overview (grouped by `year / class / studentNo` with easy/medium/hard best scores), selectable full attempt log with per-question modal inspection, 4-category error diagnostics, and Top 5 most-missed questions.
- **Exports (client-side, offline):** Multi-sheet Excel workbook (`.xls` SpreadsheetML, 4 tabs), Gradebook `.csv`, Student Best `.csv`, Category Diagnosis `.csv`, Per-Question Detail `.csv`, and JSON backup/merge—supporting filtering by completed status or manually checked rows.
