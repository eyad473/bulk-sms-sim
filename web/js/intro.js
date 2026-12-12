// شاشة الترحيب — أبو عمر البيك
// الحركة: anime.js (MIT). القصة: طائرة رسائل تصل لفقاعة الرسالة في المنتصف، تُكتب الرسالة (نقاط الكتابة)،
// ثم تنطلق لكل المستلمين حول الدائرة وكل مستلم يضيء بعلامة التسليم — هذا هو الإرسال الجماعي.
// الاسم: جزيئات ذهبية تنسكب من الفقاعة وتكتبه من اليمين لليسار، ولمسه يبعثرها ثم تعود بنابض.
// التفاعل: شبكة نجوم تنجذب للإصبع، زخرفة تتوهج تحت اللمس، ميلان ثلاثي الأبعاد، لمس الشعار يعيد البث،
// والدخول بالسحب (أو اللمس) على شريط الدخول.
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
let leaving = false, lastTouch = 0, fx = null, nm = null, tl = null, tapped = false;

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

/* ═════════ الاسم: جزيئات ذهبية تنسكب من فقاعة الرسالة وتكتب «أبو عمر البيك» ═════════
   كل جزيء يطير على منحنى خاص به إلى نقطة من حروف الاسم، بالترتيب من اليمين لليسار (اتجاه الكتابة العربية)،
   والنص الحقيقي يتكشّف خلفها. لمس الاسم يبعثر الجزيئات ثم تعود بنابض فيزيائي لمكانها. */
