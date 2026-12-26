// الإعدادات
import { $, $$, icon, esc, stagger, toast, confirmDlg } from '../ui.js';
import * as db from '../db.js';
import { S, setSetting, DEFAULTS, APK_URL, REPO_URL } from '../state.js';
import { isNative, bridge, onEvent } from '../bridge.js';
import { saveJson } from '../excel.js';
import { settingsCard, bindSettingsCard } from '../updates.js';

export function mount(view) {
  const sims = isNative ? bridge.getSims() : [];
  const lim = isNative ? bridge.smsLimit() : null;
  const seg = (key, opts) => `<div class="seg" data-seg="${key}">${opts.map(([v, t, i]) => `<button data-v="${v}" class="${String(S[key]) === String(v) ? 'on' : ''}">${i ? icon(i) : ''}${t}</button>`).join('')}</div>`;
  view.innerHTML = `<div class="page-head"><div><h1>الإعدادات</h1><p>تخصيص الأرقام والإرسال والمظهر</p></div></div>
  <div class="stack" id="sb">
    <div class="card"><div class="card-title"><span class="ico">${icon('globe')}</span><h2>الأرقام</h2></div><div class="grid g2">
      <div class="field"><label>مفتاح الدولة الافتراضي</label><div class="row"><span class="kbd">+</span><input class="input num" id="cc" value="${esc(S.countryCode)}" inputmode="numeric"></div></div>
      <div class="field"><label>مفاتيح مقبولة أيضًا</label><input class="input num" id="alt" value="${esc((S.altCountryCodes || []).join(', '))}" placeholder="972"></div>
      <div class="field"><label>بادئات الجوال المقبولة</label><input class="input num" id="pre" value="${esc((S.mobilePrefixes || []).join(', '))}"><span class="xs muted">بدون الصفر — مثل 59، 56</span></div>
      <div class="field"><label>طول الرقم بدون الصفر والمفتاح</label><input class="input num" id="nl" type="number" min="6" max="12" value="${esc(S.nationalLength)}"></div>
      <div class="field"><label>صيغة الإرسال</label>${seg('format', [['local', 'محلية 059…'], ['intl', 'دولية +970…']])}</div></div></div>
    <div class="card"><div class="card-title"><span class="ico">${icon('send')}</span><h2>الإرسال</h2></div><div class="grid g2">
      <div class="field"><label>الفاصل الافتراضي: <b class="num" id="dv">${S.delaySec}</b> ث</label><input type="range" id="dl" min="0" max="60" value="${S.delaySec}"></div>
      <div class="field"><label>الشريحة الافتراضية</label>${isNative && sims.length ? seg('defaultSim', [['auto', 'تلقائي'], ...sims.map((s) => [s.subId, `SIM ${s.slot + 1}`]), ...(sims.length > 1 ? [['rotate', 'تناوب']] : [])]) : '<span class="muted small">متاح في تطبيق أندرويد</span>'}</div></div></div>
    ${isNative ? `<div class="card"><div class="card-title"><span class="ico">${icon('battery')}</span><h2>تشغيل موثوق في الخلفية</h2>
      <span class="badge ${bridge.isReady().battery ? 'ok' : 'warn'}">${bridge.isReady().battery ? 'مفعّل' : 'توفير البطارية يعمل'}</span></div>
      <p class="small muted mb">عطّل توفير البطارية للتطبيق حتى لا يوقف النظام الإرسال أثناء إطفاء الشاشة.</p>
      <div class="row wrap"><button class="btn soft" id="batt">${icon('battery')} تعطيل توفير البطارية</button><button class="btn ghost" id="perms">${icon('shield')} الصلاحيات</button></div></div>` : ''}
    ${isNative && lim ? `<div class="card" id="limCard">${limitCard(lim)}</div>` : ''}
    <div class="card"><div class="card-title"><span class="ico">${icon('sun')}</span><h2>المظهر</h2></div>${seg('theme', [['auto', 'تلقائي', 'monitor'], ['light', 'فاتح', 'sun'], ['dark', 'داكن', 'moon']])}</div>
    <div class="card"><div class="card-title"><span class="ico">${icon('save')}</span><h2>البيانات</h2></div>
      <div class="row wrap"><button class="btn soft" id="bk">${icon('download')} تصدير نسخة احتياطية</button>
      <label class="btn soft">${icon('upload')} استيراد نسخة<input type="file" id="imp" accept=".json,application/json" hidden></label>
      <button class="btn danger" id="wipe">${icon('trash')} مسح كل البيانات</button></div>
      <p class="xs muted mt-s">كل البيانات مخزنة محليًا على جهازك (IndexedDB) ولا تُرسل لأي خادم.</p></div>
    <div id="updSlot">${settingsCard()}</div>
    <div class="card"><div class="card-title"><span class="ico">${icon('info')}</span><h2>حول</h2></div>
      <p class="small">رسائل — الإصدار <span class="num">${esc(bridge.appVersion())}</span></p>
      <p class="small muted">تطوير وبرمجة: <b style="color:var(--text)">أبو عمر البيك</b><br>© <span class="num">${new Date().getFullYear()}</span> جميع الحقوق محفوظة</p>
      <p class="xs muted mt-s">مكونات مفتوحة المصدر: خط IBM Plex Sans Arabic (OFL) · SheetJS و ExcelJS (Apache/MIT)</p>
      <div class="row wrap mt-s"><a class="btn ghost sm" href="${REPO_URL}" target="_blank" rel="noopener">${icon('external')} المستودع</a>${isNative ? '' : `<a class="btn soft sm" href="${APK_URL}">${icon('download')} تحميل التطبيق</a>`}</div></div>
  </div>`;
  stagger($('#sb', view));
  $('#batt', view)?.addEventListener('click', () => window.AndroidSMS.openBatterySettings());
  bindLimit(view);
  $('#perms', view)?.addEventListener('click', async () => { const r = await bridge.requestPermissions(); toast(r.sms ? 'الصلاحيات ممنوحة' : 'لم تُمنح كل الصلاحيات', r.sms ? 'ok' : 'warn'); });
  $$('[data-seg]', view).forEach((g) => $$('button', g).forEach((b) => b.addEventListener('click', async () => {
    const key = g.dataset.seg;
    let v = b.dataset.v;
    if (key === 'defaultSim' && /^\d+$/.test(v)) v = +v;
    await setSetting(key, v);
    $$('button', g).forEach((x) => x.classList.toggle('on', x === b));
    toast('تم الحفظ', 'ok', 1500);
  })));
  const list = (s) => s.split(/[,\s،]+/).map((x) => x.replace(/\D/g, '')).filter(Boolean);
  $('#cc', view).addEventListener('change', (e) => { const v = e.target.value.replace(/\D/g, ''); if (v) setSetting('countryCode', v).then(() => toast('تم الحفظ', 'ok', 1500)); });
  $('#alt', view).addEventListener('change', (e) => setSetting('altCountryCodes', list(e.target.value)));
  $('#pre', view).addEventListener('change', (e) => setSetting('mobilePrefixes', list(e.target.value)));
  $('#nl', view).addEventListener('change', (e) => setSetting('nationalLength', Number(e.target.value) || 9));
  $('#dl', view).addEventListener('input', (e) => ($('#dv', view).textContent = e.target.value));
  $('#dl', view).addEventListener('change', (e) => setSetting('delaySec', +e.target.value));
  $('#bk', view).addEventListener('click', async () => {
    const data = await db.exportAll();
    const name = `rasael-backup-${new Date().toISOString().slice(0, 10)}.json`;
    const p = saveJson(name, data);
    toast(isNative ? `حُفظت النسخة في التنزيلات: ${p}` : 'تم تصدير النسخة الاحتياطية', 'ok', 4000);
  });
  $('#imp', view).addEventListener('change', async (e) => {
    const f = e.target.files[0];
    if (!f) return;
    try { await db.importAll(JSON.parse(await f.text())); toast('تم استيراد النسخة الاحتياطية', 'ok'); setTimeout(() => location.reload(), 900); }
    catch (err) { toast(err.message, 'err'); }
  });
  $('#wipe', view).addEventListener('click', async () => {
    if (!(await confirmDlg('مسح كل البيانات؟', 'ستُحذف كل الحملات والرسائل والقوالب والإعدادات نهائيًا من هذا الجهاز.', { ok: 'مسح نهائي', danger: true }))) return;
    await db.wipe();
    Object.assign(S, DEFAULTS, { daily: {}, blacklist: [] });
    toast('تم مسح البيانات', 'ok');
    setTimeout(() => location.reload(), 700);
  });
  const slot = $('#updSlot', view);
  const drawUpd = () => { if (!slot.isConnected) return; slot.innerHTML = settingsCard(); bindSettingsCard(slot, drawUpd); };
  bindSettingsCard(slot, drawUpd);
  const onUpd = () => drawUpd();
  window.addEventListener('rasael:update', onUpd);
  return () => window.removeEventListener('rasael:update', onUpd);
}

