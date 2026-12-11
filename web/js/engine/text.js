// أدوات النصوص العربية — تُستخدم في المقارنة فقط، والنص الأصلي يبقى للعرض.

const TASHKEEL = /[ؐ-ًؚ-ٰٟۖ-ۭـ]/g; // تشكيل + تطويل
const ARABIC_INDIC = '٠١٢٣٤٥٦٧٨٩';
const PERSIAN = '۰۱۲۳۴۵۶۷۸۹';

/** تحويل الأرقام العربية الهندية والفارسية إلى لاتينية */
export function toLatinDigits(s) {
  if (s == null) return '';
  return String(s).replace(/[٠-٩۰-۹]/g, (d) => {
    let i = ARABIC_INDIC.indexOf(d);
    if (i < 0) i = PERSIAN.indexOf(d);
    return String(i);
  }).replace(/[٫]/g, '.').replace(/[٬]/g, ',');
}

/** تطبيع للمقارنة: حذف التشكيل والمسافات الزائدة، توحيد الهمزات والتاء المربوطة والياء */
export function norm(s) {
  if (s == null) return '';
  return toLatinDigits(String(s))
    .normalize('NFKC')
    .replace(TASHKEEL, '')
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/ؤ/g, 'و')
    .replace(/ئ/g, 'ي')
    .toLowerCase()
    .replace(/[_\-–—/\\.:،,;؛()\[\]{}"'`*#|]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** نسخة مضغوطة بدون مسافات وبدون "ال" التعريف في البداية — لمطابقة مرنة */
export function compact(s) {
  return norm(s).split(' ').map((w) => (w.length > 3 && w.startsWith('ال') ? w.slice(2) : w)).join('');
}

/** تنظيف اسم العنوان للعرض (مع الحفاظ على شكله الأصلي) */
export function cleanLabel(s) {
  return String(s ?? '').replace(/\s+/g, ' ').trim();
}

/** مسافة Levenshtein لاقتراح أقرب عمود */
export function levenshtein(a, b) {
  if (a === b) return 0;
  const m = a.length, n = b.length;
  if (!m) return n;
  if (!n) return m;
  let prev = new Array(n + 1);
  for (let j = 0; j <= n; j++) prev[j] = j;
  for (let i = 1; i <= m; i++) {
    const cur = [i];
    for (let j = 1; j <= n; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    prev = cur;
  }
  return prev[n];
}

/** تشابه 0..1 */
export function similarity(a, b) {
  const x = compact(a), y = compact(b);
  if (!x || !y) return 0;
  if (x === y) return 1;
  if (x.includes(y) || y.includes(x)) return 0.85 * Math.min(x.length, y.length) / Math.max(x.length, y.length) + 0.15;
  return 1 - levenshtein(x, y) / Math.max(x.length, y.length);
}

/** تحويل أي قيمة خلية إلى نص للعرض */
export function cellText(v) {
  if (v == null) return '';
  if (v instanceof Date) {
    if (isNaN(v)) return '';
    const d = String(v.getUTCDate()).padStart(2, '0');
    const m = String(v.getUTCMonth() + 1).padStart(2, '0');
    return `${d}/${m}/${v.getUTCFullYear()}`;
  }
  if (typeof v === 'number') {
    if (!isFinite(v)) return '';
    if (Number.isInteger(v)) return Math.abs(v) < 1e21 ? v.toFixed(0) : String(v);
    return String(Math.round(v * 1e6) / 1e6);
  }
  if (typeof v === 'boolean') return v ? 'TRUE' : 'FALSE';
  return String(v).replace(/\s+/g, ' ').trim();
}

export function isBlank(v) {
  return v == null || (typeof v === 'string' && v.trim() === '');
}

const AR_LETTERS = /[ء-ي]/;
export function hasArabic(s) { return AR_LETTERS.test(s); }
