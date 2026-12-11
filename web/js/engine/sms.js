// حساب الأحرف والأجزاء بدقة مطابقة لـ SmsManager.divideMessage

const GSM_BASIC = '@£$¥èéùìòÇ\nØø\rÅåΔ_ΦΓΛΩΠΨΣΘΞ\x1bÆæßÉ !"#¤%&\'()*+,-./0123456789:;<=>?¡ABCDEFGHIJKLMNOPQRSTUVWXYZÄÖÑÜ§¿abcdefghijklmnopqrstuvwxyzäöñüà';
const GSM_EXT = '^{}\\[~]|€\f';
const BASIC = new Set([...GSM_BASIC]);
const EXT = new Set([...GSM_EXT]);

export function isGsm(text) {
  for (const ch of text) if (!BASIC.has(ch) && !EXT.has(ch)) return false;
  return true;
}

/**
 * @returns {{encoding:'GSM-7'|'UCS-2', chars:number, units:number, segments:number, perSegment:number, single:number, remaining:number}}
 */
export function countSms(text) {
  text = text ?? '';
  if (!text.length) return { encoding: 'GSM-7', chars: 0, units: 0, segments: 0, perSegment: 160, single: 160, remaining: 160 };
  if (isGsm(text)) {
    let units = 0;
    const sizes = [];
    for (const ch of text) { const s = EXT.has(ch) ? 2 : 1; sizes.push(s); units += s; }
    if (units <= 160) return { encoding: 'GSM-7', chars: [...text].length, units, segments: 1, perSegment: 160, single: 160, remaining: 160 - units };
    // تعبئة الأجزاء دون فصل رمز موسّع عن رمز الهروب
    let seg = 1, used = 0;
    for (const s of sizes) { if (used + s > 153) { seg++; used = 0; } used += s; }
    return { encoding: 'GSM-7', chars: [...text].length, units, segments: seg, perSegment: 153, single: 160, remaining: 153 - used };
  }
  // UCS-2: الحساب بوحدات UTF-16 ولا يُفصل زوج surrogate
  const units = text.length;
  if (units <= 70) return { encoding: 'UCS-2', chars: [...text].length, units, segments: 1, perSegment: 70, single: 70, remaining: 70 - units };
  let seg = 1, used = 0;
  for (const ch of text) { const s = ch.length; if (used + s > 67) { seg++; used = 0; } used += s; }
  return { encoding: 'UCS-2', chars: [...text].length, units, segments: seg, perSegment: 67, single: 70, remaining: 67 - used };
}
