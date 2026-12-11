// السجل: كل الحملات مع البحث والفلترة والتصدير
import { $, $$, icon, esc, fmt, pct, stagger, toast, confirmDlg, timeAgo } from '../ui.js';
import * as db from '../db.js';
import { STATE_AR, sentCount, removeCampaign } from '../campaign.js';
import { exportReport } from './live.js';
import { norm } from '../engine/text.js';

export function mount(view) {
  let q = '', f = 'all', list = [];
  view.innerHTML = `<div class="page-head"><div><h1>السجل</h1><p>كل الحملات السابقة وتقاريرها</p></div><a class="btn primary" href="#/new">${icon('plus')} حملة جديدة</a></div>
    <div class="card mb"><div class="row wrap between"><div class="input-ico" style="flex:1;min-width:220px">${icon('search')}<input class="input" id="hq" placeholder="ابحث باسم الحملة أو الملف"></div>
      <div class="tabs" id="hf">${[['all', 'الكل'], ['running', 'قيد الإرسال'], ['paused', 'متوقفة'], ['done', 'مكتملة'], ['cancelled', 'ملغاة']].map(([k, t]) => `<button data-f="${k}" class="${k === f ? 'on' : ''}">${t}</button>`).join('')}</div></div></div>
    <div id="hlist" class="stack"><div class="skel" style="height:90px"></div><div class="skel" style="height:90px"></div></div>`;
  const draw = () => {
    const nq = norm(q);
    const items = list.filter((c) => (f === 'all' || c.state === f) && (!nq || norm(c.name).includes(nq) || norm(c.fileName || '').includes(nq)));
    const box = $('#hlist', view);
    if (!items.length) { box.innerHTML = `<div class="card empty"><div class="e-ico">${icon('inbox')}</div><p>${list.length ? 'لا توجد نتائج' : 'لا توجد حملات بعد'}</p></div>`; return; }
    box.innerHTML = items.map((c) => {
      const s = sentCount(c), fl = c.counts.failed || 0, d = c.counts.delivered || 0, tot = c.total || 1;
      return `<div class="card" style="padding:14px"><div class="row wrap" style="align-items:flex-start">
        <a class="li-ico" href="#/live/${c.id}" style="width:46px;height:46px;border-radius:14px;display:grid;place-items:center;background:color-mix(in srgb,var(--primary) 12%,transparent);color:var(--primary)">${icon(c.state === 'done' ? 'checks' : 'send')}</a>
        <a href="#/live/${c.id}" style="flex:1;min-width:200px;color:inherit"><b><bdi>${esc(c.name)}</bdi></b>
          <div class="muted xs">${icon('sheet')} ${esc(c.fileName || '')} · ${timeAgo(c.created)} · ${esc(c.mode === 'manual' ? 'يدوي' : c.simLabel || '')}</div>
          <div class="row wrap xs mt-s" style="gap:12px"><span><b class="num">${fmt(c.total)}</b> مستلم</span><span style="color:var(--st-sent)"><b class="num">${fmt(s)}</b> مرسلة</span>
            <span style="color:var(--st-delivered)"><b class="num">${fmt(d)}</b> وصلت</span><span style="color:var(--st-failed)"><b class="num">${fmt(fl)}</b> فشلت</span>
            <span><b class="num">${s + fl ? pct(s, s + fl) : 0}%</b> نجاح</span></div>
          <div class="minibar"><i style="width:${pct(d, tot)}%;background:var(--st-delivered)"></i><i style="width:${pct(s - d, tot)}%;background:var(--st-sent)"></i><i style="width:${pct(fl, tot)}%;background:var(--st-failed)"></i></div></a>
        <div class="row"><span class="badge ${c.state === 'done' ? 'ok' : c.state === 'cancelled' ? 'err' : c.state === 'paused' ? 'warn' : 'info'}">${STATE_AR[c.state] || c.state}</span>
          ${c.hasFile ? `<button class="btn icon sm soft" data-reuse="${c.id}" title="حملة جديدة بنفس الملف">${icon('copy')}</button>` : ''}
          <button class="btn icon sm soft" data-exp="${c.id}" title="تصدير تقرير Excel">${icon('download')}</button>
          <button class="btn icon sm ghost" data-del="${c.id}" title="حذف">${icon('trash')}</button></div></div></div>`;
    }).join('');
    stagger(box);
    $$('[data-reuse]', box).forEach((x) => x.addEventListener('click', () => { sessionStorage.setItem('reuse', x.dataset.reuse); location.hash = '#/new'; }));
    $$('[data-exp]', box).forEach((x) => x.addEventListener('click', async () => { try { await exportReport(x.dataset.exp); } catch (e) { toast('فشل التصدير: ' + e.message, 'err'); } }));
    $$('[data-del]', box).forEach((x) => x.addEventListener('click', async () => {
      const c = list.find((y) => y.id === x.dataset.del);
      if (c.state === 'running') return toast('ألغِ الحملة قبل حذفها', 'warn');
      if (!(await confirmDlg('حذف الحملة؟', `سيُحذف «${esc(c.name)}» وكل سجل رسائلها نهائيًا.`, { ok: 'حذف', danger: true }))) return;
      await removeCampaign(c.id);
      list = list.filter((y) => y.id !== c.id);
      draw();
      toast('تم الحذف', 'ok');
    }));
  };
  $('#hq', view).addEventListener('input', (e) => { q = e.target.value; draw(); });
  $$('#hf button', view).forEach((x) => x.addEventListener('click', () => { f = x.dataset.f; $$('#hf button', view).forEach((y) => y.classList.toggle('on', y === x)); draw(); }));
  db.all('campaigns').then((l) => { list = l.sort((a, b) => b.created - a.created); draw(); });
}
