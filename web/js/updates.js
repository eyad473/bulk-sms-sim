// التحديثات الداخلية: فحص تلقائي، تحديث الواجهة بلمسة، وتحديث التطبيق نفسه من الداخل
import { $, icon, esc, toast, modal, confirmDlg, timeAgo } from './ui.js';
import { isNative, bridge, onEvent } from './bridge.js';
import { S } from './state.js';

const LS = (k, v) => { try { if (v === undefined) return localStorage.getItem('upd:' + k); localStorage.setItem('upd:' + k, v); } catch { return null; } };
const CHECK_EVERY = 6 * 3600 * 1000;
let webVersion = 0;
let manual = false;
let apkModal = null;
let lastEvent = null;

export const updatesSupported = () => isNative && bridge.has('updateState');
export const currentWeb = () => webVersion;
export const state = () => (updatesSupported() ? bridge.updateState() : null);

const fmtSize = (b) => (b > 1048576 ? (b / 1048576).toFixed(1) + ' م.ب' : Math.max(1, Math.round(b / 1024)) + ' ك.ب');
const emit = () => window.dispatchEvent(new CustomEvent('rasael:update', { detail: lastEvent }));

/** يُستدعى مرة عند الإقلاع */
export async function initUpdates() {
  try { webVersion = (await (await fetch('version.json', { cache: 'no-store' })).json()).web | 0; } catch { webVersion = 0; }
  if (!updatesSupported()) return;
  bridge.webReady(webVersion); // تأكيد أن هذه النسخة أقلعت بنجاح (وإلا يرجع التطبيق للسابقة تلقائيًا)
  onEvent(handle);
  // بعد تحديث: اعرض "ما الجديد" مرة واحدة
  const seen = +LS('seen') || 0;
  if (seen && webVersion > seen) setTimeout(() => whatsNew(JSON.parse(LS('notes') || 'null')), 900);
  if (webVersion) LS('seen', String(webVersion));
  const st = state();
  if (st?.pending > webVersion) setTimeout(() => readyBar(st.pending), 1500);
  autoCheck();
  document.addEventListener('visibilitychange', () => { if (!document.hidden) autoCheck(); });
}

function autoCheck() {
  if (S.autoUpdate === false) return;
  const last = +LS('lastCheck') || 0;
  if (Date.now() - last < CHECK_EVERY) return;
  LS('lastCheck', String(Date.now()));
  setTimeout(() => bridge.checkUpdate(true), 4000);
}

/** فحص يدوي من الإعدادات */
export function checkNow() {
  if (!updatesSupported()) return;
  manual = true;
  LS('lastCheck', String(Date.now()));
  bridge.checkUpdate(true); // الفحص اليدوي ينزّل تحديث الواجهة دائمًا
}

function handle(ev) {
  if (ev.type !== 'update') return;
  lastEvent = ev;
  switch (ev.kind) {
    case 'web-ready':
      break;
    case 'checked': {
      const m = ev.manifest || {};
      if (m.notes) LS('notes', JSON.stringify({ title: m.title, notes: m.notes, version: m.versionName }));
      if (ev.webReady) readyBar(ev.webReady);
      if (ev.apkNewer) apkBar(m);
      if (manual && !ev.webReady && !ev.apkNewer) toast('أنت على آخر نسخة ✓', 'ok');
      manual = false;
      break;
    }
    case 'error':
      if (manual || apkModal) toast('التحديث: ' + (ev.error || 'خطأ غير معروف'), 'err', 6000);
      manual = false;
      if (apkModal) { apkModal.close(); apkModal = null; }
      break;
    case 'apk-progress': {
      const el = apkModal && $('#apkProg', apkModal.el);
      if (el) {
        const p = ev.size ? Math.min(100, Math.round((ev.done / ev.size) * 100)) : 0;
        $('i', el).style.width = p + '%';
        $('#apkPct', apkModal.el).textContent = ev.size ? `${p}% · ${fmtSize(ev.done)} من ${fmtSize(ev.size)}` : fmtSize(ev.done);
      }
      break;
    }
    case 'apk-ready':
      if (apkModal) $('#apkPct', apkModal.el).textContent = 'تم التحقق من الملف ✓ — جارٍ التثبيت…';
      break;
    case 'need-install-permission':
      if (apkModal) { apkModal.close(); apkModal = null; }
      installPermission();
      break;
    case 'confirm':
    case 'installing':
      if (apkModal) $('#apkPct', apkModal.el).textContent = 'أكّد التثبيت في نافذة النظام';
      break;
    case 'rolled-back':
      toast('تعذر تشغيل التحديث الجديد فأُعيدت النسخة السابقة تلقائيًا', 'warn', 7000);
      break;
  }
  emit();
}

