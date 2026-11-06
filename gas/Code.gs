/**
 * ============================================================================
 * Money-Pop Vault - Google Apps Script Backend (v5.3 Full Sheet Restore)
 * ============================================================================
 * Project ID: 1SLbXvbq4avVLRNt71lMNePINA35BZE-43CGfeRl-oyDJW7p9quOPXly6
 * Spreadsheet ID: 1tfz15iDlexM-DjGSwzIPST0zPmrcH8ixyrHMpk-zuQc
 * Spreadsheet Link: https://docs.google.com/spreadsheets/d/1tfz15iDlexM-DjGSwzIPST0zPmrcH8ixyrHMpk-zuQc/edit
 */

const SCRIPT_PROP = PropertiesService.getScriptProperties();
const DB_PROP_KEY = 'moneyPopDB';

/**
 * ----------------------------------------------------------------------------
 * 1. HTTP GET: Data retrieval & Manual Trigger endpoints
 * ----------------------------------------------------------------------------
 */
function doGet(e) {
  e = e || { parameter: {} };
  const action = e.parameter.action;

  // Trigger: Debug & Auto-Restore Inspector
  if (action === 'debugRestore') {
    return createJsonResponse(debugRestoreData());
  }

  // Default: Return Full Database JSON
  const db = loadDatabase();
  return createJsonResponse(db);
}

/**
 * ----------------------------------------------------------------------------
 * 2. HTTP POST: Data updates from Web App or Webhooks
 * ----------------------------------------------------------------------------
 */
function doPost(e) {
  try {
    const rawData = e.postData.contents;
    const payload = JSON.parse(rawData);

    // Full Database Save from React Web App
    saveDatabase(payload);
    return createJsonResponse({ success: true, timestamp: Date.now() });
  } catch (err) {
    return createJsonResponse({ success: false, error: err.toString() });
  }
}

/**
 * ----------------------------------------------------------------------------
 * 3. Database Storage Helpers (Self-Healing: ScriptProperties + Google Sheet)
 * ----------------------------------------------------------------------------
 */
function loadDatabase() {
  let db = {
    members: [],
    categories: [],
    sources: [],
    savings: { currentAmount: 0, transactions: [] },
    expenses: []
  };

  // 1. Read existing members/categories/sources from ScriptProperties
  const jsonStr = SCRIPT_PROP.getProperty(DB_PROP_KEY);
  if (jsonStr) {
    try {
      const parsed = JSON.parse(jsonStr);
      if (parsed && typeof parsed === 'object') {
        db = Object.assign(db, parsed);
      }
    } catch (e) {}
  }

  // 2. RawData sheet holds the last full save from the app, so it is the source of truth.
  //    The legacy "Expenses" tab is only a one-time seed when RawData has no data yet;
  //    otherwise deleted/edited rows would be resurrected from it on every load.
  try {
    const ss = SpreadsheetApp.getActiveSpreadsheet();
    if (ss) {
      const rawData = loadFromRawDataSheet(ss);
      if (rawData) {
        db = Object.assign(db, rawData);
      } else if (!db.expenses || db.expenses.length === 0) {
        const sheetExpenses = loadExpensesFromSheet(ss);
        if (sheetExpenses && sheetExpenses.length > 0) db.expenses = sheetExpenses;
      }
    }
  } catch (err) {
    Logger.log('Spreadsheet load notice: ' + err);
  }

  db.expenses = dedupeById(db.expenses);

  // Save light metadata back to ScriptProperties safely (avoid 9KB property overflow)
  try {
    const meta = {
      members: db.members || [],
      categories: db.categories || [],
      sources: db.sources || [],
      savings: db.savings || { currentAmount: 0, transactions: [] }
    };
    const metaStr = JSON.stringify(meta);
    if (metaStr.length < 8500) {
      SCRIPT_PROP.setProperty(DB_PROP_KEY, metaStr);
    }
  } catch (e) {}

  return db;
}

function dedupeById(list) {
  const seen = {};
  return (list || []).filter(function(x) {
    const k = String(x && x.id);
    if (seen[k]) return false;
    seen[k] = true;
    return true;
  });
}

function saveDatabase(db) {
  // Serialize writers so concurrent saves cannot clobber each other mid-write
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    db.expenses = dedupeById(db.expenses);
    const ss = SpreadsheetApp.getActiveSpreadsheet();
    if (ss) {
      let rawSheet = ss.getSheetByName('RawData');
      if (!rawSheet) rawSheet = ss.insertSheet('RawData');
      if (rawSheet) {
        // Chunk JSON by 40,000 characters across columns to prevent Google Sheets 50k cell limit error
        const str = JSON.stringify(db);
        const chunkSize = 40000;
        const chunks = [];
        for (let i = 0; i < str.length; i += chunkSize) {
          chunks.push(str.slice(i, i + chunkSize));
        }
        rawSheet.clear();
        rawSheet.getRange(1, 1, 1, chunks.length).setValues([chunks]);
      }
    }
  } finally {
    lock.releaseLock();
  }
}

/**
 * Load all 232 rows from "Expenses" sheet
 */