class NameFx {
  constructor(cv, txt) {
    this.cv = cv; this.ctx = cv.getContext('2d'); this.txt = txt;
    this.dpr = Math.min(lite() ? 1 : 2, devicePixelRatio || 1);
    this.P = []; this.mode = 'idle'; this.alpha = 1; this.raf = 0; this.touch = null;
    this.tick = this.tick.bind(this);
    this.resize(); addEventListener('resize', this.resize);
  }
  resize = () => { this.w = innerWidth; this.h = innerHeight; this.cv.width = this.w * this.dpr; this.cv.height = this.h * this.dpr; if (this.mode === 'idle') this.sample(); };
  /** يرسم الاسم بنفس خط ومكان النص الحقيقي على لوحة مخفية ويأخذ نقاطه */
  sample() {
    const r = this.txt.getBoundingClientRect(), cs = getComputedStyle(this.txt);
    if (!r.width) return;
    const off = document.createElement('canvas'), W = Math.ceil(r.width), H = Math.ceil(r.height);
    off.width = W; off.height = H;
    const c = off.getContext('2d', { willReadFrequently: true });
    c.font = `${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`; c.direction = 'rtl'; c.textAlign = 'center'; c.textBaseline = 'alphabetic';
    const m = c.measureText(this.txt.textContent);
    const fa = m.fontBoundingBoxAscent ?? m.actualBoundingBoxAscent, fd = m.fontBoundingBoxDescent ?? m.actualBoundingBoxDescent;
    const lh = parseFloat(cs.lineHeight) || H;
    c.fillStyle = '#000'; c.fillText(this.txt.textContent, W / 2, (lh - (fa + fd)) / 2 + fa);
    const d = c.getImageData(0, 0, W, H).data, step = lite() ? 3 : 2.1, pts = [];
    for (let y = 0; y < H; y += step) for (let x = 0; x < W; x += step) if (d[((y | 0) * W + (x | 0)) * 4 + 3] > 140) pts.push([r.left + x, r.top + y, y / H]);
    this.box = r; this.T = pts; this.sz = step + 0.3;
  }
  /** المشهد الأول: الانسكاب من الفقاعة. onReveal(t0, span) لمزامنة تكشّف النص */
  pour(src, dur = 1500) {
    this.sample(); if (!this.T?.length) return 0;
    const { box } = this, now = performance.now();
    this.P = this.T.map(([tx, ty, v]) => {
      const sx = src.x + (Math.random() - 0.5) * src.w, sy = src.y + (Math.random() - 0.5) * src.h;
      const mx = (sx + tx) / 2, my = (sy + ty) / 2, side = (Math.random() - 0.5) * 2;
      const order = (box.right - tx) / box.width; // يمين → يسار
      return { tx, ty, v, sx, sy, cx: mx + side * 140 + (tx - box.left - box.width / 2) * 0.35, cy: my - 40 + Math.random() * 60,
        t0: now + order * dur * 0.55 + Math.random() * 180, d: dur * (0.5 + Math.random() * 0.25), x: sx, y: sy, vx: 0, vy: 0, land: 0 };
    });
    this.mode = 'fly'; this.alpha = 1; this.start();
    return dur * 0.55 + dur * 0.5; // تقريبًا متى يصل نصفها
  }
  /** المشهد التفاعلي: انفجار من نقطة اللمس ثم عودة بنابض */
  scatter(x, y) {
    if (this.mode === 'fly') return false;
    if (!this.T?.length) this.sample();
    if (this.mode !== 'phys') this.P = this.T.map(([tx, ty, v]) => ({ tx, ty, v, x: tx, y: ty, vx: 0, vy: 0 }));
    for (const p of this.P) {
      const dx = p.x - x, dy = p.y - y, dist = Math.hypot(dx, dy) || 1, f = (14 + Math.random() * 10) * Math.max(0.25, 1 - dist / 380);
      p.vx += (dx / dist) * f + (Math.random() - 0.5) * 4; p.vy += (dy / dist) * f - Math.random() * 4;
    }
    this.mode = 'phys'; this.alpha = 1; this.calm = 0; this.start();
    return true;
  }
  start() { if (!this.raf) this.raf = requestAnimationFrame(this.tick); }
  tick(now) {
    this.raf = 0;
    const { ctx, P } = this;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0); ctx.clearRect(0, 0, this.w, this.h);
    if (this.mode === 'idle' || !P.length) return;
    if (!lite()) ctx.globalCompositeOperation = 'lighter';
    const B = [new Path2D(), new Path2D(), new Path2D()], F = [new Path2D(), new Path2D(), new Path2D()];
    let alive = 0, energy = 0;
    if (this.mode === 'fly') {
      for (const p of P) {
        const k = (now - p.t0) / p.d;
        if (k <= 0) { alive++; continue; }
        const b = p.v < 0.4 ? 0 : p.v < 0.72 ? 1 : 2;
        if (k >= 1) { p.land = p.land || now; const age = now - p.land; if (age < 800) { alive++; F[age < 160 ? 0 : b].rect(p.tx - 1.2, p.ty - 1.2, this.sz, this.sz); } continue; }
        alive++;
        const e = 1 - Math.pow(1 - k, 3), e0 = Math.max(0, 1 - Math.pow(1 - Math.max(0, k - 0.07), 3));
        const q = (t, a, c, z) => (1 - t) * (1 - t) * a + 2 * (1 - t) * t * c + t * t * z;
        const x = q(e, p.sx, p.cx, p.tx), y = q(e, p.sy, p.cy, p.ty);
        B[b].moveTo(q(e0, p.sx, p.cx, p.tx), q(e0, p.sy, p.cy, p.ty)); B[b].lineTo(x, y);
      }
      if (!alive) this.mode = 'idle';
    } else {
      const T = this.touch;
      for (const p of P) {
        if (T) { const dx = p.x - T.x, dy = p.y - T.y, dd = dx * dx + dy * dy; if (dd < 4900) { const f = 1.6 * (1 - dd / 4900); const dist = Math.sqrt(dd) || 1; p.vx += (dx / dist) * f; p.vy += (dy / dist) * f; } }
        p.vx = (p.vx + (p.tx - p.x) * 0.045) * 0.86; p.vy = (p.vy + (p.ty - p.y) * 0.045) * 0.86;
        const ox = p.x, oy = p.y; p.x += p.vx; p.y += p.vy;
        energy += p.vx * p.vx + p.vy * p.vy;
        const b = p.v < 0.4 ? 0 : p.v < 0.72 ? 1 : 2;
        if (Math.abs(p.vx) + Math.abs(p.vy) > 1.2) { B[b].moveTo(ox, oy); B[b].lineTo(p.x, p.y); } else F[b].rect(p.x - 1.2, p.y - 1.2, this.sz, this.sz);
      }
      energy /= P.length;
      if (energy < 0.02 && !T) {
        if (!this.calm) { this.calm = now; this.onSettle?.(); }
        this.alpha = Math.max(0, 1 - (now - this.calm) / 500);
        if (this.alpha <= 0) this.mode = 'idle';
      }
    }
    const C = ['255,246,214', '247,210,119', '214,150,40'];
    ctx.globalAlpha = this.alpha; ctx.lineWidth = lite() ? 2 : 1.8;
    for (let i = 0; i < 3; i++) { ctx.strokeStyle = ctx.fillStyle = `rgb(${C[i]})`; ctx.stroke(B[i]); ctx.fill(F[i]); }
    ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';
    if (this.mode !== 'idle') this.start(); else ctx.clearRect(0, 0, this.w, this.h);
  }
  stop() { cancelAnimationFrame(this.raf); this.mode = 'idle'; removeEventListener('resize', this.resize); }
}

