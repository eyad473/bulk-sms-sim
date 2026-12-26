// حملة جديدة — معالج من 5 خطوات
import { $, $$, icon, esc, fmt, html, toast, stagger, animateCounters, modal, confirmDlg, promptDlg, debounce, transition, dur, countUp } from '../ui.js';
import { parseFile, analyzeSheet, computeStats, recipientsReport, readFileBuffer, exportXlsx } from '../excel.js';
import { S, phoneSettings, setSetting } from '../state.js';
import { TYPES } from '../engine/dictionary.js';
import { compile, listVars, SYSTEM_VARS, VAR_RE } from '../engine/template.js';
import { countSms } from '../engine/sms.js';
import { cellText, norm } from '../engine/text.js';
import { normalizePhone } from '../engine/phone.js';
import { isNative, bridge, smsLink } from '../bridge.js';
import { createCampaign } from '../campaign.js';
import * as db from '../db.js';

const STEPS = [
  { t: 'رفع الملف', i: 'upload' },
  { t: 'الأعمدة والعناوين', i: 'columns' },
  { t: 'تنظيف الأرقام', i: 'shield' },
  { t: 'كتابة الرسالة', i: 'edit' },
  { t: 'الإرسال', i: 'send' },
];
const FILTER_SUGG = [
  { f: 'الأول', d: 'الكلمة الأولى فقط' },
  { f: 'رقم', d: 'فواصل الآلاف 1,250' },
  { f: 'تاريخ', d: 'dd/mm/yyyy' },
  { f: 'افتراضي:', d: 'قيمة بديلة للفارغ' },
];

// حالة المعالج تبقى في الذاكرة أثناء التنقل بين الشاشات
let W = fresh();
function fresh() {
  return { step: 0, maxStep: 0, file: null, sheets: [], analysis: null, phoneMode: 'single', phonePrimary: -1, nameCol: -1, report: null, tpl: '', stats: null, skipVars: new Set(), preview: 0, sim: null, delaySec: S.delaySec ?? 2, name: '', tableView: false, source: null, when: 'now', at: null };
}

let view, unsubs = [];
const A = () => W.analysis;
const phoneCols = () => A().columns.filter((c) => c.type === 'phone').map((c) => c.index);

export function mount(v) {
  view = v;
  W.delaySec = W.delaySec ?? S.delaySec ?? 2;
  render();
  const reuse = sessionStorage.getItem('reuse');
  if (reuse) { sessionStorage.removeItem('reuse'); reuseFrom(reuse); }
  window.__screenBack = () => { if (W.step > 0) { setStep(W.step - 1); return true; } return false; };
  return () => { window.__screenBack = null; unsubs.forEach((f) => f()); unsubs = []; };
}

function render() {
  view.innerHTML = `<div class="page-head"><div><h1>حملة جديدة</h1><p>${W.file ? `${icon('sheet')} <bdi>${esc(W.file.name)}</bdi>` : 'ارفع ملف Excel وسنتولى الباقي'}</p></div>
    ${W.file ? `<button class="btn ghost sm" data-reset>${icon('refresh')} ملف آخر</button>` : ''}</div>
    <div class="steps" id="steps">${STEPS.map((s, i) => `<div class="step ${i < W.step ? 'done' : ''} ${i === W.step ? 'cur' : ''} ${i <= W.maxStep && i !== W.step ? 'clickable' : ''}" data-step="${i}">
      <span class="dot">${i < W.step ? icon('check') : icon(s.i)}</span><span class="lbl">${s.t}</span></div>`).join('')}</div>
    <div id="stepBody"></div>
    <div class="wiz-foot glass" id="wizFoot"></div>`;
  $('[data-reset]', view)?.addEventListener('click', async () => { if (await confirmDlg('بدء من جديد؟', 'سيتم تجاهل الملف الحالي وكل الإعدادات في هذه الحملة.')) { W = fresh(); render(); } });
  $$('#steps .step.clickable', view).forEach((s) => s.addEventListener('click', () => setStep(+s.dataset.step)));
  renderStep();
}

function setStep(n) {
  if (n === W.step) return;
  W.step = n;
  W.maxStep = Math.max(W.maxStep, n);
  transition(() => render());
}

function foot(nextLabel, nextOk, { onNext, extra = '' } = {}) {
  const f = $('#wizFoot', view);
  f.innerHTML = `${W.step > 0 ? `<button class="btn ghost" data-prev>${icon('arrow-r')} السابق</button>` : ''}<span class="spacer"></span>${extra}
    ${nextLabel ? `<button class="btn primary" data-next ${nextOk ? '' : 'disabled'}>${nextLabel} ${icon('arrow-l')}</button>` : ''}`;
  $('[data-prev]', f)?.addEventListener('click', () => setStep(W.step - 1));
  $('[data-next]', f)?.addEventListener('click', () => (onNext ? onNext() : setStep(W.step + 1)));
  f.classList.toggle('hidden', !nextLabel && W.step === 0);
}

function renderStep() {
  const b = $('#stepBody', view);
  [step1, step2, step3, step4, step5][W.step](b);
}

/* ═════════ الخطوة 1: رفع الملف ═════════ */
function step1(b) {
  b.innerHTML = `<div class="stack">
    <label class="drop" id="drop" tabindex="0">
      <input type="file" id="fileIn" accept=".xlsx,.xls,.xlsm,.csv,.tsv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel,text/csv" hidden>
      <div class="big-ico">${icon('upload')}</div>
      <h2>اسحب ملف Excel وأفلته هنا</h2>
      <p class="muted mt-s">أو اضغط للاختيار · يدعم <span class="kbd">xlsx</span> <span class="kbd">xls</span> <span class="kbd">xlsm</span> <span class="kbd">csv</span> <span class="kbd">tsv</span> · حتى 50,000 صف</p>
    </label>
    <div id="prog" class="card hidden"><div class="row between"><b id="progLabel">جارٍ القراءة…</b><span class="num muted" id="progPct">0%</span></div><div class="progress mt-s"><i id="progBar"></i></div></div>
    <div class="card"><div class="card-title"><span class="ico">${icon('sparkles')}</span><h3>جرّب ملفًا تجريبيًا</h3></div>
      <div class="row wrap">${[
        ['1-headers-first-row.xlsx', 'عناوين في الصف الأول'], ['2-logo-and-titles.xlsx', 'شعار وعناوين فوق الجدول'],
        ['3-merged-two-row-headers.xlsx', 'خلايا مدمجة وعناوين من صفين'], ['4-windows-1256.csv', 'CSV بترميز Windows-1256'],
      ].map(([f, t]) => `<button class="btn soft sm" data-sample="${f}">${icon('sheet')} ${t}</button>`).join('')}</div></div>
    <div class="grid g3">${[
      ['wand', 'اكتشاف ذكي', 'يجد صف العناوين وأعمدة الهاتف والاسم تلقائيًا حتى مع الشعارات والخلايا المدمجة.'],
      ['shield', 'تنظيف الأرقام', 'يوحّد الصيغ وينبّهك للأرقام المكررة ويستثني القائمة السوداء قبل الإرسال.'],
      ['lock', 'محلي بالكامل', 'الملف لا يغادر جهازك — التحليل يتم داخل المتصفح.'],
    ].map(([i, t, d]) => `<div class="card flat"><div class="row">${icon(i)}<b>${t}</b></div><p class="muted small mt-s">${d}</p></div>`).join('')}</div></div>`;
  stagger(b.firstElementChild);
  const drop = $('#drop', b), inp = $('#fileIn', b);
  drop.addEventListener('dragover', (e) => { e.preventDefault(); drop.classList.add('over'); });
  drop.addEventListener('dragleave', () => drop.classList.remove('over'));
  drop.addEventListener('drop', (e) => { e.preventDefault(); drop.classList.remove('over'); const f = e.dataTransfer.files[0]; if (f) load(f); });
  drop.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') inp.click(); });
  inp.addEventListener('change', () => inp.files[0] && load(inp.files[0]));
  $$('[data-sample]', b).forEach((x) => x.addEventListener('click', async () => {
    try {
      const r = await fetch('samples/' + x.dataset.sample);
      if (!r.ok) throw new Error('الملف التجريبي غير متوفر');
      load(new File([await r.blob()], x.dataset.sample));
    } catch (e) { toast(e.message, 'err'); }
  }));
  foot(W.analysis ? 'التالي' : '', !!W.analysis);
}

/** حملة جديدة بنفس ملف حملة سابقة: نفس الورقة والعناوين والأعمدة، والانتقال مباشرة لتقرير الأرقام */
async function reuseFrom(cid) {
  const f = await db.get('files', cid).catch(() => null);
  if (!f) { toast('الملف الأصلي لهذه الحملة غير محفوظ', 'err'); return; }
  W = fresh();
  render();
  await load(new File([f.data], f.name), f.config || {});
}