/* ───────── الشريط العلوي ───────── */
function bar(id, html) {
  document.getElementById(id)?.remove();
  let box = document.getElementById('updBars');
  if (!box) { box = document.createElement('div'); box.id = 'updBars'; box.className = 'update-bars'; document.body.appendChild(box); }
  const el = document.createElement('div');
  el.className = 'update-bar';
  el.id = id;
  el.innerHTML = html;
  box.appendChild(el);
  $('[data-later]', el)?.addEventListener('click', () => el.remove());
  return el;
}

function readyBar(version) {
  if (version <= webVersion) return;
  const el = bar('updReady', `<span class="ub-ico">${icon('sparkles')}</span><div class="ub-body"><b>تحديث جديد جاهز</b><small>تحسينات جديدة — يُطبّق خلال ثانية بدون إعادة تثبيت</small></div>
    <button class="btn primary sm" data-apply>تحديث الآن</button><button class="btn ghost sm icon-only" data-later aria-label="لاحقًا">${icon('x')}</button>`);
  $('[data-apply]', el).addEventListener('click', () => applyWeb());
}

export async function applyWeb() {
  if (location.hash.startsWith('#/new') && !(await confirmDlg('تطبيق التحديث الآن؟', 'ستُعاد الشاشة الحالية من البداية (خطوات الحملة الجديدة غير المكتملة). الحملات الجارية تكمل إرسالها بشكل طبيعي.', { ok: 'تحديث الآن' }))) return;
  const r = bridge.applyWebUpdate();
  if (!r.ok) toast(r.error || 'لا يوجد تحديث جاهز', 'err');
}

function apkBar(m) {
  if (LS('apkDismissed') === String(m.versionCode)) return;
  const el = bar('updApk', `<span class="ub-ico">${icon('download')}</span><div class="ub-body"><b>نسخة جديدة من التطبيق ${esc(m.versionName || '')}</b><small>${esc(m.title || 'تحسينات في عمل التطبيق')}</small></div>
    <button class="btn primary sm" data-go>تحديث</button><button class="btn ghost sm icon-only" data-later aria-label="لاحقًا">${icon('x')}</button>`);
  $('[data-go]', el).addEventListener('click', () => { el.remove(); installApk(m); });
  $('[data-later]', el).addEventListener('click', () => LS('apkDismissed', String(m.versionCode)));
}

/** تنزيل نسخة التطبيق الجديدة وتثبيتها من داخل التطبيق */
export async function installApk(m) {
  m = m || state()?.manifest;
  if (!m) { checkNow(); return; }
  const st = bridge.state();
  const sending = st && (st.state === 'running' || st.state === 'paused');
  const ok = await confirmDlg(`تحديث التطبيق إلى ${m.versionName}`,
    `${m.notes?.length ? `<ul class="notes">${m.notes.slice(0, 6).map((n) => `<li>${esc(n)}</li>`).join('')}</ul>` : ''}
     الحجم <b class="num">${fmtSize(m.apk?.size || 0)}</b>. يُنزَّل ويُتحقق من أنه موقّع بمفتاحك، ثم يُثبّت فوق النسخة الحالية وتبقى كل بياناتك.
     ${sending ? '<br><b>ملاحظة:</b> الإرسال الجاري سيتوقف لثوانٍ أثناء التثبيت ثم يكمل تلقائيًا من نفس الرسالة.' : ''}`, { ok: 'تنزيل وتثبيت' });
  if (!ok) return;
  apkModal = modal(`<h2>${icon('download')} تحديث التطبيق</h2><p class="muted small">لا تغلق التطبيق أثناء التنزيل</p>
    <div class="progress mt" id="apkProg"><i style="width:0%"></i></div><p class="small mt-s num" id="apkPct">جارٍ الاتصال…</p>`, { onClose: () => { apkModal = null; } });
  bridge.installUpdate();
}