/* ═════════ أدوات ═════════ */
const greeting = () => { const h = new Date().getHours(); return h >= 4 && h < 12 ? 'صباح الخير، حيّاك الله' : h < 17 && h >= 12 ? 'نهارك سعيد، حيّاك الله' : 'مساء الخير، حيّاك الله'; };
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

/** بث الرسالة لكل المستلمين: كل نبضة تمشي على شعاعها، وعند وصولها يضيء المستلم بعلامة التسليم */
function broadcast(delay = 0, reset = true) {
  const spokes = $$('.em .spoke'), pulses = $$('.em .pulse'), nodes = $$('.em .node'), cnt = $('#emCount');
  if (reset) { nodes.forEach((n) => n.classList.remove('ok')); cnt.textContent = '0'; }
  let got = reset ? 0 : nodes.length;
  const D = svg.createDrawable(spokes);
  utils.set(D, { draw: '0 0' });
  animate(D, { draw: ['0 0', '0 1', '1 1'], duration: 1000, delay: stagger(70, { start: delay }), ease: 'inOutSine' });
  pulses.forEach((p, k) => {
    const mp = svg.createMotionPath(spokes[k]);
    utils.set(p, { opacity: 0 });
    animate(p, { ...mp, duration: 640, delay: delay + k * 70 + 120, ease: 'inQuad',
      onBegin: () => utils.set(p, { opacity: 1 }),
      onComplete: () => {
        utils.set(p, { opacity: 0 });
        if (!root.isConnected) return;
        nodes[k].classList.add('ok'); if (reset) { got++; cnt.textContent = String(got); }
        animate(nodes[k].querySelector('.node-in'), { scale: [1.45, 1], duration: 700, ease: springEase({ stiffness: 260, damping: 10 }) });
        const r = nodes[k].getBoundingClientRect(); fx?.burst(r.left + r.width / 2, r.top + r.height / 2, 9, 2.6);
      } });
  });
}

/** يتحكم بتكشّف النص الحقيقي (قناع من اليمين لليسار) */
function reveal(to, duration, delay = 0, ease = 'inOutSine') {
  const el = $('#inName .nm-txt'), o = { v: +el.style.getPropertyValue('--rv') || 0 };
  return animate(o, { v: to, duration, delay, ease, onUpdate: () => el.style.setProperty('--rv', o.v.toFixed(4)) });
}
function nameShine() {
  const el = $('#inName .nm-txt'); el.classList.remove('shine'); void el.offsetWidth; el.classList.add('shine');
}
/** المشهد الكامل للاسم */
function writeName() {
  const b = $('.em .bubble-bg').getBoundingClientRect();
  nm.pour({ x: b.left + b.width / 2, y: b.top + b.height / 2, w: b.width * 0.7, h: b.height * 0.5 }, 1600);
  reveal(1, 1350, 850, 'inOutSine');
  later(2100, () => {
    animate('#inName .nm-rule', { scaleX: [0, 1], duration: 1100, ease: 'outExpo' });
    animate('#inName .nm-rule b', { scale: [0, 1], rotate: [0, 45], duration: 900, ease: springEase({ stiffness: 200, damping: 11 }) });
    nameShine();
  });
}

