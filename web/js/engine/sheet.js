// تحويل ملف Excel/CSV إلى شبكات صفوف (مع فك الخلايا المدمجة)
import { readCsv } from './csv.js';
import { phoneDensity } from './table.js';

const DATE_FMT = /(?:^|[^"\\])(?:[dmy]{1,4}[\/\-. ][dmy]{1,4}|yyyy|dd\/|mm\/|d\/m|m\/d)/i;

function excelDate(serial) {
  return new Date(Math.round((serial - 25569) * 86400000));
}

function cellValue(XLSX, cell) {
  if (!cell) return null;
  switch (cell.t) {
    case 'n': {
      const z = cell.z || '';
      if (z && (XLSX.SSF.is_date(z) || DATE_FMT.test(z)) && cell.v > 0 && cell.v < 2958466) return excelDate(cell.v);
      return cell.v;
    }
    case 'd': return cell.v instanceof Date ? cell.v : null;
    case 's': case 'str': { const s = String(cell.v ?? '').trim(); return s === '' ? null : s; }
    case 'b': return cell.v ? 'TRUE' : 'FALSE';
    default: return null;
  }
}

/** ورقة → مصفوفة صفوف، مع تعبئة الخلايا المدمجة بالقيمة الأصلية */
export function sheetToGrid(XLSX, ws, onProgress) {
  if (!ws || !ws['!ref']) return [];
  const range = XLSX.utils.decode_range(ws['!ref']);
  const R0 = range.s.r, C0 = range.s.c;
  const nR = range.e.r - R0 + 1, nC = Math.min(range.e.c - C0 + 1, 200);
  const cols = [];
  for (let c = 0; c < nC; c++) cols.push(XLSX.utils.encode_col(C0 + c));
  const grid = new Array(nR);
  for (let r = 0; r < nR; r++) {
    const row = new Array(nC).fill(null);
    const rn = String(R0 + r + 1);
    let any = false;
    for (let c = 0; c < nC; c++) {
      const v = cellValue(XLSX, ws[cols[c] + rn]);
      if (v !== null) { row[c] = v; any = true; }
    }
    grid[r] = any ? row : [];
    if (onProgress && r % 2000 === 0) onProgress(r / nR);
  }
  // فك الدمج
  for (const m of ws['!merges'] || []) {
    const sr = m.s.r - R0, sc = m.s.c - C0;
    if (sr < 0 || sc < 0 || sr >= nR || sc >= nC) continue;
    const v = (grid[sr] || [])[sc] ?? null;
    if (v === null) continue;
    for (let r = sr; r <= Math.min(m.e.r - R0, nR - 1); r++) {
      if (!grid[r] || grid[r].length === 0) grid[r] = new Array(nC).fill(null);
      for (let c = sc; c <= Math.min(m.e.c - C0, nC - 1); c++) if (grid[r][c] === null) grid[r][c] = v;
    }
  }
  // صفوف فارغة → مصفوفات بطول ثابت للتوحيد
  for (let r = 0; r < nR; r++) if (grid[r].length === 0) grid[r] = new Array(nC).fill(null);
  return grid;
}

/** قراءة ملف كامل → أوراق */
export function readWorkbook(XLSX, buf, name, ps, onProgress = () => {}) {
  const ext = (name.split('.').pop() || '').toLowerCase();
  if (ext === 'csv' || ext === 'tsv' || ext === 'txt') {
    const { rows, encoding, delimiter } = readCsv(new Uint8Array(buf), name);
    return { sheets: [{ name: name.replace(/\.[^.]+$/, ''), grid: rows, rows: rows.length, phones: phoneDensity(rows, ps) }], encoding, delimiter, kind: 'csv' };
  }
  onProgress(0.15, 'فك ضغط الملف');
  const wb = XLSX.read(new Uint8Array(buf), { type: 'array', cellNF: true, cellDates: false, cellText: false, cellStyles: false, sheetStubs: false, WTF: false });
  const sheets = [];
  const names = wb.SheetNames;
  names.forEach((sn, i) => {
    const ws = wb.Sheets[sn];
    const base = 0.25 + (0.6 * i) / names.length;
    onProgress(base, `قراءة الورقة «${sn}»`);
    const grid = sheetToGrid(XLSX, ws, (p) => onProgress(base + (0.6 / names.length) * p, `قراءة الورقة «${sn}»`));
    // حذف الصفوف الفارغة في النهاية
    let end = grid.length;
    while (end > 0 && grid[end - 1].every((v) => v === null)) end--;
    grid.length = end;
    const hidden = wb.Workbook?.Sheets?.[i]?.Hidden;
    sheets.push({ name: sn, grid, rows: grid.filter((r) => r.some((v) => v !== null)).length, phones: phoneDensity(grid, ps), hidden: !!hidden });
  });
  return { sheets, kind: ext };
}
