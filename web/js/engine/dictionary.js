// قاموس أنواع الأعمدة (عربي + إنجليزي). المقارنة تتم بعد التطبيع.
import { norm, compact } from './text.js';

export const TYPES = {
  phone:   { label: 'هاتف',      icon: 'phone',    color: 'var(--c-phone)' },
  name:    { label: 'اسم',       icon: 'user',     color: 'var(--c-name)' },
  id:      { label: 'رقم هوية',  icon: 'id',       color: 'var(--c-id)' },
  amount:  { label: 'مبلغ',      icon: 'coins',    color: 'var(--c-amount)' },
  date:    { label: 'تاريخ',     icon: 'calendar', color: 'var(--c-date)' },
  address: { label: 'عنوان',     icon: 'map',      color: 'var(--c-address)' },
  count:   { label: 'عدد',       icon: 'hash',     color: 'var(--c-count)' },
  notes:   { label: 'ملاحظات',   icon: 'note',     color: 'var(--c-notes)' },
  text:    { label: 'نص',        icon: 'text',     color: 'var(--c-text)' },
};

const RAW = {
  phone: ['جوال', 'الجوال', 'رقم الجوال', 'رقم جوال', 'موبايل', 'رقم الموبايل', 'هاتف', 'الهاتف', 'رقم الهاتف', 'رقم التواصل', 'رقم الاتصال', 'تواصل', 'تلفون', 'تليفون', 'محمول', 'خلوي', 'واتس', 'واتساب', 'رقم الواتس', 'جوال 1', 'جوال 2', 'جوال بديل', 'رقم بديل', 'phone', 'phone number', 'mobile', 'mobile number', 'mob', 'tel', 'telephone', 'cell', 'cellphone', 'msisdn', 'contact', 'contact number', 'whatsapp', 'gsm'],
  name: ['الاسم', 'اسم', 'الاسم الرباعي', 'الاسم الثلاثي', 'الاسم الكامل', 'اسم رب الاسرة', 'رب الاسرة', 'اسم المستفيد', 'المستفيد', 'اسم العميل', 'العميل', 'اسم الطالب', 'الطالب', 'اسم الموظف', 'الموظف', 'اسم المشترك', 'المشترك', 'اسم ولي الامر', 'ولي الامر', 'الاسم الاول', 'اسم العائلة', 'name', 'full name', 'fullname', 'first name', 'customer', 'customer name', 'client', 'beneficiary', 'student'],
  id: ['الهوية', 'رقم الهوية', 'هوية', 'رقم الهويه', 'الرقم الوطني', 'رقم وطني', 'رقم البطاقة', 'بطاقة', 'id', 'id number', 'national id', 'identity', 'ssn', 'passport'],
  amount: ['مبلغ', 'المبلغ', 'قيمة', 'القيمة', 'الرصيد', 'رصيد', 'المستحق', 'الدفعة', 'دفعة', 'السعر', 'سعر', 'الاجمالي المستحق', 'شيكل', 'دولار', 'amount', 'value', 'balance', 'price', 'total amount', 'payment', 'due', 'fee'],
  date: ['تاريخ', 'التاريخ', 'موعد', 'الموعد', 'تاريخ الاستلام', 'تاريخ الصرف', 'تاريخ الميلاد', 'يوم', 'date', 'due date', 'birthdate', 'dob', 'appointment', 'day'],
  address: ['العنوان', 'عنوان', 'السكن', 'مكان السكن', 'المنطقة', 'منطقه', 'الحي', 'المدينة', 'المحافظة', 'المخيم', 'الشارع', 'address', 'city', 'area', 'region', 'location', 'street'],
  count: ['م', 'ت', 'تسلسل', 'الرقم التسلسلي', 'مسلسل', 'no', 'sn', '#', 'عدد', 'العدد', 'عدد الافراد', 'افراد الاسرة', 'عدد افراد الاسرة', 'الكمية', 'كمية', 'count', 'qty', 'quantity', 'members', 'number of'],
  notes: ['ملاحظات', 'ملاحظة', 'الملاحظات', 'تعليق', 'وصف', 'البيان', 'notes', 'note', 'remarks', 'comment', 'comments', 'description'],
};

// القاموس بعد التطبيع
export const DICT = Object.fromEntries(Object.entries(RAW).map(([k, arr]) => [k, [...new Set(arr.map(compact))]]));

/** درجة تطابق اسم العنوان مع نوع معيّن 0..1 */
export function headerTypeScore(header, type) {
  const h = compact(header);
  if (!h) return 0;
  let best = 0;
  for (const w of DICT[type] || []) {
    if (!w) continue;
    if (h === w) return 1;
    if (h.startsWith(w) || h.endsWith(w)) best = Math.max(best, 0.85);
    else if (w.length >= 3 && h.includes(w)) best = Math.max(best, 0.75);
    else if (h.length >= 3 && w.includes(h) && h.length / w.length > 0.6) best = Math.max(best, 0.6);
  }
  // "رقم" وحدها غامضة
  if (type === 'phone' && /^(?:رقم|no|number|#)$/.test(norm(header))) best = Math.max(best, 0.2);
  return best;
}

/** هل الخلية تشبه كلمة عنوان؟ */
export function isHeaderWord(s) {
  if (typeof s !== 'string') return false;
  for (const t of Object.keys(DICT)) if (headerTypeScore(s, t) >= 0.75) return true;
  return /^(?:م|ت|الرقم|رقم|الرقم التسلسلي|تسلسل|no|#|sn|serial|ملاحظات)$/i.test(norm(s));
}

export const TOTAL_WORDS = /^(?:ال)?(?:مجموع|اجمالي|جمله|total|grand total|sum|subtotal)(?:\s|$)/i;
