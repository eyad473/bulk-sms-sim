// القوالب والقائمة السوداء
import { $, $$, icon, esc, fmt, stagger, toast, modal, confirmDlg, timeAgo } from '../ui.js';
import * as db from '../db.js';
import { S, setSetting, phoneSettings } from '../state.js';
import { normalizePhone, splitPhones } from '../engine/phone.js';
import { countSms } from '../engine/sms.js';

export function mount(view, [tab = 'templates']) {
  view.innerHTML = `<div class="page-head"><div><h1>القوالب والقائمة السوداء</h1><p>قوالب رسائل جاهزة تعمل مع أي ملف، وأرقام لا تُرسل لها أبدًا</p></div></div>
    <div class="seg mb" id="lt"><button data-t="templates">${icon('templates')} القوالب</button><button data-t="blacklist">${icon('ban')} القائمة السوداء <span class="num" id="blN"></span></button></div>
    <div id="lb"></div>`;
  const setTab = (t) => { tab = t; $$('#lt button', view).forEach((x) => x.classList.toggle('on', x.dataset.t === t)); (t === 'templates' ? templates : blacklist)($('#lb', view)); };
  $$('#lt button', view).forEach((x) => x.addEventListener('click', () => setTab(x.dataset.t)));
  $('#blN', view).textContent = fmt((S.blacklist || []).length);
  setTab(tab);
}

function editTemplate(t, done) {
  const m = modal(`<h2>${t ? 'تعديل القالب' : 'قالب جديد'}</h2>
    <div class="stack"><div class="field"><label>الاسم</label><input class="input" id="tn" value="${esc(t?.name || '')}"></div>
    <div class="field"><label>النص</label><textarea class="input" id="tt" rows="6" placeholder="مرحبًا {{الاسم|الأول}}…">${esc(t?.text || '')}</textarea><span class="xs muted" id="tc"></span></div>
    <p class="xs muted">استخدم أسماء أعمدة ملفك بين {{ }} — مثل {{الاسم|الأول}} أو {{المبلغ|رقم}}.</p></div>
    <div class="row mt" style="justify-content:flex-end"><button class="btn ghost" data-close>إلغاء</button><button class="btn primary" id="ts">${icon('save')} حفظ</button></div>`);
  const upd = () => { const c = countSms($('#tt', m.el).value); $('#tc', m.el).textContent = `${c.chars} حرف · ${c.segments} جزء · ${c.encoding} (قبل التعويض)`; };
  $('#tt', m.el).addEventListener('input', upd); upd();
  $('#ts', m.el).addEventListener('click', async () => {
    const name = $('#tn', m.el).value.trim(), text = $('#tt', m.el).value;
    if (!name || !text.trim()) return toast('الاسم والنص مطلوبان', 'warn');
    await db.put('templates', { id: t?.id || 't' + Date.now().toString(36), name, text, created: t?.created || Date.now(), updated: Date.now() });
    m.close(); toast('تم الحفظ', 'ok'); done();
  });
}

async function templates(box) {
  const list = (await db.all('templates')).sort((a, b) => (b.updated || b.created) - (a.updated || a.created));
  box.innerHTML = `<div class="row mb"><button class="btn primary" id="newT">${icon('plus')} قالب جديد</button></div>
    <div class="grid g2" id="tl">${list.length ? list.map((t) => `<div class="card"><div class="card-title"><span class="ico">${icon('msg')}</span><h3>${esc(t.name)}</h3>
      <button class="btn icon sm ghost" data-e="${t.id}" title="تعديل">${icon('edit')}</button><button class="btn icon sm ghost" data-d="${t.id}" title="حذف">${icon('trash')}</button></div>
      <p class="small" style="white-space:pre-wrap;color:var(--text-2)">${esc(t.text)}</p><div class="muted xs mt-s">${timeAgo(t.updated || t.created)}</div></div>`).join('')
      : `<div class="card empty" style="grid-column:1/-1"><div class="e-ico">${icon('templates')}</div><p>لا توجد قوالب محفوظة</p><p class="xs">احفظ قالبًا من خطوة «كتابة الرسالة» أو أنشئ واحدًا هنا.</p></div>`}</div>`;
  stagger($('#tl', box));
  $('#newT', box).addEventListener('click', () => editTemplate(null, () => templates(box)));
  $$('[data-e]', box).forEach((x) => x.addEventListener('click', () => editTemplate(list.find((t) => t.id === x.dataset.e), () => templates(box))));
  $$('[data-d]', box).forEach((x) => x.addEventListener('click', async () => {
    if (!(await confirmDlg('حذف القالب؟', 'لا يمكن التراجع.', { ok: 'حذف', danger: true }))) return;
    await db.del('templates', x.dataset.d); templates(box);
  }));
}

