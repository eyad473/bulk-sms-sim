// اكتشاف صف العناوين، بناء الجدول، وتحليل الأعمدة
import { norm, cellText, isBlank, hasArabic, toLatinDigits } from './text.js';
import { headerTypeScore, isHeaderWord, TOTAL_WORDS, TYPES } from './dictionary.js';
import { looksLikePhone } from './phone.js';

const SCAN_ROWS = 15;

/** نوع الخلية المبسّط لمقارنة صف العناوين بما تحته */
function kind(v, ps) {
  if (isBlank(v)) return 'empty';
  if (v instanceof Date) return 'date';
  if (typeof v === 'number') return looksLikePhone(v, ps) ? 'phone' : 'num';
  const s = toLatinDigits(String(v)).trim();
  if (/^[+\d\s\-()./]{7,}$/.test(s) && looksLikePhone(s, ps)) return 'phone';
  if (/^[-+]?[\d,]+(?:\.\d+)?$/.test(s)) return 'num';
  if (/^\d{1,4}[\/\-.]\d{1,2}[\/\-.]\d{1,4}$/.test(s)) return 'date';
  return 'text';
}

/** يحذف الصفوف والأعمدة الفارغة تمامًا مع الاحتفاظ بأرقامها الأصلية */
export function compactGrid(grid) {
  const rowIdx = [];
  let maxC = 0;
  for (let r = 0; r < grid.length; r++) {
    const row = grid[r] || [];
    if (row.some((v) => !isBlank(v))) { rowIdx.push(r); if (row.length > maxC) maxC = row.length; }
  }
  const colIdx = [];
  for (let c = 0; c < maxC; c++) {
    for (const r of rowIdx) if (!isBlank(grid[r][c])) { colIdx.push(c); break; }
  }
  const rows = rowIdx.map((r) => colIdx.map((c) => { const v = grid[r][c]; return isBlank(v) ? null : v; }));
  return { rows, rowIdx, colIdx };
}

/** عرض الجدول النموذجي (لتجاهل صفوف العناوين الرئيسية ذات الخلية الواحدة) */
function typicalWidth(rows) {
  const counts = rows.slice(0, 300).map((r) => r.filter((v) => !isBlank(v)).length).sort((a, b) => a - b);
  if (!counts.length) return 1;
  return Math.max(1, counts[Math.floor(counts.length * 0.8)]);
}

/** درجة كل صف من أول 15 صفًا كمرشح لصف العناوين */
export function scoreHeaderRows(rows, ps) {
  const W = typicalWidth(rows);
  const n = Math.min(SCAN_ROWS, rows.length);
  const scores = [];
  for (let r = 0; r < n; r++) {
    const row = rows[r];
    const cells = row.map((v, c) => ({ v, c })).filter((x) => !isBlank(x.v));
    const ne = cells.length;
    if (ne === 0 || (ne < 2 && W > 1)) { scores.push({ row: r, score: 0 }); continue; }
    const fill = Math.min(1, ne / W);
    const kinds = cells.map((x) => kind(x.v, ps));
    const textShort = kinds.filter((k, i) => k === 'text' && cellText(cells[i].v).length <= 40).length / ne;
    const uniq = new Set(cells.map((x) => norm(cellText(x.v)))).size / ne;
    const dict = cells.filter((x) => isHeaderWord(cellText(x.v))).length / ne;
    // اختلاف النوع عن الصفوف التي تحته
    const below = [];
    for (let k = r + 1; k < rows.length && below.length < 8; k++) below.push(rows[k]);
    let diffCols = 0, cmpCols = 0;
    cells.forEach((x, i) => {
      const bk = below.map((b) => kind(b[x.c], ps)).filter((k) => k !== 'empty');
      if (!bk.length) return;
      cmpCols++;
      const differ = bk.filter((k) => k !== kinds[i]).length / bk.length;
      // عمود نصي تحته نص: نقارن طول النص (العناوين أقصر عادة) وتكرار القيمة
      if (differ < 0.5 && kinds[i] === 'text') {
        const same = below.filter((b) => norm(cellText(b[x.c])) === norm(cellText(x.v))).length;
        diffCols += same ? 0 : 0.35;
      } else diffCols += differ;
    });
    const typeDiff = cmpCols ? diffCols / cmpCols : 0;
    const dataLike = kinds.filter((k) => k === 'phone' || k === 'num' || k === 'date').length / ne;
    let score = (0.3 * textShort + 0.15 * uniq + 0.25 * typeDiff + 0.3 * dict) * Math.pow(fill, 1.2);
    score *= 1 - Math.min(0.9, dataLike * 1.2);
    if (!below.length) score *= 0.2;
    scores.push({ row: r, score: Math.round(score * 1000) / 1000, textShort, uniq, dict, typeDiff, fill, dataLike });
  }
  return scores;
}