/* ═════════ الخط الزمني ═════════ */
function build() {
  const trail = $('#inTrail');
  trail.setAttribute('d', flightPath());
  const D = (sel) => svg.createDrawable(root.querySelectorAll(sel));
  const ring1 = D('.em .ring1'), orbit = D('.em .orbit'), rim = D('.em .rim'), checks = D('.em .ck'), path = D('#inTrail');
  utils.set([...ring1, ...orbit, ...rim, ...checks, ...path, ...D('.em .spoke')], { draw: '0 0' });
  const mp = svg.createMotionPath('#inTrail');
  const spring = springEase({ stiffness: 170, damping: 12 });

  tl = createTimeline({ defaults: { ease: 'inOutQuart' }, autoplay: false });
  tl.add('.in-skip, .in-foot', { opacity: [0, 1], duration: 600, ease: 'outQuad' }, 300)
    // القرص الخارجي
    .add(ring1, { draw: ['0 0', '0 1'], duration: 1100 }, 100)
    .add('.em .em-ticks', { opacity: [0, 0.8], duration: 700, ease: 'outQuad' }, 600)
    .add(orbit, { draw: ['0 0', '0 1'], duration: 1200 }, 350)
    // المستلمون يظهرون حول المدار
    .add('.em .node-in', { opacity: [0, 1], scale: [0, 1], duration: 900, delay: stagger(70), ease: spring }, 700)
    // الطائرة ترسم مسارها وتدخل في قلب الفقاعة
    .add('#inPlane', { opacity: [0, 1], duration: 200, ease: 'linear' }, 300)
    .add('#inPlane', { ...mp, duration: 1750, ease: 'inOutSine' }, 300)
    .add(path, { draw: ['0 0', '0 1'], duration: 1750, ease: 'inOutSine' }, 300)
    .add(path, { draw: '1 1', duration: 600, ease: 'inQuad' }, 1650)
    .add('#inPlane', { scale: [1, 0], opacity: 0, duration: 260, ease: 'inQuad' }, 1900)
    // فقاعة الرسالة
    .add(rim, { draw: ['0 0', '0 1'], duration: 1300, ease: 'inOutSine' }, 650)
    .call(() => impact(1), 2050)
    .add('.em .bubble-bg', { opacity: [0, 1], duration: 600, ease: 'outQuad' }, 1950)
    .add('.em .em-sheen', { translateX: [-160, 360], duration: 1000, ease: 'inOutSine' }, 2200)
    // نقاط الكتابة: الرسالة تُكتب
    .add('.em .dots circle', { opacity: [0, 1], scale: [0, 1], duration: 400, delay: stagger(90), ease: 'outBack' }, 2150)
    .add('.em .dots circle', { translateY: [0, -9, 0], duration: 520, delay: stagger(120), ease: 'inOutSine' }, 2500)
    .add('.em .dots circle', { translateY: [0, -9, 0], duration: 520, delay: stagger(120), ease: 'inOutSine' }, 3000)
    .add('.em .dots circle', { opacity: 0, scale: 0.3, duration: 260, delay: stagger(50), ease: 'inQuad' }, 3550)
    // أُرسلت: علامة التسليم المزدوجة + البث لكل المستلمين
    .add(checks, { draw: ['0 0', '0 1'], duration: 500, delay: stagger(160), ease: 'outQuad' }, 3700)
    .call(() => broadcast(0), 3750)
    .add('.em .em-count', { opacity: [0, 1], duration: 500 }, 3800)
    // الاسم
    .add('#inGreet', { opacity: [0, 1], translateY: [14, 0], duration: 700, ease: 'outExpo' }, 2300)
    .call(() => writeName(), 2150)
    .add('#inSub', { opacity: [0, 1], duration: 500, ease: 'outQuad' }, 3500)
    .call(() => typeLines(), 3600)
    .add('.in-chip', { opacity: [0, 1], translateY: [24, 0], scale: [0.9, 1], duration: 900, delay: stagger(110), ease: spring }, 3900)
    .call(() => countUp(), 4000)
    .add('.in-slide', { opacity: [0, 1], translateY: [20, 0], duration: 900, ease: spring }, 4200)
    .add('.sl-knob svg', { translateX: [0, -8, 0, -8, 0], duration: 1100, ease: 'inOutSine' }, 5000);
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
    if (nm?.touch) nm.touch = { x: e.clientX, y: e.clientY };
  };
  root.addEventListener('pointermove', move, { passive: true });
  root.addEventListener('pointerdown', (e) => {
    tapped = true; move(e); root.classList.add('lit');
    if (e.target.closest('[data-in-skip]')) return exit(true);
    if (e.target.closest('#inSlide')) return;
    if (e.target.closest('#inName') && nm?.scatter(e.clientX, e.clientY)) {
      nm.touch = { x: e.clientX, y: e.clientY };
      animate('#inName .nm-txt', { opacity: 0, duration: 90, ease: 'linear' });
      nm.onSettle = () => { animate('#inName .nm-txt', { opacity: [0, 1], duration: 420, ease: 'outQuad' }); later(250, nameShine); };
      if (tapped) try { navigator.vibrate?.(10); } catch {}
      return;
    }
    if (e.target.closest('#inEmblem')) {
      animate('.em', { rotateY: '+=360', duration: 1400, ease: springEase({ stiffness: 90, damping: 12 }) });
      impact(1.3);
      return broadcast(250);
    }
    fx?.burst(e.clientX, e.clientY, 22, 4);
  });
  const up = () => { if (fx) fx.touch = null; if (nm) nm.touch = null; root.classList.remove('lit'); };
  root.addEventListener('pointerup', up); root.addEventListener('pointercancel', up); root.addEventListener('pointerleave', up);
  root.addEventListener('mousemove', () => root.classList.add('lit'), { once: true });
  const ori = (e) => { if (e.gamma != null && Date.now() - lastTouch > 1500) tilt(e.gamma / 22, (e.beta - 45) / 22); };
  addEventListener('deviceorientation', ori, { passive: true });
  root.addEventListener('keydown', (e) => { if (e.key === 'Escape') exit(true); });
  slider();
  return () => removeEventListener('deviceorientation', ori);
}

