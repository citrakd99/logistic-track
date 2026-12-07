/* Emulator minimal layanan Google Apps Script untuk menguji kode gas/*.gs apa adanya di Node.
 * Bukan untuk produksi — hanya untuk test integrasi & server lokal (tests/mock-server.js). */
const fs = require('fs'), path = require('path'), vm = require('vm'), crypto = require('crypto');

function toBuf(x) { if (typeof x === 'string') return Buffer.from(x, 'utf8'); return Buffer.from(x.map(b => b & 255)); }
const toSigned = buf => [...buf].map(b => (b > 127 ? b - 256 : b));

class Sheet {
  constructor(name, rows) { this.name = name; this.data = rows ? rows.map(r => r.slice()) : []; this.maxRows = Math.max(1000, this.data.length); }
  getName() { return this.name; }
  getLastRow() { for (let i = this.data.length - 1; i >= 0; i--) if ((this.data[i] || []).some(v => v !== '' && v != null)) return i + 1; return 0; }
  getMaxRows() { return this.maxRows; }
  getMaxColumns() { return 26; }
  insertColumnsAfter() { }
  clearContents() { this.data = []; }
  deleteRow(r) { this.data.splice(r - 1, 1); }
  hideColumns(c) { (this.hidden = this.hidden || new Set()).add(c); }
  setColumnWidth() { }
  getProtections() { return this.prot ? [this.prot] : []; }
  protect() { const p = { setDescription: () => p, setWarningOnly: (w) => { p.warning = w; return p; } }; this.prot = p; return p; }
  insertRowsAfter(r, n) { if (this.readOnly) throw new Error('You do not have permission to access the requested document.'); if (r < this.data.length) this.data.splice(r, 0, ...Array.from({ length: n }, () => [])); this.maxRows += n; }
  setFrozenRows() { }
  getDataRange() { const lr = this.getLastRow(), lc = Math.max(1, ...Array.from(this.data, r => (r || []).length)); return this.getRange(1, 1, Math.max(1, lr), lc); }
  getRange(r, c, nr = 1, nc = 1) {
    const sh = this;
    if (r + nr - 1 > sh.maxRows) throw new Error('Range di luar batas sheet');
    return {
      getSheet() { return sh; }, getRow() { return r; }, getColumn() { return c; }, getNumRows() { return nr; },
      getValues() { const out = []; for (let i = 0; i < nr; i++) { const row = []; for (let j = 0; j < nc; j++) { const v = (sh.data[r - 1 + i] || [])[c - 1 + j]; row.push(v === undefined || v === null ? '' : v); } out.push(row); } return out; },
      copyTo() { return this; },
      setValues(v) { if (sh.readOnly) throw new Error('You do not have permission to access the requested document.'); if (v.length !== nr || v[0].length !== nc) throw new Error('Ukuran setValues tidak cocok'); for (let i = 0; i < nr; i++) { sh.data[r - 1 + i] = sh.data[r - 1 + i] || []; for (let j = 0; j < nc; j++) sh.data[r - 1 + i][c - 1 + j] = v[i][j]; } return this; },
      setRichTextValue(rt) { if (sh.readOnly) throw new Error('You do not have permission to access the requested document.'); sh.data[r - 1] = sh.data[r - 1] || []; sh.data[r - 1][c - 1] = rt.text; (sh.links = sh.links || {})[r + ':' + c] = rt.links; return this; },
      getValue() { const v = (sh.data[r - 1] || [])[c - 1]; return v === undefined || v === null ? '' : v; },
      setValue(v) { if (sh.readOnly) throw new Error('You do not have permission to access the requested document.'); sh.data[r - 1] = sh.data[r - 1] || []; sh.data[r - 1][c - 1] = v; return this; },
      setDataValidation(rule) { (sh.validations = sh.validations || {})[c] = rule; if (c === 3) sh.validation = { row: r, col: c, n: nr, rule }; return this; },
      setFontWeight() { return this; }, setNumberFormat() { return this; }
    };
  }
}
class Spreadsheet {
  constructor(id, name, sheets, tz) { this.id = id; this.name = name; this.sheets = sheets || [new Sheet('Sheet1')]; this.tz = tz === undefined ? 'Asia/Jakarta' : tz; }
  getId() { return this.id; } getName() { return this.name; } getUrl() { return 'https://docs.google.com/spreadsheets/d/' + this.id + '/edit'; }
  getSpreadsheetTimeZone() { return this.tz; }
  getSheets() { return this.sheets; }
  getSheetByName(n) { return this.sheets.find(s => s.name === n) || null; }
  insertSheet(n) { const s = new Sheet(n); this.sheets.push(s); return s; }
  deleteSheet(s) { this.sheets = this.sheets.filter(x => x !== s); }
}

