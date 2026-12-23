// جسر AndroidSMS — مع بديل للمتصفح العادي (وضع يدوي)
const A = window.AndroidSMS || null;
export const isNative = !!A;
const listeners = new Set();

// الخدمة الأصلية تستدعي window.__sms(event) عبر evaluateJavascript
window.__sms = (ev) => {
  try { if (typeof ev === 'string') ev = JSON.parse(ev); } catch { return; }
  for (const fn of listeners) { try { fn(ev); } catch (e) { console.error(e); } }
};
export const onEvent = (fn) => { listeners.add(fn); return () => listeners.delete(fn); };

const J = (s, d) => { try { return s == null ? d : JSON.parse(s); } catch { return d; } };

export const ERR_AR = {
  GENERIC_FAILURE: 'فشل عام في الإرسال',
  NO_SERVICE: 'لا توجد تغطية شبكة',
  RADIO_OFF: 'الراديو مغلق (وضع الطيران؟)',
  NULL_PDU: 'خطأ في تكوين الرسالة (Null PDU)',
  LIMIT_EXCEEDED: 'تم تجاوز حد الإرسال في النظام',
  SHORT_CODE_NOT_ALLOWED: 'غير مسموح بالإرسال لهذا الرقم المختصر',
  SHORT_CODE_NEVER_ALLOWED: 'الرقم المختصر محظور',
  FDN_CHECK_FAILURE: 'الرقم غير مسموح (FDN)',
  NETWORK_REJECT: 'الشبكة رفضت الرسالة',
  INVALID_SMS_FORMAT: 'تنسيق رسالة غير صالح',
  INVALID_ARGUMENTS: 'بيانات غير صالحة',
  NO_DEFAULT_SMS_APP: 'لا يوجد تطبيق رسائل افتراضي',
  SMS_SEND_RETRY_FAILED: 'فشلت إعادة المحاولة',
  TIMEOUT: 'انتهت مهلة انتظار تأكيد الإرسال',
  NO_PERMISSION: 'لا توجد صلاحية إرسال الرسائل',
  SIM_UNAVAILABLE: 'الشريحة غير متاحة',
  EXCEPTION: 'خطأ غير متوقع في النظام',
  MANUAL_SKIP: 'تم التخطي يدويًا',
  CANCELLED: 'أُلغيت قبل الإرسال',
  UNDELIVERED: 'لم يتم التسليم',
  // رموز المودم/الشبكة (RIL) من أندرويد
  ERROR_100: 'الراديو غير متاح — أعد تشغيل الجوال',
  ERROR_101: 'فشل الإرسال — أعد المحاولة',
  ERROR_102: 'الشبكة رفضت الرسالة',
  ERROR_103: 'حالة الشريحة لا تسمح بالإرسال',
  ERROR_104: 'رقم أو نص غير صالح',
  ERROR_105: 'ذاكرة المودم ممتلئة',
  ERROR_106: 'إرسال سريع جدًا — الشبكة حدّت المعدل (كبّر الفاصل)',
  ERROR_107: 'تنسيق رسالة غير صالح',
  ERROR_108: 'خطأ في نظام الجوال',
  ERROR_109: 'خطأ في ترميز الرسالة',
  ERROR_110: 'رقم مركز الرسائل (SMSC) غير صحيح',
  ERROR_111: 'رفضته الشبكة/المودم — غالبًا الإرسال موقوف من الشركة على هذه الشريحة',
  ERROR_112: 'خطأ في الشبكة',
  ERROR_113: 'خطأ داخلي في المودم',
  ERROR_114: 'الطلب غير مدعوم من الشبكة',
  ERROR_115: 'المودم في حالة غير صالحة — أعد تشغيل الجوال',
  ERROR_116: 'الشبكة غير جاهزة',
  ERROR_117: 'العملية غير مسموحة من الشركة',
  ERROR_118: 'لا توجد موارد كافية في الشبكة',
  ERROR_119: 'أُلغي الإرسال',
  ERROR_120: 'الشريحة غير موجودة',
};
export const errText = (code, err) => ERR_AR[code] || err || (code ? `خطأ (${code})` : '');

export const bridge = {
  isReady() { return isNative ? J(A.isReady(), {}) : { web: true }; },
  has(fn) { return isNative && typeof A[fn] === 'function'; },
  // الجدولة
  scheduleCampaign(cid, items, subIds, delayMs, at) { return J(A.scheduleCampaign(cid, JSON.stringify(items), JSON.stringify(subIds || []), Math.round(delayMs), at), { ok: false }); },
  cancelSchedule(cid) { return isNative && A.cancelSchedule ? J(A.cancelSchedule(cid), { ok: false }) : { ok: true }; },
  startScheduledNow(cid) { return J(A.startScheduledNow(cid), { ok: false }); },
  scheduled() { return isNative && A.scheduled ? J(A.scheduled(), []) : []; },
  /** حد أندرويد للرسائل على هذا الجوال: {max, periodMs, raised, canRaise} أو null */
  smsLimit() { return isNative && A.smsLimit ? J(A.smsLimit(), null) : null; },
  // التحديثات الداخلية
  updateState() { return isNative && A.updateState ? J(A.updateState(), null) : null; },
  checkUpdate(autoWeb = true) { if (isNative && A.checkUpdate) A.checkUpdate(!!autoWeb); },
  applyWebUpdate() { return isNative && A.applyWebUpdate ? J(A.applyWebUpdate(), { ok: false }) : { ok: false }; },
  installUpdate() { if (isNative && A.installUpdate) A.installUpdate(); },
  openInstallPermission() { if (isNative && A.openInstallPermission) A.openInstallPermission(); },
  webReady(v) { if (isNative && A.webReady) A.webReady(v | 0); },
  requestPermissions() {
    if (!isNative) return Promise.resolve({ web: true });
    return new Promise((res) => {
      const off = onEvent((ev) => { if (ev.type === 'perm') { off(); res(ev); } });
      A.requestPermissions();
      setTimeout(() => { off(); res(J(A.isReady(), {})); }, 30000);
    });
  },
  getSims() { return isNative ? J(A.getSims(), []) : []; },
  startCampaign(cid, items, subIds, delayMs) { return isNative ? J(A.startCampaign(cid, JSON.stringify(items), JSON.stringify(subIds || []), Math.round(delayMs)), { ok: true }) : { ok: false }; },
  pause() { isNative && A.pause(); },
  resume() { isNative && A.resume(); },
  cancel() { isNative && A.cancel(); },
  state() { return isNative ? J(A.state(), null) : null; },
  sendTest(phone, text, subId) { return isNative ? J(A.sendTest(phone, text, Number(subId) || -1), { ok: false }) : { ok: false }; },
  readLog(cid, offset) { return isNative ? J(A.readLog(cid, offset | 0), { events: [], next: offset }) : { events: [], next: offset }; },
  saveFile(base64, name, mime) {
    if (isNative) return A.saveFile(base64, name, mime);
    const bin = atob(base64);
    const u8 = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
    const url = URL.createObjectURL(new Blob([u8], { type: mime }));
    const a = document.createElement('a');
    a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
    return name;
  },
  appVersion() { return isNative ? A.appVersion() : 'web'; },
  openExternal(url) { if (isNative && A.openExternal) A.openExternal(url); else window.open(url, '_blank', 'noopener'); },
};

/** رابط sms: للوضع اليدوي */
export function smsLink(to, body) {
  const ios = /iPhone|iPad|iPod|Macintosh/.test(navigator.userAgent) && 'ontouchend' in document;
  return `sms:${to}${ios ? '&' : '?'}body=${encodeURIComponent(body)}`;
}
