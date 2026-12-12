// شاشة الترحيب: الحركة الأساسية بـCSS (تبدأ فور رسم الصفحة)، وهنا: الترحيب حسب الوقت، الكتابة المتحركة،
// الإحصاءات، انفجار الفقاعات، تفاعل اللمس والميلان، والخروج بكشف دائري.
import * as db from './db.js';

const root = document.getElementById('intro');
const fast = () => document.documentElement.classList.contains('lite') || document.documentElement.classList.contains('native');
const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
const ICONS = ['msg', 'send', 'checks', 'sim', 'sparkles', 'msg', 'send', 'user'];
const LINES = [
  'رسائلك تصل للجميع… بلمسة واحدة',
  'من ملف Excel إلى مئات الرسائل في دقائق',
  'كل رسالة باسم صاحبها، بدقة واحترافية',
  'جاهز لحملتك القادمة؟',
];
const timers = [];
const later = (ms, fn) => timers.push(setTimeout(fn, reduced ? Math.min(ms, 50) : ms));
let lastTouch = 0;
let leaving = false;

export const introActive = () => !!root && root.isConnected && !document.documentElement.classList.contains('no-intro');

function greeting() {
  const h = new Date().getHours();
  if (h >= 4 && h < 12) return 'صباح الخير ☀️';
  if (h >= 12 && h < 17) return 'نهارك سعيد';
  return 'مساء الخير 🌙';
}

/** فقاعات تنطلق من نقطة */
function burst(x, y, n = 12, spread = 170) {
  if (!root?.isConnected) return;
  const count = fast() ? Math.ceil(n * 0.65) : n;
  for (let k = 0; k < count; k++) {
    const p = document.createElement('i');
    const dot = k % 3 === 2;
    p.className = 'in-p' + (dot ? ' dot' : k % 4 === 0 ? ' g' : k % 4 === 1 ? ' m' : '');
    if (!dot) p.innerHTML = `<svg><use href="#i-${ICONS[k % ICONS.length]}"/></svg>`;
    root.appendChild(p);
    const a = (k / count) * Math.PI * 2 + Math.random() * 0.5;
    const d = spread * (0.55 + Math.random() * 0.55);
    const dx = Math.cos(a) * d, dy = Math.sin(a) * d - 30;
    const rot = (Math.random() - 0.5) * 90;
    p.animate([
      { transform: `translate(${x}px, ${y}px) scale(.2) rotate(0deg)`, opacity: 0 },
      { transform: `translate(${x + dx * 0.7}px, ${y + dy * 0.7}px) scale(1) rotate(${rot / 2}deg)`, opacity: 1, offset: 0.35 },
      { transform: `translate(${x + dx}px, ${y + dy - 60}px) scale(.85) rotate(${rot}deg)`, opacity: 0 },
    ], { duration: 1300 + Math.random() * 500, easing: 'cubic-bezier(.2,.8,.3,1)', fill: 'forwards' }).onfinish = () => p.remove();
  }
}

function sealCenter() {
  const r = document.getElementById('inSeal').getBoundingClientRect();
  return { x: r.left + r.width / 2, y: r.top + r.height / 2, r: r.width / 2 };
}

/** كتابة متحركة لسطور متتالية */
function typeLines() {
  const el = document.getElementById('inSub');
  let li = 0;
  const type = (txt, i = 0) => {
    if (!root.isConnected) return;
    el.innerHTML = `${txt.slice(0, i)}<span class="caret"></span>`;
    if (i < txt.length) return later(38, () => type(txt, i + 1));
    later(1700, () => erase(txt, txt.length));
  };
  const erase = (txt, i) => {
    if (!root.isConnected) return;
    el.innerHTML = `${txt.slice(0, i)}<span class="caret"></span>`;
    if (i > 0) return later(14, () => erase(txt, i - 1));
    li = (li + 1) % LINES.length;
    later(200, () => type(LINES[li]));
  };
  type(LINES[0]);
}