async function load(file, preset = null) {
  if (!/\.(xlsx|xls|xlsm|csv|tsv|txt)$/i.test(file.name)) { toast('نوع الملف غير مدعوم', 'err'); return; }
  const prog = $('#prog', view);
  prog.classList.remove('hidden');
  const set = (p, label) => { $('#progBar', view).style.width = Math.round(p * 100) + '%'; $('#progPct', view).textContent = Math.round(p * 100) + '%'; if (label) $('#progLabel', view).textContent = label; };
  try {
    set(0, 'قراءة الملف من الجهاز');
    const buf = await readFileBuffer(file, (p) => set(p * 0.12));
    const keep = buf.slice(0); // نسخة للحفظ مع الحملة (الأصل يُنقل إلى العامل)
    const res = await parseFile(buf, file.name, phoneSettings(), (p, l) => set(0.12 + p * 0.88, l));
    W = fresh();
    W.source = { data: keep, name: file.name };
    W.file = { name: file.name, size: file.size, encoding: res.encoding, delimiter: res.delimiter, ms: res.ms };
    W.sheets = res.sheets;
    W.sheet = res.suggested;
    W.suggested = res.suggested;
    W.name = file.name.replace(/\.[^.]+$/, '');
    setAnalysis(res.analysis);
    if (preset) {
      // نفس إعدادات الحملة السابقة
      if (preset.sheet != null && (preset.sheet !== W.sheet || preset.headerRow !== A().headerRow || preset.headerRows !== A().headerRows)) {
        W.sheet = preset.sheet;
        setAnalysis(await analyzeSheet(preset.sheet, preset.headerRow, preset.headerRows ?? 1));
      }
      const n = A().headers.length, ok = (i) => Number.isInteger(i) && i >= -1 && i < n;
      if (ok(preset.phonePrimary) && preset.phonePrimary >= 0) W.phonePrimary = preset.phonePrimary;
      if (['single', 'first', 'both'].includes(preset.phoneMode)) W.phoneMode = preset.phoneMode;
      if (ok(preset.nameCol)) W.nameCol = preset.nameCol;
      if (preset.tpl) W.tpl = preset.tpl;
      if (preset.sim != null) W.sim = preset.sim;
      if (Number.isFinite(preset.delaySec)) W.delaySec = preset.delaySec;
      W.name = `${preset.name || W.name} — ${new Date().toLocaleDateString('ar-EG-u-nu-latn', { day: 'numeric', month: 'long' })}`;
      toast('تم تحميل نفس الملف والإعدادات — عدّل الرسالة وأرسل', 'ok', 4500);
      W.step = 2; W.maxStep = 2;
    } else {
      toast(`تم تحليل ${fmt(res.analysis.rows.length)} صفًا في ${(res.ms / 1000).toFixed(1)} ث`, 'ok');
      W.step = 1; W.maxStep = 1;
    }
    transition(() => render());
  } catch (e) {
    console.error(e);
    prog.classList.add('hidden');
    toast('تعذر قراءة الملف: ' + e.message, 'err', 5000);
  }
}

function setAnalysis(an) {
  W.analysis = an;
  const pcs = an.columns.filter((c) => c.type === 'phone');
  W.phonePrimary = pcs.length ? pcs[0].index : -1;
  W.phoneMode = pcs.length > 1 ? 'first' : 'single';
  const nm = an.columns.filter((c) => c.type === 'name').sort((a, b) => b.score - a.score)[0];
  W.nameCol = nm ? nm.index : -1;
  W.report = null; W.stats = null; W.preview = 0;
  if (!W.tpl) W.tpl = defaultTemplate();
}
function defaultTemplate() {
  const a = A();
  const name = W.nameCol >= 0 ? `{{${a.headers[W.nameCol]}|الأول|افتراضي:عزيزنا}}` : 'عزيزنا';
  const amt = a.columns.find((c) => c.type === 'amount');
  const date = a.columns.find((c) => c.type === 'date');
  let t = `مرحبًا ${name}،`;
  if (amt) t += ` نود إعلامك بصرف مبلغ {{${amt.name}|رقم}}`;
  if (date) t += ` بتاريخ {{${date.name}|تاريخ}}`;
  return t + '. شكرًا لك.';
}

/* ═════════ الخطوة 2: الأعمدة والعناوين ═════════ */
function step2(b) {
  const a = A();
  const hr = a.headerRow;
  const sheetPick = W.sheets.length > 1 ? `<div class="card"><div class="card-title"><span class="ico">${icon('rows')}</span><h3>الملف فيه ${W.sheets.length} أوراق — اختر الورقة</h3></div>
    <div class="sheet-pick">${W.sheets.map((s) => `<button class="${s.index === W.sheet ? 'on' : ''}" data-sheet="${s.index}"><b>${esc(s.name)} ${s.index === W.suggested ? `<span class="badge pri">${icon('sparkles')} مقترحة</span>` : ''}</b><span class="muted xs"><span class="num">${fmt(s.rows)}</span> صف · <span class="num">${fmt(s.phones)}</span> رقم هاتف</span></button>`).join('')}</div></div>` : '';
  const banner = hr >= 0
    ? `<div class="alert ok">${icon('sparkles')}<div class="body"><b>اكتشفنا أن العناوين في الصف رقم <span class="num">${hr + 1}</span>${a.headerRows === 2 ? ` و<span class="num">${hr + 2}</span> (عناوين من صفين)` : ''}</b>
       <p class="small muted">${a.detected === hr ? 'تلقائيًا' : 'اخترته يدويًا'} · اضغط على أي صف في المعاينة لتغييره${a.removedTotals ? ` · استبعدنا ${a.removedTotals} صف مجاميع من آخر الجدول` : ''}</p></div></div>`
    : `<div class="alert warn">${icon('info')}<div class="body"><b>لم نجد صف عناوين</b><p class="small muted">ولّدنا أسماء تلقائية (عمود 1، عمود 2…). اضغط على أي صف في المعاينة لجعله صف العناوين.</p></div></div>`;
  const pcs = phoneCols();
  b.innerHTML = `<div class="stack">${sheetPick}${banner}
    <div class="card"><div class="card-title"><span class="ico">${icon('table')}</span><h3>أول صفوف الورقة</h3>
      <label class="row small"><span class="switch"><input type="checkbox" id="twoRows" ${a.headerRows === 2 ? 'checked' : ''} ${hr < 0 ? 'disabled' : ''}><span></span></span>عناوين من صفين</label>
      <button class="btn ghost sm" id="noHeader">${icon('x')} بدون عناوين</button></div>
      <div class="table-wrap" style="max-height:300px">${rawTable(a)}</div></div>
    ${pcs.length ? '' : `<div class="alert err">${icon('alert')}<div class="body"><b>لم نجد عمود هاتف</b><p class="small">حدّد نوع العمود الذي يحتوي الأرقام إلى «هاتف» من البطاقات بالأسفل.</p></div></div>`}
    ${pcs.length > 1 ? phoneChoice(a, pcs) : ''}
    <div class="card"><div class="card-title"><span class="ico">${icon('columns')}</span><h3>تحليل الأعمدة <span class="muted small">(${a.headers.length} عمود · <span class="num">${fmt(a.rows.length)}</span> صف بيانات)</span></h3></div>
      <div class="grid g3" id="cols">${a.columns.map(colCard).join('')}</div></div>
    <div class="card"><div class="card-title"><span class="ico">${icon('user')}</span><h3>عمود اسم المستلم</h3></div>
      <select class="input" id="nameCol"><option value="-1">— بدون —</option>${a.headers.map((h, i) => `<option value="${i}" ${i === W.nameCol ? 'selected' : ''}>${esc(h)}</option>`).join('')}</select>
      <p class="muted xs mt-s">يظهر في المعاينة وفي التقرير والجدول المباشر.</p></div>
    <div class="card"><div class="card-title"><span class="ico">${icon('eye')}</span><h3>معاينة البيانات (أول 50 صفًا)</h3></div>
      <div class="table-wrap">${dataTable(a)}</div></div></div>`;
  stagger(b.firstElementChild);
  requestAnimationFrame(() => $$('.fillbar i', b).forEach((i) => (i.style.width = i.dataset.w + '%')));

  $$('[data-sheet]', b).forEach((x) => x.addEventListener('click', async () => {
    W.sheet = +x.dataset.sheet;
    setAnalysis(await analyzeSheet(W.sheet));
    W.tpl = defaultTemplate();
    renderStep();
  }));
  $$('tr[data-raw]', b).forEach((tr) => tr.addEventListener('click', async () => {
    const n = +tr.dataset.raw;
    setAnalysis(await analyzeSheet(W.sheet, n, $('#twoRows', b).checked && n === A().headerRow ? 2 : 1));
    renderStep();
    toast(`صف العناوين الآن: ${n + 1}`, 'info');
  }));
  $('#twoRows', b).addEventListener('change', async (e) => { setAnalysis(await analyzeSheet(W.sheet, A().headerRow, e.target.checked ? 2 : 1)); renderStep(); });
  $('#noHeader', b).addEventListener('click', async () => { setAnalysis(await analyzeSheet(W.sheet, -1, 0)); renderStep(); });
  $$('[data-type]', b).forEach((s) => s.addEventListener('change', () => {
    const c = A().columns[+s.dataset.type];
    c.type = s.value; c.confidence = 'manual';
    const pcs2 = phoneCols();
    if (!pcs2.includes(W.phonePrimary)) W.phonePrimary = pcs2[0] ?? -1;
    if (pcs2.length < 2) W.phoneMode = 'single';
    W.report = null;
    renderStep();
  }));
  $$('[name="pmode"]', b).forEach((r) => r.addEventListener('change', () => {
    const v = r.value;
    if (v === 'first' || v === 'both') W.phoneMode = v; else { W.phoneMode = 'single'; W.phonePrimary = +v; }
    W.report = null;
  }));
  $('#nameCol', b).addEventListener('change', (e) => { W.nameCol = +e.target.value; });
  foot('التالي: تنظيف الأرقام', pcs.length > 0);
}

