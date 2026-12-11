// تقارير Excel منسقة (ExcelJS): ملخص الحملة + تفاصيل الرسائل + الفاشلة + الأرقام المشتركة
// يعمل في المتصفح وداخل WebView التطبيق؛ المكتبة تُحمّل عند أول تصدير فقط.

const STATUS = {
  delivered: { ar: 'وصلت', fill: 'FFD7F2E3', font: 'FF0B6B3A' },
  sent: { ar: 'أُرسلت', fill: 'FFDDEBF7', font: 'FF1F4E79' },
  failed: { ar: 'فشلت', fill: 'FFFBD5D5', font: 'FF9C0006' },
  sending: { ar: 'جارٍ الإرسال', fill: 'FFFFF2CC', font: 'FF7F6000' },
  queued: { ar: 'لم تُرسل', fill: 'FFEDEFF1', font: 'FF4B5563' },
};
const C = {
  brand: 'FF0B6A60', brandDark: 'FF0A3D38', brandSoft: 'FFE3F2EF', brandLine: 'FFB9DCD5',
  zebra: 'FFF6FAF9', line: 'FFD5E2DF', text: 'FF1F2937', muted: 'FF6B7280', white: 'FFFFFFFF',
  warnFill: 'FFFFF4DB', warnText: 'FF8A5A00',
};
const FONT = 'Arial';

let libPromise = null;
export function loadExcelJS() {
  if (window.ExcelJS) return Promise.resolve(window.ExcelJS);
  if (!libPromise) {
    libPromise = new Promise((res, rej) => {
      const s = document.createElement('script');
      s.src = new URL('../vendor/exceljs.min.js', import.meta.url).href;
      s.onload = () => (window.ExcelJS ? res(window.ExcelJS) : rej(new Error('ExcelJS غير متوفر')));
      s.onerror = () => { libPromise = null; rej(new Error('تعذر تحميل مكتبة Excel')); };
      document.head.appendChild(s);
    });
  }
  return libPromise;
}

/* ───────── أدوات ───────── */
// Excel لا يعرف المناطق الزمنية: نخزن الوقت المحلي كما يراه المستخدم
const xlDate = (t) => (t ? new Date(t - new Date(t).getTimezoneOffset() * 60000) : null);
const fill = (argb) => ({ type: 'pattern', pattern: 'solid', fgColor: { argb } });
const thin = (argb = C.line) => ({ style: 'thin', color: { argb } });
const box = (argb) => ({ top: thin(argb), bottom: thin(argb), left: thin(argb), right: thin(argb) });
const font = (o = {}) => ({ name: FONT, size: 11, color: { argb: C.text }, ...o });
const colLetter = (n) => { let s = ''; while (n > 0) { const m = (n - 1) % 26; s = String.fromCharCode(65 + m) + s; n = Math.floor((n - 1) / 26); } return s; };
const safeSheet = (s) => s.replace(/[\\/?*[\]:]/g, ' ').slice(0, 31);