function blacklist(box) {
  const ps = phoneSettings();
  const list = S.blacklist || [];
  box.innerHTML = `<div class="grid g2" style="align-items:start">
    <div class="card"><div class="card-title"><span class="ico">${icon('ban')}</span><h3>إضافة أرقام</h3></div>
      <textarea class="input" id="bin" rows="6" placeholder="رقم في كل سطر، أو مفصولة بفواصل&#10;0599123456&#10;+970567123456"></textarea>
      <div class="row mt-s"><button class="btn primary" id="badd">${icon('plus')} إضافة</button><span class="muted xs" id="bmsg"></span></div>
      <p class="xs muted mt-s">تُطبّع الأرقام تلقائيًا، وأي مستلم في القائمة السوداء يُستثنى من كل الحملات.</p></div>
    <div class="card"><div class="card-title"><span class="ico">${icon('shield')}</span><h3>القائمة (<span class="num">${fmt(list.length)}</span>)</h3>
      ${list.length ? `<button class="btn sm ghost" id="bclr">${icon('trash')} مسح الكل</button>` : ''}</div>
      <div class="input-ico mb">${icon('search')}<input class="input" id="bq" placeholder="بحث"></div>
      <div id="bl" class="stack" style="gap:4px;max-height:420px;overflow:auto"></div></div></div>`;
  const draw = (q = '') => {
    const d = q.replace(/\D/g, '');
    const items = list.filter((k) => !d || ('0' + k).includes(d)).slice(0, 500);
    $('#bl', box).innerHTML = items.length ? items.map((k) => `<div class="list-item" style="padding:6px 10px"><span class="ltr num" style="flex:1;text-align:right">0${k}</span><button class="btn icon sm ghost" data-r="${k}">${icon('x')}</button></div>`).join('') : `<div class="empty small">القائمة فارغة</div>`;
    $$('[data-r]', box).forEach((x) => x.addEventListener('click', async () => { await setSetting('blacklist', list.filter((k) => k !== x.dataset.r)); blacklist(box); document.getElementById('blN').textContent = fmt(S.blacklist.length); }));
  };
  draw();
  $('#bq', box).addEventListener('input', (e) => draw(e.target.value));
  $('#badd', box).addEventListener('click', async () => {
    const raw = $('#bin', box).value.split(/[\n\r]+/).flatMap((l) => splitPhones(l));
    const set = new Set(list); let added = 0, bad = 0;
    for (const p of raw) { const n = normalizePhone(p, ps); if (n.ok) { if (!set.has(n.key)) { set.add(n.key); added++; } } else if (p.trim()) bad++; }
    await setSetting('blacklist', [...set]);
    toast(`أُضيف ${added} رقمًا${bad ? ` · ${bad} غير صالح` : ''}`, added ? 'ok' : 'warn');
    document.getElementById('blN').textContent = fmt(S.blacklist.length);
    blacklist(box);
  });
  $('#bclr', box)?.addEventListener('click', async () => { if (await confirmDlg('مسح القائمة السوداء؟', 'ستُحذف كل الأرقام.', { danger: true, ok: 'مسح' })) { await setSetting('blacklist', []); document.getElementById('blN').textContent = '0'; blacklist(box); } });
}