function rawTable(a) {
  const hr = a.headerRow, hr2 = a.headerRows === 2 ? hr + 1 : -2;
  const w = Math.max(...a.raw.map((r) => r.cells.length), 1);
  return `<table class="t"><thead><tr><th class="rn">صف</th>${Array.from({ length: w }, (_, i) => `<th>${String.fromCharCode(65 + (i % 26))}${i >= 26 ? Math.floor(i / 26) : ''}</th>`).join('')}</tr></thead><tbody>
    ${a.raw.map((r) => `<tr class="pickable ${r.n === hr ? 'is-header' : r.n === hr2 ? 'is-header2' : hr >= 0 && r.n < hr ? 'above' : ''}" data-raw="${r.n}" title="اضغط لجعله صف العناوين">
      <td class="rn num">${r.n + 1}</td>${Array.from({ length: w }, (_, i) => `<td>${esc(cellText(r.cells[i]))}</td>`).join('')}</tr>`).join('')}</tbody></table>`;
}
function dataTable(a, max = 50) {
  return `<table class="t"><thead><tr><th class="rn">#</th>${a.headers.map((h, i) => `<th style="color:${TYPES[a.columns[i].type]?.color}">${icon(TYPES[a.columns[i].type]?.icon || 'text')} ${esc(h)}</th>`).join('')}</tr></thead>
    <tbody>${a.rows.slice(0, max).map((r, k) => `<tr><td class="rn num">${a.rowNums[k] + 1}</td>${a.headers.map((_, i) => `<td>${esc(cellText(r[i]))}</td>`).join('')}</tr>`).join('')}</tbody></table>`;
}
function colCard(c) {
  const T = TYPES[c.type] || TYPES.text;
  const conf = { high: ['ok', 'ثقة عالية'], medium: ['warn', 'ثقة متوسطة'], low: ['err', 'ثقة ضعيفة'], manual: ['pri', 'يدوي'] }[c.confidence];
  const fc = c.fill > 0.9 ? 'var(--ok)' : c.fill > 0.6 ? 'var(--warn)' : 'var(--err)';
  return `<div class="card flat col-card" style="--cc:${T.color}">
    <div class="top"><span class="tic">${icon(T.icon)}</span><div style="min-width:0;flex:1"><div class="nm" title="${esc(c.name)}">${esc(c.name)}</div>
      <span class="badge ${conf[0]}">${conf[1]}</span></div></div>
    <select class="input" data-type="${c.index}" aria-label="نوع العمود">${Object.entries(TYPES).map(([k, v]) => `<option value="${k}" ${k === c.type ? 'selected' : ''}>${v.label}</option>`).join('')}</select>
    <div><div class="row between xs muted"><span>الامتلاء</span><span class="num">${Math.round(c.fill * 100)}%</span></div><div class="fillbar"><i data-w="${Math.round(c.fill * 100)}" style="--fc:${fc}"></i></div></div>
    <div class="row xs muted"><span><b class="num" style="color:var(--text)">${fmt(c.unique)}</b> فريدة</span><span><b class="num" style="color:var(--text)">${fmt(c.duplicates)}</b> مكررة</span></div>
    <div class="examples">${c.examples.map((e) => `<span title="${esc(e)}">${esc(e)}</span>`).join('') || '<span class="muted">— فارغ —</span>'}</div></div>`;
}
function phoneChoice(a, pcs) {
  const opt = (v, t, d, on) => `<label class="card flat sim-card ${on ? 'on' : ''}" style="padding:12px"><input type="radio" name="pmode" value="${v}" ${on ? 'checked' : ''} style="accent-color:var(--primary)"><div><b>${t}</b><div class="muted xs">${d}</div></div></label>`;
  return `<div class="card"><div class="card-title"><span class="ico">${icon('phone')}</span><h3>وجدنا ${pcs.length} أعمدة هاتف — أيها نستخدم؟</h3></div>
    <div class="grid g2" id="pmodes">${pcs.map((i) => opt(i, esc(a.headers[i]), 'هذا العمود فقط', W.phoneMode === 'single' && W.phonePrimary === i)).join('')}
    ${opt('first', 'الأول المتوفر', 'إذا كان الأول فارغًا أو غير صالح نأخذ التالي', W.phoneMode === 'first')}
    ${opt('both', 'الإرسال للاثنين', 'رسالة لكل رقم صالح في الصف', W.phoneMode === 'both')}</div></div>`;
}

/* ═════════ الخطوة 3: تنظيف الأرقام والتقرير ═════════ */
async function step3(b) {
  b.innerHTML = `<div class="stack"><div class="grid g4">${[1, 2, 3, 4].map(() => '<div class="card stat"><div class="skel" style="width:60%"></div><div class="skel" style="height:30px;width:40%"></div></div>').join('')}</div>${'<div class="skel" style="height:220px"></div>'}</div>`;
  foot('التالي: كتابة الرسالة', false);
  const pcs = phoneCols();
  const ordered = [W.phonePrimary, ...pcs.filter((x) => x !== W.phonePrimary)].filter((x) => x >= 0);
  const dupMode = S.dupMode === 'skip' ? 'skip' : 'keep';
  W.report = await recipientsReport(W.phoneMode === 'single' ? [W.phonePrimary] : ordered, W.phoneMode, phoneSettings(), S.blacklist || [], dupMode);
  W.stats = null;
  const r = W.report;
  const a = A();
  const name = (row) => (W.nameCol >= 0 ? cellText(a.rows[row][W.nameCol]) : '');
  const tile = (k, v, ic, color) => `<div class="card stat" style="--sc:${color}"><span class="k">${icon(ic)}${k}</span><span class="v num" data-count="${v}">0</span></div>`;
  let tab = 'invalid';
  b.innerHTML = `<div class="stack">
    <div class="card"><div class="row wrap between"><div><h3>صيغة الإرسال</h3><p class="muted small">مفتاح الدولة الافتراضي <span class="num">+${esc(S.countryCode)}</span> ويُقبل أيضًا <span class="num">${(S.altCountryCodes || []).map((x) => '+' + x).join('، ')}</span> · <a href="#/settings">تغيير</a></p></div>
      <div class="seg" id="fmt"><button data-f="local" class="${S.format === 'local' ? 'on' : ''}">محلية <span class="num">059…</span></button><button data-f="intl" class="${S.format === 'intl' ? 'on' : ''}">دولية <span class="num">+970…</span></button></div></div></div>
    <div class="grid g4" id="tiles">${tile('صالح', r.valid.length, 'check', 'var(--ok)')}${tile('غير صالح', r.invalid.length, 'x', 'var(--err)')}${tile(dupMode === 'keep' ? 'أرقام مشتركة' : 'مكرر (استُبعد)', dupMode === 'keep' ? r.sharedGroups : r.duplicates.length, 'copy', 'var(--warn)')}${tile('قائمة سوداء', r.blocked.length, 'ban', 'var(--muted)')}</div>
    ${r.valid.length ? `<div class="alert ok">${icon('checks')}<div class="body"><b><span class="num">${fmt(r.valid.length)}</span> رقمًا جاهزًا للإرسال</b><p class="small muted">الأرقام موحّدة بصيغة ${S.format === 'intl' ? 'دولية' : 'محلية'} ${dupMode === 'keep' ? '' : ' والمكرر استُبعد.'}</p></div></div>` : `<div class="alert err">${icon('alert')}<div class="body"><b>لا توجد أرقام صالحة</b><p class="small">راجع عمود الهاتف أو إعدادات مفتاح الدولة.</p></div></div>`}
    ${r.duplicates.length ? `<div class="alert warn" id="dupAlert">${icon('copy')}<div class="body">
      <b>تنبيه: <span class="num">${fmt(r.sharedGroups)}</span> رقمًا مكررًا في أكثر من صف</b>
      <p class="small">${dupMode === 'keep'
        ? `لن يُحذف أي رقم — كل صف (كل عائلة) ستصله رسالته الخاصة حتى لو كان الرقم مشتركًا. عدد الرسائل لهذه الأرقام: <b class="num">${fmt(r.valid.filter((v) => v.shared > 1).length)}</b>.`
        : `سيُرسل لكل رقم مرة واحدة فقط (لأول صف)، واستُبعد <b class="num">${fmt(r.duplicates.length)}</b> صفًا.`} <a href="#" data-dtab>عرض القائمة</a></p>
      <div class="seg mt-s" id="dupMode"><button data-d="keep" class="${dupMode === 'keep' ? 'on' : ''}">أرسل لكل صف</button><button data-d="skip" class="${dupMode === 'skip' ? 'on' : ''}">مرة لكل رقم فقط</button></div>
    </div></div>` : ''}
    <div class="card"><div class="row wrap between mb"><div class="tabs" id="tabs">
      <button data-t="invalid">غير صالح <span class="n num">${fmt(r.invalid.length)}</span></button><button data-t="duplicates">مكرر <span class="n num">${fmt(r.duplicates.length)}</span></button>
      <button data-t="blocked">مستثنى <span class="n num">${fmt(r.blocked.length)}</span></button><button data-t="valid">صالح <span class="n num">${fmt(r.valid.length)}</span></button></div>
      <button class="btn soft sm" id="expInvalid" ${r.invalid.length ? '' : 'disabled'}>${icon('download')} تصدير غير الصالح إلى Excel</button></div>
      <div class="table-wrap" id="repTable"></div></div></div>`;
  stagger(b.firstElementChild);
  animateCounters($('#tiles', b));
  const drawTab = () => {
    $$('#tabs button', b).forEach((x) => x.classList.toggle('on', x.dataset.t === tab));
    const list = r[tab].slice(0, 300);
    const head = { invalid: ['الصف', 'الاسم', 'القيمة الأصلية', 'السبب'], duplicates: ['الصف', 'الاسم', 'الرقم', 'أول ظهور', 'عدد الصفوف', 'الحالة'], blocked: ['الصف', 'الاسم', 'الرقم', ''], valid: ['الصف', 'الاسم', 'الرقم', 'دولي'] }[tab];
    const cells = (x) => tab === 'invalid' ? [a.rowNums[x.row] + 1, name(x.row), `<span class="ltr">${esc(x.input || '—')}</span>`, `<span class="badge err">${esc(x.reason)}</span>`]
      : tab === 'duplicates' ? [a.rowNums[x.row] + 1, name(x.row), `<span class="ltr">${esc(x.phone)}</span>`, `الصف <span class="num">${a.rowNums[x.firstRow] + 1}</span> · ${esc(name(x.firstRow))}`, `<span class="num">${x.shared}</span>`, x.kept ? `<span class="badge warn">${icon('send')} سيُرسل</span>` : `<span class="badge">${icon('x')} مستبعد</span>`]
      : tab === 'blocked' ? [a.rowNums[x.row] + 1, name(x.row), `<span class="ltr">${esc(x.phone)}</span>`, `<span class="badge">${icon('ban')} قائمة سوداء</span>`]
      : [a.rowNums[x.row] + 1, name(x.row), `<span class="ltr">${esc(x.phone)}</span>`, `<span class="ltr muted">${esc(x.intl)}</span>`];
    $('#repTable', b).innerHTML = list.length ? `<table class="t"><thead><tr>${head.map((h) => `<th>${h}</th>`).join('')}</tr></thead><tbody>${list.map((x) => `<tr>${cells(x).map((c, i) => `<td class="${i === 0 ? 'rn num' : ''}">${i === 1 ? esc(c) : c}</td>`).join('')}</tr>`).join('')}</tbody></table>${r[tab].length > 300 ? `<p class="muted xs" style="padding:8px">يُعرض أول 300 من ${fmt(r[tab].length)}</p>` : ''}`
      : `<div class="empty"><div class="e-ico">${icon('check')}</div><p>لا يوجد شيء هنا</p></div>`;
  };
  if (!r.invalid.length) tab = r.duplicates.length ? 'duplicates' : 'valid';
  drawTab();
  $$('#tabs button', b).forEach((x) => x.addEventListener('click', () => { tab = x.dataset.t; drawTab(); }));
  $('[data-dtab]', b)?.addEventListener('click', (e) => { e.preventDefault(); tab = 'duplicates'; drawTab(); $('#tabs', b).scrollIntoView({ behavior: 'smooth', block: 'center' }); });
  $$('#dupMode button', b).forEach((x) => x.addEventListener('click', async () => { if (x.dataset.d === dupMode) return; await setSetting('dupMode', x.dataset.d); step3(b); }));
  $$('#fmt button', b).forEach((x) => x.addEventListener('click', async () => { await setSetting('format', x.dataset.f); step3(b); }));
  $('#expInvalid', b).addEventListener('click', async () => {
    const aoa = [['رقم الصف', 'الاسم', 'القيمة الأصلية', 'العمود', 'السبب']];
    for (const x of r.invalid) aoa.push([a.rowNums[x.row] + 1, name(x.row), x.input || '', a.headers[x.col] || '', x.reason]);
    try { const p = await exportXlsx(`أرقام-غير-صالحة-${W.name}`, 'غير صالح', aoa, [10, 28, 20, 22, 36], { title: `أرقام غير صالحة — ${W.name}`, sub: `${r.invalid.length} رقمًا يحتاج تصحيحًا في الملف الأصلي`, align: ['center', 'right', 'center', 'right', 'right'], numFmt: { 2: '@' } }); toast(isNative ? `حُفظ في التنزيلات: ${p}` : 'تم التصدير', 'ok', 4500); }
    catch (e) { toast('فشل التصدير: ' + e.message, 'err'); }
  });
  foot('التالي: كتابة الرسالة', r.valid.length > 0);
}

