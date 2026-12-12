// شاشة الترحيب — أبو عمر البيك
// الحركة: anime.js (MIT) — خط زمني واحد: رسم الشعار خطًا خطًا، طائرة رسائل تسلّم رسالتها للشعار،
// موجة صدمة وشرارات، كتابة الاسم بالذهب، ثم الترحيب والإحصاءات. والتفاعل: شبكة نجوم تنجذب للإصبع،
// مصباح يكشف الزخرفة، ميلان ثلاثي الأبعاد، ولمس الشعار يقلبه ويطلق الشرارات.
import { animate, createTimeline, stagger, svg, utils, spring as springEase } from '../vendor/anime.esm.min.js';
import * as db from './db.js';

const root = document.getElementById('intro');
const html = document.documentElement;
const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
const lite = () => html.classList.contains('lite') || html.classList.contains('native');
const $ = (s) => root.querySelector(s);
const $$ = (s) => [...root.querySelectorAll(s)];
const LINES = [
  'رسائلك تصل للجميع… بلمسة واحدة',
  'من ملف Excel إلى مئات الرسائل في دقائق',
  'كل رسالة باسم صاحبها، بدقة واحترافية',
  'جاهز لحملتك القادمة؟',
];
const timers = [];
const later = (ms, fn) => timers.push(setTimeout(fn, ms));
let leaving = false, lastTouch = 0, fx = null, tl = null, tapped = false;

/* ═════════ شبكة النجوم والشرارات (Canvas) ═════════ */
class Fx {
  constructor(cv) {
    this.cv = cv; this.ctx = cv.getContext('2d');
    this.dpr = Math.min(lite() ? 1.25 : 2, devicePixelRatio || 1);
    this.pts = []; this.sparks = []; this.touch = null; this.on = true;
    this.resize(); addEventListener('resize', this.resize);
    const n = Math.round(Math.min(90, (innerWidth * innerHeight) / (lite() ? 16000 : 10000)));
    for (let k = 0; k < n; k++) this.pts.push({ x: Math.random() * this.w, y: Math.random() * this.h, vx: (Math.random() - 0.5) * 0.25, vy: (Math.random() - 0.5) * 0.25, r: Math.random() * 1.6 + 0.4, g: Math.random() < 0.35 });
    this.alpha = 0;
    this.loop = this.loop.bind(this); requestAnimationFrame(this.loop);
  }
  resize = () => { this.w = innerWidth; this.h = innerHeight; this.cv.width = this.w * this.dpr; this.cv.height = this.h * this.dpr; };
  burst(x, y, n = 60, power = 7) {
    const cnt = lite() ? Math.round(n * 0.6) : n;
    for (let k = 0; k < cnt; k++) {
      const a = Math.random() * Math.PI * 2, s = power * (0.35 + Math.random() * 0.9);
      this.sparks.push({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, life: 1, d: 0.012 + Math.random() * 0.02, r: Math.random() * 2.2 + 0.8, g: Math.random() < 0.75 });
    }
  }
  loop() {
    if (!this.on) return;
    const { ctx, w, h } = this;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    this.alpha = Math.min(1, this.alpha + 0.02);
    const T = this.touch, P = this.pts, L = 96;
    for (const p of P) {
      if (T) { const dx = T.x - p.x, dy = T.y - p.y, dd = dx * dx + dy * dy; if (dd < 40000) { const f = 0.0009 * (1 - dd / 40000); p.vx += dx * f; p.vy += dy * f; } }
      p.vx *= 0.985; p.vy *= 0.985;
      p.vx += (Math.random() - 0.5) * 0.02; p.vy += (Math.random() - 0.5) * 0.02;
      p.x += p.vx; p.y += p.vy;
      if (p.x < -10) p.x = w + 10; else if (p.x > w + 10) p.x = -10;
      if (p.y < -10) p.y = h + 10; else if (p.y > h + 10) p.y = -10;
    }
    ctx.lineWidth = 0.6;
    for (let i = 0; i < P.length; i++) {
      const a = P[i];
      for (let j = i + 1; j < P.length; j++) {
        const b = P[j], dx = a.x - b.x, dy = a.y - b.y, dd = dx * dx + dy * dy;
        if (dd < L * L) { ctx.strokeStyle = `rgba(244,201,93,${(1 - Math.sqrt(dd) / L) * 0.22 * this.alpha})`; ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke(); }
      }
    }
    for (const p of P) { ctx.fillStyle = p.g ? `rgba(255,225,140,${0.85 * this.alpha})` : `rgba(140,255,230,${0.6 * this.alpha})`; ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, 6.283); ctx.fill(); }
    if (T) {
      for (const p of P) { const dx = T.x - p.x, dy = T.y - p.y, dd = dx * dx + dy * dy; if (dd < 18000) { ctx.strokeStyle = `rgba(255,241,193,${(1 - dd / 18000) * 0.5})`; ctx.beginPath(); ctx.moveTo(T.x, T.y); ctx.lineTo(p.x, p.y); ctx.stroke(); } }
    }
    const S = this.sparks;
    for (let k = S.length - 1; k >= 0; k--) {
      const s = S[k];
      s.vx *= 0.95; s.vy = s.vy * 0.95 + 0.06; s.x += s.vx; s.y += s.vy; s.life -= s.d;
      if (s.life <= 0) { S.splice(k, 1); continue; }
      ctx.fillStyle = s.g ? `rgba(255,214,110,${s.life})` : `rgba(120,255,225,${s.life})`;
      ctx.beginPath(); ctx.arc(s.x, s.y, s.r * (0.6 + s.life * 0.6), 0, 6.283); ctx.fill();
    }
    requestAnimationFrame(this.loop);
  }
  stop() { this.on = false; removeEventListener('resize', this.resize); }
}

