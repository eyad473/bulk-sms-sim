// أدوات الواجهة: عناصر، أيقونات، Toasts، Ripple، عدادات، حلقة، Confetti، نوافذ
export const $ = (s, el = document) => el.querySelector(s);
export const $$ = (s, el = document) => [...el.querySelectorAll(s)];
export const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
/** وضع السلاسة: داخل التطبيق وعلى الهواتف — بدون تأثيرات ثقيلة (انتقالات الشاشة، التموج، العدّادات المتحركة) */
export const fast = () => { const c = document.documentElement.classList; return c.contains('native') || c.contains('lite'); };

const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ESC[c]);
export const icon = (n, cls = '') => `<svg class="${cls}" aria-hidden="true"><use href="#i-${n}"/></svg>`;

const NF = new Intl.NumberFormat('en-US');
export const fmt = (n) => NF.format(Math.round(n || 0));
export const pct = (a, b) => (b ? Math.round((a / b) * 1000) / 10 : 0);

export function html(strings, ...vals) {
  return strings.reduce((a, s, i) => a + s + (i < vals.length ? (Array.isArray(vals[i]) ? vals[i].join('') : vals[i] ?? '') : ''), '');
}

export function el(tag, attrs = {}, inner = '') {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === 'class') e.className = v;
    else if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else if (v !== false && v != null) e.setAttribute(k, v === true ? '' : v);
  }
  if (inner) e.innerHTML = inner;
  return e;
}

export function stagger(root) {
  if (!root || fast()) return;
  [...root.children].forEach((c, i) => c.style.setProperty('--i', Math.min(i, 12)));
  root.classList.add('stagger');
}

/* ─── Toasts ─── */
const TICON = { ok: 'check', err: 'alert', warn: 'alert', info: 'info' };
export function toast(msg, type = 'info', ms = 3200) {
  const box = $('#toasts');
  const t = el('div', { class: `toast ${type}` }, `<span class="ti">${icon(TICON[type] || 'info')}</span><span>${esc(msg)}</span>`);
  box.appendChild(t);
  while (box.children.length > 3) box.firstChild.remove();
  setTimeout(() => { t.classList.add('out'); setTimeout(() => t.remove(), 320); }, ms);
}

/* ─── Ripple عند الضغط ─── */
export function initRipple() {
  document.addEventListener('pointerdown', (e) => {
    const b = e.target.closest('.btn, .sim-card, .bottom-nav a, .side-nav a, .seg button, .tabs button');
    if (!b || reduced() || fast()) return;
    const r = b.getBoundingClientRect();
    const d = Math.max(r.width, r.height);
    const s = el('span', { class: 'ripple' });
    s.style.cssText = `width:${d}px;height:${d}px;left:${e.clientX - r.left - d / 2}px;top:${e.clientY - r.top - d / 2}px`;
    if (getComputedStyle(b).position === 'static') b.style.position = 'relative';
    b.style.overflow = 'hidden';
    b.appendChild(s);
    setTimeout(() => s.remove(), 650);
  }, { passive: true });
}

