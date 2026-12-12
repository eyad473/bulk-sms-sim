// رسائل — نقطة الدخول: التوجيه، التنقل، المزامنة، PWA
import './intro.js'; // شاشة الترحيب أولًا
import { $, $$, icon, initRipple, transition, closeTopModal, toast, esc } from './ui.js';
import { loadSettings, applyTheme, S, APK_URL } from './state.js';
import { isNative, bridge } from './bridge.js';
import { syncAll } from './campaign.js';
import * as home from './screens/home.js';
import * as wizard from './screens/wizard.js';
import * as live from './screens/live.js';
import * as historyScr from './screens/history.js';
import * as library from './screens/library.js';
import * as settings from './screens/settings.js';

const NAV = [
  { r: 'home', t: 'الرئيسية', i: 'home' },
  { r: 'history', t: 'السجل', i: 'history' },
  { r: 'new', t: 'حملة جديدة', i: 'plus', fab: true },
  { r: 'library', t: 'القوالب', i: 'templates' },
  { r: 'settings', t: 'الإعدادات', i: 'settings' },
];
const ROUTES = { home, new: wizard, live, history: historyScr, library, settings };

let current = null;
let unmount = null;

function renderNav() {
  $('#bottomNav').innerHTML = NAV.map((n) => n.fab
    ? `<a href="#/${n.r}" data-r="${n.r}" class="fab" aria-label="${n.t}"><span class="fab-bg">${icon(n.i)}</span></a>`
    : `<a href="#/${n.r}" data-r="${n.r}">${icon(n.i)}<span>${n.t}</span></a>`).join('');
  const side = [NAV[0], NAV[2], NAV[1], NAV[3], NAV[4]];
  $('#sideNav').innerHTML = side.map((n) => `<a href="#/${n.r}" data-r="${n.r}">${icon(n.i)}<span>${n.t}</span></a>`).join('');
  const cy = document.getElementById('cYear'); if (cy) cy.textContent = new Date().getFullYear();
  $('#sideFoot').innerHTML = isNative
    ? `<div class="card flat small" style="padding:12px"><div class="row">${icon('shield')}<b>محرك الإرسال متصل</b></div><div class="muted xs mt-s">الإصدار ${esc(bridge.appVersion())}</div></div>`
    : `<a class="card flat app-cta small" style="display:block;padding:14px" href="${APK_URL}"><div class="row">${icon('download')}<b>حمّل التطبيق</b></div><p class="xs mt-s">للإرسال التلقائي من شرائحك</p></a>`;
}

function parse() {
  const h = location.hash.replace(/^#\/?/, '') || 'home';
  const [r, ...rest] = h.split('/');
  return { r: ROUTES[r] ? r : 'home', params: rest.map(decodeURIComponent) };
}

async function route() {
  const { r, params } = parse();
  const key = r + '/' + params.join('/');
  if (current === key) return;
  current = key;
  $$('[data-r]').forEach((a) => a.classList.toggle('active', a.dataset.r === (r === 'live' ? 'history' : r)));
  const mod = ROUTES[r];
  await transition(() => {
    if (unmount) { try { unmount(); } catch (e) { console.error(e); } unmount = null; }
    const view = $('#view');
    view.innerHTML = '';
    scrollTo({ top: 0 });
    unmount = mod.mount(view, params) || null;
  });
  if (unmount && typeof unmount.then === 'function') unmount = await unmount;
}

export function go(path) { location.hash = '#/' + path; }
window.__go = go;

// زر الرجوع في أندرويد: يسأل الواجهة أولًا
window.__back = () => {
  if (closeTopModal()) return true;
  if (typeof window.__screenBack === 'function' && window.__screenBack()) return true;
  const { r } = parse();
  if (r !== 'home') { window.history.length > 1 ? window.history.back() : go('home'); return true; }
  return false;
};

import { initUpdates } from './updates.js';

async function init() {
  await loadSettings();
  applyTheme(S.theme);
  renderNav();
  initRipple();
  addEventListener('hashchange', route);
  matchMedia('(prefers-color-scheme: dark)').addEventListener?.('change', () => applyTheme(S.theme));
  await route();
  initUpdates().catch((e) => console.error(e));
  if (isNative) {
    const n = await syncAll().catch((e) => { console.error(e); return 0; });
    if (n) toast(`تمت مزامنة ${n} حالة من خدمة الإرسال`, 'info');
    document.addEventListener('visibilitychange', async () => {
      if (!document.hidden) { const k = await syncAll().catch(() => 0); if (k) window.dispatchEvent(new CustomEvent('rasael:synced')); }
    });
  } else if ('serviceWorker' in navigator && location.protocol === 'https:') {
    navigator.serviceWorker.register('sw.js').catch(() => {});
  }
}
init();
