// الشاشة الرئيسية: إحصائيات، الشرائح، آخر الحملات، رسم 14 يومًا
import { $, icon, esc, fmt, pct, animateCounters, stagger, timeAgo, html, toast } from '../ui.js';
import * as db from '../db.js';
import { isNative, bridge } from '../bridge.js';
import { last14, APK_URL } from '../state.js';
import { STATE_AR, sentCount, subscribe } from '../campaign.js';

export function campaignRow(c) {
  const sent = sentCount(c), f = c.counts.failed || 0, d = c.counts.delivered || 0, tot = c.total || 1;
  const stCls = c.state === 'done' ? 'ok' : c.state === 'cancelled' ? 'err' : c.state === 'paused' ? 'warn' : 'info';
  return html`<a class="list-item" href="#/live/${c.id}">
    <span class="li-ico">${icon(c.state === 'done' ? 'checks' : c.state === 'running' ? 'send' : 'msg')}</span>
    <span class="li-main"><b><bdi>${esc(c.name)}</bdi></b>
      <span class="muted xs">${timeAgo(c.created)} · <span class="num">${fmt(c.total)}</span> مستلم · ${c.mode === 'manual' ? 'يدوي' : esc(c.simLabel || '')}</span>
      <span class="minibar"><i style="width:${pct(d, tot)}%;background:var(--st-delivered)"></i><i style="width:${pct(sent - d, tot)}%;background:var(--st-sent)"></i><i style="width:${pct(f, tot)}%;background:var(--st-failed)"></i></span>
    </span>
    <span class="badge ${stCls}">${STATE_AR[c.state] || c.state}</span>
  </a>`;
}

function chart(days) {
  const W = 560, H = 190, pad = 22, bw = (W - pad * 2) / days.length;
  const max = Math.max(5, ...days.map((d) => d.sent + d.failed));
  const y = (v) => ((H - 30) * v) / max;
  const bars = days.map((d, i) => {
    const x = W - pad - (i + 1) * bw + bw * 0.18, w = bw * 0.64;
    const hs = y(d.sent), hf = y(d.failed);
    return `<g><title>${d.label}: ${d.sent} مرسلة، ${d.delivered} وصلت، ${d.failed} فشلت</title>
      <rect class="bar" x="${x}" y="${H - 20 - hs}" width="${w}" height="${Math.max(hs, d.sent ? 2 : 0)}" rx="4" fill="url(#gS)"/>
      <rect class="bar" x="${x}" y="${H - 20 - hs - hf - (hf ? 2 : 0)}" width="${w}" height="${hf}" rx="4" fill="var(--st-failed)" opacity=".85"/>
      ${i % 2 === 0 || days.length < 10 ? `<text x="${x + w / 2}" y="${H - 5}" text-anchor="middle">${d.label}</text>` : ''}</g>`;
  }).join('');
  const grid = [0.25, 0.5, 0.75, 1].map((f) => `<line x1="${pad}" x2="${W - pad}" y1="${H - 20 - (H - 30) * f}" y2="${H - 20 - (H - 30) * f}" stroke="var(--border)" stroke-dasharray="3 4"/><text x="4" y="${H - 17 - (H - 30) * f}" text-anchor="start">${Math.round(max * f)}</text>`).join('');
  return `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="الرسائل خلال آخر 14 يومًا">
    <defs><linearGradient id="gS" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#2cc3ac"/><stop offset="1" stop-color="#0b6a60"/></linearGradient></defs>${grid}${bars}</svg>`;
}

