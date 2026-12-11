// تنظيف أرقام الهواتف والتحقق منها
import { toLatinDigits } from './text.js';

export const DEFAULT_PHONE_SETTINGS = {
  countryCode: '970',          // مفتاح الدولة الافتراضي
  altCountryCodes: ['972'],    // مفاتيح مقبولة أيضًا
  nationalLength: 9,           // طول الرقم بدون الصفر وبدون المفتاح (59xxxxxxx)
  mobilePrefixes: ['59', '56', '50', '52', '53', '54', '55', '58'],
  format: 'local',             // local: 0599123456 | intl: +970599123456
};

export const REASONS = {
  empty: 'خلية فارغة',
  letters: 'يحتوي حروفًا وليس رقمًا',
  short: 'الرقم قصير',
  long: 'الرقم طويل',
  prefix: 'بادئة غير صالحة لرقم جوال',
  landline: 'رقم أرضي لا يستقبل الرسائل',
  sci: 'رقم بصيغة علمية فقد دقته في Excel',
  country: 'مفتاح دولة غير مدعوم',
};

const SCI = /^[+-]?\d+(?:[.,]\d+)?e\+?\d+$/i;

/** يحول قيمة من الخلية إلى نص أرقام، مع معالجة الصيغة العلمية والأرقام */
export function rawDigits(v) {
  if (v == null) return { s: '', sci: false, lossy: false };
  if (typeof v === 'number') {
    if (!isFinite(v)) return { s: '', sci: false, lossy: false };
    return { s: Math.abs(v) < 1e21 ? Math.round(v).toFixed(0) : '', sci: false, lossy: false };
  }
  let s = toLatinDigits(String(v)).trim();
  const compactS = s.replace(/\s/g, '');
  if (SCI.test(compactS)) {
    const [mant, exp] = compactS.toLowerCase().replace(',', '.').split('e');
    const sig = mant.replace(/[^\d]/g, '').replace(/^0+/, '').length;
    const n = Number(mant) * Math.pow(10, Number(exp));
    const digits = isFinite(n) ? Math.round(n).toFixed(0) : '';
    return { s: digits, sci: true, lossy: sig < digits.length - 1 };
  }
  return { s, sci: false, lossy: false };
}

/** يقسم خلية قد تحتوي أكثر من رقم ("0599.. / 0567..") */
export function splitPhones(v) {
  if (v == null) return [];
  if (typeof v === 'number') return [v];
  const s = toLatinDigits(String(v));
  const parts = s
    .split(/\s*(?:[\/,;|\\\n،؛&]|\s+(?:و|او|أو|or|and)\s+|\s{2,})\s*/i)
    .map((p) => p.trim())
    .filter(Boolean);
  const out = [];
  for (const p of parts) {
    const d = p.replace(/[^\d]/g, '');
    // رقمان ملتصقان بدون فاصل: 05991234560567123456
    if (d.length === 20 && d.startsWith('05') && d.slice(10).startsWith('05')) {
      out.push(d.slice(0, 10), d.slice(10));
    } else if (/^\D*\d[\d\s\-.()]*\s+0\d[\d\s\-.()]+$/.test(p) && d.length >= 18) {
      // رقمان تفصلهما مسافة واحدة
      p.split(/\s+(?=0\d)/).forEach((x) => out.push(x));
    } else out.push(p);
  }
  return out;
}

/**
 * تطبيع رقم واحد
 * @returns {{ok:boolean, reason?:string, national?:string, cc?:string, local?:string, intl?:string, send?:string, input:string}}
 */
export function normalizePhone(v, opts = {}) {
  const o = { ...DEFAULT_PHONE_SETTINGS, ...opts };
  const input = v == null ? '' : (typeof v === 'number' ? rawDigits(v).s : String(v));
  const { s, lossy } = rawDigits(v);
  if (!s) return { ok: false, reason: REASONS.empty, input };
  if (lossy) return { ok: false, reason: REASONS.sci, input };
  if (/[a-zء-ي]/i.test(s.replace(/^(?:tel|phone|mob)\s*:?/i, ''))) {
    return { ok: false, reason: REASONS.letters, input };
  }
  let d = s.replace(/[^\d+]/g, '');
  const plus = d.startsWith('+');
  d = d.replace(/\+/g, '');
  if (d.startsWith('00')) d = d.slice(2);

  const ccs = [o.countryCode, ...(o.altCountryCodes || [])].filter(Boolean);
  let cc = o.countryCode;
  let national = null;
  const L = o.nationalLength;

  for (const c of ccs) {
    if (d.startsWith(c) && (d.length === c.length + L || d.length === c.length + L + 1)) {
      cc = c;
      national = d.slice(c.length);
      if (national.length === L + 1 && national.startsWith('0')) national = national.slice(1);
      break;
    }
  }
  if (national == null) {
    if (plus && !ccs.some((c) => d.startsWith(c))) return { ok: false, reason: REASONS.country, input };
    if (d.length === L + 1 && d.startsWith('0')) national = d.slice(1);
    else if (d.length === L && d.startsWith('0')) return { ok: false, reason: /^0[2-9]/.test(d) && d[1] !== '5' ? REASONS.landline : REASONS.short, input };
    else if (d.length === L) national = d; // فقد الصفر الأول
    else if (d.length < L) return { ok: false, reason: REASONS.short, input };
    else if (d.length > L + 1 && /^\d{3}/.test(d) && !ccs.some((c) => d.startsWith(c)) && d.length >= L + 3) {
      return { ok: false, reason: REASONS.country, input };
    } else return { ok: false, reason: d.length > L + 1 ? REASONS.long : REASONS.short, input };
  }
  if (national.length !== L) return { ok: false, reason: national.length > L ? REASONS.long : REASONS.short, input };
  const pre = o.mobilePrefixes || [];
  if (pre.length && !pre.some((p) => national.startsWith(p))) {
    return { ok: false, reason: /^[2-9]/.test(national) && !national.startsWith('5') ? REASONS.landline : REASONS.prefix, input };
  }
  const local = '0' + national;
  const intl = '+' + cc + national;
  return { ok: true, national, cc, local, intl, send: o.format === 'intl' ? intl : local, key: national, input };
}