/** هل الصف "أب" لعناوين من صفين؟ (مجموعات مدمجة فوق عناوين فرعية) */
function isParentRow(rows, p, sub, ps) {
  if (p < 0) return false;
  const top = rows[p], bot = rows[sub];
  const ne = top.filter((v) => !isBlank(v));
  if (ne.length < 2) return false;
  if (ne.some((v) => { const k = kind(v, ps); return k !== 'text'; })) return false;
  const uniq = new Set(ne.map((v) => norm(cellText(v))));
  if (uniq.size < 2) return false;
  // مؤشرات الدمج: قيمة مكررة في خلايا متجاورة، أو خلية فارغة فوق عنوان فرعي
  let adjDup = 0, gaps = 0;
  for (let c = 0; c < top.length; c++) {
    if (c > 0 && !isBlank(top[c]) && norm(cellText(top[c])) === norm(cellText(top[c - 1]))) adjDup++;
    if (isBlank(top[c]) && !isBlank(bot[c])) gaps++;
  }
  // خلايا مدموجة رأسيًا (نفس القيمة في الصفين) تدل على عناوين من صفين
  let vert = 0;
  for (let c = 0; c < top.length; c++) if (!isBlank(top[c]) && norm(cellText(top[c])) === norm(cellText(bot[c]))) vert++;
  return adjDup > 0 || (gaps > 0 && vert > 0) || (vert > 0 && adjDup >= 0 && ne.length < top.length && gaps > 0);
}

/** دمج عنوانين: "الرئيسي - الفرعي" */
export function combineHeader(top, sub) {
  const t = cellText(top), s = cellText(sub);
  if (!t) return s;
  if (!s) return t;
  if (norm(t) === norm(s)) return s;
  return `${t} - ${s}`;
}

/** يكتشف صف العناوين تلقائيًا */
export function detectHeader(rows, ps) {
  const scores = scoreHeaderRows(rows, ps);
  let best = scores.reduce((a, b) => (b.score > a.score ? b : a), { row: -1, score: 0 });
  if (best.score < 0.28) return { headerRow: -1, headerRows: 0, scores, confidence: 0 };
  let headerRow = best.row, headerRows = 1;
  // عناوين من صفين: الصف الأب فوق الصف الأفضل
  if (isParentRow(rows, headerRow - 1, headerRow, ps)) { headerRow -= 1; headerRows = 2; }
  else if (headerRow + 1 < rows.length && isParentRow(rows, headerRow, headerRow + 1, ps)) {
    const nxt = scores.find((s) => s.row === headerRow + 1);
    if (nxt && nxt.dataLike < 0.2 && nxt.textShort > 0.7) headerRows = 2;
  }
  return { headerRow, headerRows, scores, confidence: Math.min(1, best.score / 0.6) };
}

function dedupeNames(names) {
  const seen = {};
  return names.map((n) => {
    const k = norm(n);
    if (!seen[k]) { seen[k] = 1; return n; }
    seen[k]++;
    return `${n} (${seen[k]})`;
  });
}

function isTotalsRow(row) {
  const ne = row.filter((v) => !isBlank(v));
  if (!ne.length) return false;
  return ne.some((v) => typeof v === 'string' && TOTAL_WORDS.test(norm(v))) && ne.length <= Math.max(3, row.length / 2);
}

/**
 * يبني الجدول النهائي من الشبكة المضغوطة
 * @param compact ناتج compactGrid
 * @param headerRow فهرس صف العناوين داخل الشبكة المضغوطة (-1 = بدون عناوين)
 */