function durText(ms) {
  if (!ms || ms < 0) return '—';
  const s = Math.round(ms / 1000), h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), x = s % 60;
  return h ? `${h} ساعة ${m} دقيقة` : m ? `${m} دقيقة ${x} ثانية` : `${x} ثانية`;
}
function fmtStamp(t) {
  if (!t) return '—';
  const d = new Date(t), p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}/${p(d.getMonth() + 1)}/${p(d.getDate())}  ${p(d.getHours())}:${p(d.getMinutes())}`;
}

function newBook(ExcelJS, title) {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'رسائل';
  wb.title = title;
  wb.created = new Date();
  return wb;
}

function newSheet(wb, name, tabColor, cols) {
  const ws = wb.addWorksheet(safeSheet(name), {
    views: [{ rightToLeft: true, showGridLines: false }],
    properties: { tabColor: { argb: tabColor }, defaultRowHeight: 20 },
    pageSetup: { paperSize: 9, orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0, margins: { left: 0.4, right: 0.4, top: 0.5, bottom: 0.5, header: 0.2, footer: 0.2 } },
    headerFooter: { oddFooter: '&R&"Arial"&8رسائل — أبو عمر البيك&L&"Arial"&9&P / &N' },
  });
  ws.columns = cols.map((w) => ({ width: w }));
  return ws;
}

/** شريط عنوان علوي مدمج */
function banner(ws, ncols, title, sub) {
  const last = colLetter(ncols);
  ws.mergeCells(`A1:${last}1`);
  const t = ws.getCell('A1');
  t.value = title;
  t.font = font({ size: 17, bold: true, color: { argb: C.white } });
  t.fill = fill(C.brand);
  t.alignment = { horizontal: 'right', vertical: 'middle', indent: 1, readingOrder: 'rtl' };
  ws.getRow(1).height = 38;
  ws.mergeCells(`A2:${last}2`);
  const s = ws.getCell('A2');
  s.value = sub;
  s.font = font({ size: 10, color: { argb: C.brandDark } });
  s.fill = fill(C.brandSoft);
  s.alignment = { horizontal: 'right', vertical: 'middle', indent: 1, readingOrder: 'rtl' };
  ws.getRow(2).height = 22;
}

/** عنوان قسم */
function section(ws, row, ncols, text, from = 1) {
  ws.mergeCells(row, from, row, from + ncols - 1);
  const c = ws.getCell(row, from);
  c.value = text;
  c.font = font({ size: 12, bold: true, color: { argb: C.brandDark } });
  c.alignment = { horizontal: 'right', vertical: 'middle', readingOrder: 'rtl' };
  c.border = { bottom: { style: 'medium', color: { argb: C.brand } } };
  for (let k = from + 1; k < from + ncols; k++) ws.getCell(row, k).border = { bottom: { style: 'medium', color: { argb: C.brand } } };
  ws.getRow(row).height = 26;
}

/** جدول بيانات منسق: رأس ملون، خطوط، تظليل متناوب، تجميد، فلترة */
function table(ws, startRow, headers, rows, opts = {}) {
  const hr = ws.getRow(startRow);
  headers.forEach((h, k) => {
    const c = hr.getCell(k + 1);
    c.value = h;
    c.font = font({ bold: true, color: { argb: C.white } });
    c.fill = fill(C.brandDark);
    c.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true, readingOrder: 'rtl' };
    c.border = box(C.brandDark);
  });
  hr.height = 30;
  rows.forEach((vals, r) => {
    const row = ws.getRow(startRow + 1 + r);
    const zebra = r % 2 === 1;
    vals.forEach((v, k) => {
      const c = row.getCell(k + 1);
      c.value = v == null || v === '' ? null : v;
      c.font = font();
      c.border = box();
      if (zebra) c.fill = fill(C.zebra);
      const a = opts.align?.[k] || 'right';
      c.alignment = { horizontal: a, vertical: 'middle', wrapText: !!opts.wrap?.[k], readingOrder: a === 'left' ? 'ltr' : 'rtl' };
      if (opts.numFmt?.[k]) c.numFmt = opts.numFmt[k];
    });
    opts.style?.(row, r);
    if (opts.height) { const h = opts.height(r); if (h) row.height = h; }
    else row.height = 22;
  });
  if (opts.freeze !== false) ws.views = [{ rightToLeft: true, showGridLines: false, state: 'frozen', ySplit: startRow, xSplit: 0, topLeftCell: `A${startRow + 1}` }];
  if (rows.length) ws.autoFilter = { from: { row: startRow, column: 1 }, to: { row: startRow + rows.length, column: headers.length } };
  ws.pageSetup.printTitlesRow = `${startRow}:${startRow}`;
  return startRow + rows.length;
}

function statusCell(c, st) {
  const s = STATUS[st] || STATUS.queued;
  c.value = s.ar;
  c.fill = fill(s.fill);
  c.font = font({ bold: true, color: { argb: s.font } });
  c.alignment = { horizontal: 'center', vertical: 'middle' };
}

/** بطاقة رقم كبيرة (KPI) */
function kpi(ws, row, col, label, value, color, numFmt) {
  ws.mergeCells(row, col, row, col + 1);
  ws.mergeCells(row + 1, col, row + 1, col + 1);
  const l = ws.getCell(row, col), v = ws.getCell(row + 1, col);
  l.value = label;
  l.font = font({ size: 10, bold: true, color: { argb: C.white } });
  l.fill = fill(color);
  l.alignment = { horizontal: 'center', vertical: 'middle' };
  v.value = value;
  v.font = font({ size: 20, bold: true, color: { argb: color } });
  v.fill = fill(C.white);
  v.alignment = { horizontal: 'center', vertical: 'middle' };
  if (numFmt) v.numFmt = numFmt;
  for (const r of [row, row + 1]) for (const k of [col, col + 1]) ws.getCell(r, k).border = box(color);
}

function msgHeight(text, width) {
  const per = Math.max(10, Math.floor(width * 1.3));
  const lines = String(text || '').split('\n').reduce((n, ln) => n + Math.max(1, Math.ceil(ln.length / per)), 0);
  return Math.min(409, Math.max(22, lines * 14.5 + 6));
}

async function finish(wb) {
  const buf = await wb.xlsx.writeBuffer();
  return new Uint8Array(buf);
}

/* ───────── تقرير الحملة ───────── */
export async function buildCampaignReport(c, msgs, { simName, errText } = {}) {
  const ExcelJS = await loadExcelJS();
  const wb = newBook(ExcelJS, `تقرير ${c.name}`);
  const cnt = { queued: 0, sending: 0, sent: 0, delivered: 0, failed: 0 };
  for (const m of msgs) cnt[m.status] = (cnt[m.status] || 0) + 1;
  const total = msgs.length;
  const success = cnt.sent + cnt.delivered;
  const parts = msgs.reduce((n, m) => n + (m.parts || 0), 0);
  const firstT = Math.min(...msgs.map((m) => m.tSending || m.tSent || Infinity));
  const lastT = Math.max(...msgs.map((m) => m.tDelivered || m.tSent || m.tFailed || 0));
  const sim = (m) => (m.slot != null ? `SIM ${m.slot + 1}` : c.mode === 'manual' ? 'يدوي' : '—');
  const reason = (m) => (m.status === 'failed' ? (errText ? errText(m.code, m.err) : m.err || m.code || '') : '');
  const STATE = { running: 'قيد الإرسال', paused: 'متوقفة مؤقتًا', cancelled: 'أُلغيت', done: 'مكتملة' };
  const subtitle = `رسائل · تطوير أبو عمر البيك    |    أُنشئ التقرير: ${fmtStamp(Date.now())}`;

  /* ═══ 1) الملخص ═══ */
  const S = newSheet(wb, 'الملخص', C.brand, [16, 16, 16, 16, 16, 16, 16, 16, 16, 16]);
  banner(S, 10, `تقرير حملة: ${c.name}`, subtitle);
  let r = 4;
  section(S, r, 10, 'معلومات الحملة'); r++;
  const info = [
    ['اسم الحملة', c.name, 'الحالة', STATE[c.state] || c.state || '—'],
    ['ملف البيانات', c.fileName || '—', 'الشريحة', c.mode === 'manual' ? 'إرسال يدوي' : simName || c.simLabel || '—'],
    ['بداية الإرسال', fmtStamp(isFinite(firstT) ? firstT : c.startedAt || c.created), 'نهاية الإرسال', fmtStamp(c.finishedAt || lastT || null)],
    ['المدة', durText((c.finishedAt || lastT) - (isFinite(firstT) ? firstT : c.startedAt)), 'الفاصل بين الرسائل', `${Math.round((c.delayMs || 0) / 1000)} ثانية`],
  ];
  for (const [k1, v1, k2, v2] of info) {
    S.mergeCells(r, 1, r, 2); S.mergeCells(r, 3, r, 5); S.mergeCells(r, 6, r, 7); S.mergeCells(r, 8, r, 10);
    const put = (col, v, isKey) => {
      const cell = S.getCell(r, col);
      cell.value = v;
      cell.font = font(isKey ? { bold: true, color: { argb: C.brandDark } } : {});
      cell.fill = fill(isKey ? C.brandSoft : C.white);
      cell.alignment = { horizontal: 'right', vertical: 'middle', indent: 1, wrapText: true };
    };
    put(1, k1, true); put(3, v1); put(6, k2, true); put(8, v2);
    for (let k = 1; k <= 10; k++) S.getCell(r, k).border = box(C.brandLine);
    S.getRow(r).height = 24;
    r++;
  }
  r++;
  section(S, r, 10, 'النتائج'); r++;
  kpi(S, r, 1, 'إجمالي الرسائل', total, 'FF334155');
  kpi(S, r, 3, 'وصلت للمستلم', cnt.delivered, 'FF0E7A43');
  kpi(S, r, 5, 'أُرسلت', cnt.sent, 'FF1F5FA8');
  kpi(S, r, 7, 'فشلت', cnt.failed, 'FFB42318');
  kpi(S, r, 9, 'نسبة النجاح', total ? success / total : 0, C.brand, '0.0%');
  S.getRow(r).height = 24; S.getRow(r + 1).height = 40;
  r += 3;

  // توزيع الحالات
  section(S, r, 4, 'توزيع الحالات'); section(S, r, 5, 'حسب الشريحة', 6); r++;
  const stRows = ['delivered', 'sent', 'failed', 'sending', 'queued'].filter((k) => cnt[k] || ['delivered', 'sent', 'failed'].includes(k));
  const top = r;
  const th = (row, col, txt) => { const x = S.getCell(row, col); x.value = txt; x.font = font({ bold: true, color: { argb: C.white } }); x.fill = fill(C.brandDark); x.alignment = { horizontal: 'center', vertical: 'middle' }; x.border = box(C.brandDark); };
  S.mergeCells(r, 1, r, 2); th(r, 1, 'الحالة'); th(r, 3, 'العدد'); th(r, 4, 'النسبة');
  r++;
  for (const k of stRows) {
    S.mergeCells(r, 1, r, 2);
    statusCell(S.getCell(r, 1), k);
    const n = S.getCell(r, 3), p = S.getCell(r, 4);
    n.value = cnt[k]; n.font = font({ bold: true }); n.alignment = { horizontal: 'center' }; n.numFmt = '#,##0';
    p.value = total ? cnt[k] / total : 0; p.numFmt = '0.0%'; p.font = font(); p.alignment = { horizontal: 'center' };
    for (let q = 1; q <= 4; q++) S.getCell(r, q).border = box();
    S.getRow(r).height = 22;
    r++;
  }
  S.addConditionalFormatting({ ref: `D${top + 1}:D${r - 1}`, rules: [{ type: 'dataBar', minLength: 0, maxLength: 100, cfvo: [{ type: 'num', value: 0 }, { type: 'num', value: 1 }], color: { argb: 'FF5FB8AA' }, gradient: false }] });
  // حسب الشريحة
  const bySim = new Map();
  for (const m of msgs) {
    const k = sim(m);
    const o = bySim.get(k) || { ok: 0, del: 0, fail: 0, n: 0 };
    o.n++; if (m.status === 'delivered') o.del++; if (m.status === 'sent' || m.status === 'delivered') o.ok++; if (m.status === 'failed') o.fail++;
    bySim.set(k, o);
  }
  let rs = top;
  th(rs, 6, 'الشريحة'); th(rs, 7, 'الإجمالي'); th(rs, 8, 'نجحت'); th(rs, 9, 'وصلت'); th(rs, 10, 'فشلت');
  rs++;
  for (const [k, o] of bySim) {
    const vals = [k, o.n, o.ok, o.del, o.fail];
    vals.forEach((v, q) => { const x = S.getCell(rs, 6 + q); x.value = v; x.font = font(q === 0 ? { bold: true } : {}); x.alignment = { horizontal: 'center' }; x.border = box(); if (q) x.numFmt = '#,##0'; });
    if (o.fail) S.getCell(rs, 10).font = font({ bold: true, color: { argb: STATUS.failed.font } });
    S.getRow(rs).height = 22;
    rs++;
  }
  r = Math.max(r, rs) + 1;

  // أسباب الفشل
  const reasons = new Map();
  for (const m of msgs) if (m.status === 'failed') { const k = reason(m) || 'غير معروف'; reasons.set(k, (reasons.get(k) || 0) + 1); }
  if (reasons.size) {
    section(S, r, 10, 'أسباب الفشل'); r++;
    S.mergeCells(r, 1, r, 7); th(r, 1, 'السبب'); S.mergeCells(r, 8, r, 9); th(r, 8, 'عدد الرسائل'); th(r, 10, 'النسبة'); r++;
    for (const [k, n] of [...reasons].sort((a, b) => b[1] - a[1])) {
      S.mergeCells(r, 1, r, 7); S.mergeCells(r, 8, r, 9);
      const a = S.getCell(r, 1); a.value = k; a.font = font({ color: { argb: STATUS.failed.font } }); a.alignment = { horizontal: 'right', indent: 1, vertical: 'middle' };
      const b = S.getCell(r, 8); b.value = n; b.font = font({ bold: true }); b.alignment = { horizontal: 'center' };
      const p = S.getCell(r, 10); p.value = n / cnt.failed; p.numFmt = '0%'; p.alignment = { horizontal: 'center' }; p.font = font();
      for (let q = 1; q <= 10; q++) S.getCell(r, q).border = box();
      S.getRow(r).height = 22;
      r++;
    }
    r++;
  }

  // الأرقام المشتركة
  const sharedMsgs = msgs.filter((m) => m.shared > 1);
  const sharedNums = new Set(sharedMsgs.map((m) => m.to));
  if (sharedNums.size) {
    section(S, r, 10, 'تنبيه: أرقام مشتركة'); r++;
    S.mergeCells(r, 1, r, 10);
    const w = S.getCell(r, 1);
    w.value = `عدد الأرقام المشتركة بين أكثر من صف: ${sharedNums.size} (عدد رسائلها: ${sharedMsgs.length}). لم يُحذف أي رقم، وأُرسل لكل صف رسالته الخاصة. التفاصيل في ورقة «الأرقام المشتركة».`;
    w.font = font({ bold: true, color: { argb: C.warnText } }); w.fill = fill(C.warnFill);
    w.alignment = { horizontal: 'right', vertical: 'middle', wrapText: true, indent: 1 };
    w.border = box('FFF0C36D');
    S.getRow(r).height = 36;
    r += 2;
  }

  // نص القالب
  if (c.template) {
    section(S, r, 10, 'نص الرسالة (القالب)'); r++;
    S.mergeCells(r, 1, r, 10);
    const t = S.getCell(r, 1);
    t.value = c.template;
    t.font = font({ color: { argb: C.text } }); t.fill = fill(C.zebra);
    t.alignment = { horizontal: 'right', vertical: 'top', wrapText: true, indent: 1, readingOrder: 'rtl' };
    t.border = box(C.brandLine);
    S.getRow(r).height = msgHeight(c.template, 150);
    r++;
  }
  S.pageSetup.printArea = `A1:J${r}`;

  /* ═══ 2) تفاصيل الرسائل ═══ */
  const W = [6, 26, 15, 9, 13, 19, 19, 8, 9, 28, 18, 9, 60];
  const D = newSheet(wb, 'تفاصيل الرسائل', 'FF1F5FA8', W);
  banner(D, W.length, `تفاصيل الرسائل — ${c.name}`, `${total} رسالة · وصلت ${cnt.delivered} · أُرسلت ${cnt.sent} · فشلت ${cnt.failed}${cnt.queued + cnt.sending ? ` · لم تُرسل ${cnt.queued + cnt.sending}` : ''}`);
  const H = ['#', 'الاسم', 'رقم الهاتف', 'الشريحة', 'الحالة', 'وقت الإرسال', 'وقت الوصول', 'الأجزاء', 'المحاولات', 'سبب الفشل', 'ملاحظة', 'صف الملف', 'نص الرسالة'];
  const DT = 'yyyy/mm/dd hh:mm:ss';
  const rowsD = msgs.map((m) => [m.i + 1, m.name || '', m.to, sim(m), '', xlDate(m.tSent || m.tFailed), xlDate(m.tDelivered), m.parts || null, (m.a || 0) + 1, reason(m), m.shared > 1 ? `مشترك بين ${m.shared} صفوف` : '', m.row || null, m.text || '']);
  table(D, 4, H, rowsD, {
    align: ['center', 'right', 'center', 'center', 'center', 'center', 'center', 'center', 'center', 'right', 'center', 'center', 'right'],
    wrap: { 1: true, 9: true, 12: true },
    numFmt: { 0: '0', 2: '@', 5: DT, 6: DT, 7: '0', 8: '0', 11: '0' },
    height: (k) => msgHeight(rowsD[k][12], W[12]),
    style: (row, k) => {
      const m = msgs[k];
      statusCell(row.getCell(5), m.status);
      row.getCell(5).border = box();
      if (m.status === 'failed') row.getCell(10).font = font({ color: { argb: STATUS.failed.font } });
      if (m.shared > 1) { const x = row.getCell(11); x.fill = fill(C.warnFill); x.font = font({ bold: true, color: { argb: C.warnText } }); }
      row.getCell(1).font = font({ color: { argb: C.muted } });
      row.getCell(13).alignment = { horizontal: 'right', vertical: 'top', wrapText: true, readingOrder: 'rtl' };
    },
  });

  /* ═══ 3) الفاشلة ═══ */
  const failed = msgs.filter((m) => m.status === 'failed');
  if (failed.length) {
    const FW = [6, 26, 15, 9, 34, 19, 9, 60];
    const F = newSheet(wb, 'الرسائل الفاشلة', 'FFB42318', FW);
    banner(F, FW.length, `الرسائل الفاشلة (${failed.length})`, 'يمكنك إعادة إرسالها من التطبيق بزر «إعادة الفاشل» مع اختيار شريحة أخرى');
    const rowsF = failed.map((m) => [m.i + 1, m.name || '', m.to, sim(m), reason(m), xlDate(m.tFailed), (m.a || 0) + 1, m.text || '']);
    table(F, 4, ['#', 'الاسم', 'رقم الهاتف', 'الشريحة', 'سبب الفشل', 'وقت الفشل', 'المحاولات', 'نص الرسالة'], rowsF, {
      align: ['center', 'right', 'center', 'center', 'right', 'center', 'center', 'right'],
      wrap: { 1: true, 4: true, 7: true },
      numFmt: { 2: '@', 5: DT },
      height: (k) => msgHeight(rowsF[k][7], FW[7]),
      style: (row) => { row.getCell(5).font = font({ bold: true, color: { argb: STATUS.failed.font } }); row.getCell(8).alignment = { horizontal: 'right', vertical: 'top', wrapText: true }; },
    });
  }

  /* ═══ 4) الأرقام المشتركة ═══ */
  if (sharedNums.size) {
    const groups = new Map();
    for (const m of sharedMsgs) { const g = groups.get(m.to) || []; g.push(m); groups.set(m.to, g); }
    const GW = [15, 12, 48, 14, 14, 14];
    const G = newSheet(wb, 'الأرقام المشتركة', 'FFE0A100', GW);
    banner(G, GW.length, `أرقام مشتركة بين أكثر من صف (${groups.size})`, 'لم يُحذف أي رقم: كل صف (عائلة) وصلته رسالته الخاصة على نفس الرقم');
    const rowsG = [...groups].sort((a, b) => b[1].length - a[1].length).map(([to, g]) => [
      to, g.length, g.map((m) => m.name || `صف ${m.row || m.i + 1}`).join('، '),
      g.filter((m) => m.status === 'delivered').length, g.filter((m) => m.status === 'sent').length, g.filter((m) => m.status === 'failed').length,
    ]);
    table(G, 4, ['رقم الهاتف', 'عدد الصفوف', 'الأسماء', 'وصلت', 'أُرسلت', 'فشلت'], rowsG, {
      align: ['center', 'center', 'right', 'center', 'center', 'center'],
      wrap: { 2: true },
      numFmt: { 0: '@' },
      height: (k) => msgHeight(rowsG[k][2], GW[2]),
      style: (row) => { row.getCell(2).font = font({ bold: true, color: { argb: C.warnText } }); row.getCell(2).fill = fill(C.warnFill); },
    });
  }

  return finish(wb);
}

/* ───────── جدول عام منسق (للأرقام غير الصالحة وغيرها) ───────── */
export async function buildSimpleTable(title, sub, sheetName, headers, rows, widths, opts = {}) {
  const ExcelJS = await loadExcelJS();
  const wb = newBook(ExcelJS, title);
  const ws = newSheet(wb, sheetName, C.brand, widths);
  banner(ws, headers.length, title, sub);
  table(ws, 4, headers, rows, { align: opts.align || headers.map(() => 'right'), wrap: opts.wrap || {}, numFmt: opts.numFmt || {}, style: opts.style });
  return finish(wb);
}
