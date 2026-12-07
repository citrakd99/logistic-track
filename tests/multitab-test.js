/* Test RF-018: Tracking PR terbagi ke beberapa tab ("Tracking PR" + lanjutan "Tracking PR2").
 * Tab rekap ("Belum Selesai", "Ringkasan", "Sheet1") tidak boleh ikut dibaca (item dobel).
 * Jalankan: node tests/multitab-test.js */
const assert = require('assert');
const { createEnv } = require('./gas-emulator');
let pass = 0, fail = 0;
function t(name, fn) { try { fn(); pass++; console.log('🟩 PASS', name); } catch (e) { fail++; console.log('🟥 FAIL', name, '\n   ', e.stack.split('\n').slice(0, 3).join('\n    ')); } }
const D = s => new Date(s + 'T00:00:00+07:00');
const HDR = ['No.', 'Deskripsi', 'Qty', 'Sat', 'Tanggal PR', 'No. PR', 'Tanggal Permintaan', 'QTY', 'Sat', 'Balance', 'Tanggal Release', 'Tanggal PO', 'No. PO', 'Estimasi Pengiriman', 'QTY', 'Sat', 'Tanggal Terima', 'NO. SJ', 'SUPPLIER', 'STATUS', 'REMARKS', 'FOTO SJ'];
const row = (no, desc, qty, sat, prDate, prNo, status, extra) => { const r = [no, desc, qty, sat, D(prDate), prNo, '', '', '', '', '', '', '', '', '', '', '', '', '', status, '']; Object.assign(r, extra || {}); return r; };
const TAB1 = [['', '', 'TRACKING PURCHASE REQUEST (LOG BOOK MATERIAL)'], [], HDR,
  row(1, 'Sepatu Safety uk 41', 65, 'Pasang', '2026-09-25', 'PR - 001', 'Close', { 16: D('2026-11-03'), 17: '1180 A' }),
  row(2, 'Helm Orange', 140, 'Pcs', '2026-09-25', 'PR - 001', 'Close'), ['', 'U/ APD pekerja'],
  [], row(1, 'Laptop Drafter', 1, 'Unit', '2026-10-12', 'PR - 017', 'Belum PO'),
  [], row(6, 'Apar powder 6Kg', 10, 'Tabung', '2026-11-19', 'PR-143', 'Close')];