export function buildTable(compactRes, headerRow, headerRows = 1) {
  const { rows, rowIdx, colIdx } = compactRes;
  const width = colIdx.length;
  let names;
  if (headerRow < 0) names = colIdx.map((_, i) => `عمود ${i + 1}`);
  else {
    const h1 = rows[headerRow] || [];
    const h2 = headerRows === 2 ? rows[headerRow + 1] || [] : null;
    names = [];
    for (let c = 0; c < width; c++) {
      const n = h2 ? combineHeader(h1[c], h2[c]) : cellText(h1[c]);
      names.push(n || `عمود ${c + 1}`);
    }
  }
  names = dedupeNames(names);
  const start = headerRow < 0 ? 0 : headerRow + headerRows;
  let data = [], dataRowNums = [];
  const headerKey = headerRow >= 0 ? rows[headerRow + headerRows - 1].map((v) => norm(cellText(v))).join('|') : null;
  for (let r = start; r < rows.length; r++) {
    const row = rows[r];
    if (headerKey && row.map((v) => norm(cellText(v))).join('|') === headerKey) continue; // عناوين مكررة
    data.push(row);
    dataRowNums.push(rowIdx[r]);
  }
  // حذف صفوف المجاميع في آخر الجدول
  let removedTotals = 0;
  while (data.length && removedTotals < 5 && isTotalsRow(data[data.length - 1])) { data.pop(); dataRowNums.pop(); removedTotals++; }
  // حذف الأعمدة التي أصبحت فارغة بعد إزالة العناوين (أعمدة شعار مثلًا)
  const keep = [];
  for (let c = 0; c < width; c++) if (data.some((r) => !isBlank(r[c]))) keep.push(c);
  if (keep.length < width) {
    names = keep.map((c) => names[c]);
    data = data.map((r) => keep.map((c) => r[c]));
  }
  return {
    headers: names,
    rows: data,
    rowNums: dataRowNums, // رقم الصف الأصلي (0-based) في الورقة
    headerRow: headerRow < 0 ? -1 : rowIdx[headerRow],
    headerRows,
    removedTotals,
  };
}

/* ───────── تحليل محتوى الأعمدة ───────── */

const ADDRESS_WORDS = /(?:شارع|حي |مخيم|غزه|غزة|رفح|خانيونس|خان يونس|دير البلح|جباليا|بيت لاهيا|بيت حانون|النصيرات|البريج|المغازي|الزوايده|نابلس|الخليل|رام الله|جنين|طولكرم|قلقيليه|بيت لحم|اريحا|القدس|سلفيت|طوباس|street|st\.|road|city)/i;

