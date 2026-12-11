// عميل الـ Web Worker + التصدير إلى Excel
import { bridge } from './bridge.js';

let worker = null;
let seq = 0;
const pending = new Map();

function getWorker() {
  if (worker) return worker;
  worker = new Worker(new URL('../workers/excel.worker.js', import.meta.url), { type: 'module' });
  worker.onmessage = (e) => {
    const { id, type } = e.data;
    const p = pending.get(id);
    if (!p) return;
    if (type === 'progress') { p.onProgress && p.onProgress(e.data.p, e.data.label); return; }
    pending.delete(id);
    if (type === 'error') p.rej(new Error(e.data.message));
    else p.res(e.data);
  };
  worker.onerror = (e) => {
    for (const p of pending.values()) p.rej(new Error(e.message || 'خطأ في محلل الملفات'));
    pending.clear();
    worker = null;
  };
  return worker;
}

function call(msg, onProgress, transfer) {
  const id = ++seq;
  return new Promise((res, rej) => {
    pending.set(id, { res, rej, onProgress });
    getWorker().postMessage({ ...msg, id }, transfer || []);
  });
}

export const parseFile = (buffer, name, phoneSettings, onProgress) => call({ type: 'parse', buffer, name, phoneSettings }, onProgress, [buffer]);
export const analyzeSheet = (sheet, headerRow, headerRows) => call({ type: 'sheet', sheet, headerRow, headerRows }).then((r) => r.analysis);
export const computeStats = (tpl, recipients, headers, rows) => call({ type: 'stats', tpl, recipients, headers, rows });
export const recipientsReport = (phoneCols, mode, phoneSettings, blacklist) => call({ type: 'recipients', phoneCols, mode, phoneSettings, blacklist });

export function readFileBuffer(file, onProgress) {
  return new Promise((res, rej) => {
    const fr = new FileReader();
    fr.onprogress = (e) => e.lengthComputable && onProgress && onProgress(e.loaded / e.total);
    fr.onload = () => res(fr.result);
    fr.onerror = () => rej(fr.error || new Error('تعذر قراءة الملف'));
    fr.readAsArrayBuffer(file);
  });
}

let XLSXp = null;
const lib = () => (XLSXp ||= import('../vendor/xlsx.mjs'));

function toBase64(u8) {
  let s = '';
  const CH = 0x8000;
  for (let i = 0; i < u8.length; i += CH) s += String.fromCharCode.apply(null, u8.subarray(i, i + CH));
  return btoa(s);
}

/** تصدير جدول (مصفوفة صفوف) إلى ملف xlsx */
export async function exportXlsx(fileName, sheetName, aoa, colWidths) {
  const XLSX = await lib();
  const ws = XLSX.utils.aoa_to_sheet(aoa);
  if (colWidths) ws['!cols'] = colWidths.map((w) => ({ wch: w }));
  const wb = XLSX.utils.book_new();
  wb.Workbook = { Views: [{ RTL: true }] };
  XLSX.utils.book_append_sheet(wb, ws, sheetName.slice(0, 31));
  const out = XLSX.write(wb, { bookType: 'xlsx', type: 'array' });
  const name = fileName.endsWith('.xlsx') ? fileName : fileName + '.xlsx';
  return bridge.saveFile(toBase64(new Uint8Array(out)), name, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
}

export function saveJson(name, obj) {
  const u8 = new TextEncoder().encode(JSON.stringify(obj));
  return bridge.saveFile(toBase64(u8), name, 'application/json');
}
