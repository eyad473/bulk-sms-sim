// الإرسال المباشر: حلقة التقدم، العدادات، الهاتف، جدول افتراضي، التحكم
import { $, $$, icon, esc, fmt, ring, setRing, countUp, toast, confirmDlg, modal, confetti, dur, dt, stagger } from '../ui.js';
import { ensureLoaded, subscribe, setState, retryFailed, setManual, ST_AR, STATE_AR, sentCount, syncOne, flush, cancelScheduled, startScheduledNow } from '../campaign.js';
import { fmtAt, fmtMins } from './wizard.js';
import { isNative, bridge, errText, smsLink, onEvent } from '../bridge.js';
import { saveXlsx } from '../excel.js';

const ROW_H = 46;
const FILTERS = [['all', 'الكل'], ['queued', 'في الانتظار'], ['sending', 'جارٍ'], ['sent', 'أُرسلت'], ['delivered', 'وصلت'], ['failed', 'فشلت']];

export async function exportReport(cid) {
  const L = await ensureLoaded(cid);
  if (!L) return;
  await flush();
  toast('جارٍ تجهيز تقرير Excel…', 'info', 2500);
  const { buildCampaignReport } = await import('../report.js');
  const u8 = await buildCampaignReport(L.c, L.msgs, { errText });
  const p = await saveXlsx(`تقرير-${L.c.name}`, u8);
  toast(isNative ? `حُفظ التقرير في التنزيلات: ${p}` : 'تم تنزيل التقرير', 'ok', 5000);
  return p;
}