function contentScores(values, ps) {
  const ne = values.filter((v) => !isBlank(v));
  const n = ne.length || 1;
  let phone = 0, id = 0, date = 0, amount = 0, count = 0, name = 0, address = 0, notes = 0;
  for (const v of ne) {
    if (v instanceof Date) { date++; continue; }
    const s = cellText(v);
    const digits = toLatinDigits(s).replace(/[\s\-()+.]/g, '');
    const isNum = typeof v === 'number' || /^[-+]?[\d,٬]+(?:[.٫]\d+)?$/.test(toLatinDigits(s).trim());
    if (looksLikePhone(v, ps)) { phone++; continue; }
    if (/^\d{9}$/.test(digits) && !/^5/.test(digits)) { id++; continue; }
    if (/^\d{1,2}[\/\-.]\d{1,2}[\/\-.]\d{2,4}$|^\d{4}[\/\-.]\d{1,2}[\/\-.]\d{1,2}/.test(toLatinDigits(s))) { date++; continue; }
    if (typeof v === 'number' && v > 25000 && v < 60000 && Number.isInteger(v)) { date += 0.35; amount += 0.4; continue; }
    if (isNum) {
      const num = Number(toLatinDigits(s).replace(/[,٬]/g, ''));
      if (Number.isInteger(num) && num >= 0 && num <= 30) { count++; amount += 0.5; }
      else amount++;
      continue;
    }
    if (/^[\d,.\s]+\s*(?:₪|\$|شيكل|شيقل|دولار|دينار|ils|usd|jod)$/i.test(s) || /^(?:₪|\$)\s*[\d,.]+$/.test(s)) { amount++; continue; }
    if (/\d/.test(s)) { if (ADDRESS_WORDS.test(s)) address++; else notes += 0.5; continue; }
    const words = s.split(/\s+/).filter(Boolean);
    if (ADDRESS_WORDS.test(s) && words.length <= 6) { address++; name += 0.2; continue; }
    if (words.length >= 2 && words.length <= 6 && s.length <= 60 && /^[\p{L}\s'.-]+$/u.test(s)) { name++; continue; }
    if (words.length === 1 && s.length <= 20 && /^[\p{L}'-]+$/u.test(s)) { name += 0.6; address += 0.3; continue; }
    if (s.length > 25 || words.length > 6) { notes++; continue; }
    notes += 0.4;
  }
  const r = (x) => Math.min(1, x / n);
  return { phone: r(phone), id: r(id), date: r(date), amount: r(amount), count: r(count), name: r(name), address: r(address), notes: r(notes), text: 0.15 };
}

/** تحليل كل عمود: النوع والثقة والإحصائيات */
export function analyzeColumns(table, ps) {
  const { headers, rows } = table;
  const total = rows.length;
  const step = Math.max(1, Math.floor(total / 4000)); // عينة حتى 4000 صف للمحتوى
  return headers.map((h, c) => {
    const sample = [];
    for (let r = 0; r < total; r += step) sample.push(rows[r][c]);
    const cs = contentScores(sample, ps);
    let best = 'text', bestScore = 0, bestH = 0, bestC = 0;
    for (const t of Object.keys(TYPES)) {
      const hs = t === 'text' ? 0 : headerTypeScore(h, t);
      const ct = cs[t] || 0;
      // النتيجة = درجة اسم العنوان + درجة المحتوى
      let s = hs > 0 ? 0.5 * hs + 0.5 * ct : 0.75 * ct;
      if (hs === 1 && t !== 'phone') s = Math.max(s, 0.8); // تطابق تام مع القاموس
      if (t === 'phone' && ct > 0.6) s += 0.1;      // المحتوى حاسم للهواتف
      if (t === 'phone' && hs > 0.7 && ct < 0.15) s -= 0.25;
      if (s > bestScore) { bestScore = s; best = t; bestH = hs; bestC = ct; }
    }
    if (bestScore < 0.2) best = 'text';
    const confidence = bestScore >= 0.7 ? 'high' : bestScore >= 0.45 ? 'medium' : 'low';
    // إحصائيات
    let filled = 0;
    const freq = new Map();
    const examples = [];
    for (let r = 0; r < total; r++) {
      const v = rows[r][c];
      if (isBlank(v)) continue;
      filled++;
      const k = cellText(v);
      freq.set(k, (freq.get(k) || 0) + 1);
      if (examples.length < 3 && !examples.includes(k)) examples.push(k);
    }
    const unique = freq.size;
    let dupValues = 0;
    for (const n of freq.values()) if (n > 1) dupValues += n - 1;
    return {
      index: c, name: h, type: best, score: Math.round(bestScore * 100) / 100,
      headerScore: Math.round(bestH * 100) / 100, contentScore: Math.round(bestC * 100) / 100,
      confidence, filled, fill: total ? filled / total : 0, unique, duplicates: dupValues, examples,
      arabic: examples.some(hasArabic),
    };
  });
}

/** اقتراح ورقة: عدد خلايا الهاتف في عينة */
export function phoneDensity(grid, ps, maxRows = 1500) {
  let n = 0;
  const lim = Math.min(grid.length, maxRows);
  for (let r = 0; r < lim; r++) {
    const row = grid[r];
    if (!row) continue;
    for (const v of row) {
      if (isBlank(v)) continue;
      const s = typeof v === 'number' ? String(v) : String(v);
      const d = toLatinDigits(s).replace(/\D/g, '');
      if (d.length >= 9 && d.length <= 14 && looksLikePhone(v, ps)) n++;
    }
  }
  return lim < grid.length ? Math.round((n * grid.length) / lim) : n;
}
