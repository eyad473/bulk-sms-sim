// الإعدادات والحالة العامة
import * as db from './db.js';

export const DEFAULTS = {
  dupMode: 'keep', // keep: الرقم المكرر يُرسل لكل صف (عدة عائلات على نفس الرقم) · skip: مرة واحدة لكل رقم
  countryCode: '970',
  altCountryCodes: ['972'],
  mobilePrefixes: ['59', '56', '50', '52', '53', '54', '55', '58'],
  nationalLength: 9,
  format: 'local',
  delaySec: 2,
  defaultSim: 'auto', // auto | <subId> | rotate
  theme: 'auto',
  blacklist: [],
  myPhone: '',
  daily: {}, // 'YYYY-MM-DD' → {sent, delivered, failed}
};

export const S = { ...DEFAULTS };

export async function loadSettings() {
  try {
    const rows = await db.all('settings');
    for (const r of rows) S[r.key] = r.value;
  } catch (e) { console.warn(e); }
  return S;
}
export async function setSetting(key, value) {
  S[key] = value;
  await db.put('settings', { key, value });
  if (key === 'theme') applyTheme(value);
}
export function applyTheme(t) {
  document.documentElement.dataset.theme = t;
  try { localStorage.setItem('theme', t); } catch {}
  const dark = t === 'dark' || (t === 'auto' && matchMedia('(prefers-color-scheme: dark)').matches);
  document.querySelectorAll('meta[name="theme-color"]').forEach((m) => m.setAttribute('content', dark ? '#071715' : '#0b5f58'));
  window.AndroidSMS?.setStatusBar?.(dark ? 'dark' : 'light');
}

export function phoneSettings() {
  return {
    countryCode: S.countryCode, altCountryCodes: S.altCountryCodes, mobilePrefixes: S.mobilePrefixes,
    nationalLength: Number(S.nationalLength) || 9, format: S.format,
  };
}

const dayKey = (t = Date.now()) => { const d = new Date(t); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
let dailyDirty = false;
export function bumpDaily(kind, t) {
  const k = dayKey(t);
  const d = (S.daily[k] ||= { sent: 0, delivered: 0, failed: 0 });
  d[kind] = (d[kind] || 0) + 1;
  if (!dailyDirty) { dailyDirty = true; setTimeout(() => { dailyDirty = false; setSetting('daily', S.daily); }, 1500); }
}
export function last14() {
  const out = [];
  for (let i = 13; i >= 0; i--) {
    const t = Date.now() - i * 86400000;
    const k = dayKey(t);
    const d = new Date(t);
    out.push({ key: k, label: `${d.getDate()}/${d.getMonth() + 1}`, ...(S.daily[k] || { sent: 0, delivered: 0, failed: 0 }) });
  }
  return out;
}

export const APK_URL = 'https://github.com/eyad473/bulk-sms-sim/releases/latest/download/rasael.apk';
export const REPO_URL = 'https://github.com/eyad473/bulk-sms-sim';