/* ═════════ أدوات ═════════ */
const greeting = () => { const h = new Date().getHours(); return h >= 4 && h < 12 ? 'صباح الخير ☀️ حيّاك الله' : h < 17 && h >= 12 ? 'نهارك سعيد، حيّاك الله' : 'مساء الخير 🌙 حيّاك الله'; };
const center = (el) => { const r = el.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2, r: r.width / 2 }; };

/** مسار الطائرة: من أسفل الشاشة، لفّة حول الشعار، ثم تدخل في قلبه */
function flightPath() {
  const c = center($('#inEmblem')), W = innerWidth, H = innerHeight, R = c.r * 1.25;
  const f = (n) => n.toFixed(1);
  return `M${f(-40)} ${f(H * 0.92)} C${f(W * 0.25)} ${f(H * 0.85)} ${f(W * 0.05)} ${f(c.y + R * 1.1)} ${f(c.x - R)} ${f(c.y + R * 0.2)}`
    + ` S${f(c.x - R * 0.3)} ${f(c.y - R * 1.25)} ${f(c.x + R * 0.6)} ${f(c.y - R * 0.9)}`
    + ` S${f(c.x + R * 1.25)} ${f(c.y + R * 0.4)} ${f(c.x + R * 0.3)} ${f(c.y + R * 0.75)}`
    + ` S${f(c.x - R * 0.2)} ${f(c.y + R * 0.1)} ${f(c.x)} ${f(c.y)}`;
}

function typeLines() {
  const el = $('#inSub'); let li = 0;
  const type = (t, i = 0) => { if (!root.isConnected) return; el.innerHTML = `${t.slice(0, i)}<span class="caret"></span>`; if (i < t.length) return later(36, () => type(t, i + 1)); later(1800, () => erase(t, t.length)); };
  const erase = (t, i) => { if (!root.isConnected) return; el.innerHTML = `${t.slice(0, i)}<span class="caret"></span>`; if (i > 0) return later(13, () => erase(t, i - 1)); li = (li + 1) % LINES.length; later(220, () => type(LINES[li])); };
  type(LINES[0]);
}

async function fillStats() {
  let list = [];
  try { list = await db.all('campaigns'); } catch {}
  const sent = list.reduce((a, c) => a + (c.counts?.sent || 0) + (c.counts?.delivered || 0), 0);
  const failed = list.reduce((a, c) => a + (c.counts?.failed || 0), 0);
  const chips = list.length
    ? [[list.length, 'حملة'], [sent, 'رسالة وصلت'], [sent + failed ? Math.round((sent / (sent + failed)) * 100) : 100, 'نسبة النجاح', '%']]
    : [['Excel', 'ارفع ملفك'], ['SIM', 'من شريحتك'], ['∞', 'رسائل مخصصة']];
  $('#inStats').innerHTML = chips.map(([v, t, suf]) => `<div class="in-chip"><b ${typeof v === 'number' ? `data-v="${v}" data-s="${suf || ''}"` : ''}>${typeof v === 'number' ? 0 : v}</b><span>${t}</span></div>`).join('');
}
function countUp() {
  $$('.in-chip b[data-v]').forEach((b) => {
    const o = { v: 0 };
    animate(o, { v: +b.dataset.v, duration: 1300, ease: 'outExpo', onUpdate: () => { b.textContent = new Intl.NumberFormat('en-US').format(Math.round(o.v)) + b.dataset.s; } });
  });
}

/** لحظة التسليم: موجة صدمة + شرارات + اهتزاز */
function impact(power = 1) {
  const c = center($('#inEmblem'));
  fx?.burst(c.x, c.y, Math.round(70 * power), 7 * power);
  animate($$('.in-shock'), { scale: [0.7, 1.9], opacity: [0.95, 0], duration: 1100, delay: stagger(140), ease: 'outExpo' });
  animate('.in-glow', { opacity: [1, 0.75], scale: [1.25, 1], duration: 900, ease: 'outQuad' });
  if (tapped) try { navigator.vibrate?.(power > 1 ? [12, 40, 18] : 15); } catch {}
}