function createEnv(opts = {}) {
  const files = {};   // id -> {name, mime, updated, ss?, rows?}
  const folders = {};
  function mkFolder(id, name, parent) {
    if (folders[id]) return folders[id];
    const f = { id, name, parent, getId: () => id, getName: () => name, isTrashed: () => false, getUrl: () => 'https://drive.google.com/drive/folders/' + id,
      getFoldersByName: n => { const hit = Object.values(folders).filter(x => x.parent === id && x.name === n); let i = 0; return { hasNext: () => i < hit.length, next: () => hit[i++] }; },
      createFolder: n => mkFolder('fold' + Object.keys(folders).length, n, id),
      createFile: blob => { const fid = 'file' + Object.keys(files).length + crypto.randomUUID().slice(0, 4); files[fid] = { name: blob.getName(), mime: blob.getContentType(), updated: Date.now(), bytes: blob.getBytes(), folder: id }; files[fid].owner = opts.email || 'owner@x.co'; return { getId: () => fid, getUrl: () => 'https://drive.google.com/file/d/' + fid + '/view', setDescription() { }, setSharing: (a, p) => { files[fid].sharing = a + ':' + p; } }; } };
    folders[id] = f; return f;
  }
  const props = {}, cache = new Map();
  const env = {
    MimeType: { GOOGLE_SHEETS: 'application/vnd.google-apps.spreadsheet' },
    console,
    PropertiesService: { getScriptProperties: () => ({
      getProperty: k => (k in props ? props[k] : null), setProperty: (k, v) => { props[k] = String(v); }, setProperties: o => { for (const k in o) props[k] = String(o[k]); }, deleteProperty: k => { delete props[k]; }
    }) },
    CacheService: { getScriptCache: () => ({
      get: k => { const e = cache.get(k); return e && e.x > Date.now() ? e.v : null; },
      getAll: ks => { const o = {}; ks.forEach(k => { const e = cache.get(k); if (e && e.x > Date.now()) o[k] = e.v; }); return o; },
      put: (k, v, t) => cache.set(k, { v: String(v), x: Date.now() + (t || 600) * 1000 }),
      putAll: (m, t) => { for (const k in m) cache.set(k, { v: String(m[k]), x: Date.now() + (t || 600) * 1000 }); },
      remove: k => cache.delete(k)
    }) },
    LockService: { getScriptLock: () => ({ tryLock: () => true, waitLock: () => { }, releaseLock: () => { } }) },
    Session: { getScriptTimeZone: () => 'Asia/Jakarta', getEffectiveUser: () => ({ getEmail: () => opts.email || 'owner@x.co' }) },
    UrlFetchApp: { fetch: (url, params) => { if (!opts.urlFetch) throw new Error('UrlFetch tidak tersedia'); const body = opts.urlFetch(url, params); return { getContentText: () => body, getResponseCode: () => 200 }; } },
    Utilities: {
      Charset: { UTF_8: 'utf8' },
      getUuid: () => crypto.randomUUID(),
      computeHmacSha256Signature: (v, k) => toSigned(crypto.createHmac('sha256', toBuf(k)).update(toBuf(v)).digest()),
      base64Decode: s => toSigned(Buffer.from(String(s), 'base64')),
      base64Encode: b => toBuf(b).toString('base64'),
      base64EncodeWebSafe: b => toBuf(b).toString('base64').replace(/\+/g, '-').replace(/\//g, '_'),
      base64DecodeWebSafe: s => toSigned(Buffer.from(s.replace(/-/g, '+').replace(/_/g, '/'), 'base64')),
      newBlob: (x, mime, name) => ({ getBytes: () => toSigned(toBuf(x)), getDataAsString: () => toBuf(x).toString('utf8'), getContentType: () => mime, getName: () => name }),
      formatDate: (d, tz, fmt) => {
        if (typeof tz !== 'string' || !tz) throw new Error('Argumen tak valid: timeZone. Seharusnya bertipe: String');
        const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' }).formatToParts(d).map(x => [x.type, x.value]));
        return String(fmt).replace('yyyy', p.year).replace('MM', p.month).replace('dd', p.day).replace('HH', p.hour).replace('mm', p.minute).replace('ss', p.second);
      }
    },
    ContentService: { MimeType: { JSON: 'json' }, createTextOutput: s => ({ content: s, setMimeType() { return this; } }) },

    DriveApp: {
      Permission: { EDIT: 'EDIT', VIEW: 'VIEW' }, Access: { PRIVATE: 'PRIVATE', ANYONE_WITH_LINK: 'ANYONE_WITH_LINK' },
      getRootFolder: () => mkFolder('root', 'My Drive'),
      getFolderById: id => { if (!folders[id]) throw new Error('no folder'); return folders[id]; },
      getFileById: id => { const f = files[id]; if (!f) throw new Error('File not found: ' + id);
        return { getOwner: () => ({ getEmail: () => f.owner || 'owner@x.co' }), getEditors: () => (f.editors || []).map(e => ({ getEmail: () => e })), getViewers: () => (f.viewers || []).map(e => ({ getEmail: () => e })), addViewers: l => { f.sharedWith = (f.sharedWith || []).concat(l); }, getSharingPermission: () => 'VIEW', getSharingAccess: () => 'ANYONE_WITH_LINK', getName: () => f.name, getMimeType: () => f.mime, getLastUpdated: () => new Date(f.updated), getUrl: () => 'https://docs.google.com/spreadsheets/d/' + id + '/edit', getBlob: () => f.bytes ? { getBytes: () => f.bytes, getContentType: () => f.mime, rows: f.rows } : { rows: f.rows }, setTrashed: () => { f.trashed = true; }, setSharing: (a, p) => { f.sharing = a + ':' + p; } }; }
    },
    Drive: { Files: {
      create: (res, blob) => { const id = 'tmp' + crypto.randomUUID().replace(/-/g, ''); files[id] = { name: res.name, mime: res.mimeType, updated: Date.now(), ss: new Spreadsheet(id, res.name, [new Sheet('MASTER', blob.rows)]) }; return { id }; },
      remove: id => { delete files[id]; }
    } },
    ScriptApp: (() => { const tr = []; return {
      getProjectTriggers: () => tr.slice(),
      deleteTrigger: t => { const i = tr.indexOf(t); if (i >= 0) tr.splice(i, 1); },
      newTrigger: fn => { const mk = () => ({ create: () => { const t = { getHandlerFunction: () => fn }; tr.push(t); return t; } }); return { timeBased: () => ({ everyMinutes: mk }), forSpreadsheet: () => ({ onEdit: mk }) }; }
    }; })(),
    SpreadsheetApp: {
      flush: () => { },
      newRichTextValue: () => { const o = { text: '', links: [] }; const b = { setText: t => { o.text = t; return b; }, setLinkUrl: (s0, e, u) => { o.links.push([o.text.slice(s0, e), u]); return b; }, build: () => o }; return b; }, CopyPasteType: { PASTE_FORMAT: 'PASTE_FORMAT' },
      ProtectionType: { SHEET: 'SHEET' },
      newDataValidation: () => { const rule = {}; const b = { requireDate: () => { rule.date = true; return b; }, requireValueInList: (l) => { rule.list = l.slice(); return b; }, setAllowInvalid: (x) => { rule.allowInvalid = x; return b; }, setHelpText: () => b, build: () => rule }; return b; },
      getActiveSpreadsheet: () => (opts.boundId && files[opts.boundId] ? files[opts.boundId].ss : null),
      getUi: () => { throw new Error('no ui'); },
      openById: id => { const f = files[id]; if (!f || !f.ss) throw new Error('Spreadsheet tidak bisa dibuka: ' + id); return f.ss; },
      create: name => { const id = 'db' + crypto.randomUUID().replace(/-/g, '').slice(0, 30); const ss = new Spreadsheet(id, name); files[id] = { name, mime: env.MimeType.GOOGLE_SHEETS, updated: Date.now(), ss }; return ss; }
    }
  };
  // helper untuk test
  env.__files = files; env.__folders = folders; env.__props = props; env.__cache = cache;
  env.__addSheetFile = (id, name, tab, rows, tz) => { files[id] = { name, mime: env.MimeType.GOOGLE_SHEETS, updated: Date.now(), ss: new Spreadsheet(id, name, [new Sheet(tab, rows)], tz) }; };
  env.__addSheetFileTabs = (id, name, tabs, tz) => { files[id] = { name, mime: env.MimeType.GOOGLE_SHEETS, updated: Date.now(), ss: new Spreadsheet(id, name, tabs.map(t => new Sheet(t[0], t[1])), tz) }; };
  env.__addXlsxFile = (id, name, rows) => { files[id] = { name, mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', updated: Date.now(), rows }; };

  const ctx = vm.createContext(Object.assign({}, env));
  const dir = path.join(__dirname, '..', opts.dir || 'gas');
  const code = fs.readdirSync(dir).filter(f => f.endsWith('.gs')).sort().map(f => fs.readFileSync(path.join(dir, f), 'utf8')).join('\n;\n');
  vm.runInContext(code, ctx, { filename: 'gas-bundle.js' });
  ctx.__env = env;
  ctx.get = (params) => JSON.parse(ctx.doGet({ parameter: params || {} }).content);
  ctx.post = (body) => JSON.parse(ctx.doPost({ postData: { contents: JSON.stringify(body) } }).content);
  return ctx;
}

function prRowsFromXlsx(file) {
  const XLSX = require('xlsx');
  const wb = XLSX.readFile(file, { cellDates: true });
  const name = wb.SheetNames.find(n => n.trim().toUpperCase() === 'TRACKING PR') || wb.SheetNames[0];
  return XLSX.utils.sheet_to_json(wb.Sheets[name], { header: 1, raw: true, defval: '' });
}

module.exports = { createEnv, prRowsFromXlsx };