/* ═════════ الخطوة 4: كتابة الرسالة مع المعاينة الحية ═════════ */
function recipients() {
  const a = A();
  return W.report.valid.map((v) => ({ row: v.row, rowNum: a.rowNums[v.row] + 1, phone: v.phone, shared: v.shared || 1, name: W.nameCol >= 0 ? cellText(a.rows[v.row][W.nameCol]) : '' }));
}
function activeRecipients() {
  const all = recipients();
  if (!W.skipVars.size || !W.stats) return all;
  const skip = new Set();
  for (const v of W.skipVars) (W.stats.emptyBy[v] || []).forEach((k) => skip.add(k));
  return all.filter((_, k) => !skip.has(k));
}

function step4(b) {
  const a = A();
  const recs = recipients();
  if (W.preview >= recs.length) W.preview = 0;
  const firstRow = a.rows[recs[0]?.row] || [];
  const chips = a.headers.map((h, i) => {
    const T = TYPES[a.columns[i].type] || TYPES.text;
    return `<span class="chip" draggable="true" data-var="${esc(h)}" style="--cc:${T.color}" title="اضغط للإدراج أو اسحب إلى المحرر">${icon(T.icon)}${esc(h)}<small>${esc(cellText(firstRow[i]) || '—')}</small></span>`;
  }).join('') + SYSTEM_VARS.map((s) => `<span class="chip sys" draggable="true" data-var="${s}">${icon('zap')}${s}</span>`).join('');
  b.innerHTML = `<div class="grid" style="grid-template-columns:repeat(auto-fit,minmax(min(100%,420px),1fr));align-items:start">
    <div class="stack">
      <div class="card"><div class="card-title"><span class="ico">${icon('templates')}</span><h3>القالب</h3>
        <select class="input" id="tplPick" style="max-width:220px;min-height:36px"><option value="">قوالب محفوظة…</option></select>
        <button class="btn soft sm" id="tplSave">${icon('save')} حفظ</button></div>
        <div class="label mb" style="margin-bottom:8px">المتغيرات <span class="muted xs">— اضغط أو اسحب إلى المحرر</span></div>
        <div class="chip-list mb" id="chips">${chips}</div>
        <div class="editor" id="editor"><div class="hl" id="hl" aria-hidden="true"></div><textarea id="ta" spellcheck="false" placeholder="اكتب رسالتك… اكتب {{ لإدراج متغير">${esc(W.tpl)}</textarea></div>
        <div class="counter-bar" id="counter"></div>
        <details class="mt-s"><summary class="small muted" style="cursor:pointer">صيغ متقدمة</summary><div class="stack small mt-s" style="gap:6px">
          <div><span class="kbd">{{الاسم|الأول}}</span> الكلمة الأولى فقط</div><div><span class="kbd">{{المبلغ|رقم}}</span> فواصل الآلاف</div>
          <div><span class="kbd">{{التاريخ|تاريخ}}</span> بصيغة dd/mm/yyyy</div><div><span class="kbd">{{الاسم|افتراضي:عزيزنا}}</span> قيمة بديلة إذا كانت الخلية فارغة</div>
          <div><span class="kbd">{{رقم_الصف}}</span> <span class="kbd">{{التاريخ_اليوم}}</span> <span class="kbd">{{الوقت}}</span> متغيرات نظامية</div></div></details>
      </div>
      <div id="warnings" class="stack"></div>
      <div id="totals"></div>
    </div>
    <div class="stack">
      <div class="card"><div class="card-title"><span class="ico">${icon('mobile')}</span><h3>المعاينة الحية</h3>
        <div class="seg"><button data-v="phone" class="${W.tableView ? '' : 'on'}">${icon('mobile')}</button><button data-v="table" class="${W.tableView ? 'on' : ''}">${icon('table')}</button></div></div>
        <div id="pv"></div>
      </div>
    </div></div>`;
  stagger(b.firstElementChild);
  const ta = $('#ta', b), hl = $('#hl', b), editor = $('#editor', b);
  let compiled = compile(W.tpl, a.headers);
  let acBox = null, acItems = [], acSel = 0, acCtx = null;

  const paint = () => {
    const t = ta.value;
    let out = '', last = 0;
    VAR_RE.lastIndex = 0;
    let m;
    const vars = compiled.vars;
    let k = 0;
    while ((m = VAR_RE.exec(t))) {
      const v = vars[k++];
      out += esc(t.slice(last, m.index));
      const cls = v?.system ? 'sys' : v && v.col < 0 ? 'bad' : '';
      out += `<mark class="${cls}">${esc(m[0])}</mark>`;
      last = m.index + m[0].length;
    }
    out += esc(t.slice(last)) + '\n';
    hl.innerHTML = out;
    hl.scrollTop = ta.scrollTop;
  };
  // تكبير المحرر: القياس الكامل فقط عند الحذف (التصغير)؛ عند الكتابة يكفي فحص الفائض — يتجنب إعادة تخطيط الصفحة مع كل حرف
  let lastLen = 0;
  const autoGrow = () => {
    const len = ta.value.length;
    if (len < lastLen) { ta.style.height = 'auto'; ta.style.height = Math.max(170, ta.scrollHeight + 2) + 'px'; }
    else if (ta.scrollHeight > ta.clientHeight) ta.style.height = Math.max(170, ta.scrollHeight + 2) + 'px';
    lastLen = len;
  };

  const pvRender = () => renderPreview($('#pv', b), compiled);
  const statsDebounced = debounce(async () => {
    const recs2 = recipients();
    try {
      W.stats = await computeStats(W.tpl, recs2.map((r) => ({ row: r.row, rowNum: r.rowNum })));
      renderWarnings(b, compiled);
    } catch (e) { console.error(e); }
  }, 350);

  // ما يجب أن يتبع الحرف فورًا: التلوين وحجم المحرر. المعاينة والتحذيرات تُحدّث بعد توقف قصير عن الكتابة
  const lateUpdate = debounce(() => {
    pvRender();
    renderUnknown(b, compiled, ta);
    foot('التالي: الإرسال', canNext4(compiled));
  }, 140);
  const onChange = () => {
    W.tpl = ta.value;
    compiled = compile(W.tpl, a.headers);
    paint(); autoGrow();
    lateUpdate();
    statsDebounced();
  };

  // ── إكمال تلقائي ──
  const closeAc = () => { acBox?.remove(); acBox = null; acCtx = null; };
  const caretXY = () => {
    const mir = document.createElement('div');
    mir.className = 'hl';
    mir.style.cssText = `visibility:hidden;position:absolute;inset:0;height:auto;`;
    mir.textContent = ta.value.slice(0, ta.selectionStart);
    const sp = document.createElement('span'); sp.textContent = '​'; mir.appendChild(sp);
    editor.appendChild(mir);
    const r = { x: sp.offsetLeft, y: sp.offsetTop - ta.scrollTop + 30 };
    mir.remove();
    return r;
  };
  const openAc = () => {
    const before = ta.value.slice(0, ta.selectionStart);
    let m = before.match(/\{\{([^{}|]*)\|([^{}|]*)$/);
    if (m) {
      const q = norm(m[2]);
      acItems = FILTER_SUGG.filter((f) => !q || norm(f.f).includes(q)).map((f) => ({ ins: f.f, label: f.f, d: f.d, kind: 'filter', from: before.length - m[2].length }));
    } else if ((m = before.match(/\{\{([^{}]*)$/))) {
      const q = norm(m[1]);
      acItems = [...a.headers.map((h, i) => ({ label: h, d: cellText(firstRow[i]), ic: TYPES[a.columns[i].type]?.icon })), ...SYSTEM_VARS.map((s) => ({ label: s, d: 'نظامي', ic: 'zap' }))]
        .filter((x) => !q || norm(x.label).includes(q)).map((x) => ({ ...x, ins: x.label + '}}', kind: 'var', from: before.length - m[1].length }));
    } else { closeAc(); return; }
    if (!acItems.length) { closeAc(); return; }
    acSel = 0;
    if (!acBox) { acBox = document.createElement('div'); acBox.className = 'ac'; editor.appendChild(acBox); }
    const { x, y } = caretXY();
    acBox.style.top = Math.min(y, ta.offsetHeight + 10) + 'px';
    acBox.style.right = Math.max(0, Math.min(editor.offsetWidth - 230, editor.offsetWidth - x - 40)) + 'px';
    drawAc();
  };
  const drawAc = () => {
    acBox.innerHTML = acItems.map((x, i) => `<button type="button" class="${i === acSel ? 'on' : ''}" data-i="${i}">${icon(x.ic || 'sliders')}<span>${esc(x.label)}</span><small>${esc(x.d || '')}</small></button>`).join('');
    $$('button', acBox).forEach((bt) => bt.addEventListener('mousedown', (e) => { e.preventDefault(); pickAc(+bt.dataset.i); }));
  };
  const pickAc = (i) => {
    const it = acItems[i];
    if (!it) return;
    const pos = ta.selectionStart;
    let after = ta.value.slice(pos);
    let ins = it.ins;
    if (it.kind === 'var' && after.startsWith('}}')) ins = it.label;
    if (it.kind === 'filter' && !ins.endsWith(':') && !after.startsWith('}}') && !after.startsWith('|')) ins += '}}';
    ta.value = ta.value.slice(0, it.from) + ins + after;
    const np = it.from + ins.length;
    ta.setSelectionRange(np, np);
    ta.focus();
    closeAc();
    onChange();
  };
  ta.addEventListener('input', () => { onChange(); openAc(); });
  ta.addEventListener('keydown', (e) => {
    if (!acBox) return;
    if (e.key === 'ArrowDown') { e.preventDefault(); acSel = (acSel + 1) % acItems.length; drawAc(); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); acSel = (acSel - 1 + acItems.length) % acItems.length; drawAc(); }
    else if (e.key === 'Enter' || e.key === 'Tab') { e.preventDefault(); pickAc(acSel); }
    else if (e.key === 'Escape') closeAc();
  });
  ta.addEventListener('blur', () => setTimeout(closeAc, 150));
  ta.addEventListener('scroll', () => (hl.scrollTop = ta.scrollTop));
  ta.addEventListener('click', openAc);

  // ── الشرائح: ضغط أو سحب ──
  const insertAtCaret = (s) => {
    const st = ta.selectionStart ?? ta.value.length, en = ta.selectionEnd ?? st;
    ta.value = ta.value.slice(0, st) + s + ta.value.slice(en);
    ta.setSelectionRange(st + s.length, st + s.length);
    ta.focus();
    onChange();
  };
  $$('#chips .chip', b).forEach((c) => {
    c.addEventListener('click', () => insertAtCaret(`{{${c.dataset.var}}}`));
    c.addEventListener('dragstart', (e) => { e.dataTransfer.setData('text/plain', `{{${c.dataset.var}}}`); e.dataTransfer.effectAllowed = 'copy'; editor.classList.add('drag'); });
    c.addEventListener('dragend', () => editor.classList.remove('drag'));
  });
  ta.addEventListener('drop', () => { editor.classList.remove('drag'); setTimeout(onChange, 0); });

  // ── القوالب ──
  db.all('templates').then((list) => {
    const sel = $('#tplPick', b);
    if (!sel) return;
    list.sort((x, y) => y.created - x.created).forEach((t) => sel.insertAdjacentHTML('beforeend', `<option value="${t.id}">${esc(t.name)}</option>`));
    sel.addEventListener('change', () => { const t = list.find((x) => x.id === sel.value); if (t) { ta.value = t.text; onChange(); toast(`تم تحميل «${t.name}»`, 'ok'); } sel.value = ''; });
  });
  $('#tplSave', b).addEventListener('click', async () => {
    const n = await promptDlg('اسم القالب', W.name || '', 'مثال: إشعار صرف دفعة');
    if (!n) return;
    await db.put('templates', { id: 't' + Date.now().toString(36), name: n, text: ta.value, created: Date.now() });
    toast('تم حفظ القالب', 'ok');
  });
  $$('[data-v]', b).forEach((x) => x.addEventListener('click', () => { W.tableView = x.dataset.v === 'table'; $$('[data-v]', b).forEach((y) => y.classList.toggle('on', y === x)); pvRender(); }));

  paint(); autoGrow(); pvRender(); renderUnknown(b, compiled, ta);
  W.stats ? renderWarnings(b, compiled) : null;
  statsDebounced();
  foot('التالي: الإرسال', canNext4(compiled));
}

function canNext4(compiled) { return W.tpl.trim().length > 0 && compiled.unknown.length === 0; }

function renderUnknown(b, compiled, ta) {
  let box = $('#unknownBox', b);
  if (!box) { box = document.createElement('div'); box.id = 'unknownBox'; box.className = 'stack mt-s'; $('#counter', b).after(box); }
  box.innerHTML = compiled.unknown.map((u, i) => `<div class="alert err small">${icon('alert')}<div class="body">المتغير <b>{{${esc(u.name)}}}</b> غير موجود في الملف${u.suggest ? ` — هل تقصد <b>{{${esc(u.suggest)}}}</b>؟` : ''}</div>
    ${u.suggest ? `<button class="btn sm soft" data-fix="${i}">استبدال</button>` : ''}</div>`).join('');
  $$('[data-fix]', box).forEach((x) => x.addEventListener('click', () => {
    const u = compiled.unknown[+x.dataset.fix];
    const fixed = u.raw.replace(u.name, u.suggest);
    ta.value = ta.value.split(u.raw).join(fixed);
    ta.dispatchEvent(new Event('input'));
  }));
}

function renderWarnings(b, compiled) {
  const st = W.stats;
  if (!st || !$('#warnings', b)) return;
  const recs = recipients();
  const warn = $('#warnings', b);
  warn.innerHTML = Object.entries(st.emptyBy).map(([v, list]) => {
    const skip = W.skipVars.has(v);
    return `<div class="alert warn">${icon('alert')}<div class="body"><b><span class="num">${fmt(list.length)}</span> مستلمًا لديهم قيمة فارغة في {{${esc(v)}}}</b>
      <div class="row wrap mt-s"><button class="btn sm ${skip ? 'primary' : 'soft'}" data-skip="${esc(v)}">${icon(skip ? 'check' : 'x')} ${skip ? 'سيتم تخطيهم' : 'تخطيهم'}</button>
      <button class="btn sm soft" data-def="${esc(v)}">${icon('edit')} قيمة افتراضية</button><button class="btn sm ghost" data-list="${esc(v)}">${icon('eye')} عرض قائمتهم</button></div></div></div>`;
  }).join('');
  $$('[data-skip]', warn).forEach((x) => x.addEventListener('click', () => { const v = x.dataset.skip; W.skipVars.has(v) ? W.skipVars.delete(v) : W.skipVars.add(v); renderWarnings(b, compiled); }));
  $$('[data-def]', warn).forEach((x) => x.addEventListener('click', async () => {
    const v = x.dataset.def;
    const d = await promptDlg(`القيمة الافتراضية لـ {{${v}}}`, '', 'مثال: عزيزنا');
    if (d == null || d === '') return;
    const ta = $('#ta', b);
    ta.value = ta.value.replace(new RegExp(`\\{\\{\\s*${v.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*((?:\\|[^{}|]*)*)\\}\\}`, 'g'), (m0, pipes) => (/\|\s*(افتراضي|default)\s*:/.test(pipes) ? m0 : `{{${v}${pipes}|افتراضي:${d}}}`));
    W.skipVars.delete(v);
    ta.dispatchEvent(new Event('input'));
  }));
  $$('[data-list]', warn).forEach((x) => x.addEventListener('click', () => {
    const list = st.emptyBy[x.dataset.list] || [];
    modal(`<h2>المستلمون بقيمة فارغة في {{${esc(x.dataset.list)}}}</h2><div class="table-wrap"><table class="t"><thead><tr><th>الصف</th><th>الاسم</th><th>الرقم</th></tr></thead><tbody>
      ${list.slice(0, 500).map((k) => `<tr><td class="rn num">${recs[k].rowNum}</td><td>${esc(recs[k].name)}</td><td><span class="ltr">${esc(recs[k].phone)}</span></td></tr>`).join('')}</tbody></table></div>
      <div class="row mt" style="justify-content:flex-end"><button class="btn" data-close>إغلاق</button></div>`);
  }));
  // إجمالي الأجزاء = مجموع أجزاء كل رسالة فعليًا
  const skipped = recs.length - activeRecipients().length;
  let segs = st.segments;
  if (skipped) {
    const skip = new Set(); for (const v of W.skipVars) (st.emptyBy[v] || []).forEach((k) => skip.add(k));
    const c = compile(W.tpl, A().headers);
    segs = 0;
    recs.forEach((r, k) => { if (!skip.has(k)) segs += countSms(c.render(A().rows[r.row], r.rowNum).text).segments; });
  }
  W.totalSegments = segs;
  const n = recs.length - skipped;
  const multi = Object.entries(st.segHist).filter(([k]) => +k > 1).reduce((s, [, v]) => s + v, 0);
  $('#totals', b).innerHTML = `<div class="card"><div class="row between wrap"><div class="row">${icon('coins')}<div><div class="muted small">سيُخصم من رصيد الشريحة</div>
    <b style="font-size:1.5rem" class="num" id="segTotal">${fmt(segs)}</b> <span class="muted">رسالة (جزء)</span></div></div>
    <div class="stack small" style="gap:2px;text-align:left"><span><span class="num">${fmt(n)}</span> مستلم</span>${multi ? `<span class="badge warn">${fmt(multi)} رسالة متعددة الأجزاء</span>` : '<span class="badge ok">كل الرسائل جزء واحد</span>'}</div></div>
    ${st.longest >= 0 ? `<div class="divider"></div><div class="row between wrap"><span class="small muted">أطول رسالة: <b class="num">${st.longestLen}</b> حرفًا (المستلم رقم <span class="num">${st.longest + 1}</span>)</span><button class="btn soft sm" id="showLongest">${icon('eye')} اعرض أطول رسالة</button></div>` : ''}</div>`;
  $('#showLongest', b)?.addEventListener('click', () => { W.preview = st.longest; W.tableView = false; $$('[data-v]', b).forEach((y) => y.classList.toggle('on', y.dataset.v === 'phone')); renderPreview($('#pv', b), compile(W.tpl, A().headers)); });
}

function renderPreview(box, compiled) {
  const a = A();
  const recs = recipients();
  if (!recs.length) { box.innerHTML = '<div class="empty">لا يوجد مستلمون</div>'; return; }
  if (W.tableView) {
    box.innerHTML = `<div class="table-wrap" style="max-height:600px"><table class="t"><thead><tr><th class="rn">#</th><th>الرقم</th><th>الرسالة</th><th>أجزاء</th></tr></thead><tbody>
      ${recs.slice(0, 20).map((r, k) => { const t = compiled.render(a.rows[r.row], r.rowNum).text; const c = countSms(t); return `<tr class="pickable" data-k="${k}"><td class="rn num">${k + 1}</td><td><span class="ltr">${esc(r.phone)}</span><div class="xs muted">${esc(r.name)}</div></td><td style="white-space:normal;min-width:240px">${esc(t)}</td><td class="num">${c.segments}</td></tr>`; }).join('')}
      </tbody></table></div><p class="muted xs mt-s">أول 20 رسالة مولّدة — اضغط على صف لعرضه في الهاتف</p>`;
    $$('tr[data-k]', box).forEach((tr) => tr.addEventListener('click', () => { W.preview = +tr.dataset.k; W.tableView = false; $$('[data-v]').forEach((y) => y.classList.toggle('on', y.dataset.v === 'phone')); renderPreview(box, compiled); }));
    return;
  }
  const r = recs[W.preview];
  const res = compiled.render(a.rows[r.row], r.rowNum);
  const c = countSms(res.text);
  const now = new Date();
  const hhmm = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
  const isLongest = W.stats && W.stats.longest === W.preview;
  const existing = $('.phone', box);
  if (existing) {
    // تحديث فوري مع كل حرف دون إعادة بناء الإطار
    $('.chat-head b', box).textContent = r.name || 'مستلم';
    $('.chat-head small', box).textContent = r.phone;
    $('.avatar', box).textContent = (r.name || '؟').trim()[0] || '؟';
    const bub = $('.bubble', box);
    bub.classList.toggle('empty', !res.text);
    bub.firstChild.textContent = res.text || 'اكتب رسالتك…';
    $('#pvMeta', box).innerHTML = meta(c, res, isLongest);
    $('#pvIdx', box).textContent = `${fmt(W.preview + 1)} / ${fmt(recs.length)}`;
    return;
  }
  box.innerHTML = `<div class="phone"><div class="screen"><span class="island"></span>
    <div class="sbar"><span>${hhmm}</span><span class="row" style="gap:4px">${icon('signal')}${icon('battery')}</span></div>
    <div class="chat-head"><span class="avatar"></span><b></b><small></small></div>
    <div class="chat"><div class="bubble"><span></span><div class="meta"><span>${hhmm}</span>${icon('checks')}</div></div></div>
    <div class="composer">رسالة نصية · SMS</div></div></div>
    <div class="preview-meta" id="pvMeta"></div>
    <div class="nav-rec">
      <button class="btn icon sm" data-nav="prev" title="السابق">${icon('chev-r')}</button>
      <span class="badge num" id="pvIdx"></span>
      <button class="btn icon sm" data-nav="next" title="التالي">${icon('chev-l')}</button>
      <button class="btn icon sm soft" data-nav="rand" title="صف عشوائي">${icon('dice')}</button>
    </div>
    <div class="row mt-s" style="gap:6px"><div class="input-ico" style="flex:2">${icon('search')}<input class="input" id="pvSearch" placeholder="بحث بالاسم أو الرقم"></div>
      <input class="input num" id="pvJump" type="number" min="1" placeholder="رقم الصف" style="flex:1"></div>`;
  renderPreview(box, compiled);
  const go = (k) => { W.preview = (k + recs.length) % recs.length; const bub = $('.bubble', box); bub.style.animation = 'none'; void bub.offsetWidth; bub.style.animation = ''; renderPreview(box, compile(W.tpl, a.headers)); };
  $$('[data-nav]', box).forEach((x) => x.addEventListener('click', () => {
    const n = x.dataset.nav;
    go(n === 'next' ? W.preview + 1 : n === 'prev' ? W.preview - 1 : Math.floor(Math.random() * recs.length));
  }));
  $('#pvSearch', box).addEventListener('keydown', (e) => {
    if (e.key !== 'Enter') return;
    const q = norm(e.target.value), d = e.target.value.replace(/\D/g, '');
    if (!q) return;
    const k = recs.findIndex((x, i) => i > W.preview && (norm(x.name).includes(q) || (d && x.phone.replace(/\D/g, '').includes(d))));
    const k2 = k >= 0 ? k : recs.findIndex((x) => norm(x.name).includes(q) || (d && x.phone.replace(/\D/g, '').includes(d)));
    if (k2 >= 0) go(k2); else toast('لا توجد نتيجة', 'warn');
  });
  $('#pvJump', box).addEventListener('change', (e) => {
    const n = +e.target.value;
    const k = recs.findIndex((x) => x.rowNum === n);
    if (k >= 0) go(k); else toast(`الصف ${n} ليس ضمن المستلمين الصالحين`, 'warn');
  });
  if (!box.dataset.keys) {
    box.dataset.keys = '1';
    const onKey = (e) => {
      if (W.step !== 3 || /INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName)) return;
      if (e.key === 'ArrowLeft') go(W.preview + 1);
      if (e.key === 'ArrowRight') go(W.preview - 1);
    };
    document.addEventListener('keydown', onKey);
    unsubs.push(() => document.removeEventListener('keydown', onKey));
  }
}
function meta(c, res, isLongest) {
  return `<span class="badge"><span class="num">${c.chars}</span> حرف</span><span class="badge ${c.segments > 1 ? 'warn' : 'ok'}"><span class="num">${c.segments}</span> ${c.segments === 1 ? 'جزء' : 'أجزاء'}</span>
    <span class="badge info">${c.encoding}</span><span class="badge muted">متبقٍ <span class="num">${c.remaining}</span></span>
    ${res.empty.length ? `<span class="badge warn">${icon('alert')} فارغ: ${esc(res.empty.join('، '))}</span>` : ''}${isLongest ? `<span class="badge pri">${icon('star')} أطول رسالة</span>` : ''}`;
}

/* ═════════ الخطوة 5: الإرسال ═════════ */
async function step5(b) {
  const a = A();
  const recs = activeRecipients();
  const sims = isNative ? bridge.getSims() : [];
  const perm = isNative ? bridge.isReady() : {};
  if (W.sim == null) W.sim = S.defaultSim === 'rotate' && sims.length > 1 ? 'rotate' : sims.find((s) => String(s.subId) === String(S.defaultSim))?.subId ?? sims[0]?.subId ?? null;
  const segs = W.totalSegments ?? W.stats?.segments ?? recs.length;
  const simCard = (s) => `<div class="card sim-card ${s.slot === 1 ? 's2' : ''} ${String(W.sim) === String(s.subId) ? 'on' : ''}" data-sim="${s.subId}" role="radio" tabindex="0">
    <span class="sim-ico">${icon('sim')}</span><div style="flex:1;min-width:0"><b>SIM ${s.slot + 1}</b><div class="small">${esc(s.carrier || s.name || '')}</div><div class="muted xs num">${esc(s.number || 'الرقم غير متاح')}</div></div>
    <span class="badge ${String(W.sim) === String(s.subId) ? 'pri' : ''}">${String(W.sim) === String(s.subId) ? icon('check') + ' مختارة' : 'اختيار'}</span></div>`;
  const simsHtml = !isNative
    ? `<div class="alert info">${icon('info')}<div class="body"><b>وضع الإرسال اليدوي (متصفح)</b><p class="small">في المتصفح سنفتح تطبيق الرسائل لكل مستلم برسالته الجاهزة، ثم تضغط «التالي». للإرسال التلقائي في الخلفية من SIM 1 / SIM 2 <a href="${'https://github.com/eyad473/bulk-sms-sim/releases/latest/download/rasael.apk'}">حمّل التطبيق</a>.</p></div></div>`
    : !perm.sms ? `<div class="alert warn">${icon('lock')}<div class="body"><b>صلاحية إرسال الرسائل غير ممنوحة</b><button class="btn primary sm mt-s" id="perm">${icon('shield')} منح الصلاحيات</button></div></div>`
    : !sims.length ? `<div class="alert err">${icon('sim')}<div class="body"><b>لا توجد شريحة نشطة</b></div></div>`
    : `<div class="grid g3">${sims.map(simCard).join('')}${sims.length > 1 ? `<div class="card sim-card rot ${W.sim === 'rotate' ? 'on' : ''}" data-sim="rotate" role="radio" tabindex="0"><span class="sim-ico">${icon('shuffle')}</span><div style="flex:1"><b>تناوب تلقائي</b><div class="muted xs">توزيع الحمل بين الشريحتين</div></div><span class="badge ${W.sim === 'rotate' ? 'pri' : ''}">${W.sim === 'rotate' ? icon('check') + ' مختار' : 'اختيار'}</span></div>` : ''}</div>`;
  const simLabel = () => (!isNative ? 'يدوي' : W.sim === 'rotate' ? 'تناوب SIM 1/2' : (() => { const s = sims.find((x) => String(x.subId) === String(W.sim)); return s ? `SIM ${s.slot + 1}${s.carrier ? ' · ' + s.carrier : ''}` : '—'; })());
  const lim = bridge.smsLimit();
  b.innerHTML = `<div class="stack">
    <div class="card"><div class="card-title"><span class="ico">${icon('sim')}</span><h3>الشريحة المرسِلة</h3></div>${simsHtml}</div>
    <div class="grid g2">
      <div class="card"><div class="card-title"><span class="ico">${icon('clock')}</span><h3>الفاصل الزمني بين الرسائل</h3><b class="num" id="dl">${W.delaySec ? W.delaySec + ' ث' : 'فوري'}</b></div>
        <div class="seg wrap" id="speed">${SPEEDS.map(([v, t]) => `<button data-sp="${v}" class="${W.delaySec === v ? 'on' : ''}">${t} <small class="num">${v ? v + 'ث' : 'بلا فاصل'}</small></button>`).join('')}</div>
        <input type="range" id="delay" class="mt-s" min="0" max="60" step="1" value="${W.delaySec}" aria-label="الفاصل بالثواني">
        <div class="row between xs muted"><span>0 (فوري)</span><span>60 ث (آمن جدًا)</span></div>
        <p class="small muted mt-s">${icon('history')} الوقت المتوقع: <b class="num" id="eta"></b></p>
        ${lim && !lim.raised ? `<p class="xs muted mt-s">${icon('shield')} أندرويد على جوالك يسمح بـ <b class="num">${lim.max}</b> جزء رسالة كل ${fmtPeriod(lim.periodMs)} دون أن يوقف الإرسال ويسألك. التطبيق يلتزم بهذا تلقائيًا، فأسرع إرسال فعلي هو جزء كل <b class="num">${fmtGap(limitGap(lim))}</b>. <a href="#/settings">ارفع الحد بلمسة من الإعدادات</a> ليصير أسرع بكثير.</p>` : lim?.raised ? `<p class="xs muted mt-s">${icon('zap')} حد أندرويد مرفوع: الإرسال بالسرعة التي تختارها.</p>` : ''}</div>
      <div class="card"><div class="card-title"><span class="ico">${icon('zap')}</span><h3>إرسال تجريبي لرقمي</h3></div>
        <div class="row"><input class="input ltr" id="myPhone" inputmode="tel" placeholder="05XXXXXXXX" value="${esc(S.myPhone || '')}" style="text-align:left"><button class="btn soft" id="testBtn">${icon('send')} أرسل</button></div>
        <p class="small muted mt-s">يُرسل الرسالة كما ستظهر للمستلم الأول (${esc(recs[0]?.name || '')}) إلى رقمك للتأكد.</p></div>
    </div>
    ${isNative ? `<div class="card" id="whenCard"><div class="card-title"><span class="ico">${icon('calendar')}</span><h3>وقت الإرسال</h3></div>
      <div class="seg" id="when"><button data-w="now" class="${W.when === 'now' ? 'on' : ''}">${icon('send')} الآن</button><button data-w="later" class="${W.when === 'later' ? 'on' : ''}">${icon('clock')} جدولة لوقت محدد</button></div>
      <div id="whenBody" class="${W.when === 'later' ? '' : 'hidden'} mt">
        <div class="row wrap" style="gap:10px;align-items:flex-end">
          <div class="field" style="margin:0"><label for="atDate">اليوم</label><input class="input num" type="date" id="atDate"></div>
          <div class="field" style="margin:0"><label for="atTime">الساعة</label><input class="input num" type="time" id="atTime"></div>
        </div>
        <div class="row wrap mt-s" style="gap:6px" id="quick">
          <button class="btn ghost sm" data-q="30">بعد نصف ساعة</button><button class="btn ghost sm" data-q="60">بعد ساعة</button>
          <button class="btn ghost sm" data-q="t8">غدًا 8:00 ص</button><button class="btn ghost sm" data-q="t11">غدًا 11:00 ص</button>
        </div>
        <p class="small mt-s" id="atText"></p>
        <p class="xs muted">${icon('shield')} تبدأ الحملة تلقائيًا في الوقت المحدد حتى لو كان التطبيق مغلقًا والشاشة مطفأة. إن كانت حملة أخرى قيد الإرسال تبدأ هذه بعد انتهائها.</p>
      </div></div>` : ''}
    <div class="card"><div class="card-title"><span class="ico">${icon('checks')}</span><h3>الملخص النهائي</h3></div>
      <div class="field mb"><label for="cname">اسم الحملة</label><input class="input" id="cname" value="${esc(W.name)}"></div>
      <div class="grid g3" id="summary"></div>
    </div>
    <button class="btn primary lg block" id="start">${icon('send')} ابدأ الإرسال</button></div>`;
  stagger(b.firstElementChild);
  const summary = () => {
    const eta = estimateSec(recs.length, segs, W.delaySec, lim);
    $('#eta', b).textContent = dur(eta);
    const it = (k, v, ic) => `<div class="row"><span class="ico" style="width:34px;height:34px;border-radius:10px;display:grid;place-items:center;background:var(--surface-2)">${icon(ic)}</span><div><div class="muted xs">${k}</div><b>${v}</b></div></div>`;
    $('#summary', b).innerHTML = it('الملف', esc(W.file.name), 'sheet') + it('المستلمون', `<span class="num">${fmt(recs.length)}</span>`, 'user')
      + it('الأجزاء المتوقعة', `<span class="num">${fmt(segs)}</span>`, 'coins') + it('الشريحة', esc(simLabel()), 'sim')
      + it('الفاصل', `<span class="num">${W.delaySec}</span> ث`, 'clock') + it('المدة التقديرية', dur(eta), 'history')
      + (W.when === 'later' && W.at ? it('يبدأ في', esc(fmtAt(W.at)), 'calendar') : '')
      + (W.skipVars.size ? it('مستبعدون (قيم فارغة)', `<span class="num">${fmt(recipients().length - recs.length)}</span>`, 'x') : '')
      + (W.report.duplicates.length ? (W.report.dupMode === 'skip' ? it('مكرر مستبعد', `<span class="num">${fmt(W.report.duplicates.length)}</span>`, 'copy') : it('أرقام مشتركة (تُرسل لكل صف)', `<span class="num">${fmt(W.report.sharedGroups)}</span>`, 'copy')) : '');
  };
  summary();
  // ── وقت الإرسال ──
  if (isNative) {
    const pad = (n) => String(n).padStart(2, '0');
    const setAt = (t) => {
      W.at = t;
      const d = new Date(t);
      $('#atDate', b).value = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
      $('#atTime', b).value = `${pad(d.getHours())}:${pad(d.getMinutes())}`;
      drawAt();
    };
    const drawAt = () => {
      const el = $('#atText', b);
      if (!W.at) { el.textContent = ''; return; }
      const mins = Math.round((W.at - Date.now()) / 60000);
      el.innerHTML = mins < 1 ? `<span style="color:var(--err)">${icon('alert')} الوقت المحدد مضى — اختر وقتًا لاحقًا</span>`
        : `${icon('calendar')} تبدأ <b>${esc(fmtAt(W.at))}</b> <span class="muted">(بعد ${fmtMins(mins)})</span>`;
      $('#start', b).innerHTML = W.when === 'later' ? `${icon('clock')} جدولة الإرسال` : `${icon('send')} ابدأ الإرسال`;
      summary();
    };
    const fromInputs = () => {
      const dv = $('#atDate', b).value, tv = $('#atTime', b).value;
      if (!dv || !tv) return;
      const [y, mo, da] = dv.split('-').map(Number), [h, mi] = tv.split(':').map(Number);
      W.at = new Date(y, mo - 1, da, h, mi, 0, 0).getTime();
      drawAt();
    };
    $('#atDate', b).addEventListener('change', fromInputs);
    $('#atTime', b).addEventListener('change', fromInputs);
    $$('#quick [data-q]', b).forEach((x) => x.addEventListener('click', () => {
      const q = x.dataset.q;
      if (q.startsWith('t')) { const d = new Date(); d.setDate(d.getDate() + 1); d.setHours(+q.slice(1), 0, 0, 0); setAt(d.getTime()); }
      else setAt(Math.ceil((Date.now() + q * 60000) / 60000) * 60000);
    }));
    $$('#when [data-w]', b).forEach((x) => x.addEventListener('click', () => {
      W.when = x.dataset.w;
      $$('#when [data-w]', b).forEach((y) => y.classList.toggle('on', y === x));
      $('#whenBody', b).classList.toggle('hidden', W.when !== 'later');
      if (W.when === 'later' && !W.at) setAt(Math.ceil((Date.now() + 3600000) / 900000) * 900000);
      else drawAt();
      summary();
    }));
    if (W.when === 'later') { if (W.at) setAt(W.at); else setAt(Math.ceil((Date.now() + 3600000) / 900000) * 900000); }
  }
  $$('[data-sim]', b).forEach((x) => x.addEventListener('click', () => { W.sim = x.dataset.sim === 'rotate' ? 'rotate' : +x.dataset.sim; step5(b); }));
  $('#perm', b)?.addEventListener('click', async () => { await bridge.requestPermissions(); step5(b); });
  const syncSpeed = () => { $$('#speed [data-sp]', b).forEach((x) => x.classList.toggle('on', +x.dataset.sp === W.delaySec)); $('#dl', b).textContent = W.delaySec ? W.delaySec + ' ث' : 'فوري'; $('#delay', b).value = W.delaySec; summary(); };
  $$('#speed [data-sp]', b).forEach((x) => x.addEventListener('click', () => { W.delaySec = +x.dataset.sp; syncSpeed(); setSetting('delaySec', W.delaySec); }));
  $('#delay', b).addEventListener('input', (e) => { W.delaySec = +e.target.value; syncSpeed(); });
  $('#delay', b).addEventListener('change', () => setSetting('delaySec', W.delaySec));
  $('#cname', b).addEventListener('input', (e) => (W.name = e.target.value));
  $('#testBtn', b).addEventListener('click', async () => {
    const p = $('#myPhone', b).value.trim();
    const n = normalizePhone(p, phoneSettings());
    if (!n.ok) { toast('رقم غير صالح: ' + n.reason, 'err'); return; }
    await setSetting('myPhone', p);
    const r0 = recs[0];
    const text = compile(W.tpl, a.headers).render(a.rows[r0.row], r0.rowNum).text;
    if (!isNative) { location.href = smsLink(n.send, text); return; }
    const sub = W.sim === 'rotate' ? sims[0]?.subId : W.sim;
    const res = bridge.sendTest(n.send, text, sub);
    toast(res.ok ? 'أُرسلت الرسالة التجريبية — راقب هاتفك' : 'تعذر الإرسال: ' + (res.error || ''), res.ok ? 'ok' : 'err');
  });
  $('#start', b).addEventListener('click', () => start(b, recs, sims, simLabel()));
  foot('', false);
}

async function start(b, recs, sims, simLabel) {
  if (!recs.length) return toast('لا يوجد مستلمون', 'err');
  if (isNative) {
    let perm = bridge.isReady();
    if (!perm.sms) perm = await bridge.requestPermissions();
    if (!perm.sms) return toast('يجب منح صلاحية إرسال الرسائل', 'err');
    if (!sims.length || W.sim == null) return toast('اختر شريحة', 'err');
    if (perm.battery === false) await askBackground();
  }
  const later = isNative && W.when === 'later';
  if (later && (!W.at || W.at < Date.now() + 30000)) return toast('اختر وقتًا لاحقًا للجدولة', 'err');
  const ok = await confirmDlg(later ? 'جدولة الحملة؟' : 'بدء الإرسال؟', `${later ? `تبدأ <b>${esc(fmtAt(W.at))}</b> تلقائيًا.<br>` : ''}سيتم إرسال <b class="num">${fmt(recs.length)}</b> رسالة (<b class="num">${fmt(W.totalSegments ?? recs.length)}</b> جزء) من <b>${esc(simLabel)}</b> ${W.delaySec ? `بفاصل <b class="num">${W.delaySec}</b> ث` : 'بأقصى سرعة (فوري)'}.<br><small class="muted">أي رسالة تفشل يُعاد إرسالها تلقائيًا مرة واحدة في نهاية الحملة.</small>`, { ok: later ? 'جدولة' : 'ابدأ الإرسال' });
  if (!ok) return;
  const btn = $('#start', b);
  btn.disabled = true;
  btn.innerHTML = `${icon('refresh')} جارٍ التجهيز…`;
  try {
    const a = A();
    const c = compile(W.tpl, a.headers);
    const now = new Date();
    const list = recs.map((r) => ({ to: r.phone, name: r.name, row: r.rowNum, shared: r.shared, text: c.render(a.rows[r.row], r.rowNum, now).text }));
    const subIds = !isNative ? [] : W.sim === 'rotate' ? sims.map((s) => s.subId) : [W.sim];
    const config = { sheet: W.sheet, headerRow: a.headerRow, headerRows: a.headerRows, phonePrimary: W.phonePrimary, phoneMode: W.phoneMode, nameCol: W.nameCol, tpl: W.tpl, sim: W.sim, delaySec: W.delaySec, name: W.name };
    const id = await createCampaign({
      name: W.name || W.file.name, fileName: W.file.name, template: W.tpl, recipients: list, subIds, simLabel, delayMs: W.delaySec * 1000, segments: W.totalSegments ?? list.length,
      scheduleAt: later ? W.at : null, source: W.source ? { data: W.source.data, config } : null,
    });
    if (later) toast(`تمت الجدولة — تبدأ ${fmtAt(W.at)}`, 'ok', 5000);
    W = fresh();
    location.hash = '#/live/' + id;
  } catch (e) {
    console.error(e);
    toast('تعذر بدء الحملة: ' + e.message, 'err', 6000);
    btn.disabled = false;
    btn.innerHTML = `${icon('send')} ابدأ الإرسال`;
  }
}

/** قبل الحملة: طلب استثناء التطبيق من توفير البطارية حتى يكمل الإرسال والشاشة مطفأة أو التطبيق مغلق */
function askBackground() {
  return new Promise((res) => {
    let done = false;
    const finish = () => { if (done) return; done = true; document.removeEventListener('visibilitychange', onVis); res(); };
    const onVis = () => {
      if (document.visibilityState !== 'visible') return;
      setTimeout(() => {
        const ok = bridge.isReady().battery;
        toast(ok ? 'ممتاز — سيكمل الإرسال في الخلفية حتى لو أغلقت التطبيق' : 'لم يُفعَّل التشغيل في الخلفية — قد يتوقف الإرسال عند إطفاء الشاشة', ok ? 'ok' : 'warn', 5000);
        m.close();
      }, 400);
    };
    const m = modal(`<div class="row" style="gap:12px;margin-bottom:8px"><span class="ico" style="width:44px;height:44px;border-radius:14px;display:grid;place-items:center;background:var(--warn-bg);color:var(--warn)">${icon('battery')}</span><h2>اسمح بالإرسال في الخلفية</h2></div>
      <p class="muted">حتى يكمل التطبيق إرسال كل الرسائل وأنت تستخدم تطبيقات أخرى أو الشاشة مطفأة، اسمح له بتجاهل «تحسين البطارية».</p>
      <p class="small mt-s">في النافذة التالية اختر <b>«السماح»</b>.</p>
      <div class="row mt" style="justify-content:flex-end"><button class="btn ghost" data-skip>متابعة بدون</button><button class="btn primary" data-go>${icon('shield')} السماح الآن</button></div>`, { onClose: finish });
    $('[data-skip]', m.el).onclick = () => m.close();
    $('[data-go]', m.el).onclick = () => {
      document.addEventListener('visibilitychange', onVis);
      if (window.AndroidSMS?.openBatterySettings) window.AndroidSMS.openBatterySettings();
      setTimeout(() => { if (!done && document.visibilityState === 'visible') m.close(); }, 20000);
    };
  });
}

/** "غدًا 11:00 ص" / "اليوم 9:30 م" / "الأحد 12/14 8:00 ص" */
const SPEEDS = [[0, 'فوري'], [1, 'سريع جدًا'], [2, 'سريع'], [3, 'عادي'], [5, 'هادئ'], [8, 'آمن']];
/** تقدير واقعي للمدة: الفاصل يبدأ من لحظة الإرسال، لكن الرسائل الطويلة تحتاج وقتًا للشبكة (~0.8ث لكل جزء، حتى 3 رسائل معًا) */
export function estimateSec(n, segs, delay, lim = null) {
  if (!n) return 0;
  const parts = Math.max(1, (segs || n) / n);
  return Math.round(n * Math.max(delay, parts * 0.8, limitGap(lim) * parts) + parts * 2);
}
/** أقل فاصل لكل جزء يسمح به أندرويد دون نافذة «يرسل عددًا كبيرًا» (0 = بلا حد) */
export function limitGap(lim) {
  if (!lim || lim.raised || !lim.max) return 0;
  return (lim.periodMs + 1500) / 1000 / Math.max(1, lim.max - 2);
}
const fmtGap = (g) => (g >= 60 ? `${Math.round(g / 60)} د` : `${Math.round(g * 10) / 10} ث`);
const fmtPeriod = (ms) => (ms >= 3600000 ? `${Math.round(ms / 3600000)} ساعة` : ms >= 60000 ? (ms === 60000 ? 'دقيقة' : `${Math.round(ms / 60000)} دقيقة`) : `${Math.round(ms / 1000)} ثانية`);
export const fmtMins = (m) => (m >= 60 ? `${Math.floor(m / 60)} س${m % 60 ? ` و${m % 60} د` : ''}` : `${m} د`);
export function fmtAt(t) {
  const d = new Date(t), now = new Date();
  const day0 = (x) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const diff = Math.round((day0(d) - day0(now)) / 86400000);
  const h = d.getHours(), m = String(d.getMinutes()).padStart(2, '0');
  const time = `${h % 12 || 12}:${m} ${h < 12 ? 'ص' : 'م'}`;
  const days = ['الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'];
  const dayTxt = diff === 0 ? 'اليوم' : diff === 1 ? 'غدًا' : `${days[d.getDay()]} ${d.getDate()}/${d.getMonth() + 1}`;
  return `${dayTxt} ${time}`;
}