/* ═════════ الخط الزمني ═════════ */
function build() {
  const trail = $('#inTrail');
  trail.setAttribute('d', flightPath());
  const D = (sel) => svg.createDrawable(root.querySelectorAll(sel));
  const ring1 = D('.em .ring1'), ring2 = D('.em .ring2'), stars = D('.em .st'), rim = D('.em .rim'), lines = D('.em .ln'), path = D('#inTrail');
  utils.set([...ring1, ...ring2, ...stars, ...rim, ...lines, ...path], { draw: '0 0' });
  utils.set('#inPlane', { opacity: 0 });
  const mp = svg.createMotionPath('#inTrail');
  const spring = springEase({ stiffness: 170, damping: 11 });

  tl = createTimeline({ defaults: { ease: 'inOutQuart' }, autoplay: false });
  tl.add('.in-skip, .in-foot', { opacity: [0, 1], duration: 600, ease: 'outQuad' }, 300)
    .add(ring1, { draw: ['0 0', '0 1'], duration: 1100 }, 100)
    .add(ring2, { draw: ['0 0', '0 1'], duration: 900 }, 350)
    .add('.em .em-ticks', { opacity: [0, 0.8], duration: 700, ease: 'outQuad' }, 700)
    .add(stars, { draw: ['0 0', '0 1'], duration: 1200, delay: stagger(160) }, 400)
    // الطائرة ترسم مسارها وتلف حول الشعار ثم تدخل في قلبه
    .add('#inPlane', { opacity: [0, 1], duration: 200, ease: 'linear' }, 300)
    .add('#inPlane', { ...mp, duration: 1750, ease: 'inOutSine' }, 300)
    .add(path, { draw: ['0 0', '0 1'], duration: 1750, ease: 'inOutSine' }, 300)
    .add(path, { draw: '1 1', duration: 600, ease: 'inQuad' }, 1650)
    .add('#inPlane', { scale: [1, 0], opacity: 0, duration: 260, ease: 'inQuad' }, 1900)
    // رسم الشعار خطًا خطًا
    .add(lines, { draw: ['0 0', '0 1'], duration: 1250, delay: stagger(110), ease: 'inOutSine' }, 600)
    .add(rim, { draw: ['0 0', '0 1'], duration: 1100 }, 700)
    .call(() => impact(1), 2050)
    .add('.em .fl', { opacity: [0, 1], duration: 650, delay: stagger(70), ease: 'outQuad' }, 2000)
    .add('.em .ln', { opacity: [1, 0], duration: 700, ease: 'outQuad' }, 2350)
    .add('.em .em-crown', { translateY: [-90, 0], scale: [1.5, 1], duration: 1100, ease: spring }, 2100)
    .add('.em .em-sheen', { translateX: [-160, 360], duration: 1100, ease: 'inOutSine' }, 2400)
    // الاسم بالذهب
    .add('#inGreet', { opacity: [0, 1], translateY: [14, 0], duration: 700, ease: 'outExpo' }, 2300)
    .add('#inName .nl', { strokeDashoffset: [1600, 0], duration: 1500, ease: 'inOutSine' }, 2400)
    .add('#inName .nf', { opacity: [0, 1], duration: 800, ease: 'outQuad' }, 3300)
    .add('#inName .nl', { opacity: [1, 0], duration: 600 }, 3700)
    .add('#inName .nm-shine', { translateX: [0, 900], duration: 1300, ease: 'inOutSine' }, 3700)
    .add('#inSub', { opacity: [0, 1], duration: 500, ease: 'outQuad' }, 3500)
    .call(() => typeLines(), 3600)
    .add('.in-chip', { opacity: [0, 1], translateY: [24, 0], scale: [0.9, 1], duration: 900, delay: stagger(110), ease: spring }, 3700)
    .call(() => countUp(), 3800)
    .add('.in-go', { opacity: [0, 1], scale: [0.6, 1], duration: 1000, ease: spring }, 4000);
  return tl;
}