function simCards() {
  if (!isNative) {
    return `<div class="card app-cta pad-l"><div class="row" style="align-items:flex-start;gap:16px">
      <span class="brand-mark" style="width:54px;height:54px;background:rgba(255,255,255,.18)">${icon('mobile')}</span>
      <div class="stack" style="gap:6px;flex:1"><h2>حمّل التطبيق للإرسال من شريحتك</h2>
      <p class="small">الموقع يحلل الملفات ويعاين الرسائل بالكامل. للإرسال التلقائي من SIM 1 / SIM 2 في الخلفية ثبّت تطبيق أندرويد.</p>
      <div class="row wrap mt-s"><a class="btn" href="${APK_URL}">${icon('download')} تحميل rasael.apk</a></div></div></div></div>`;
  }
  const sims = bridge.getSims();
  const perm = bridge.isReady();
  if (!perm.sms || !perm.phone) {
    return `<div class="card"><div class="alert warn">${icon('lock')}<div class="body"><b>الصلاحيات مطلوبة</b><p class="small">امنح صلاحية إرسال الرسائل وقراءة حالة الهاتف لعرض الشرائح والإرسال.</p>
      <button class="btn primary sm mt-s" data-perm>${icon('shield')} منح الصلاحيات</button></div></div></div>`;
  }
  if (!sims.length) return `<div class="card"><div class="alert err">${icon('sim')}<div class="body"><b>لا توجد شريحة نشطة</b><p class="small">أدخل شريحة SIM وتأكد من تفعيلها.</p></div></div></div>`;
  return `<div class="grid g2">${sims.map((s) => `<div class="card sim-card ${s.slot === 1 ? 's2' : ''}" style="cursor:default">
      <span class="sim-ico">${icon('sim')}</span><div style="flex:1;min-width:0"><b>SIM ${s.slot + 1} · ${esc(s.carrier || s.name || 'شريحة')}</b>
      <div class="muted small num">${esc(s.number || 'الرقم غير متاح')}</div></div><span class="badge ok">${icon('signal')} نشطة</span></div>`).join('')}</div>`;
}

export function mount(view) {
  view.innerHTML = `<div class="page-head"><div><h1>مرحبًا 👋</h1><p>أرسل رسائل مخصصة لآلاف المستلمين من ملف Excel مباشرة من شريحتك.</p></div>
    <a class="btn primary lg" href="#/new">${icon('plus')} حملة جديدة</a></div>
    <div class="stack" id="homeBody">
      <div class="grid g4" id="stats"></div>
      <div id="sims"></div>
      <div class="grid g2">
        <div class="card"><div class="card-title"><span class="ico">${icon('chart')}</span><h2>آخر 14 يومًا</h2>
          <div class="legend"><span><i style="background:var(--p-500)"></i>مرسلة</span><span><i style="background:var(--st-failed)"></i>فاشلة</span></div></div><div id="chart"></div></div>
        <div class="card"><div class="card-title"><span class="ico">${icon('history')}</span><h2>آخر الحملات</h2><a class="btn ghost sm" href="#/history">الكل ${icon('chev-l')}</a></div><div id="recent" class="stack" style="gap:2px"></div></div>
      </div>
    </div>`;
  stagger($('#homeBody', view));

  async function load() {
    const list = (await db.all('campaigns')).sort((a, b) => b.created - a.created);
    let sent = 0, delivered = 0, failed = 0;
    for (const c of list) { sent += sentCount(c); delivered += c.counts.delivered || 0; failed += c.counts.failed || 0; }
    const rate = sent + failed ? (sent / (sent + failed)) * 100 : 0;
    const tile = (k, v, ic, color, extra = '') => `<div class="card stat" style="--sc:${color}"><span class="k">${icon(ic)}${k}</span><span class="v num" data-count="${v}" ${extra}>0</span></div>`;
    $('#stats', view).innerHTML = tile('المرسل', sent, 'send', 'var(--st-sent)') + tile('المستلم', delivered, 'checks', 'var(--st-delivered)')
      + tile('الفاشل', failed, 'alert', 'var(--st-failed)') + tile('نسبة النجاح', Math.round(rate * 10) / 10, 'zap', 'var(--primary)', 'data-suffix="%" data-dec="1"');
    stagger($('#stats', view));
    animateCounters($('#stats', view));
    $('#chart', view).innerHTML = chart(last14());
    $('#recent', view).innerHTML = list.length ? list.slice(0, 5).map(campaignRow).join('')
      : `<div class="empty"><div class="e-ico">${icon('inbox')}</div><p>لا توجد حملات بعد</p><a class="btn soft sm mt-s" href="#/new">${icon('plus')} أنشئ أول حملة</a></div>`;
    $('#sims', view).innerHTML = simCards();
    const pb = $('[data-perm]', view);
    if (pb) pb.onclick = async () => { const r = await bridge.requestPermissions(); toast(r.sms ? 'تم منح الصلاحيات' : 'لم تُمنح كل الصلاحيات', r.sms ? 'ok' : 'warn'); load(); };
  }
  load();
  const off = subscribe((cid, kind) => { if (kind === 'campaign') load(); });
  const onSync = () => load();
  window.addEventListener('rasael:synced', onSync);
  return () => { off(); window.removeEventListener('rasael:synced', onSync); };
}
