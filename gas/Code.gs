/**
 * ============================================================================
 * Money-Pop Vault - Google Apps Script Backend (v6 patch API)
 * ============================================================================
 * Project ID: 1SLbXvbq4avVLRNt71lMNePINA35BZE-43CGfeRl-oyDJW7p9quOPXly6
 * Spreadsheet ID: 1tfz15iDlexM-DjGSwzIPST0zPmrcH8ixyrHMpk-zuQc
 * Spreadsheet Link: https://docs.google.com/spreadsheets/d/1tfz15iDlexM-DjGSwzIPST0zPmrcH8ixyrHMpk-zuQc/edit
 *
 * Access key: set Script property API_KEY (Project Settings > Script properties).
 * While it is unset the API stays open (old behaviour); once set, every call must send it.
 */

const SCRIPT_PROP = PropertiesService.getScriptProperties();
const BACKUP_PREFIX = 'Backup_';
const BACKUP_KEEP = 7;
const LIST_KEYS = ['members', 'categories', 'sources'];

/**
 * ----------------------------------------------------------------------------
 * 1. HTTP GET: return the database
 * ----------------------------------------------------------------------------
 */
function doGet(e) {
  e = e || { parameter: {} };
  if (!isAuthorized(e.parameter.key)) return createJsonResponse({ error: 'unauthorized' });

  const db = loadDatabase();
  // Old vault PINs may still sit in member rows; never serve them
  db.members = (db.members || []).map(function(m) {
    const copy = Object.assign({}, m);
    delete copy.pin;
    return copy;
  });
  return createJsonResponse(db);
}

/**
 * ----------------------------------------------------------------------------
 * 2. HTTP POST: apply a patch { key, expenses: {upserts, deletes}, fields }
 *    The app sends only what it changed, so two devices never overwrite each other.
 * ----------------------------------------------------------------------------
 */
function doPost(e) {
  try {
    const payload = JSON.parse(e.postData.contents);
    if (!isAuthorized(payload.key)) return createJsonResponse({ success: false, error: 'unauthorized' });
    if (payload.op !== 'patch') return createJsonResponse({ success: false, error: 'unsupported request' });

    const lock = LockService.getScriptLock();
    lock.waitLock(20000);
    try {
      const db = loadDatabase();
      applyPatch(db, payload);
      saveDatabase(db);
    } finally {
      lock.releaseLock();
    }
    return createJsonResponse({ success: true, timestamp: Date.now() });
  } catch (err) {
    return createJsonResponse({ success: false, error: err.toString() });
  }
}

function isAuthorized(key) {
  const expected = SCRIPT_PROP.getProperty('API_KEY');
  return !expected || String(key || '') === expected;
}

function applyPatch(db, p) {
  const fields = p.fields || {};
  LIST_KEYS.forEach(function(k) {
    if (k in fields) {
      if (!Array.isArray(fields[k])) throw new Error(k + ' must be a list');
      db[k] = fields[k];
    }
  });
  if ('savings' in fields && fields.savings && typeof fields.savings === 'object') db.savings = fields.savings;

  const ex = p.expenses || {};
  const deletes = {};
  (ex.deletes || []).forEach(function(id) { deletes[String(id)] = true; });
  const upserts = {};
  (ex.upserts || []).forEach(function(x) {
    if (!x || x.id === undefined) throw new Error('expense without id');
    upserts[String(x.id)] = x;
  });

  const seen = {};
  const next = [];
  (db.expenses || []).forEach(function(x) {
    const id = String(x.id);
    if (deletes[id]) return;
    if (upserts[id]) { next.push(upserts[id]); seen[id] = true; } else next.push(x);
  });
  const added = (ex.upserts || []).filter(function(x) { return !seen[String(x.id)] && !deletes[String(x.id)]; });
  db.expenses = dedupeById(added.concat(next));
}

/**
 * ----------------------------------------------------------------------------
 * 3. Storage: RawData sheet is the source of truth, with daily backup sheets
 * ----------------------------------------------------------------------------
 */
function loadDatabase() {
  const db = {
    members: [],
    categories: [],
    sources: [],
    savings: { currentAmount: 0, transactions: [] },
    expenses: []
  };

  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const rawData = loadFromRawDataSheet(ss);
  if (rawData && Array.isArray(rawData.expenses)) {
    Object.assign(db, rawData);
  } else {
    // One-time seed from the legacy "Expenses" tab, only when RawData holds no valid data yet
    db.expenses = loadExpensesFromSheet(ss);
  }
  db.expenses = dedupeById(db.expenses);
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

/**
 * Caller must hold the script lock. Writes the new JSON over the old cells first
 * and only then clears leftover cells, so a timeout can never leave RawData empty.
 */
function saveDatabase(db) {
  if (!Array.isArray(db.expenses) || !Array.isArray(db.members)) throw new Error('refusing to save invalid database');
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let rawSheet = ss.getSheetByName('RawData');
  if (!rawSheet) rawSheet = ss.insertSheet('RawData');

  backupRawDataDaily(ss, rawSheet);

  // Chunk JSON by 40,000 characters across columns to prevent Google Sheets 50k cell limit error
  const str = JSON.stringify(db);
  const chunkSize = 40000;
  const chunks = [];
  for (let i = 0; i < str.length; i += chunkSize) {
    chunks.push(str.slice(i, i + chunkSize));
  }
  const oldCols = rawSheet.getLastColumn();
  rawSheet.getRange(1, 1, 1, chunks.length).setValues([chunks]);
  if (oldCols > chunks.length) rawSheet.getRange(1, chunks.length + 1, 1, oldCols - chunks.length).clearContent();
}

function backupRawDataDaily(ss, rawSheet) {
  if (rawSheet.getLastColumn() < 1) return;
  const name = BACKUP_PREFIX + Utilities.formatDate(new Date(), 'GMT+7', 'yyyyMMdd');
  if (ss.getSheetByName(name)) return;
  rawSheet.copyTo(ss).setName(name).hideSheet();

  const backups = ss.getSheets()
    .filter(function(s) { return s.getName().indexOf(BACKUP_PREFIX) === 0; })
    .map(function(s) { return s.getName(); })
    .sort();
  backups.slice(0, Math.max(0, backups.length - BACKUP_KEEP)).forEach(function(n) {
    ss.deleteSheet(ss.getSheetByName(n));
  });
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
  if (!fullStr.trim()) return null;
  // Never fall back to the legacy seed when RawData has content we cannot read: the next save would overwrite it
  return JSON.parse(fullStr);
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