/* ═════════ التفاعل ═════════ */
function interact() {
  let raf = 0, tx = 0, ty = 0, mx = 0, my = 0;
  const apply = () => { raf = 0; root.style.setProperty('--px', tx.toFixed(3)); root.style.setProperty('--py', ty.toFixed(3)); root.style.setProperty('--mx', mx + 'px'); root.style.setProperty('--my', my + 'px'); };
  const tilt = (x, y) => { tx = Math.max(-1, Math.min(1, x)); ty = Math.max(-1, Math.min(1, y)); if (!raf) raf = requestAnimationFrame(apply); };
  const move = (e) => {
    lastTouch = Date.now(); mx = Math.round(e.clientX); my = Math.round(e.clientY);
    tilt((e.clientX / innerWidth) * 2 - 1, (e.clientY / innerHeight) * 2 - 1);
    if (fx && (e.pointerType !== 'mouse' || e.buttons)) fx.touch = { x: e.clientX, y: e.clientY };
  };
  root.addEventListener('pointermove', move, { passive: true });
  root.addEventListener('pointerdown', (e) => {
    tapped = true; move(e); root.classList.add('lit');
    if (e.target.closest('[data-in-go]')) return exit();
    if (e.target.closest('[data-in-skip]')) return exit(true);
    if (e.target.closest('#inEmblem')) {
      animate('.em', { rotateY: '+=360', duration: 1400, ease: springEase({ stiffness: 90, damping: 12 }) });
      return impact(1.3);
    }
    fx?.burst(e.clientX, e.clientY, 22, 4);
  });
  const up = () => { if (fx) fx.touch = null; root.classList.remove('lit'); };
  root.addEventListener('pointerup', up); root.addEventListener('pointercancel', up); root.addEventListener('pointerleave', up);
  root.addEventListener('mousemove', () => root.classList.add('lit'), { once: true });
  const ori = (e) => { if (e.gamma != null && Date.now() - lastTouch > 1500) tilt(e.gamma / 22, (e.beta - 45) / 22); };
  addEventListener('deviceorientation', ori, { passive: true });
  root.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === 'Escape') exit(e.key === 'Escape'); });
  return () => removeEventListener('deviceorientation', ori);
}

/* ═════════ الخروج: الشعار يقترب نحوك وتنفتح الشاشة ═════════ */
function exit(quick = false) {
  if (leaving || !root?.isConnected) return;
  leaving = true;
  timers.forEach(clearTimeout);
  try { sessionStorage.setItem('introShown', '1'); } catch {}
  root.style.pointerEvents = 'none';
  const done = () => {
    if (!root.isConnected) return;
    tl?.pause(); fx?.stop(); root.remove();
    const t = html.dataset.theme || 'auto';
    const dark = t === 'dark' || (t === 'auto' && matchMedia('(prefers-color-scheme: dark)').matches);
    window.AndroidSMS?.setStatusBar?.(dark ? 'dark' : 'light');
    window.dispatchEvent(new Event('rasael:intro-done'));
  };
  if (quick || reduced) { animate(root, { opacity: 0, duration: 260, ease: 'outQuad', onComplete: done }); return; }
  impact(0.8);
  animate('.in-stage > :not(.in-emblem), .in-foot, .in-skip, #inFx', { opacity: 0, translateY: 20, duration: 380, ease: 'inQuad' });
  animate('#inEmblem', { scale: [1, 1.12, 7], opacity: [1, 1, 0], duration: 900, ease: 'inExpo' });
  animate(root, { opacity: 0, duration: 420, delay: 520, ease: 'outQuad', onComplete: done });
  setTimeout(done, 1600);
}

/* ═════════ البدء ═════════ */
async function init() {
  if (!root) return;
  if (html.classList.contains('no-intro')) { root.remove(); return; }
  window.AndroidSMS?.setStatusBar?.('dark');
  $('#inGreet').textContent = greeting();
  $('#inYear').textContent = new Date().getFullYear();
  await Promise.race([document.fonts?.load('700 60px "Aref Ruqaa"'), new Promise((r) => setTimeout(r, 700))]).catch(() => {});
  await fillStats();
  fx = new Fx($('#inFx'));
  const c = center($('#inEmblem'));
  root.style.setProperty('--mx', c.x + 'px'); root.style.setProperty('--my', c.y + 'px');
  build();
  root.classList.add('run');
  if (reduced) { tl.seek(tl.duration); typeLines(); countUp(); } else tl.play();
  const stopTilt = interact();
  window.addEventListener('rasael:intro-done', stopTilt, { once: true });
  // لمعة دورية على الدرع والاسم
  later(5200, function shine() {
    if (!root.isConnected || leaving) return;
    animate('.em .em-sheen', { translateX: [-160, 360], duration: 1200, ease: 'inOutSine' });
    animate('#inName .nm-shine', { translateX: [0, 900], duration: 1400, delay: 300, ease: 'inOutSine' });
    later(4200, shine);
  });
  // خروج تلقائي إن لم يتفاعل المستخدم
  const auto = () => (Date.now() - lastTouch > 3000 ? exit() : later(1500, auto));
  later(9500, auto);
}

init().catch((e) => { console.warn('intro', e); try { root?.classList.add('run'); exit(true); } catch {} });