export async function mount(view, [cid]) {
  view.innerHTML = `<div class="stack">${'<div class="skel" style="height:60px"></div><div class="skel" style="height:300px"></div>'}</div>`;
  if (isNative) await syncOne(cid).catch(() => {});
  const L = await ensureLoaded(cid);
  if (!L) { view.innerHTML = `<div class="empty"><div class="e-ico">${icon('inbox')}</div><p>الحملة غير موجودة</p><a class="btn soft mt" href="#/history">السجل</a></div>`; return; }
  const c = L.c;
  let filter = 'all', query = '', idx = [], lastCur = -1;

  view.innerHTML = `<div class="page-head"><div><h1><bdi>${esc(c.name)}</bdi></h1><p class="row wrap" style="gap:8px"><span id="stBadge"></span>
      <span class="muted small">${icon('sim')} ${esc(c.mode === 'manual' ? 'إرسال يدوي' : c.simLabel || '')}</span><span class="muted small">${icon('clock')} فاصل <span class="num">${Math.round(c.delayMs / 1000)}</span> ث</span></p></div>
    <div class="row wrap" id="ctrls"></div></div>
    <div class="stack" id="liveBody">
      <div id="doneCard"></div>
      <div id="manual"></div>
      <div class="grid" style="grid-template-columns:repeat(auto-fit,minmax(min(100%,340px),1fr));align-items:stretch">
        <div class="card pad-l"><div id="ring">${ring(210)}</div>
          <div class="row between mt"><span class="muted small">${icon('history')} الوقت المتبقي التقديري</span><b id="eta" class="num">—</b></div>
          <p class="xs muted mt-s hidden" id="pace"></p>
          <div class="grid mt" style="grid-template-columns:repeat(5,1fr);gap:6px" id="counters">${['queued', 'sending', 'sent', 'delivered', 'failed'].map((s) => `<div style="text-align:center"><b class="num" style="font-size:1.25rem;color:var(--st-${s})" data-c="${s}">0</b><div class="xs muted">${ST_AR[s]}</div></div>`).join('')}</div>
        </div>
        <div class="card"><div class="phone" style="width:280px"><div class="screen" style="height:430px"><span class="island"></span>
          <div class="sbar"><span id="clock"></span><span class="row" style="gap:4px">${icon('signal')}${icon('battery')}</span></div>
          <div class="chat-head"><span class="avatar" id="pAv"></span><b id="pName"></b><small id="pTo"></small></div>
          <div class="chat" id="pChat"></div><div class="composer">رسالة نصية · SMS</div></div></div></div>
      </div>
      <div class="card"><div class="row wrap between mb"><div class="tabs" id="filters"></div>
        <div class="input-ico" style="min-width:200px">${icon('search')}<input class="input" id="q" placeholder="بحث بالرقم أو الاسم" style="min-height:38px"></div></div>
        <div class="vlist" id="vl"><div class="vh vgrid"><span>#</span><span>الرقم</span><span>الاسم</span><span>الشريحة</span><span>الحالة</span><span>الوقت</span><span>سبب الفشل</span></div><div id="vbody" style="position:relative"></div></div>
      </div>
    </div>`;
  stagger($('#liveBody', view));
  const vl = $('#vl', view), vbody = $('#vbody', view);

  const rebuildIdx = () => {
    const q = query.trim().toLowerCase(), d = q.replace(/\D/g, '');
    idx = [];
    for (const m of L.msgs) {
      if (filter !== 'all' && m.status !== filter) continue;
      if (q && !(m.name || '').toLowerCase().includes(q) && !(d && m.to.replace(/\D/g, '').includes(d))) continue;
      idx.push(m.i);
    }
    vbody.style.height = idx.length * ROW_H + 'px';
    drawRows(true);
  };
  const timeOf = (m) => { const t = m.tDelivered || m.tSent || m.tFailed || m.tSending; if (!t) return ''; const d = new Date(t); return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}:${String(d.getSeconds()).padStart(2, '0')}`; };
  const rowHtml = (m) => `<span class="num muted xs">${m.i + 1}</span><span class="ltr num" style="text-align:right">${esc(m.to)}</span><span>${esc(m.name)}${m.shared ? ` <span class="badge warn xs" title="هذا الرقم مشترك بين ${m.shared} صفوف">مشترك ×${m.shared}</span>` : ''}</span>
    <span class="xs">${m.slot != null ? `SIM ${m.slot + 1}` : c.mode === 'manual' ? 'يدوي' : '—'}</span><span><span class="st ${m.status}">${ST_AR[m.status]}</span></span>
    <span class="num xs muted">${timeOf(m)}</span><span class="xs" style="color:var(--err)" title="${esc(errText(m.code, m.err))}">${m.status === 'failed' ? esc(errText(m.code, m.err)) : ''}</span>`;
  const rendered = new Map();
  const drawRows = (force) => {
    const top = vl.scrollTop - 40, h = vl.clientHeight;
    const s = Math.max(0, Math.floor(top / ROW_H) - 6), e = Math.min(idx.length, Math.ceil((top + h) / ROW_H) + 6);
    if (force) { vbody.innerHTML = ''; rendered.clear(); }
    const want = new Set();
    for (let k = s; k < e; k++) {
      const i = idx[k];
      want.add(i);
      let r = rendered.get(i);
      if (!r) { r = document.createElement('div'); r.className = 'vr vgrid'; r.style.height = ROW_H + 'px'; vbody.appendChild(r); rendered.set(i, r); r.dataset.st = ''; }
      r.style.top = k * ROW_H + 'px';
      const m = L.msgs[i];
      const sig = m.status + (m.slot ?? '') + (m.a || 0);
      if (r.dataset.st !== sig) { if (r.dataset.st) { r.classList.remove('flash'); void r.offsetWidth; r.classList.add('flash'); } r.innerHTML = rowHtml(m); r.dataset.st = sig; }
    }
    for (const [i, r] of rendered) if (!want.has(i)) { r.remove(); rendered.delete(i); }
  };
  vl.addEventListener('scroll', () => drawRows(false), { passive: true });

  let lastFilters = '';
  const drawFilters = () => {
    const cn = c.counts;
    const h = FILTERS.map(([k, t]) => `<button data-f="${k}" class="${filter === k ? 'on' : ''}">${t} <span class="n num">${fmt(k === 'all' ? c.total : cn[k] || 0)}</span></button>`).join('');
    if (h === lastFilters) return;
    lastFilters = h;
    $('#filters', view).innerHTML = h;
  };
  $('#filters', view).addEventListener('click', (e) => { const x = e.target.closest('[data-f]'); if (!x) return; filter = x.dataset.f; drawFilters(); rebuildIdx(); });
  $('#q', view).addEventListener('input', (e) => { query = e.target.value; rebuildIdx(); });

  const avgInterval = () => {
    const done = L.msgs.filter((m) => m.tSent || m.tFailed).map((m) => m.tSent || m.tFailed).sort((a, b) => a - b);
    if (done.length >= 3) return (done[done.length - 1] - done[0]) / (done.length - 1);
    return c.delayMs + 200;
  };
  let lastCtrl = '', lastBadge = '';
  $('#ctrls', view).addEventListener('click', (e) => { const x = e.target.closest('[data-a]'); if (x && !x.disabled) action(x.dataset.a); });
  const drawControls = () => {
    const st = c.state, cn = c.counts;
    const running = st === 'running', paused = st === 'paused', finished = st === 'done' || st === 'cancelled';
    const badge = `<span class="badge ${st === 'done' ? 'ok' : st === 'cancelled' ? 'err' : paused ? 'warn' : 'info'}">${running ? '<span class="st sending" style="padding:0;background:none"></span>' : ''}${STATE_AR[st] || st}</span>`;
    if (badge !== lastBadge) { lastBadge = badge; $('#stBadge', view).innerHTML = badge; }
    const ctrlHtml = `${running && c.mode === 'native' ? `<button class="btn" data-a="pause">${icon('pause')} إيقاف مؤقت</button>` : ''}
      ${paused ? `<button class="btn primary" data-a="resume">${icon('play')} استئناف</button>` : ''}
      ${!finished && st !== 'scheduled' ? `<button class="btn danger" data-a="cancel">${icon('stop')} إلغاء</button>` : ''}
      ${cn.failed && (finished || c.mode === 'manual') ? `<button class="btn soft" data-a="retry">${icon('retry')} إعادة إرسال الفاشل <span class="badge err num">${fmt(cn.failed)}</span></button>` : ''}
      <button class="btn ghost" data-a="export">${icon('download')} تقرير Excel</button>`;
    if (ctrlHtml !== lastCtrl) { lastCtrl = ctrlHtml; $('#ctrls', view).innerHTML = ctrlHtml; }
  };
  const drawStats = () => {
    const cn = c.counts, tot = c.total || 1;
    const processed = sentCount(c) + (cn.failed || 0);
    setRing($('#ring', view), processed / tot, `${fmt(processed)} من ${fmt(c.total)}`);
    $$('[data-c]', view).forEach((n) => countUp(n, cn[n.dataset.c] || 0, { dur: 400 }));
    const remaining = (cn.queued || 0) + (cn.sending || 0);
    $('#eta', view).textContent = c.state === 'scheduled' ? 'مجدولة' : c.state === 'done' ? 'اكتملت' : c.state === 'cancelled' ? 'أُلغيت' : c.state === 'paused' ? 'متوقفة' : remaining ? dur((remaining * avgInterval()) / 1000) : '—';
  };
  const drawPhone = (animate) => {
    const cur = L.msgs.find((m) => m.status === 'sending') || L.msgs[c.cur] || L.msgs[0];
    if (!cur) return;
    $('#pAv', view).textContent = (cur.name || '؟').trim()[0] || '؟';
    $('#pName', view).textContent = cur.name || 'مستلم';
    $('#pTo', view).textContent = cur.to;
    const chat = $('#pChat', view);
    const bubble = (m) => `<div class="bubble" data-i="${m.i}"><span></span><div class="meta"><span class="st ${m.status}" style="background:rgba(255,255,255,.9);padding:0 8px">${ST_AR[m.status]}</span></div></div>`;
    if (cur.i !== lastCur) {
      const old = $('.bubble', chat);
      if (old && animate) { old.classList.add('slide-out'); setTimeout(() => old.remove(), 330); }
      else chat.innerHTML = '';
      chat.insertAdjacentHTML('beforeend', bubble(cur));
      chat.lastElementChild.firstChild.textContent = cur.text;
      lastCur = cur.i;
    } else {
      const b = $(`.bubble[data-i="${cur.i}"] .st`, chat);
      if (b) { b.className = `st ${cur.status}`; b.textContent = ST_AR[cur.status]; }
    }
  };
  let doneShown = '';
  const reuseBtn = () => (c.hasFile ? `<button class="btn soft" data-a="reuse">${icon('copy')} حملة جديدة بنفس الملف</button>` : '');
  const drawDone = () => {
    const box = $('#doneCard', view);
    if (c.state === 'scheduled') {
      const mins = Math.max(0, Math.round((c.scheduledAt - Date.now()) / 60000));
      const key = `s:${mins}`;
      if (key === doneShown) return;
      doneShown = key;
      box.innerHTML = `<div class="card sched-card"><div class="row wrap between" style="gap:14px">
        <div class="row" style="gap:14px"><span class="done-ico">${icon('clock')}</span>
          <div><h3>مجدولة — تبدأ ${esc(fmtAt(c.scheduledAt))}</h3>
          <p class="small muted">${mins > 0 ? `بعد <b>${fmtMins(mins)}</b>` : 'تبدأ خلال لحظات'} · <b class="num">${fmt(c.total)}</b> رسالة · تبدأ تلقائيًا حتى لو كان التطبيق مغلقًا</p></div></div>
        <div class="row wrap" style="gap:8px"><button class="btn primary" data-a="startNow">${icon('send')} ابدأ الآن</button><button class="btn danger" data-a="unschedule">${icon('x')} إلغاء الجدولة</button></div>
      </div></div>`;
      $$('[data-a]', box).forEach((x) => x.addEventListener('click', () => action(x.dataset.a)));
      return;
    }
    const finished = c.state === 'done' || c.state === 'cancelled';
    const key = finished ? `${c.state}:${c.counts.failed}:${c.counts.delivered}:${c.counts.sent}` : '';
    if (key === doneShown) return;
    doneShown = key;
    if (!finished) { box.innerHTML = ''; return; }
    const cn = c.counts, ok = (cn.sent || 0) + (cn.delivered || 0);
    const shared = L.msgs.filter((m) => m.shared > 1).length;
    box.innerHTML = `<div class="card done-card ${c.state}">
      <div class="row wrap between" style="gap:14px">
        <div class="row" style="gap:14px"><span class="done-ico">${icon(c.state === 'done' ? 'checks' : 'stop')}</span>
          <div><h3>${c.state === 'done' ? 'اكتملت الحملة' : 'أُلغيت الحملة'}</h3>
          <p class="small muted">نجحت <b class="num" style="color:var(--ok)">${fmt(ok)}</b> · وصلت <b class="num">${fmt(cn.delivered || 0)}</b> · فشلت <b class="num" style="color:var(--err)">${fmt(cn.failed || 0)}</b> من <b class="num">${fmt(c.total)}</b></p>${shared ? `<p class="small" style="color:var(--warn)">${icon('copy')} رسائل على أرقام مشتركة: <b class="num">${fmt(shared)}</b> (أُرسلت كلها)</p>` : ''}</div></div>
        <div class="row wrap" style="gap:8px">${reuseBtn()}<button class="btn primary lg" id="dlReport">${icon('download')} تنزيل تقرير Excel</button></div>
      </div></div>`;
    $('#dlReport', box).addEventListener('click', () => action('export'));
    $('[data-a="reuse"]', box)?.addEventListener('click', () => action('reuse'));
  };
  const drawManual = () => {
    const box = $('#manual', view);
    if (c.mode !== 'manual' || c.state === 'done' || c.state === 'cancelled') { box.innerHTML = ''; return; }
    const next = L.msgs.find((m) => m.status === 'queued' || m.status === 'sending');
    if (!next) { box.innerHTML = ''; return; }
    c.cur = next.i;
    box.innerHTML = `<div class="card" style="border:1.5px solid var(--primary)"><div class="card-title"><span class="ico">${icon('mobile')}</span><h3>الإرسال اليدوي — الرسالة <span class="num">${next.i + 1}</span> من <span class="num">${fmt(c.total)}</span></h3></div>
      <div class="row wrap"><div style="flex:1;min-width:220px"><b>${esc(next.name || 'مستلم')}</b> <span class="ltr muted">${esc(next.to)}</span><p class="small mt-s" style="white-space:pre-wrap"></p></div>
      <div class="row wrap"><a class="btn primary" id="mOpen" href="${smsLink(next.to, next.text)}">${icon('external')} افتح في الرسائل</a>
      <button class="btn soft" id="mNext">${icon('check')} أُرسلت — التالي</button><button class="btn ghost" id="mSkip">${icon('x')} تخطي</button></div></div>
      <p class="xs muted mt-s">${icon('info')} في المتصفح لا يمكن الإرسال التلقائي. للإرسال الكامل من شريحتك في الخلفية حمّل تطبيق أندرويد.</p></div>`;
    $('p.small', box).textContent = next.text;
    $('#mOpen', box).addEventListener('click', () => setManual(c.id, next.i, 'sending'));
    $('#mNext', box).addEventListener('click', () => setManual(c.id, next.i, 'sent'));
    $('#mSkip', box).addEventListener('click', () => setManual(c.id, next.i, 'failed', { code: 'MANUAL_SKIP' }));
  };

  async function action(a) {
    if (a === 'pause') { await setState(c.id, 'paused'); toast('أُوقف الإرسال مؤقتًا', 'warn'); }
    else if (a === 'resume') { await setState(c.id, 'running'); toast('استُؤنف الإرسال', 'ok'); }
    else if (a === 'startNow') { const r = await startScheduledNow(c.id); toast(r.ok ? 'بدأ الإرسال' : r.error || 'تعذر البدء', r.ok ? 'ok' : 'warn', 5000); }
    else if (a === 'unschedule') { if (await confirmDlg('إلغاء الجدولة؟', 'لن تُرسل هذه الحملة.', { ok: 'إلغاء الجدولة', danger: true })) { await cancelScheduled(c.id); toast('أُلغيت الجدولة', 'warn'); } }
    else if (a === 'reuse') { sessionStorage.setItem('reuse', c.id); location.hash = '#/new'; }
    else if (a === 'cancel') { if (await confirmDlg('إلغاء الحملة؟', 'سيتوقف الإرسال وتبقى الرسائل المتبقية دون إرسال.', { ok: 'إلغاء الحملة', danger: true })) await setState(c.id, 'cancelled'); }
    else if (a === 'export') { const btns = $$('[data-a="export"], #dlReport', view); btns.forEach((x) => (x.disabled = true)); try { await exportReport(c.id); } catch (e) { console.error(e); toast('فشل التصدير: ' + e.message, 'err', 6000); } finally { btns.forEach((x) => (x.disabled = false)); } }
    else if (a === 'retry') {
      let subIds = c.subIds;
      if (c.mode === 'native') {
        const sims = bridge.getSims();
        const choice = await new Promise((res) => {
          let done = false;
          const m = modal(`<h2>إعادة إرسال ${fmt(c.counts.failed)} رسالة فاشلة</h2><p class="muted small mb">اختر الشريحة — يمكنك تجربة شريحة أخرى.</p>
            <div class="stack">${sims.map((s) => `<button class="card sim-card ${s.slot === 1 ? 's2' : ''}" data-s="${s.subId}"><span class="sim-ico">${icon('sim')}</span><div style="text-align:right"><b>SIM ${s.slot + 1} · ${esc(s.carrier || '')}</b><div class="muted xs num">${esc(s.number || '')}</div></div></button>`).join('')}
            ${sims.length > 1 ? `<button class="card sim-card rot" data-s="rotate"><span class="sim-ico">${icon('shuffle')}</span><b>تناوب تلقائي</b></button>` : ''}</div>
            <div class="row mt" style="justify-content:flex-end"><button class="btn ghost" data-close>إلغاء</button></div>`, { onClose: () => !done && res(null) });
          $$('[data-s]', m.el).forEach((x) => x.addEventListener('click', () => { done = true; res(x.dataset.s === 'rotate' ? sims.map((s) => s.subId) : [+x.dataset.s]); m.close(); }));
        });
        if (!choice) return;
        subIds = choice;
        c.simLabel = choice.length > 1 ? 'تناوب SIM 1/2' : `SIM ${(sims.find((s) => s.subId === choice[0])?.slot ?? 0) + 1}`;
      }
      const n = await retryFailed(c.id, subIds);
      toast(`أُعيدت ${fmt(n)} رسالة إلى قائمة الإرسال`, 'ok');
      rebuildIdx();
    }
    refresh(true);
  }

  let raf = 0, pendingAnim = false;
  const refresh = (anim) => {
    pendingAnim ||= anim;
    if (raf) return;
    raf = requestAnimationFrame(() => {
      raf = 0;
      drawStats(); drawControls(); drawFilters(); drawDone(); drawManual(); drawPhone(pendingAnim);
      if (filter !== 'all') rebuildIdx(); else drawRows(false);
      pendingAnim = false;
    });
  };
  const clock = () => { const d = new Date(); const el = $('#clock', view); if (el) el.textContent = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; };
  clock();
  const tick = setInterval(() => { clock(); drawStats(); if (c.state === 'scheduled') drawDone(); }, 5000);

  rebuildIdx(); refresh(false);
  const off = subscribe((id, kind, ev) => {
    if (id !== c.id) return;
    if (kind === 'campaign' && ev.state === 'done') { confetti(); toast('اكتملت الحملة — يمكنك تنزيل تقرير Excel الآن', 'ok', 6000); }
    if (kind === 'sync' || kind === 'retry') rebuildIdx();
    refresh(true);
  });
  // انتظار حد أندرويد: نوضّح أن الإرسال مستمر ولم يتوقف
  let paceUntil = 0, paceTimer = 0;
  const drawPace = () => {
    const el = $('#pace', view); if (!el) return;
    const left = Math.ceil((paceUntil - Date.now()) / 1000);
    if (left <= 0 || c.state !== 'running') { el.classList.add('hidden'); clearInterval(paceTimer); paceTimer = 0; return; }
    el.classList.remove('hidden');
    el.innerHTML = `${icon('shield')} الرسالة التالية خلال <b class="num">${left}</b> ث — التطبيق يلتزم بحد أندرويد حتى لا يتوقف الإرسال. الرسائل الطويلة (أكثر من جزء) تحتاج وقتًا أطول.`;
  };
  const offPace = onEvent((ev) => {
    if (ev?.type !== 'pace' || ev.cid !== c.id) return;
    paceUntil = ev.until; drawPace(); if (!paceTimer) paceTimer = setInterval(drawPace, 1000);
  });
  const onSync = () => { rebuildIdx(); refresh(false); };
  window.addEventListener('rasael:synced', onSync);
  return () => { off(); offPace(); clearInterval(paceTimer); clearInterval(tick); cancelAnimationFrame(raf); window.removeEventListener('rasael:synced', onSync); flush(); };
}