function installPermission() {
  const m = modal(`<h2>${icon('shield')} السماح بتثبيت التحديثات</h2>
    <p class="muted">لتثبيت التحديثات من داخل التطبيق، فعّل خيار <b>«السماح من هذا المصدر»</b> لتطبيق رسائل — مرة واحدة فقط.</p>
    <div class="row mt" style="justify-content:flex-end"><button class="btn ghost" data-close>لاحقًا</button><button class="btn primary" data-go>فتح الإعدادات</button></div>`);
  $('[data-go]', m.el).addEventListener('click', () => {
    m.close();
    bridge.openInstallPermission();
    const back = () => {
      if (document.hidden) return;
      document.removeEventListener('visibilitychange', back);
      setTimeout(() => { if (state()?.canInstall) installApk(); }, 500);
    };
    document.addEventListener('visibilitychange', back);
  });
}

export function whatsNew(n) {
  n = n || JSON.parse(LS('notes') || 'null');
  if (!n || !n.notes?.length) return;
  modal(`<div class="row" style="gap:12px"><span class="ub-ico">${icon('sparkles')}</span><div><h2>ما الجديد</h2><p class="muted small">${esc(n.title || '')}</p></div></div>
    <ul class="notes mt">${n.notes.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>
    <div class="row mt" style="justify-content:flex-end"><button class="btn primary" data-close>رائع</button></div>`);
}

/** بطاقة "التحديثات" في الإعدادات */
export function settingsCard() {
  if (!isNative) {
    return `<div class="card"><div class="card-title"><span class="ico">${icon('refresh')}</span><h2>التحديثات</h2></div>
      <p class="small muted">نسخة المتصفح تتحدث تلقائيًا عند كل زيارة.</p></div>`;
  }
  if (!updatesSupported()) {
    return `<div class="card"><div class="card-title"><span class="ico">${icon('refresh')}</span><h2>التحديثات</h2></div>
      <p class="small muted">حمّل آخر نسخة من التطبيق مرة واحدة لتفعيل التحديث من الداخل.</p></div>`;
  }
  const st = state() || {};
  const m = st.manifest;
  const apkNewer = m && m.versionCode > st.versionCode;
  const pending = st.pending > st.web;
  return `<div class="card" id="updCard"><div class="card-title"><span class="ico">${icon('refresh')}</span><h2>التحديثات</h2></div>
    <div class="grid g2" style="gap:10px">
      <div class="kv"><span class="muted xs">نسخة التطبيق</span><b class="num">${esc(st.versionName || '')}</b></div>
      <div class="kv"><span class="muted xs">نسخة الواجهة</span><b class="num">${st.web || '—'}</b></div>
    </div>
    ${pending ? `<div class="alert ok mt">${icon('sparkles')}<div class="body"><b>تحديث جاهز للتطبيق</b><p class="small">يُطبّق خلال ثانية بدون إعادة تثبيت.</p><button class="btn primary sm mt-s" data-upd-apply>تحديث الآن</button></div></div>` : ''}
    ${apkNewer ? `<div class="alert info mt">${icon('download')}<div class="body"><b>نسخة تطبيق جديدة ${esc(m.versionName)}</b><p class="small">${esc(m.title || '')}</p><button class="btn primary sm mt-s" data-upd-apk>تنزيل وتثبيت</button></div></div>` : ''}
    <div class="row between mt"><label class="row" style="gap:10px"><span class="switch"><input type="checkbox" id="autoUpd" ${S.autoUpdate !== false ? 'checked' : ''}><span></span></span><span class="small">تنزيل تحديثات الواجهة تلقائيًا</span></label></div>
    <div class="row wrap mt" style="gap:8px">
      <button class="btn soft sm" data-upd-check ${st.busy ? 'disabled' : ''}>${icon('refresh')} ${st.busy ? 'جارٍ الفحص…' : 'فحص التحديثات الآن'}</button>
      ${LS('notes') ? `<button class="btn ghost sm" data-upd-notes>${icon('sparkles')} ما الجديد</button>` : ''}
    </div>
    <p class="xs muted mt-s">${st.lastCheck ? `آخر فحص ${timeAgo(st.lastCheck)}` : 'لم يُفحص بعد'}${st.error ? ` · <span style="color:var(--err)">${esc(st.error)}</span>` : ''}</p>
  </div>`;
}

export function bindSettingsCard(root, rerender) {
  $('[data-upd-check]', root)?.addEventListener('click', () => { checkNow(); setTimeout(rerender, 150); });
  $('[data-upd-apply]', root)?.addEventListener('click', () => applyWeb());
  $('[data-upd-apk]', root)?.addEventListener('click', () => installApk());
  $('[data-upd-notes]', root)?.addEventListener('click', () => whatsNew());
  $('#autoUpd', root)?.addEventListener('change', async (e) => {
    const { setSetting } = await import('./state.js');
    await setSetting('autoUpdate', e.target.checked);
  });
}