async function stats() {
  const box = document.getElementById('inStats');
  let list = [];
  try { list = await db.all('campaigns'); } catch {}
  const sent = list.reduce((a, c) => a + (c.counts?.sent || 0) + (c.counts?.delivered || 0), 0);
  const failed = list.reduce((a, c) => a + (c.counts?.failed || 0), 0);
  const chips = list.length
    ? [[list.length, 'حملة'], [sent, 'رسالة أُرسلت'], [sent + failed ? Math.round((sent / (sent + failed)) * 100) : 100, 'نسبة النجاح', '%']]
    : [['Excel', 'ارفع ملفك'], ['SIM', 'من شريحتك'], ['∞', 'رسائل مخصصة']];
  box.innerHTML = chips.map(([v, t, suf], k) => `<div class="in-chip" style="animation-delay:${(reduced ? 0 : 2.75) + k * 0.12}s"><b data-v="${typeof v === 'number' ? v : ''}" data-s="${suf || ''}">${typeof v === 'number' ? 0 : v}</b><span>${t}</span></div>`).join('');
  later(2850, () => box.querySelectorAll('b[data-v]').forEach((b) => {
    if (b.dataset.v === '') return;
    const to = +b.dataset.v, t0 = performance.now(), dur = 1100;
    const step = (t) => {
      const p = Math.min(1, (t - t0) / dur), e = 1 - Math.pow(1 - p, 3);
      b.textContent = new Intl.NumberFormat('en-US').format(Math.round(to * e)) + b.dataset.s;
      if (p < 1 && root.isConnected) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }));
}

/** ميلان الطبقات مع الإصبع/الماوس وحساس الحركة */
function parallax() {
  let raf = 0, tx = 0, ty = 0;
  const set = (x, y) => {
    tx = Math.max(-1, Math.min(1, x)); ty = Math.max(-1, Math.min(1, y));
    if (!raf) raf = requestAnimationFrame(() => { raf = 0; root.style.setProperty('--px', tx.toFixed(3)); root.style.setProperty('--py', ty.toFixed(3)); });
  };
  root.addEventListener('pointermove', (e) => set((e.clientX / innerWidth) * 2 - 1, (e.clientY / innerHeight) * 2 - 1), { passive: true });
  const ori = (e) => { if (e.gamma != null) set(e.gamma / 25, (e.beta - 45) / 25); };
  addEventListener('deviceorientation', ori, { passive: true });
  return () => removeEventListener('deviceorientation', ori);
}

function exit(fastExit = false) {
  if (leaving || !root?.isConnected) return;
  leaving = true;
  timers.forEach(clearTimeout);
  try { sessionStorage.setItem('introShown', '1'); } catch {}
  const c = sealCenter();
  root.classList.add('out');
  const done = () => {
    root.remove();
    // إعادة لون شريط الحالة حسب ثيم التطبيق
    const t = document.documentElement.dataset.theme || 'auto';
    const dark = t === 'dark' || (t === 'auto' && matchMedia('(prefers-color-scheme: dark)').matches);
    window.AndroidSMS?.setStatusBar?.(dark ? 'dark' : 'light');
    window.dispatchEvent(new Event('rasael:intro-done'));
  };
  if (reduced || fastExit) {
    root.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 220, fill: 'forwards' }).onfinish = done;
    return;
  }
  burst(c.x, c.y, 10, 220);
  const R = Math.hypot(Math.max(c.x, innerWidth - c.x), Math.max(c.y, innerHeight - c.y));
  document.getElementById('inSeal').animate([{ transform: 'scale(1)' }, { transform: 'scale(1.12)', offset: 0.3 }, { transform: 'scale(.2)', opacity: 0 }],
    { duration: 650, easing: 'cubic-bezier(.5,0,.3,1)', fill: 'forwards' });
  const a = root.animate([
    { clipPath: `circle(${R}px at ${c.x}px ${c.y}px)` },
    { clipPath: `circle(0px at ${c.x}px ${c.y}px)` },
  ], { duration: 700, delay: 120, easing: 'cubic-bezier(.65,0,.35,1)', fill: 'forwards' });
  a.onfinish = done;
  setTimeout(() => { if (root.isConnected) done(); }, 1400); // احتياط إن لم يدعم الجهاز clip-path
}

function init() {
  if (!root) return;
  if (document.documentElement.classList.contains('no-intro')) { root.remove(); return; }
  window.AndroidSMS?.setStatusBar?.('dark');
  document.getElementById('inGreet').textContent = greeting();
  const stopTilt = parallax();
  later(2700, typeLines);
  stats();
  later(2000, () => { const c = sealCenter(); burst(c.x, c.y, 14, Math.max(150, c.r * 1.6)); });

  root.addEventListener('pointerdown', (e) => {
    lastTouch = Date.now();
    if (e.target.closest('[data-in-go]')) return exit();
    if (e.target.closest('[data-in-skip]')) return exit(true);
    const seal = e.target.closest('#inSeal');
    if (seal) {
      seal.classList.remove('spin'); void seal.offsetWidth; seal.classList.add('spin');
      try { navigator.vibrate?.(18); } catch {}
      const c = sealCenter();
      return burst(c.x, c.y, 12, c.r * 1.7);
    }
    burst(e.clientX, e.clientY, 7, 90);
  });
  root.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === 'Escape') exit(e.key === 'Escape'); });
  root.addEventListener('animationend', (e) => { if (e.animationName === 'in-failsafe') exit(true); });
  // خروج تلقائي بعد اكتمال العرض إن لم يتفاعل المستخدم مؤخرًا
  const auto = () => (Date.now() - lastTouch > 2500 ? exit() : later(1500, auto));
  later(8000, auto);
  window.addEventListener('rasael:intro-done', stopTilt, { once: true });
  setTimeout(() => root.querySelector('[data-in-go]')?.focus({ preventScroll: true }), 3200);
}

init();