const TAB2 = [['', '', 'TRACKING PURCHASE REQUEST (LOG BOOK MATERIAL)'], ['', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', 'Lanjutan dari tab Tracking PR'], [], HDR,
  row(1, 'Pipa Conduit PVC 20mm', 945, 'Batang', '2026-11-20', 'PR-144', 'Close'), row(2, 'Shock Conduit 20mm', 1889, 'Pcs', '2026-11-20', 'PR-144', 'Close'), ['', 'U/ Instalasi Fire Alarm'],
  [], row(1, 'Whiteboard Melamin', 2, 'Lembar', '2026-12-05', 'PR-245', 'Belum PO'), row(2, 'Drum Besi 200 Liter', 1, 'Drum', '2026-12-05', 'PR-245', 'Close'),
  [], row(1, 'Kabel NYM 4x4', 50, 'Meter', '2026-12-06', 'PR-246', 'Belum Release PR'), ['', 'U/ Pompa air temporary']];
const REKAP = [['', '', 'TRACKING PURCHASE REQUEST - BELUM SELESAI'], [], HDR, row(1, 'Laptop Drafter', 1, 'Unit', '2026-10-12', 'PR - 017', 'Belum PO'), row(1, 'Whiteboard Melamin', 2, 'Lembar', '2026-12-05', 'PR-245', 'Belum PO')];
const RINGKAS = [['Ringkasan Status PR'], [], ['Status', 'Jumlah Item'], ['Close', 4]];

const MID = 'MASTERGSHEET0000000000000000000000000000MT', PID = 'PRSHEETMULTI000000000000000000000000000001';
const g = createEnv({ boundId: MID }), env = g.__env;
env.__addSheetFile(MID, 'Master Stok', 'MASTER', [['Nama Barang', 'Satuan', 'Kategori', 'Stok Awal', 'Lokasi Rak', 'Stok Minimum', 'Catatan'], ['Helm Orange', 'Pcs', 'APD', 0, '', '', '']]);
env.__addSheetFileTabs(PID, 'TRACKING PR PROYEK', [['Tracking PR', TAB1], ['Tracking PR2', TAB2], ['Belum Selesai', REKAP], ['Sheet1', [['', '', 'kosong'], [], HDR]], ['Ringkasan', RINGKAS]]);
const tab = n => env.SpreadsheetApp.openById(PID).getSheetByName(n);
g.setup();
const tok = g.post({ action: 'setupAdmin', setupKey: env.__props.SETUP_KEY, email: 'a@x.co', password: 'rahasia123' }).data.token;
let pr;
t('Tidak ada peringatan "file script lama" untuk kode terbaru', () => assert.deepStrictEqual(g.get({ action: 'status' }).data.staleFiles, []));
const reload = () => (pr = g.get({ action: 'pr' }).data);
const find = (prNo, desc) => pr.items.find(i => i.prNo.replace(/\s/g, '') === prNo && i.desc.startsWith(desc));

t('setSources membaca semua tab "Tracking PR…" dan melewati tab rekap', () => {
  const r = g.post({ action: 'setSources', token: tok, prUrl: PID }); assert.ok(r.ok, r.message);
  assert.deepStrictEqual(r.data.pr.tabs, [{ name: 'Tracking PR', items: 4 }, { name: 'Tracking PR2', items: 5 }]);
  reload(); assert.strictEqual(pr.items.length, 9, 'tidak ada item dobel dari "Belum Selesai"');
  assert.deepStrictEqual(pr.prs.map(p => p.prNo), ['PR - 001', 'PR - 017', 'PR-143', 'PR-144', 'PR-245', 'PR-246']);
  assert.strictEqual(new Set(pr.items.map(i => i.id)).size, 9);
  assert.strictEqual(find('PR-245', 'Drum').tab, 'Tracking PR2');
  assert.strictEqual(pr.prs.find(p => p.prNo === 'PR-144').purpose, 'Instalasi Fire Alarm');
  assert.deepStrictEqual(pr.source.tabs.map(x => x.name), ['Tracking PR', 'Tracking PR2']);
});
t('Salinan PR_DATA menyimpan kedua tab; dibaca ulang tetap 9 item', () => {
  const c = env.SpreadsheetApp.openById(MID).getSheetByName('PR_DATA');
  assert.strictEqual(c.data.filter(r => r[0] === '##TAB##').length, 2);
  env.CacheService.getScriptCache().__clear && env.CacheService.getScriptCache().__clear();
  assert.strictEqual(g.post({ action: 'getPR', token: tok }).data.items.length, 9);
});
t('Edit item di tab Tracking PR2 menulis ke baris yang benar di tab itu (tab 1 tidak tersentuh)', () => {
  const it = find('PR-245', 'Whiteboard'), before = JSON.stringify(tab('Tracking PR').data);
  const r = g.post({ action: 'editPR', token: tok, changes: [{ id: it.id, fields: { status: 'Belum Terkirim', poNo: '077.26-300' }, orig: { status: it.status, poNo: it.poNo } }] });
  assert.ok(r.ok, r.message); assert.strictEqual(r.data.updated, 2);
  const w = tab('Tracking PR2').data.find(x => x[1] === 'Whiteboard Melamin'); assert.strictEqual(w[19], 'Belum Terkirim'); assert.strictEqual(w[12], '077.26-300');
  assert.strictEqual(JSON.stringify(tab('Tracking PR').data), before);
  assert.strictEqual(tab('Belum Selesai').data[4][19], 'Belum PO', 'tab rekap tidak ditulis');
  reload(); assert.strictEqual(find('PR-245', 'Whiteboard').status, 'Belum Terkirim');
});
t('Edit item di tab pertama tetap benar', () => {
  const it = find('PR-017', 'Laptop');
  assert.ok(g.post({ action: 'editPR', token: tok, changes: [{ id: it.id, fields: { supplier: 'TOKO X' }, orig: { supplier: '' } }] }).ok);
  assert.strictEqual(tab('Tracking PR').data.find(x => x[1] === 'Laptop Drafter')[18], 'TOKO X');
  assert.strictEqual(tab('Belum Selesai').data[3][18], '', 'baris sama di tab rekap tidak ikut berubah');
});
t('Tambah item ke PR di tab 2 → disisipkan di tab 2 setelah item terakhir PR itu', () => {
  const r = g.post({ action: 'addPRItems', token: tok, prNo: 'PR-144', items: [{ desc: 'Clamp Conduit 20mm', qty: 100, unit: 'Pcs' }] });
  assert.ok(r.ok, r.message); assert.strictEqual(r.data.tab, 'Tracking PR2');
  const d = tab('Tracking PR2').data, i = d.findIndex(x => x[1] === 'Clamp Conduit 20mm');
  assert.strictEqual(d[i - 1][1], 'Shock Conduit 20mm'); assert.strictEqual(d[i][0], 3);
  reload(); assert.strictEqual(find('PR-144', 'Clamp').tab, 'Tracking PR2');
});
t('No. PR berikutnya dihitung dari semua tab; PR baru ditulis di tab terakhir', () => {
  const n = g.post({ action: 'nextPRNo', token: tok }); assert.ok(n.ok, n.message); assert.strictEqual(n.data.prNo, 'PR-247'); assert.strictEqual(n.data.tab, 'Tracking PR2');
  const r = g.post({ action: 'addPR', token: tok, prDate: '2026-12-07', items: [{ desc: 'Paku 5 cm', qty: 1, unit: 'Dus' }], purpose: 'Begisting' });
  assert.ok(r.ok, r.message); assert.strictEqual(r.data.prNo, 'PR-247'); assert.strictEqual(r.data.tab, 'Tracking PR2');
  assert.ok(tab('Tracking PR2').data.some(x => x[5] === 'PR-247')); assert.ok(!tab('Tracking PR').data.some(x => x[5] === 'PR-247'));
  assert.strictEqual(g.post({ action: 'addPR', token: tok, prNo: 'PR-001', items: [{ desc: 'x', qty: 1, unit: 'pcs' }] }).code, 'invalid', 'nomor yang ada di tab 1 ditolak');
});
t('Foto surat jalan PR di tab 2 → link ditulis ke kolom V tab 2', () => {
  const JPG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 0xff, 0xd9]).toString('base64');
  const r = g.post({ action: 'uploadSJ', token: tok, prNo: 'PR-245', sjNo: '1372', files: [{ data: JPG, thumb: 'dGh1bWI=', mime: 'image/jpeg' }] });
  assert.ok(r.ok, r.message); assert.ok(r.data.linkWritten, r.data.linkNote);
  const d = tab('Tracking PR2').data, v = r2 => { const c = d.find(x => x[1] === r2)[21]; return c && c.text !== undefined ? c.text : String(c || ''); };
  assert.ok(/SJ 1372/.test(v('Drum Besi 200 Liter')), v('Drum Besi 200 Liter'));
  assert.ok(!tab('Tracking PR').data.some(x => /SJ 1372/.test(String(x[21] && (x[21].text || x[21])))), 'tab 1 tidak tersentuh');
});
t('Admin bisa menentukan tab yang dibaca sendiri; tab salah ditolak & pengaturan lama dipulihkan', () => {
  assert.strictEqual(g.post({ action: 'setSources', token: tok, prUrl: PID, prTabs: 'Tab Tidak Ada' }).code, 'shape');
  assert.strictEqual(g.post({ action: 'getSettings', token: tok }).data.prTabs, '');
  const r = g.post({ action: 'setSources', token: tok, prUrl: PID, prTabs: 'Tracking PR2' }); assert.ok(r.ok, r.message);
  assert.deepStrictEqual(r.data.pr.tabs.map(x => x.name), ['Tracking PR2']);
  reload(); assert.ok(pr.items.every(i => i.tab === 'Tracking PR2'));
  assert.strictEqual(g.post({ action: 'getSettings', token: tok }).data.prTabs, 'Tracking PR2');
  assert.ok(g.post({ action: 'setSources', token: tok, prUrl: PID, prTabs: '' }).ok); reload();
  assert.deepStrictEqual(pr.source.tabs.map(x => x.name), ['Tracking PR', 'Tracking PR2']);
});
t('File lama 1 tab (tanpa nama "Tracking PR") tetap terbaca dari tab pertama', () => {
  const ID2 = 'PRSHEETSINGLE00000000000000000000000000001';
  env.__addSheetFile(ID2, 'PR lama', 'Log Book', TAB1);
  const r = g.post({ action: 'setSources', token: tok, prUrl: ID2 }); assert.ok(r.ok, r.message);
  assert.deepStrictEqual(r.data.pr.tabs, [{ name: 'Log Book', items: 4 }]);
});
console.log(`\nHasil: ${pass} PASS, ${fail} FAIL`);
process.exit(fail ? 1 : 0);
