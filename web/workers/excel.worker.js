// Web Worker: تحليل ملفات Excel/CSV بعيدًا عن الواجهة (يدعم 50,000 صف دون تجميد)
import * as XLSX from '../vendor/xlsx.mjs';
import { readWorkbook } from '../js/engine/sheet.js';
import { compactGrid, detectHeader, buildTable, analyzeColumns } from '../js/engine/table.js';
import { compile } from '../js/engine/template.js';
import { countSms } from '../js/engine/sms.js';
import { buildRecipients } from '../js/engine/phone.js';

let book = null;      // { sheets }
let compactRes = null;
let table = null;
let ps = {};

const post = (type, data, id) => self.postMessage({ type, id, ...data });

function analyzeSheet(i, headerRow, headerRows) {
  const sheet = book.sheets[i];
  compactRes = compactGrid(sheet.grid);
  const det = detectHeader(compactRes.rows, ps);
  let hr = det.headerRow, hrs = det.headerRows;
  if (headerRow !== undefined && headerRow !== null) {
    // headerRow يأتي كرقم صف أصلي في الورقة
    hr = headerRow < 0 ? -1 : compactRes.rowIdx.indexOf(headerRow);
    hrs = headerRows || 1;
  }
  table = buildTable(compactRes, hr, hrs);
  const columns = analyzeColumns(table, ps);
  // أول 30 صفًا خامًا من الورقة (لاختيار صف العناوين يدويًا)
  const raw = compactRes.rows.slice(0, 30).map((r, k) => ({ n: compactRes.rowIdx[k], cells: r }));
  return {
    sheet: i,
    headers: table.headers,
    rows: table.rows,
    rowNums: table.rowNums,
    headerRow: table.headerRow,
    headerRows: table.headerRows,
    detected: det.headerRow < 0 ? -1 : compactRes.rowIdx[det.headerRow],
    detectedRows: det.headerRows,
    confidence: det.confidence,
    removedTotals: table.removedTotals,
    columns,
    raw,
  };
}

self.onmessage = async (e) => {
  const { type, id } = e.data;
  try {
    if (type === 'parse') {
      ps = e.data.phoneSettings || {};
      const t0 = performance.now();
      book = readWorkbook(XLSX, e.data.buffer, e.data.name, ps, (p, label) => post('progress', { p, label }, id));
      const sheets = book.sheets.map((s, i) => ({ index: i, name: s.name, rows: s.rows, phones: s.phones, hidden: s.hidden }));
      const visible = sheets.filter((s) => s.rows > 0);
      if (!visible.length) throw new Error('الملف فارغ — لا توجد بيانات في أي ورقة');
      const suggested = [...visible].sort((a, b) => b.phones - a.phones || b.rows - a.rows)[0].index;
      post('progress', { p: 0.9, label: 'اكتشاف العناوين وتحليل الأعمدة' }, id);
      const analysis = analyzeSheet(suggested);
      post('progress', { p: 1, label: 'اكتمل' }, id);
      post('parsed', { sheets, suggested, analysis, encoding: book.encoding, delimiter: book.delimiter, ms: Math.round(performance.now() - t0) }, id);
    } else if (type === 'sheet') {
      post('analysis', { analysis: analyzeSheet(e.data.sheet, e.data.headerRow, e.data.headerRows) }, id);
    } else if (type === 'stats') {
      // حساب دقيق لكل مستلم: الأجزاء، الفراغات، أطول رسالة
      const { tpl, recipients, headers, rows } = e.data;
      const R = rows || table.rows;
      const c = compile(tpl, headers || table.headers);
      const now = new Date();
      let segments = 0, longest = -1, longestLen = -1, ucs = 0;
      const emptyBy = {};
      const segHist = {};
      for (let k = 0; k < recipients.length; k++) {
        const rr = recipients[k];
        const res = c.render(R[rr.row], rr.rowNum, now);
        const cnt = countSms(res.text);
        segments += cnt.segments;
        segHist[cnt.segments] = (segHist[cnt.segments] || 0) + 1;
        if (cnt.encoding === 'UCS-2') ucs++;
        if (cnt.units > longestLen) { longestLen = cnt.units; longest = k; }
        for (const v of res.empty) (emptyBy[v] ||= []).push(k);
      }
      post('stats', { segments, longest, longestLen, ucs, emptyBy, segHist, count: recipients.length, unknown: c.unknown.map((u) => ({ name: u.name, suggest: u.suggest })) }, id);
    } else if (type === 'recipients') {
      const { phoneCols, mode, phoneSettings, blacklist, dupMode } = e.data;
      const res = buildRecipients(table.rows, phoneCols, mode, phoneSettings, new Set(blacklist || []), dupMode || 'keep');
      post('recipients', res, id);
    }
  } catch (err) {
    post('error', { message: err?.message || String(err) }, id);
  }
};