/** شريط «اسحب للدخول»: سحب للنهاية يدخل، والإفلات قبلها يرجع بنابض. لمسة بلا سحب تكمل السحب تلقائيًا */
function slider() {
  const el = $('#inSlide'), knob = el.querySelector('.sl-knob');
  const st = { p: 0 };
  const set = (p) => { st.p = Math.max(0, Math.min(1, p)); el.style.setProperty('--p', st.p.toFixed(4)); };
  let x0 = 0, p0 = 0, moved = false, run = null, active = false;
  const finish = () => { run?.pause(); run = animate(st, { p: 1, duration: 320, ease: 'outQuad', onUpdate: () => set(st.p), onComplete: () => exit() }); };
  el.addEventListener('pointerdown', (e) => {
    e.preventDefault(); run?.pause(); active = true; moved = false; x0 = e.clientX; p0 = st.p; el.classList.add('drag'); lastTouch = Date.now();
    try { el.setPointerCapture(e.pointerId); } catch {}
  });
  el.addEventListener('pointermove', (e) => {
    if (!active) return;
    const w = el.clientWidth - knob.offsetWidth - 6, dx = x0 - e.clientX; // نحو اليسار (اتجاه القراءة العربية)
    if (Math.abs(dx) > 4) moved = true;
    set(p0 + dx / w); lastTouch = Date.now();
    if (st.p >= 0.98) { active = false; el.classList.remove('drag'); finish(); }
  });
  const end = () => {
    if (!active) return;
    active = false; el.classList.remove('drag');
    if (!moved || st.p > 0.6) return finish();
    run = animate(st, { p: 0, duration: 700, ease: springEase({ stiffness: 220, damping: 14 }), onUpdate: () => set(st.p) });
  };
  el.addEventListener('pointerup', end); el.addEventListener('pointercancel', end);
  el.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); finish(); } });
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
    tl?.pause(); fx?.stop(); nm?.stop(); root.remove();
    const t = html.dataset.theme || 'auto';
    const dark = t === 'dark' || (t === 'auto' && matchMedia('(prefers-color-scheme: dark)').matches);
    window.AndroidSMS?.setStatusBar?.(dark ? 'dark' : 'light');
    window.dispatchEvent(new Event('rasael:intro-done'));
  };
  if (quick || reduced) { animate(root, { opacity: 0, duration: 260, ease: 'outQuad', onComplete: done }); return; }
  impact(0.8);
  animate('.in-stage > :not(.in-emblem), .in-foot, .in-skip, #inFx, #nmFx', { opacity: 0, translateY: 20, duration: 380, ease: 'inQuad' });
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
  await Promise.race([document.fonts?.load('700 60px "IBM Plex Sans Arabic"'), new Promise((r) => setTimeout(r, 600))]).catch(() => {});
  await fillStats();
  fx = new Fx($('#inFx'));
  nm = new NameFx($('#nmFx'), $('#inName .nm-txt'));
  const c = center($('#inEmblem'));
  root.style.setProperty('--mx', c.x + 'px'); root.style.setProperty('--my', c.y + 'px');
  build();
  root.classList.add('run');
  if (reduced) { tl.seek(tl.duration); $('#inName .nm-txt').style.setProperty('--rv', '1'); utils.set('#inName .nm-rule', { scaleX: 1 }); typeLines(); countUp(); broadcast(0); } else tl.play();
  const stopTilt = interact();
  window.addEventListener('rasael:intro-done', stopTilt, { once: true });
  // لمعة دورية على الدرع والاسم
  later(5200, function shine() {
    if (!root.isConnected || leaving) return;
    animate('.em .em-sheen', { translateX: [-160, 360], duration: 1200, ease: 'inOutSine' });
    if (Date.now() - lastTouch > 2500) broadcast(200, false);
    if (nm?.mode === 'idle') later(300, nameShine);
    later(4200, shine);
  });
  // خروج تلقائي إن لم يتفاعل المستخدم
  const auto = () => (Date.now() - lastTouch > 3000 ? exit() : later(1500, auto));
  later(9500, auto);
}

init().catch((e) => { console.warn('intro', e); try { root?.classList.add('run'); exit(true); } catch {} });
