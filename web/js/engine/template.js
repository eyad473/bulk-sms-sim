// نظام المتغيرات {{اسم العمود|صيغة}}
import { norm, compact, cellText, isBlank, similarity, toLatinDigits } from './text.js';

export const VAR_RE = /\{\{\s*([^{}|]+?)\s*((?:\|[^{}|]*)*)\}\}/g;

export const SYSTEM_VARS = ['رقم_الصف', 'التاريخ_اليوم', 'الوقت'];

const FILTERS = {
  first: ['الاول', 'اول', 'first'],
  number: ['رقم', 'ارقام', 'number', 'num'],
  date: ['تاريخ', 'date'],
  def: ['افتراضي', 'default', 'def'],
};
function filterKind(name) {
  const n = norm(name);
  for (const [k, arr] of Object.entries(FILTERS)) if (arr.includes(n)) return k;
  return null;
}

/** تحليل متغير: الاسم والصيغ */
export function parseVar(inner, pipes) {
  const filters = [];
  for (const raw of (pipes || '').split('|').slice(1)) {
    const i = raw.indexOf(':');
    const name = (i >= 0 ? raw.slice(0, i) : raw).trim();
    const arg = i >= 0 ? raw.slice(i + 1).trim() : '';
    filters.push({ name, arg, kind: filterKind(name) });
  }
  return { name: inner.trim(), filters };
}

/** قائمة المتغيرات المستخدمة في النص مع مواقعها */
export function listVars(tpl) {
  const out = [];
  VAR_RE.lastIndex = 0;
  let m;
  while ((m = VAR_RE.exec(tpl))) out.push({ ...parseVar(m[1], m[2]), start: m.index, end: m.index + m[0].length, raw: m[0] });
  return out;
}

/** مطابقة اسم متغير مع العناوين: فهرس العمود أو -1 */
export function resolveColumn(name, headers) {
  const n = norm(name).replace(/ /g, '_');
  const c = compact(name);
  let i = headers.findIndex((h) => norm(h).replace(/ /g, '_') === n);
  if (i < 0) i = headers.findIndex((h) => compact(h) === c);
  return i;
}

export function suggestColumn(name, headers) {
  let best = null, bs = 0;
  for (const h of headers) {
    const variants = [h, h.replace(/\([^)]*\)|\[[^\]]*\]/g, ' '), ...h.split(/\s+-\s+/)];
    const s = Math.max(...variants.map((x) => similarity(name, x)));
    if (s > bs) { bs = s; best = h; }
  }
  return bs >= 0.4 ? best : null;
}

/** تحويل تاريخ Excel الرقمي أو النصي إلى dd/mm/yyyy */
export function formatDate(v) {
  if (isBlank(v)) return '';
  let d = null;
  if (v instanceof Date) d = v;
  else if (typeof v === 'number' || /^\d+(?:\.\d+)?$/.test(toLatinDigits(String(v)).trim())) {
    const n = Number(toLatinDigits(String(v)));
    if (n > 0 && n < 2958466) d = new Date(Math.round((n - 25569) * 86400000));
  } else {
    const s = toLatinDigits(String(v)).trim();
    let m;
    if ((m = s.match(/^(\d{4})[\/\-.](\d{1,2})[\/\-.](\d{1,2})/))) d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
    else if ((m = s.match(/^(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{2,4})$/))) {
      let y = +m[3]; if (y < 100) y += 2000;
      d = new Date(Date.UTC(y, +m[2] - 1, +m[1]));
    } else return String(v);
  }
  if (!d || isNaN(d)) return String(v);
  const dd = String(d.getUTCDate()).padStart(2, '0');
  const mm = String(d.getUTCMonth() + 1).padStart(2, '0');
  return `${dd}/${mm}/${d.getUTCFullYear()}`;
}

export function formatNumber(v) {
  if (isBlank(v)) return '';
  const s = typeof v === 'number' ? v : Number(toLatinDigits(String(v)).replace(/[,٬\s₪$]/g, '').replace('٫', '.'));
  if (!isFinite(s)) return cellText(v);
  return s.toLocaleString('en-US', { maximumFractionDigits: 2 });
}

function firstWord(v) {
  const s = cellText(v);
  const w = s.split(/\s+/)[0] || '';
  // أسماء مركبة شائعة: عبد الله، أبو أحمد
  const parts = s.split(/\s+/);
  if (/^(?:عبد|ابو|أبو|أم|ام)$/.test(w) && parts[1]) return `${w} ${parts[1]}`;
  return w;
}

function pad(n) { return String(n).padStart(2, '0'); }

/**
 * يجهّز قالبًا للتعويض السريع على آلاف الصفوف
 * @returns {{render:(row:any[], rowNum:number, now?:Date)=>{text:string, empty:string[]}, vars:any[], unknown:any[]}}
 */
export function compile(tpl, headers) {
  const parts = [];
  const vars = [];
  const unknown = [];
  let last = 0;
  VAR_RE.lastIndex = 0;
  let m;
  while ((m = VAR_RE.exec(tpl))) {
    if (m.index > last) parts.push(tpl.slice(last, m.index));
    const v = parseVar(m[1], m[2]);
    const sysIdx = SYSTEM_VARS.findIndex((s) => norm(s).replace(/ /g, '_') === norm(v.name).replace(/ /g, '_'));
    v.system = sysIdx >= 0 ? SYSTEM_VARS[sysIdx] : null;
    v.col = v.system ? -1 : resolveColumn(v.name, headers);
    v.raw = m[0];
    v.start = m.index;
    v.end = m.index + m[0].length;
    if (!v.system && v.col < 0) { v.suggest = suggestColumn(v.name, headers); unknown.push(v); }
    vars.push(v);
    parts.push(v);
    last = m.index + m[0].length;
  }
  if (last < tpl.length) parts.push(tpl.slice(last));

  function value(v, row, rowNum, now) {
    let val;
    if (v.system === 'رقم_الصف') val = rowNum;
    else if (v.system === 'التاريخ_اليوم') val = `${pad(now.getDate())}/${pad(now.getMonth() + 1)}/${now.getFullYear()}`;
    else if (v.system === 'الوقت') val = `${pad(now.getHours())}:${pad(now.getMinutes())}`;
    else if (v.col < 0) return { text: v.raw, empty: false };
    else val = row[v.col];
    let empty = isBlank(val);
    let out = empty ? '' : val;
    for (const f of v.filters) {
      if (f.kind === 'def') { if (isBlank(out) || out === '') { out = f.arg; empty = false; } }
      else if (isBlank(out) || out === '') continue;
      else if (f.kind === 'first') out = firstWord(out);
      else if (f.kind === 'number') out = formatNumber(out);
      else if (f.kind === 'date') out = formatDate(out);
    }
    if (out instanceof Date) out = formatDate(out);
    return { text: typeof out === 'string' ? out : cellText(out), empty };
  }

  return {
    vars, unknown,
    render(row, rowNum = 1, now = new Date()) {
      let text = '';
      const empty = [];
      for (const p of parts) {
        if (typeof p === 'string') { text += p; continue; }
        const r = value(p, row, rowNum, now);
        if (r.empty) empty.push(p.name);
        text += r.text;
      }
      return { text: text.replace(/[ \t]{2,}/g, ' '), empty };
    },
  };
}

export function render(tpl, headers, row, rowNum, now) {
  return compile(tpl, headers).render(row, rowNum, now);
}