/** هل تبدو القيمة رقم هاتف؟ (لتحليل المحتوى) */
export function looksLikePhone(v, opts) {
  if (v == null || v === '') return false;
  const parts = splitPhones(v);
  return parts.length > 0 && parts.some((p) => normalizePhone(p, opts).ok);
}

/**
 * يبني قائمة المستلمين من الجدول مع تقرير التنظيف
 * @param rows صفوف البيانات
 * @param phoneCols فهارس أعمدة الهاتف المعتمدة
 * @param mode 'first' | 'both' | 'single'
 */
/**
 * بناء قائمة المستلمين.
 * dupMode: 'keep' (افتراضي) — الرقم المكرر في صفوف مختلفة يبقى ويُرسل لكل صف رسالته (عدة عائلات على نفس الرقم)،
 *          مع تنبيه فقط في duplicates. 'skip' — يُرسل لأول صف فقط ويُستبعد الباقي.
 * الرقم المكرر داخل نفس الصف (عمودان بنفس الرقم) يُرسل مرة واحدة دائمًا.
 */
export function buildRecipients(rows, phoneCols, mode, opts = {}, blacklist = new Set(), dupMode = 'keep') {
  const valid = [], invalid = [], duplicates = [], blocked = [];
  const seen = new Map(); // key → أول صف
  for (let r = 0; r < rows.length; r++) {
    const row = rows[r];
    const cols = mode === 'single' ? phoneCols.slice(0, 1) : phoneCols;
    let any = false;
    const cands = [];
    const rowKeys = new Set();
    for (const c of cols) {
      const parts = splitPhones(row[c]);
      for (const p of parts) cands.push({ p, c });
    }
    if (!cands.length) {
      invalid.push({ row: r, col: cols[0], input: '', reason: REASONS.empty });
      continue;
    }
    for (const { p, c } of cands) {
      const n = normalizePhone(p, opts);
      if (!n.ok) {
        // في وضع "الأول المتوفر" لا نعدّ الرقم الثاني غير صالح إذا نجح الأول
        invalid.push({ row: r, col: c, input: n.input, reason: n.reason, soft: mode === 'first' });
        continue;
      }
      if (rowKeys.has(n.key)) continue; // نفس الرقم مرتين في نفس الصف
      rowKeys.add(n.key);
      if (blacklist.has(n.key)) { blocked.push({ row: r, col: c, phone: n.send, input: n.input }); any = true; if (mode !== 'both') break; continue; }
      if (seen.has(n.key)) {
        const kept = dupMode !== 'skip';
        duplicates.push({ row: r, col: c, phone: n.send, key: n.key, input: n.input, firstRow: seen.get(n.key), kept });
        any = true;
        if (kept) valid.push({ row: r, col: c, phone: n.send, key: n.key, intl: n.intl, local: n.local });
        if (mode !== 'both') break;
        continue;
      }
      seen.set(n.key, r);
      valid.push({ row: r, col: c, phone: n.send, key: n.key, intl: n.intl, local: n.local });
      any = true;
      if (mode !== 'both') break;
    }
    if (mode === 'first') {
      // إن وُجد رقم مقبول في الصف نحذف الأخطاء "الناعمة" لهذا الصف
      if (any) { for (let i = invalid.length - 1; i >= 0 && invalid[i].row === r; i--) if (invalid[i].soft) invalid.splice(i, 1); }
      else {
        // أبقِ خطأً واحدًا فقط لكل صف
        let firstIdx = invalid.findIndex((x) => x.row === r);
        if (firstIdx >= 0) invalid.splice(firstIdx + 1, invalid.length - firstIdx - 1);
      }
    }
  }
  // عدد الصفوف التي تشترك في كل رقم (للتنبيه)
  const shared = new Map();
  const bump = (k, r) => { let g = shared.get(k); if (!g) shared.set(k, (g = new Set())); g.add(r); };
  for (const d of duplicates) { bump(d.key, d.firstRow); bump(d.key, d.row); }
  for (const v of valid) { const g = shared.get(v.key); v.shared = g ? g.size : 1; }
  for (const d of duplicates) d.shared = shared.get(d.key).size;
  const sharedGroups = shared.size;
  return { valid, invalid, duplicates, blocked, sharedGroups, dupMode };
}