/* ─── عدادات أرقام متحركة ─── */
export function countUp(node, to, { dur = 900, suffix = '', decimals = 0 } = {}) {
  if (!node) return;
  const from = Number(node.dataset.val || 0);
  node.dataset.val = to;
  const f = (v) => (decimals ? v.toFixed(decimals) : fmt(v)) + suffix;
  if (reduced() || fast() || from === to) { node.textContent = f(to); return; }
  const t0 = performance.now();
  const step = (t) => {
    const p = Math.min(1, (t - t0) / dur);
    const e = 1 - Math.pow(1 - p, 4);
    node.textContent = f(from + (to - from) * e);
    if (p < 1) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}
export function animateCounters(root) {
  $$('[data-count]', root).forEach((n) => countUp(n, Number(n.dataset.count), { suffix: n.dataset.suffix || '', decimals: Number(n.dataset.dec || 0) }));
}

/* ─── حلقة تقدم دائرية ─── */
export function ring(size = 200) {
  const r = 86, c = 2 * Math.PI * r;
  return `<div class="ring" style="width:${size}px;height:${size}px">
    <svg viewBox="0 0 200 200"><defs><linearGradient id="ringGrad" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#2cc3ac"/><stop offset="1" stop-color="#0b6a60"/></linearGradient></defs>
    <circle class="bg" cx="100" cy="100" r="${r}"/><circle class="fg" cx="100" cy="100" r="${r}" stroke-dasharray="${c}" stroke-dashoffset="${c}"/></svg>
    <div class="center"><div><b class="num" data-ring-val>0%</b><small data-ring-sub></small></div></div></div>`;
}
export function setRing(root, p, sub) {
  const fg = $('.ring .fg', root);
  if (!fg) return;
  const c = 2 * Math.PI * 86;
  fg.style.strokeDashoffset = String(c * (1 - Math.max(0, Math.min(1, p))));
  const v = $('[data-ring-val]', root);
  countUp(v, Math.round(p * 100), { dur: 500, suffix: '%' });
  if (sub != null) $('[data-ring-sub]', root).textContent = sub;
}

/* ─── Confetti احتفالي ─── */
export function confetti() {
  if (reduced()) return;
  const cv = $('#confetti');
  const ctx = cv.getContext('2d');
  const lite = fast();
  const dpr = lite ? 1 : devicePixelRatio || 1; // على الهاتف: دقة 1× تكفي لقصاصات ملونة وتوفر ~85% من الرسم
  cv.width = innerWidth * dpr; cv.height = innerHeight * dpr;
  ctx.scale(dpr, dpr);
  const colors = ['#2cc3ac', '#0b8577', '#8b7dff', '#fbbf24', '#f472b6', '#60a5fa'];
  const P = Array.from({ length: lite ? 70 : 180 }, () => ({
    x: innerWidth / 2 + (Math.random() - 0.5) * 120, y: innerHeight * 0.35,
    vx: (Math.random() - 0.5) * 16, vy: -Math.random() * 15 - 5, r: Math.random() * 6 + 4,
    c: colors[(Math.random() * colors.length) | 0], a: Math.random() * Math.PI, va: (Math.random() - 0.5) * 0.3, s: Math.random() > 0.5,
  }));
  const t0 = performance.now();
  (function frame(t) {
    ctx.clearRect(0, 0, innerWidth, innerHeight);
    const life = (t - t0) / (lite ? 2200 : 3200);
    for (const p of P) {
      p.vy += 0.35; p.vx *= 0.99; p.x += p.vx; p.y += p.vy; p.a += p.va;
      ctx.save(); ctx.globalAlpha = Math.max(0, 1 - life); ctx.translate(p.x, p.y); ctx.rotate(p.a); ctx.fillStyle = p.c;
      if (p.s) ctx.fillRect(-p.r / 2, -p.r / 4, p.r, p.r / 2); else { ctx.beginPath(); ctx.arc(0, 0, p.r / 2.4, 0, 7); ctx.fill(); }
      ctx.restore();
    }
    if (life < 1) requestAnimationFrame(frame); else { ctx.clearRect(0, 0, innerWidth, innerHeight); cv.width = cv.height = 0; }
  })(t0);
}

/* ─── نافذة / Sheet ─── */
let modalStack = [];
export function modal(inner, { onClose, wide } = {}) {
  const root = $('#modalRoot');
  const bd = el('div', { class: 'backdrop' });
  const sh = el('div', { class: 'sheet', role: 'dialog', 'aria-modal': 'true' }, inner);
  if (wide) sh.style.maxWidth = '900px';
  bd.appendChild(sh);
  root.appendChild(bd);
  const close = () => {
    if (!bd.isConnected) return;
    bd.classList.add('out');
    modalStack = modalStack.filter((m) => m !== close);
    setTimeout(() => bd.remove(), 200);
    onClose && onClose();
  };
  bd.addEventListener('click', (e) => { if (e.target === bd) close(); });
  sh.addEventListener('click', (e) => { if (e.target.closest('[data-close]')) close(); });
  modalStack.push(close);
  return { el: sh, close };
}
export function closeTopModal() {
  const c = modalStack[modalStack.length - 1];
  if (c) { c(); return true; }
  return false;
}
export function confirmDlg(title, text, { ok = 'تأكيد', danger = false } = {}) {
  return new Promise((res) => {
    let done = false;
    const m = modal(`<h2>${esc(title)}</h2><p class="muted">${text}</p>
      <div class="row mt" style="justify-content:flex-end"><button class="btn ghost" data-close>إلغاء</button>
      <button class="btn ${danger ? 'danger' : 'primary'}" data-ok>${esc(ok)}</button></div>`, { onClose: () => { if (!done) res(false); } });
    $('[data-ok]', m.el).onclick = () => { done = true; res(true); m.close(); };
  });
}
export function promptDlg(title, value = '', placeholder = '') {
  return new Promise((res) => {
    let done = false;
    const m = modal(`<h2>${esc(title)}</h2><input class="input" data-in value="${esc(value)}" placeholder="${esc(placeholder)}">
      <div class="row mt" style="justify-content:flex-end"><button class="btn ghost" data-close>إلغاء</button><button class="btn primary" data-ok>حفظ</button></div>`,
    { onClose: () => { if (!done) res(null); } });
    const inp = $('[data-in]', m.el);
    setTimeout(() => inp.focus(), 50);
    const ok = () => { done = true; res(inp.value.trim()); m.close(); };
    $('[data-ok]', m.el).onclick = ok;
    inp.onkeydown = (e) => { if (e.key === 'Enter') ok(); };
  });
}

/* ─── انتقال الشاشات ─── */
export function transition(update) {
  const view = $('#view');
  if (fast()) {
    // تبديل فوري مع ظهور خفيف بالشفافية فقط (رخيص على المعالج الرسومي)
    update();
    view.classList.remove('fade-in');
    requestAnimationFrame(() => view.classList.add('fade-in'));
    return Promise.resolve();
  }
  if (document.startViewTransition && !reduced()) {
    const t = document.startViewTransition(update);
    t.ready.catch(() => {});
    t.updateCallbackDone.catch(() => {});
    return t.finished.catch(() => {});
  }
  update();
  view.classList.remove('css-enter');
  void view.offsetWidth;
  view.classList.add('css-enter');
  return Promise.resolve();
}

export function skeleton(lines = 4) {
  return `<div class="card stack">${Array.from({ length: lines }, (_, i) => `<div class="skel" style="height:${i ? 16 : 26}px;width:${i ? 60 + ((i * 17) % 40) : 40}%"></div>`).join('')}</div>`;
}

export function debounce(fn, ms) {
  let t;
  return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); };
}

export function timeAgo(t) {
  if (!t) return '';
  const s = (Date.now() - t) / 1000;
  if (s < 60) return 'الآن';
  if (s < 3600) return `قبل ${Math.floor(s / 60)} د`;
  if (s < 86400) return `قبل ${Math.floor(s / 3600)} س`;
  return new Date(t).toLocaleDateString('en-GB');
}
export function dur(sec) {
  sec = Math.max(0, Math.round(sec));
  const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = sec % 60;
  if (h) return `${h} س ${m} د`;
  if (m) return `${m} د ${s} ث`;
  return `${s} ث`;
}
export function dt(t) {
  if (!t) return '';
  const d = new Date(t);
  const p = (n) => String(n).padStart(2, '0');
  return `${p(d.getDate())}/${p(d.getMonth() + 1)}/${d.getFullYear()} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
}
