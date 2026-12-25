// 數據儲存、遠端／本機 API 同步與擴充 Excel 匯出模組
// 支援：localStorage、自訂 API Base URL（跨網域／GitHub Pages 適用）、Webhook POST、
//       多工作表 Excel 活頁簿 (.xls SpreadsheetML)、多種 Excel 相容 CSV 報表、
//       以及「指定篇章＋勾選學生」精準匯出

window.StorageEngine = (function () {
  const RECORDS_KEY = "dse_xiaoyaoyou_records_v1";
  const SETTINGS_KEY = "dse_xiaoyaoyou_settings_v1";
  const STUDENT_PROFILE_KEY = "dse_classical_student_profile_v1";
  const MEM_STORE = {};
  function safeGet(k) { try { return safeGet(k); } catch { return MEM_STORE[k] ?? null; } }
  function safeSet(k, v) { MEM_STORE[k] = String(v); try { safeSet(k, String(v)); } catch {} }

  const DEFAULT_SETTINGS = {
    teacherPin: "331800",
    apiBaseUrl: "",   // 支援 Google Apps Script 網址（https://script.google.com/macros/s/.../exec）或自訂 REST API 網址
    webhookUrl: ""    // 選用：每次學生提交時額外 POST JSON 至自訂端點
  };

  function getConfigApiUrl() {
    let fromConfig = "";
    try {
      if (typeof window !== "undefined" && window.APP_CONFIG && window.APP_CONFIG.apiBaseUrl) {
        fromConfig = String(window.APP_CONFIG.apiBaseUrl).trim();
      }
      if (typeof window !== "undefined" && window.location && window.location.search) {
        const param = new URLSearchParams(window.location.search).get("api");
        if (param && param.trim()) return param.trim();
      }
    } catch {}
    return fromConfig;
  }

  function isGoogleAppsScriptUrl(url) {
    return typeof url === "string" && /script\.google\.com\/macros\/s\//i.test(url);
  }

  function getSettings() {
    const configApi = getConfigApiUrl();
    const baseDefaults = { ...DEFAULT_SETTINGS, apiBaseUrl: configApi || DEFAULT_SETTINGS.apiBaseUrl };
    try {
      const raw = safeGet(SETTINGS_KEY);
      const parsed = raw ? JSON.parse(raw) : {};
      // 自動遷移舊密碼 "1234" 至 "331800"
      if (parsed.teacherPin === "1234") {
        parsed.teacherPin = DEFAULT_SETTINGS.teacherPin;
        safeSet(SETTINGS_KEY, JSON.stringify({ ...baseDefaults, ...parsed }));
      }
      const merged = { ...baseDefaults, ...parsed };
      // 若本機設定留空而 config.js 已填寫 API 網址，則自動套用 config.js
      if (!merged.apiBaseUrl && configApi) merged.apiBaseUrl = configApi;
      return merged;
    } catch {
      return baseDefaults;
    }
  }

  function saveSettings(patch) {
    const next = { ...getSettings(), ...patch };
    try {
      safeSet(SETTINGS_KEY, JSON.stringify(next));
    } catch {}
    return next;
  }

  function getStudentProfile() {
    try {
      return JSON.parse(safeGet(STUDENT_PROFILE_KEY) || "null");
    } catch {
      return null;
    }
  }

  function saveStudentProfile(profile) {
    try {
      safeSet(STUDENT_PROFILE_KEY, JSON.stringify(profile));
    } catch {}
  }

  function resolveApiBase() {
    const settings = getSettings();
    const custom = (settings.apiBaseUrl || "").trim().replace(/\/+$/, "");
    if (custom) return custom;
    if (typeof window !== "undefined" && window.location) {
      const proto = window.location.protocol;
      const host = window.location.hostname;
      // 僅於本機／區域網 HTTP 伺服器時預設使用同源 /api；靜態 file://、github.io、netlify.app、vercel.app 預設走 localStorage（除非已填 apiBaseUrl）
      if ((proto === "http:" || proto === "https:") && !host.endsWith("github.io") && !host.endsWith("netlify.app") && !host.endsWith("vercel.app")) {
        return "";
      }
    }
    return null;
  }

  function gasUrl(base, query) {
    const sep = base.includes("?") ? "&" : "?";
    return `${base}${sep}${query}`;
  }

  async function gasPost(base, payload) {
    // 使用 text/plain 避免瀏覽器對 Google Apps Script 發出會被阻擋的 CORS OPTIONS 預檢請求
    const res = await fetch(base, {
      method: "POST",
      headers: { "Content-Type": "text/plain;charset=utf-8" },
      body: JSON.stringify(payload)
    });
    return res;
  }

  function normalizeRecord(rec) {
    const proseId = rec.proseId || "xiaoyaoyou";
    const meta = (window.PROSE_META && window.PROSE_META[proseId]) || { title: proseId };
    return {
      id: rec.id || ("rec-" + Date.now() + "-" + Math.random().toString(36).slice(2, 8)),
      proseId,
      proseTitle: rec.proseTitle || meta.title,
      year: String(rec.year || (rec.timestamp ? new Date(rec.timestamp).getFullYear() : new Date().getFullYear())).trim(),
      className: String(rec.className || "").trim(),
      studentNo: String(rec.studentNo || "").trim(),
      difficulty: rec.difficulty || "easy",
      difficultyLabel: rec.difficultyLabel || difficultyText(rec.difficulty || "easy"),
      completed: rec.completed !== undefined ? Boolean(rec.completed) : true,
      endReason: rec.endReason || (rec.completed === false ? "能量耗盡／中途結束" : "已完成"),
      score: Number(rec.score || 0),
      maxScore: Number(rec.maxScore || 2000),
      correctCount: Number(rec.correctCount || 0),
      totalQuestions: Number(rec.totalQuestions || 20),
      answeredCount: Number(rec.answeredCount ?? rec.totalQuestions ?? 0),
      accuracy: Number(rec.accuracy || 0),
      maxStreak: Number(rec.maxStreak || 0),
      hintsUsed: Number(rec.hintsUsed || 0),
      totalTimeSec: Number(rec.totalTimeSec || 0),
      categoryStats: rec.categoryStats || {},
      answers: Array.isArray(rec.answers) ? rec.answers : [],
      timestamp: rec.timestamp || new Date().toISOString()
    };
  }

  function difficultyText(diff) {
    if (diff === "easy") return "初級：基礎鞏固";
    if (diff === "medium") return "中級：進階研析";
    if (diff === "hard") return "高級：綜合鑑賞";
    return diff;
  }

  function loadLocalRecords() {
    try {
      const raw = safeGet(RECORDS_KEY);
      const arr = raw ? JSON.parse(raw) : [];
      return Array.isArray(arr) ? arr.map(normalizeRecord) : [];
    } catch {
      return [];
    }
  }

  function saveLocalRecords(records) {
    try {
      safeSet(RECORDS_KEY, JSON.stringify(records));
    } catch {}
  }

  function mergeById(listA, listB) {
    const map = new Map();
    [...listA, ...listB].forEach((r) => {
      const norm = normalizeRecord(r);
      map.set(norm.id, norm);
    });
    return Array.from(map.values()).sort((a, b) => new Date(b.timestamp) - new Date(a.timestamp));
  }

  async function checkApiHealth() {
    const base = resolveApiBase();
    if (base === null) return { connected: false, mode: "local", url: "" };
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 8000);
      const url = isGoogleAppsScriptUrl(base) ? gasUrl(base, "action=health") : `${base}/api/health`;
      const res = await fetch(url, { signal: controller.signal });
      clearTimeout(timer);
      if (res.ok) {
        const mode = isGoogleAppsScriptUrl(base) ? "google-sheets" : (base ? "remote-api" : "local-server");
        return { connected: true, mode, url: base || window.location.origin };
      }
    } catch {}
    return { connected: false, mode: "local", url: base || "" };
  }

  async function loadAllRecords() {
    const local = loadLocalRecords();
    const base = resolveApiBase();
    if (base === null) return local;
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 10000);
      const url = isGoogleAppsScriptUrl(base) ? gasUrl(base, "action=records") : `${base}/api/records`;
      const res = await fetch(url, { signal: controller.signal });
      clearTimeout(timer);
      if (res.ok) {
        const data = await res.json();
        const rawRemote = Array.isArray(data) ? data : (Array.isArray(data.records) ? data.records : []);
        const remote = rawRemote.filter((r) => !r.proseId || r.proseId === "xiaoyaoyou");
        const merged = mergeById(local, remote);
        saveLocalRecords(merged);
        return merged;
      }
    } catch {}
    return local;
  }

  async function saveRecord(record) {
    const norm = normalizeRecord(record);
    const local = loadLocalRecords();
    const next = mergeById([norm], local);
    saveLocalRecords(next);

    const status = { localSaved: true, apiSynced: false, webhookSent: false };
    const base = resolveApiBase();
    if (base !== null) {
      try {
        const res = isGoogleAppsScriptUrl(base)
          ? await gasPost(base, { action: "save", record: norm })
          : await fetch(`${base}/api/records`, {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify(norm)
            });
        status.apiSynced = res.ok;
      } catch {}
    }

    const webhook = (getSettings().webhookUrl || "").trim();
    if (webhook) {
      try {
        const res = isGoogleAppsScriptUrl(webhook)
          ? await gasPost(webhook, { action: "save", record: norm })
          : await fetch(webhook, {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify(norm)
            });
        status.webhookSent = res.ok;
      } catch {}
    }
    return { record: norm, status };
  }

  async function importRecords(recordsArray) {
    const incoming = (Array.isArray(recordsArray) ? recordsArray : []).map(normalizeRecord);
    const merged = mergeById(loadLocalRecords(), incoming);
    saveLocalRecords(merged);

    const base = resolveApiBase();
    if (base !== null) {
      try {
        if (isGoogleAppsScriptUrl(base)) {
          await gasPost(base, { action: "import", records: incoming });
        } else {
          await fetch(`${base}/api/records/import`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ records: incoming })
          });
        }
      } catch {}
    }
    return merged;
  }

  async function deleteRecordById(id) {
    const next = loadLocalRecords().filter((r) => r.id !== id);
    saveLocalRecords(next);
    const base = resolveApiBase();
    if (base !== null) {
      try {
        if (isGoogleAppsScriptUrl(base)) {
          await gasPost(base, { action: "delete", id });
        } else {
          await fetch(`${base}/api/records/${encodeURIComponent(id)}`, { method: "DELETE" });
        }
      } catch {}
    }
    return next;
  }

  async function clearAllRecords() {
    saveLocalRecords([]);
    const base = resolveApiBase();
    if (base !== null) {
      try {
        if (isGoogleAppsScriptUrl(base)) {
          await gasPost(base, { action: "clear" });
        } else {
          await fetch(`${base}/api/records`, { method: "DELETE" });
        }
      } catch {}
    }
    return [];
  }

  // ========= 學生彙總工具 =========
  function summarizeByStudent(records) {
    const map = new Map();
    records.forEach((r) => {
      const key = `${r.year}__${r.className}__${r.studentNo}`;
      if (!map.has(key)) {
        map.set(key, {
          key,
          year: r.year,
          className: r.className,
          studentNo: r.studentNo,
          attempts: 0,
          completedAttempts: 0,
          bestScore: 0,
          avgScore: 0,
          totalScoreSum: 0,
          avgAccuracy: 0,
          totalAccSum: 0,
          bestByDiff: {},
          bestByProse: {},
          latestTimestamp: r.timestamp,
          records: []
        });
      }
      const entry = map.get(key);
      entry.attempts += 1;
      if (r.completed) entry.completedAttempts += 1;
      entry.totalScoreSum += r.score;
      entry.totalAccSum += r.accuracy;
      if (r.score > entry.bestScore) entry.bestScore = r.score;
      if (new Date(r.timestamp) > new Date(entry.latestTimestamp)) entry.latestTimestamp = r.timestamp;
      if (!entry.bestByDiff[r.difficulty] || r.score > entry.bestByDiff[r.difficulty].score) {
        entry.bestByDiff[r.difficulty] = {
          score: r.score,
          accuracy: r.accuracy,
          completed: r.completed
        };
      }
      if (!entry.bestByProse[r.proseId] || r.score > entry.bestByProse[r.proseId].score) {
        entry.bestByProse[r.proseId] = {
          score: r.score,
          accuracy: r.accuracy,
          difficultyLabel: r.difficultyLabel,
          completed: r.completed
        };
      }
      entry.records.push(r);
    });

    return Array.from(map.values())
      .map((s) => ({
        ...s,
        avgScore: Math.round(s.totalScoreSum / s.attempts),
        avgAccuracy: Math.round((s.totalAccSum / s.attempts) * 10) / 10
      }))
      .sort((a, b) => {
        if (a.year !== b.year) return String(b.year).localeCompare(String(a.year));
        if (a.className !== b.className) return a.className.localeCompare(b.className, "zh-Hant");
        return (parseInt(a.studentNo, 10) || 0) - (parseInt(b.studentNo, 10) || 0);
      });
  }

  // ========= 擴充 Excel / CSV / JSON 匯出引擎 =========
  function formatDateTime(iso) {
    try {
      const d = new Date(iso);
      const pad = (n) => String(n).padStart(2, "0");
      return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
    } catch {
      return iso || "";
    }
  }

  function fileStamp() {
    const d = new Date();
    const pad = (n) => String(n).padStart(2, "0");
    return `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}_${pad(d.getHours())}${pad(d.getMinutes())}`;
  }

  function csvCell(val) {
    const str = String(val ?? "");
    if (/[",\r\n]/.test(str)) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  }

  function toCsv(headers, rows) {
    const lines = [headers.map(csvCell).join(",")];
    rows.forEach((row) => lines.push(row.map(csvCell).join(",")));
    return "\uFEFF" + lines.join("\r\n");
  }

  function xmlEscape(val) {
    return String(val ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&apos;");
  }

  function triggerDownload(content, filename, mimeType) {
    const blob = new Blob([content], { type: mimeType });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    setTimeout(() => {
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    }, 250);
  }

  function proseFilenameTag(proseFilter) {
    if (proseFilter === "liuguolun") return "六國論";
    if (proseFilter === "xiaoyaoyou") return "逍遙遊";
    if (proseFilter === "all") return "全部篇章";
    if (window.PROSE_META && window.PROSE_META[proseFilter]) return window.PROSE_META[proseFilter].title;
    return "全部篇章";
  }

  function catAccText(rec, cat) {
    const s = rec.categoryStats && rec.categoryStats[cat];
    if (!s || !s.total) return "—";
    return `${Math.round((s.correct / s.total) * 100)}% (${s.correct}/${s.total})`;
  }

  function catAccNum(rec, cat) {
    const s = rec.categoryStats && rec.categoryStats[cat];
    if (!s || !s.total) return "";
    return Math.round((s.correct / s.total) * 100);
  }

  // 1) 多工作表 Excel 完整活頁簿 (.xls SpreadsheetML XML)
  function exportMultiSheetExcel(records, proseFilter, scopeLabel) {
    const cats = window.CATEGORIES || ["字詞解釋", "內容大意", "寫作手法", "結構佈局"];
    const students = summarizeByStudent(records);

    function buildWorksheet(name, headers, rows, colWidths) {
      const colsXml = (colWidths || []).map((w) => `<Column ss:AutoFitWidth="0" ss:Width="${w}"/>`).join("");
      const headerRow = `<Row ss:StyleID="Header">${headers.map((h) => `<Cell><Data ss:Type="String">${xmlEscape(h)}</Data></Cell>`).join("")}</Row>`;
      const dataRows = rows.map((row) => {
        const cells = row.map((v) => {
          const isNum = typeof v === "number" && Number.isFinite(v);
          return `<Cell><Data ss:Type="${isNum ? "Number" : "String"}">${xmlEscape(v)}</Data></Cell>`;
        }).join("");
        return `<Row>${cells}</Row>`;
      }).join("");
      return `<Worksheet ss:Name="${xmlEscape(name.slice(0, 31))}"><Table>${colsXml}${headerRow}${dataRows}</Table></Worksheet>`;
    }

    const s1Headers = ["年份", "班別", "學號", "篇章", "難度", "完成狀態", "得分", "答對題數", "總題數", "正確率(%)", "最高連擊", "錦囊次數", "總耗時(秒)", "提交時間"];
    const s1Rows = records.map((r) => [
      r.year, r.className, r.studentNo, r.proseTitle, r.difficultyLabel,
      r.completed ? "已完成" : r.endReason, r.score, r.correctCount, r.totalQuestions,
      r.accuracy, r.maxStreak, r.hintsUsed, r.totalTimeSec, formatDateTime(r.timestamp)
    ]);

    const s2Headers = ["年份", "班別", "學號", "完成次數", "總次數", "最高得分", "平均得分", "平均正確率(%)", "初級最佳分", "中級最佳分", "高級最佳分", "最新提交時間"];
    const s2Rows = students.map((s) => [
      s.year, s.className, s.studentNo, s.completedAttempts, s.attempts,
      s.bestScore, s.avgScore, s.avgAccuracy,
      s.bestByDiff.easy ? s.bestByDiff.easy.score : "未作答",
      s.bestByDiff.medium ? s.bestByDiff.medium.score : "未作答",
      s.bestByDiff.hard ? s.bestByDiff.hard.score : "未作答",
      formatDateTime(s.latestTimestamp)
    ]);

    const s3Headers = ["年份", "班別", "學號", "篇章", "難度", "總正確率(%)", ...cats.map((c) => `${c}(%)`), ...cats.map((c) => `${c}(對/總)`)];
    const s3Rows = records.map((r) => [
      r.year, r.className, r.studentNo, r.proseTitle, r.difficultyLabel, r.accuracy,
      ...cats.map((c) => catAccNum(r, c)),
      ...cats.map((c) => catAccText(r, c))
    ]);

    const s4Headers = ["年份", "班別", "學號", "篇章", "難度", "題號", "範疇", "題目摘要", "學生作答", "正確答案", "結果", "耗時(秒)", "使用錦囊"];
    const s4Rows = [];
    records.forEach((r) => {
      (r.answers || []).forEach((a, idx) => {
        s4Rows.push([
          r.year, r.className, r.studentNo, r.proseTitle, r.difficultyLabel,
          idx + 1, a.category || "", a.question || "", a.selectedText || "逾時未答",
          a.correctText || "", a.isCorrect ? "正確" : "錯誤", a.timeSpentSec ?? 0, a.usedHint ? "是" : "否"
        ]);
      });
    });

    const xml = `<?xml version="1.0" encoding="UTF-8"?>
<?mso-application progid="Excel.Sheet"?>
<Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet"
 xmlns:o="urn:schemas-microsoft-com:office:office"
 xmlns:x="urn:schemas-microsoft-com:office:excel"
 xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet">
 <Styles>
  <Style ss:ID="Default" ss:Name="Normal">
   <Font ss:FontName="Microsoft JhengHei" ss:Size="10"/>
   <Alignment ss:Vertical="Center"/>
  </Style>
  <Style ss:ID="Header">
   <Font ss:FontName="Microsoft JhengHei" ss:Size="10" ss:Bold="1" ss:Color="#FFFFFF"/>
   <Interior ss:Color="#8B3A2B" ss:Pattern="Solid"/>
   <Alignment ss:Horizontal="Center" ss:Vertical="Center"/>
  </Style>
 </Styles>
 ${buildWorksheet("成績總覽", s1Headers, s1Rows, [55, 50, 75, 85, 100, 85, 65, 65, 60, 75, 65, 65, 75, 115])}
 ${buildWorksheet("學生最高分彙總", s2Headers, s2Rows, [55, 50, 75, 60, 55, 70, 70, 80, 90, 90, 70, 70, 70, 115])}
 ${buildWorksheet("四大範疇分析", s3Headers, s3Rows, [55, 50, 75, 85, 100, 80, 75, 75, 75, 75, 95, 95, 95, 95])}
 ${buildWorksheet("逐題作答明細", s4Headers, s4Rows, [55, 50, 75, 85, 95, 45, 70, 220, 140, 140, 50, 65, 60])}
</Workbook>`;

    const tag = proseFilenameTag(proseFilter);
    const filename = `逍遙遊（節錄）_${scopeLabel}_完整活頁簿_${fileStamp()}.xls`;
    triggerDownload(xml, filename, "application/vnd.ms-excel;charset=utf-8");
    return filename;
  }

  // 2) 簡明分數登記表 CSV
  function exportGradebookCsv(records, proseFilter, scopeLabel) {
    const headers = ["年份", "班別", "學號", "篇章", "難度", "完成狀態", "得分", "答對題數", "總題數", "正確率(%)", "提交時間"];
    const rows = records.map((r) => [
      r.year, r.className, r.studentNo, r.proseTitle, r.difficultyLabel,
      r.completed ? "已完成" : r.endReason, r.score, r.correctCount, r.totalQuestions,
      r.accuracy, formatDateTime(r.timestamp)
    ]);
    const filename = `逍遙遊（節錄）_${scopeLabel}_簡明分數表_${fileStamp()}.csv`;
    triggerDownload(toCsv(headers, rows), filename, "text/csv;charset=utf-8");
    return filename;
  }

  // 3) 每位學生最佳成績彙總 CSV（含雙篇章及初／中／高最佳分）
  function exportStudentBestCsv(records, proseFilter, scopeLabel) {
    const students = summarizeByStudent(records);
    const headers = ["年份", "班別", "學號", "完成次數", "總作答次數", "最高分", "平均分", "平均正確率(%)", "初級最佳", "中級最佳", "高級最佳", "最新完成時間"];
    const rows = students.map((s) => [
      s.year, s.className, s.studentNo, s.completedAttempts, s.attempts,
      s.bestScore, s.avgScore, s.avgAccuracy,
      s.bestByDiff.easy ? `${s.bestByDiff.easy.score} (${s.bestByDiff.easy.accuracy}%)` : "未作答",
      s.bestByDiff.medium ? `${s.bestByDiff.medium.score} (${s.bestByDiff.medium.accuracy}%)` : "未作答",
      s.bestByDiff.hard ? `${s.bestByDiff.hard.score} (${s.bestByDiff.hard.accuracy}%)` : "未作答",
      formatDateTime(s.latestTimestamp)
    ]);
    const filename = `逍遙遊（節錄）_${scopeLabel}_學生最高分彙總_${fileStamp()}.csv`;
    triggerDownload(toCsv(headers, rows), filename, "text/csv;charset=utf-8");
    return filename;
  }

  // 4) 四大範疇弱項診斷表 CSV
  function exportCategoryDiagnosisCsv(records, proseFilter, scopeLabel) {
    const cats = window.CATEGORIES || ["字詞解釋", "內容大意", "寫作手法", "結構佈局"];
    const headers = ["年份", "班別", "學號", "篇章", "難度", "得分", "總正確率(%)", ...cats.map((c) => `${c}正確率(%)`), ...cats.map((c) => `${c}答對/總題`), "總耗時(秒)", "使用錦囊"];
    const rows = records.map((r) => [
      r.year, r.className, r.studentNo, r.proseTitle, r.difficultyLabel,
      r.score, r.accuracy,
      ...cats.map((c) => catAccNum(r, c)),
      ...cats.map((c) => catAccText(r, c)),
      r.totalTimeSec, r.hintsUsed
    ]);
    const filename = `逍遙遊（節錄）_${scopeLabel}_四大範疇診斷_${fileStamp()}.csv`;
    triggerDownload(toCsv(headers, rows), filename, "text/csv;charset=utf-8");
    return filename;
  }

  // 5) 逐題作答明細報告 CSV
  function exportQuestionDetailCsv(records, proseFilter, scopeLabel) {
    const headers = ["年份", "班別", "學號", "篇章", "難度", "題號", "題目ID", "範疇", "題目", "學生選項", "正確答案", "是否正確", "該題耗時(秒)", "用錦囊", "提交時間"];
    const rows = [];
    records.forEach((r) => {
      (r.answers || []).forEach((a, idx) => {
        rows.push([
          r.year, r.className, r.studentNo, r.proseTitle, r.difficultyLabel,
          idx + 1, a.questionId || "", a.category || "", a.question || "",
          a.selectedText || "逾時未答", a.correctText || "",
          a.isCorrect ? "正確" : "錯誤", a.timeSpentSec ?? 0, a.usedHint ? "是" : "否",
          formatDateTime(r.timestamp)
        ]);
      });
    });
    const filename = `逍遙遊（節錄）_${scopeLabel}_逐題明細_${fileStamp()}.csv`;
    triggerDownload(toCsv(headers, rows), filename, "text/csv;charset=utf-8");
    return filename;
  }

  // 6) JSON 完整備份
  function exportJsonBackup(records, proseFilter, scopeLabel) {
    const payload = {
      exportedAt: new Date().toISOString(),
      proseFilter,
      count: records.length,
      records
    };
    const filename = `逍遙遊（節錄）_${scopeLabel}_備份_${fileStamp()}.json`;
    triggerDownload(JSON.stringify(payload, null, 2), filename, "application/json;charset=utf-8");
    return filename;
  }

  // 雙篇章示範數據（涵蓋《六國論》與《逍遙遊（節錄）》）
  function generateDemoRecords() {
    const sampleStudents = [
      { year: "2026", className: "5A", studentNo: "03" },
      { year: "2026", className: "5A", studentNo: "08" },
      { year: "2026", className: "5A", studentNo: "15" },
      { year: "2026", className: "5B", studentNo: "02" },
      { year: "2025", className: "5B", studentNo: "11" },
      { year: "2025", className: "5B", studentNo: "19" }
    ];
    const plans = [
      { stu: 0, proseId: "xiaoyaoyou", diff: "easy", acc: 0.90, completed: true, minsAgo: 180 },
      { stu: 0, proseId: "xiaoyaoyou", diff: "medium", acc: 0.85, completed: true, minsAgo: 120 },
      { stu: 1, proseId: "xiaoyaoyou", diff: "easy", acc: 0.75, completed: true, minsAgo: 105 },
      { stu: 2, proseId: "xiaoyaoyou", diff: "medium", acc: 0.95, completed: true, minsAgo: 90 },
      { stu: 2, proseId: "xiaoyaoyou", diff: "hard", acc: 0.85, completed: true, minsAgo: 60 },
      { stu: 3, proseId: "xiaoyaoyou", diff: "easy", acc: 0.70, completed: true, minsAgo: 45 },
      { stu: 4, proseId: "xiaoyaoyou", diff: "hard", acc: 0.55, completed: false, minsAgo: 30 },
      { stu: 5, proseId: "xiaoyaoyou", diff: "medium", acc: 0.80, completed: true, minsAgo: 12 }
    ];

    return plans.map((p, idx) => {
      const s = sampleStudents[p.stu];
      const bank = (window.QUESTION_BANK[p.proseId] && window.QUESTION_BANK[p.proseId][p.diff]) || [];
      const total = bank.length || 20;
      const answeredCount = p.completed ? total : Math.min(total, 11);
      const targetCorrect = Math.round(answeredCount * p.acc);
      const answers = [];
      const catStats = {};
      (window.CATEGORIES || []).forEach((c) => (catStats[c] = { correct: 0, total: 0 }));

      let streak = 0, maxStreak = 0, score = 0;
      for (let i = 0; i < answeredCount; i++) {
        const q = bank[i];
        const actualCorrect = answers.filter((a) => a.isCorrect).length < targetCorrect
          ? (i % 5 !== 4 || answeredCount - i <= targetCorrect - answers.filter((a) => a.isCorrect).length)
          : false;
        const picked = actualCorrect ? q.answer : (q.answer + 1) % 4;
        if (actualCorrect) {
          streak += 1;
          if (streak > maxStreak) maxStreak = streak;
          const bonus = p.diff === "easy" ? 1 : (streak >= 3 ? 1.4 : streak === 2 ? 1.2 : 1);
          score += Math.round(100 * bonus);
        } else {
          streak = 0;
        }
        catStats[q.category].total += 1;
        if (actualCorrect) catStats[q.category].correct += 1;
        answers.push({
          questionId: q.id,
          category: q.category,
          question: q.question,
          selectedIndex: picked,
          selectedText: q.options[picked],
          correctIndex: q.answer,
          correctText: q.options[q.answer],
          isCorrect: actualCorrect,
          timeSpentSec: 6 + ((i + idx) % 11),
          usedHint: !actualCorrect && i % 4 === 0
        });
      }
      const correctCount = answers.filter((a) => a.isCorrect).length;
      return normalizeRecord({
        id: `demo-${p.proseId}-${idx}-${Date.now()}`,
        proseId: p.proseId,
        proseTitle: window.PROSE_META[p.proseId].title,
        year: s.year,
        className: s.className,
        studentNo: s.studentNo,
        difficulty: p.diff,
        difficultyLabel: difficultyText(p.diff),
        completed: p.completed,
        endReason: p.completed ? "已完成" : "文心能量歸零（提前結算）",
        score,
        maxScore: p.diff === "easy" ? total * 100 : Math.round(total * 130),
        correctCount,
        totalQuestions: total,
        answeredCount,
        accuracy: Math.round((correctCount / total) * 1000) / 10,
        maxStreak,
        hintsUsed: p.diff === "hard" ? 1 : (idx % 3),
        totalTimeSec: answers.reduce((sum, a) => sum + a.timeSpentSec, 0),
        categoryStats: catStats,
        answers,
        timestamp: new Date(Date.now() - p.minsAgo * 60000).toISOString()
      });
    });
  }

  return {
    DEFAULT_SETTINGS,
    getSettings,
    saveSettings,
    getStudentProfile,
    saveStudentProfile,
    difficultyText,
    formatDateTime,
    checkApiHealth,
    loadAllRecords,
    saveRecord,
    importRecords,
    deleteRecordById,
    clearAllRecords,
    summarizeByStudent,
    exportMultiSheetExcel,
    exportGradebookCsv,
    exportStudentBestCsv,
    exportCategoryDiagnosisCsv,
    exportQuestionDetailCsv,
    exportJsonBackup,
    generateDemoRecords
  };
})();