function loadExpensesFromSheet(ss) {
  const sheet = ss.getSheetByName('Expenses') || ss.getSheetByName('expenses');
  if (!sheet) return [];
  const lastRow = sheet.getLastRow();
  const lastCol = sheet.getLastColumn();
  if (lastRow <= 1 || lastCol < 1) return [];

  const rawValues = sheet.getRange(1, 1, lastRow, lastCol).getValues();

  // Columns B1..K1 are the original headers. Column A1 was set to JSON, so replace col 0 with 'id'
  const headers = rawValues[0].map(function(h, idx) {
    let str = String(h).trim();
    if (idx === 0 && (str.startsWith('{') || str === '')) return 'id';
    return str || ('col_' + idx);
  });

  const expenses = [];
  for (let r = 1; r < rawValues.length; r++) {
    const row = rawValues[r];
    if (!row || row.every(cell => cell === '' || cell === null || cell === undefined)) continue;

    let exp = {};
    for (let c = 0; c < headers.length && c < row.length; c++) {
      const key = headers[c];
      let val = row[c];

      if (typeof val === 'string') {
        val = val.trim();
        if ((val.startsWith('{') && val.endsWith('}')) || (val.startsWith('[') && val.endsWith(']'))) {
          try { val = JSON.parse(val); } catch (e) {}
        }
      }

      exp[key] = val;
    }

    // If pristine JSON_DATA column exists, use it directly!
    if (exp.JSON_DATA && typeof exp.JSON_DATA === 'object') {
      const orig = exp.JSON_DATA;
      exp = Object.assign({}, orig);
    } else if (typeof exp.JSON_DATA === 'string' && exp.JSON_DATA.trim().startsWith('{')) {
      try {
        exp = Object.assign({}, JSON.parse(exp.JSON_DATA));
      } catch (e) {}
    }

    // Normalization fallbacks
    if (!exp.id) exp.id = String(row[0] || (Date.now() + r));
    if (!exp.title) exp.title = String(exp['ชื่อรายการ'] || exp.name || ('รายการบิล #' + r));
    if (exp.totalAmount === undefined || exp.totalAmount === 0) {
      exp.totalAmount = parseFloat(exp['ยอดต่อเดือน(บาท)'] || exp['ยอดเงิน'] || exp.amount || 0) || 0;
    }

    let m = exp.month || exp['เดือนประจำรอบ'] || exp.date || Utilities.formatDate(new Date(), 'GMT+7', 'yyyy-MM');
    if (m instanceof Date) {
      m = Utilities.formatDate(m, 'GMT+7', 'yyyy-MM');
    } else if (typeof m === 'string' && m.length > 7) {
      m = m.slice(0, 7);
    }
    exp.month = String(m);

    exp.categoryId = String(exp.categoryId || exp.category || '');
    exp.sourceId = String(exp.sourceId || exp.source || '');
    exp.paymentType = exp.paymentType || (exp['รูปแบบชำระ'] === 'ผ่อนชำระ' ? 'installment' : 'normal');
    exp.payerType = exp.payerType || 'single';
    exp.status = exp.status || (exp['สถานะ'] === 'จ่ายแล้ว' ? 'paid' : 'pending');

    if (exp.installmentMonths) exp.installmentMonths = parseInt(exp.installmentMonths) || 1;
    if (exp.currentInstallment) exp.currentInstallment = parseInt(exp.currentInstallment) || 1;
    if (exp.fullTotalAmount) exp.fullTotalAmount = parseFloat(exp.fullTotalAmount) || exp.totalAmount;

    expenses.push(exp);
  }

  return expenses;
}

/**
 * Load raw JSON database from RawData sheet
 */
function loadFromRawDataSheet(ss) {
  const sheet = ss.getSheetByName('RawData') || ss.getSheetByName('rawdata');
  if (!sheet) return null;
  const lastCol = sheet.getLastColumn();
  if (lastCol < 1) return null;

  const vals = sheet.getRange(1, 1, 1, lastCol).getValues()[0];
  let fullStr = '';
  for (let c = 0; c < vals.length; c++) {
    if (typeof vals[c] === 'string') fullStr += vals[c];
  }
  if (fullStr.trim().startsWith('{')) {
    try {
      return JSON.parse(fullStr);
    } catch (e) {}
  }
  return null;
}

/**
 * Diagnostic & Restore helper function
 */
function debugRestoreData() {
  // Clear cached DB in ScriptProperties to force fresh read of sheet
  SCRIPT_PROP.deleteProperty(DB_PROP_KEY);

  const loaded = loadDatabase();
  const ss = SpreadsheetApp.getActiveSpreadsheet();

  const report = {
    spreadsheetFound: !!ss,
    spreadsheetName: ss ? ss.getName() : '',
    spreadsheetId: ss ? ss.getId() : '',
    spreadsheetUrl: ss ? ss.getUrl() : '',
    restoredCounts: {
      members: loaded.members ? loaded.members.length : 0,
      categories: loaded.categories ? loaded.categories.length : 0,
      sources: loaded.sources ? loaded.sources.length : 0,
      expenses: loaded.expenses ? loaded.expenses.length : 0,
      savingsAmount: loaded.savings ? loaded.savings.currentAmount : 0
    },
    firstThreeExpenses: loaded.expenses ? loaded.expenses.slice(0, 3) : []
  };

  Logger.log(JSON.stringify(report, null, 2));
  return report;
}

/**
 * ----------------------------------------------------------------------------
 * 4. Utilities
 * ----------------------------------------------------------------------------
 */
function createJsonResponse(data) {
  return ContentService.createTextOutput(JSON.stringify(data))
    .setMimeType(ContentService.MimeType.JSON);
}