/* ═════════ سرعة الإرسال: حد أندرويد ورفعه بلمسة عبر Shizuku ═════════ */
const SHIZUKU_URL = 'https://play.google.com/store/apps/details?id=moe.shizuku.privileged.api';
const ADB_CMD = 'adb shell pm grant ps.rasael.sms android.permission.WRITE_SECURE_SETTINGS';
function limitCard(lim) {
  const head = `<div class="card-title"><span class="ico">${icon('zap')}</span><h2>سرعة الإرسال</h2>
    <span class="badge ${lim.raised ? 'ok' : 'warn'}">${lim.raised ? 'بلا حد' : `${lim.max} جزء / ${Math.round(lim.periodMs / 1000)} ث`}</span></div>`;
  if (lim.raised) return head + `<p class="small muted">${icon('checks')} حد أندرويد مرفوع: التطبيق يرسل بالسرعة التي تختارها دون أن يظهر سؤال «يرسل عددًا كبيرًا من الرسائل». المقترح: فاصل 1 ثانية (سريع جدًا). وإن بدأت الشبكة ترفض الرسائل يبطّئ التطبيق تلقائيًا ثم يعود لسرعتك.</p>`;
  const step = (n, t) => `<li class="small" style="margin-bottom:6px"><b class="num">${n}.</b> ${t}</li>`;
  return head + `<p class="small muted">أندرويد يسمح بـ <b class="num">${lim.max}</b> جزء رسالة كل ${Math.round(lim.periodMs / 1000)} ثانية فقط، والتطبيق يلتزم بهذا حتى لا يتوقف الإرسال. ارفع الحد مرة واحدة ليصير الإرسال أسرع بكثير:</p>
    <ol class="mt-s" style="padding-inline-start:4px;list-style:none">
      ${step(1, `ثبّت تطبيق <b>Shizuku</b> المجاني ${lim.shizukuInstalled ? '<span class="badge ok">مثبّت</span>' : `<button class="btn ghost sm" id="shzGet">${icon('download')} تنزيل</button>`}`)}
      ${step(2, 'فعّل «خيارات المطوّر» (اضغط «رقم الإصدار» 7 مرات في «حول الهاتف»)، ثم فعّل «تصحيح الأخطاء اللاسلكي» والجوال على واي فاي')}
      ${step(3, `افتح Shizuku واختر «الإقران» ثم «ابدأ» ${lim.shizukuRunning ? '<span class="badge ok">يعمل</span>' : ''}`)}
      ${step(4, 'ارجع هنا واضغط الزر، ووافق على طلب الصلاحية')}
    </ol>
    <button class="btn primary block mt-s" id="limRaise">${icon('zap')} رفع الحد الآن</button>
    <p class="xs muted mt-s" id="limMsg"></p>
    <details class="mt-s"><summary class="xs muted" style="cursor:pointer">عندي كمبيوتر (بديل)</summary>
      <div class="row mt-s" style="gap:8px"><code class="ltr small" id="adbCmd" style="flex:1;padding:8px 10px;border-radius:10px;background:var(--surface-2);overflow-x:auto;white-space:nowrap">${ADB_CMD}</code><button class="btn ghost sm" id="adbCopy">${icon('copy')} نسخ</button></div></details>`;
}
const LIM_MSG = {
  not_installed: 'تطبيق Shizuku غير مثبّت. ثبّته أولًا (الخطوة 1).',
  not_running: 'Shizuku غير مشغّل. افتحه واضغط «ابدأ» بعد الإقران (الخطوتان 2 و3)، ثم ارجع واضغط الزر.',
  asking: 'وافق على طلب الصلاحية الذي ظهر من Shizuku.',
  denied: 'رُفض طلب الصلاحية. اضغط الزر مرة أخرى ووافق.',
  error: 'لم يُرفع الحد. تأكد أن Shizuku يعمل ثم أعد المحاولة.',
};
let offLimit = null;
function bindLimit(view) {
  const card = $('#limCard', view); if (!card) return;
  const bind = () => {
    $('#shzGet', card)?.addEventListener('click', () => bridge.openExternal(SHIZUKU_URL));
    $('#adbCopy', card)?.addEventListener('click', async () => { try { await navigator.clipboard.writeText(ADB_CMD); toast('تم النسخ', 'ok'); } catch { toast('انسخ الأمر يدويًا', 'warn'); } });
    $('#limRaise', card)?.addEventListener('click', (e) => { e.currentTarget.disabled = true; $('#limMsg', card).textContent = 'جارٍ رفع الحد…'; window.AndroidSMS?.raiseLimit?.(); setTimeout(() => { const b = $('#limRaise', card); if (b) b.disabled = false; }, 2500); });
  };
  bind();
  offLimit?.();
  offLimit = onEvent((ev) => {
    if (ev?.type !== 'limit' || !card.isConnected) return;
    if (ev.ok) { card.innerHTML = limitCard({ ...bridge.smsLimit() }); bind(); toast('رُفع حد أندرويد: الإرسال الآن بالسرعة التي تختارها', 'ok', 5000); return; }
    const m = $('#limMsg', card); if (m) m.textContent = LIM_MSG[ev.code] || LIM_MSG.error;
    if (ev.code !== 'asking') { const fresh = bridge.smsLimit(); if (fresh) { card.innerHTML = limitCard(fresh); bind(); const m2 = $('#limMsg', card); if (m2) m2.textContent = LIM_MSG[ev.code] || LIM_MSG.error; } }
  });
}
