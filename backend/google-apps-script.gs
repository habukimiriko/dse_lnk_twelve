/**
 * 《六國論》DSE 互動學習網站 — Google 試算表免費雲端後端 (Google Apps Script)
 *
 * 使用步驟：
 * 1. 開一個新的 Google 試算表（Google Sheets）
 * 2. 頂部選單按「擴充功能」→「Apps Script」
 * 3. 清空編輯器原本的內容，把這份檔案的程式碼全部貼上並按儲存（Ctrl+S）
 * 4. 右上角按「部署」→「新增部署作業」
 * 5. 類型選「網頁應用程式」：
 *    - 執行身分：我（老師自己的 Google 戶口）
 *    - 誰可以存取：所有人（讓全班學生不需登入 Google 也能提交分數）
 * 6. 按「部署」並授權，複製取得的「網頁應用程式網址」（結尾為 /exec）
 * 7. 把該網址貼到網站資料夾的 config.js 內，再把網站資料夾上載到 Netlify Drop 或 GitHub Pages 即可！
 *
 * 自動建立兩個工作表：
 * - 「成績總表」：給老師直接於 Google 試算表查閱每位完成同學的分數與四大範疇表現
 * - 「RawData」：儲存完整作答明細 JSON，供網站教師後台即時載入分析與匯出多款 Excel
 */

const SUMMARY_SHEET = "成績總表";
const RAW_SHEET = "RawData";

const SUMMARY_HEADERS = [
  "紀錄ID", "提交時間", "年份", "班別", "學號", "篇章", "難度",
  "完成狀態", "得分", "答對題數", "總題數", "正確率(%)",
  "最高連擊", "錦囊次數", "總耗時(秒)",
  "字詞解釋(%)", "內容大意(%)", "寫作手法(%)", "結構佈局(%)"
];

function getOrCreateSheets() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();

  let summary = ss.getSheetByName(SUMMARY_SHEET);
  if (!summary) {
    summary = ss.insertSheet(SUMMARY_SHEET);
    summary.appendRow(SUMMARY_HEADERS);
    summary.getRange(1, 1, 1, SUMMARY_HEADERS.length).setFontWeight("bold");
    summary.setFrozenRows(1);
  } else if (summary.getLastRow() === 0) {
    summary.appendRow(SUMMARY_HEADERS);
    summary.getRange(1, 1, 1, SUMMARY_HEADERS.length).setFontWeight("bold");
    summary.setFrozenRows(1);
  }

  let raw = ss.getSheetByName(RAW_SHEET);
  if (!raw) {
    raw = ss.insertSheet(RAW_SHEET);
    raw.appendRow(["id", "timestamp", "proseId", "json"]);
    raw.getRange(1, 1, 1, 4).setFontWeight("bold");
    raw.setFrozenRows(1);
  } else if (raw.getLastRow() === 0) {
    raw.appendRow(["id", "timestamp", "proseId", "json"]);
  }

  return { summary, raw };
}

function catPct(record, cat) {
  const s = record && record.categoryStats && record.categoryStats[cat];
  if (!s || !s.total) return "";
  return Math.round((s.correct / s.total) * 100);
}

function formatTime(iso) {
  try {
    return Utilities.formatDate(new Date(iso), Session.getScriptTimeZone() || "Asia/Hong_Kong", "yyyy-MM-dd HH:mm:ss");
  } catch (e) {
    return String(iso || "");
  }
}

function buildSummaryRow(r) {
  return [
    r.id || "",
    formatTime(r.timestamp),
    r.year || "",
    r.className || "",
    r.studentNo || "",
    r.proseTitle || "六國論",
    r.difficultyLabel || r.difficulty || "",
    r.completed ? "已完成" : (r.endReason || "提前結算"),
    Number(r.score || 0),
    Number(r.correctCount || 0),
    Number(r.totalQuestions || 20),
    Number(r.accuracy || 0),
    Number(r.maxStreak || 0),
    Number(r.hintsUsed || 0),
    Number(r.totalTimeSec || 0),
    catPct(r, "字詞解釋"),
    catPct(r, "內容大意"),
    catPct(r, "寫作手法"),
    catPct(r, "結構佈局")
  ];
}

function readAllRawRecords(rawSheet) {
  const lastRow = rawSheet.getLastRow();
  if (lastRow <= 1) return [];
  const values = rawSheet.getRange(2, 1, lastRow - 1, 4).getValues();
  const out = [];
  for (let i = 0; i < values.length; i++) {
    const jsonStr = values[i][3];
    if (!jsonStr) continue;
    try {
      out.push(JSON.parse(jsonStr));
    } catch (e) {}
  }
  out.sort((a, b) => new Date(b.timestamp || 0) - new Date(a.timestamp || 0));
  return out;
}

function jsonOut(obj) {
  return ContentService
    .createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}

function doGet(e) {
  try {
    const action = (e && e.parameter && e.parameter.action) || "health";
    const { raw } = getOrCreateSheets();

    if (action === "health") {
      const count = Math.max(0, raw.getLastRow() - 1);
      return jsonOut({ ok: true, backend: "google-apps-script", count, time: new Date().toISOString() });
    }

    if (action === "records") {
      const prose = (e && e.parameter && e.parameter.prose) || "all";
      let records = readAllRawRecords(raw);
      if (prose && prose !== "all") {
        records = records.filter((r) => r.proseId === prose);
      }
      return jsonOut({ ok: true, records });
    }

    return jsonOut({ ok: false, error: "Unknown action" });
  } catch (err) {
    return jsonOut({ ok: false, error: String(err) });
  }
}

function doPost(e) {
  const lock = LockService.getScriptLock();
  lock.waitLock(15000);
  try {
    const text = (e && e.postData && e.postData.contents) ? e.postData.contents : "{}";
    const payload = JSON.parse(text);
    const action = payload.action || "save";
    const { summary, raw } = getOrCreateSheets();

    if (action === "save") {
      const record = payload.record || payload;
      if (!record.id) {
        record.id = "rec-" + Date.now() + "-" + Math.random().toString(36).slice(2, 7);
      }
      upsertRecords(summary, raw, [record]);
      return jsonOut({ ok: true, record });
    }

    if (action === "import") {
      const list = Array.isArray(payload.records) ? payload.records : [];
      const total = upsertRecords(summary, raw, list);
      return jsonOut({ ok: true, total });
    }

    if (action === "delete") {
      const targetId = String(payload.id || "");
      deleteById(summary, raw, targetId);
      return jsonOut({ ok: true, deletedId: targetId });
    }

    if (action === "clear") {
      if (summary.getLastRow() > 1) summary.deleteRows(2, summary.getLastRow() - 1);
      if (raw.getLastRow() > 1) raw.deleteRows(2, raw.getLastRow() - 1);
      return jsonOut({ ok: true });
    }

    return jsonOut({ ok: false, error: "Unknown action" });
  } catch (err) {
    return jsonOut({ ok: false, error: String(err) });
  } finally {
    lock.releaseLock();
  }
}

function upsertRecords(summarySheet, rawSheet, incomingList) {
  const existing = readAllRawRecords(rawSheet);
  const existingIds = new Set(existing.map((r) => String(r.id)));

  const newSummaryRows = [];
  const newRawRows = [];

  for (let i = 0; i < incomingList.length; i++) {
    const r = incomingList[i];
    if (!r || !r.id || existingIds.has(String(r.id))) continue;
    existingIds.add(String(r.id));
    newSummaryRows.push(buildSummaryRow(r));
    newRawRows.push([String(r.id), r.timestamp || new Date().toISOString(), r.proseId || "liuguolun", JSON.stringify(r)]);
  }

  if (newSummaryRows.length > 0) {
    summarySheet.getRange(summarySheet.getLastRow() + 1, 1, newSummaryRows.length, SUMMARY_HEADERS.length).setValues(newSummaryRows);
    rawSheet.getRange(rawSheet.getLastRow() + 1, 1, newRawRows.length, 4).setValues(newRawRows);
  }
  return existingIds.size;
}

function deleteById(summarySheet, rawSheet, targetId) {
  if (!targetId) return;
  [summarySheet, rawSheet].forEach((sheet) => {
    const lastRow = sheet.getLastRow();
    if (lastRow <= 1) return;
    const ids = sheet.getRange(2, 1, lastRow - 1, 1).getValues();
    for (let i = ids.length - 1; i >= 0; i--) {
      if (String(ids[i][0]) === targetId) {
        sheet.deleteRow(i + 2);
      }
    }
  });
}
