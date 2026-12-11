// محرك الحملات في الواجهة: الإنشاء، تطبيق أحداث الخدمة، المزامنة من السجل
import * as db from './db.js';
import { bridge, isNative, onEvent } from './bridge.js';
import { bumpDaily, S } from './state.js';

export const RANK = { queued: 0, sending: 1, sent: 2, delivered: 3, failed: 3 };
export const ST_AR = { queued: 'في الانتظار', sending: 'جارٍ الإرسال', sent: 'أُرسلت', delivered: 'وصلت', failed: 'فشلت' };
export const STATE_AR = { running: 'قيد الإرسال', paused: 'متوقفة مؤقتًا', cancelled: 'أُلغيت', done: 'مكتملة', manual: 'يدوي', scheduled: 'مجدولة' };

const live = new Map(); // cid → { c, msgs: [], dirty: Map }
const subs = new Set();
export const subscribe = (fn) => { subs.add(fn); return () => subs.delete(fn); };
const emit = (cid, kind, data) => subs.forEach((fn) => fn(cid, kind, data));

export function emptyCounts(total = 0) { return { queued: total, sending: 0, sent: 0, delivered: 0, failed: 0 }; }

export async function ensureLoaded(cid) {
  if (live.has(cid)) return live.get(cid);
  const c = await db.get('campaigns', cid);
  if (!c) return null;
  const msgs = await db.messagesOf(cid);
  const L = { c, msgs, dirty: new Map() };
  live.set(cid, L);
  return L;
}
export const getLive = (cid) => live.get(cid);

let flushT = null;
function scheduleFlush() {
  if (flushT) return;
  flushT = setTimeout(flush, 700);
}
export async function flush() {
  clearTimeout(flushT); flushT = null;
  for (const L of live.values()) {
    if (L.dirty.size) {
      const patches = [...L.dirty.values()];
      L.dirty.clear();
      await db.patchMessages(patches).catch(console.error);
    }
    if (L.cDirty) { L.cDirty = false; await db.put('campaigns', L.c).catch(console.error); }
  }
}
addEventListener('pagehide', () => flush());
document.addEventListener('visibilitychange', () => { if (document.hidden) flush(); });

/** تطبيق حدث حالة رسالة (من الخدمة مباشرة أو من السجل) */
function applyStatus(L, ev) {
  const m = L.msgs[ev.i];
  if (!m) return false;
  const a = ev.a || 0;
  if (a < (m.a || 0)) return false;               // حدث من محاولة سابقة
  const cur = m.status, nxt = ev.st;
  if (a === (m.a || 0)) {
    if (cur === nxt) return false;
    if (RANK[nxt] < RANK[cur]) return false;
    if (cur === 'failed' || (cur === 'delivered' && nxt === 'failed')) return false;
  }
  const counts = L.c.counts;
  counts[cur] = Math.max(0, (counts[cur] || 0) - 1);
  counts[nxt] = (counts[nxt] || 0) + 1;
  m.status = nxt;
  m.a = a;
  const t = ev.t || Date.now();
  if (nxt === 'sending') m.tSending = t;
  if (nxt === 'sent') { m.tSent = t; bumpDaily('sent', t); }
  if (nxt === 'delivered') { m.tDelivered = t; if (!m.tSent) { m.tSent = t; bumpDaily('sent', t); } bumpDaily('delivered', t); }
  if (nxt === 'failed') { m.tFailed = t; m.code = ev.code || ''; m.err = ev.err || ''; bumpDaily('failed', t); }
  if (ev.sim != null) m.sim = ev.sim;
  if (ev.slot != null) m.slot = ev.slot;
  if (ev.parts) m.parts = ev.parts;
  L.dirty.set(m.id, { id: m.id, status: m.status, a: m.a, tSending: m.tSending, tSent: m.tSent, tDelivered: m.tDelivered, tFailed: m.tFailed, code: m.code, err: m.err, sim: m.sim, slot: m.slot, parts: m.parts });
  L.c.cur = ev.i;
  L.cDirty = true;
  return true;
}

function applyCampaign(L, ev) {
  const prev = L.c.state;
  L.c.state = ev.state;
  if (ev.state === 'done' || ev.state === 'cancelled') L.c.finishedAt = ev.t || Date.now();
  if (ev.state === 'running' && prev === 'scheduled') { L.c.startedAt = ev.t || Date.now(); L.c.scheduledAt = L.c.scheduledAt || null; }
  L.cDirty = true;
  return prev !== ev.state;
}

export async function handle(ev) {
  if (!ev || !ev.cid || ev.cid === 'test') return;
  const L = await ensureLoaded(ev.cid);
  if (!L) return;
  if (ev.type === 'status') { if (applyStatus(L, ev)) emit(ev.cid, 'status', ev); }
  else if (ev.type === 'campaign') {
    if (applyCampaign(L, ev)) emit(ev.cid, 'campaign', ev);
    if (ev.state === 'done' || ev.state === 'cancelled') await flush();
  }
  if (typeof ev.off === 'number') L.c.logOffset = Math.max(L.c.logOffset || 0, ev.off);
  scheduleFlush();
}
onEvent(handle);

/** مزامنة الحالات من سجل الخدمة (بعد العودة للتطبيق أو إعادة فتحه) */
export async function syncAll() {
  if (!isNative) return 0;
  const list = await db.all('campaigns');
  let n = 0;
  for (const c of list) {
    if (c.mode !== 'native') continue;
    if (c.state === 'done' && c.synced) continue;
    n += await syncOne(c.id);
  }
  await flush();
  return n;
}
export async function syncOne(cid) {
  const L = await ensureLoaded(cid);
  if (!L) return 0;
  let off = L.c.logOffset || 0, n = 0;
  for (let guard = 0; guard < 2000; guard++) {
    const r = bridge.readLog(cid, off);
    if (!r || !r.events || !r.events.length) break;
    for (const ev of r.events) {
      ev.cid = cid;
      if (ev.type === 'campaign') applyCampaign(L, ev);
      else if (applyStatus(L, { ...ev, type: 'status' })) n++;
    }
    off = r.next;
    L.c.logOffset = off;
    L.cDirty = true;
  }
  // حالة الخدمة الحالية
  const st = bridge.state();
  if (st && st.cid === cid && st.state && L.c.state !== st.state) { L.c.state = st.state; L.cDirty = true; }
  if (L.c.state === 'done') L.c.synced = true;
  if (n) emit(cid, 'sync', { n });
  return n;
}

/** إنشاء حملة وبدء الإرسال */
export async function createCampaign({ name, fileName, template, recipients, subIds, simLabel, delayMs, segments, scheduleAt = null, source = null }) {
  const id = 'c' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  const now = Date.now();
  const c = {
    id, name, fileName, template, created: now, startedAt: now, total: recipients.length, segments,
    subIds, simLabel, delayMs, state: scheduleAt ? 'scheduled' : 'running', scheduledAt: scheduleAt || null, mode: isNative ? 'native' : 'manual', counts: emptyCounts(recipients.length), logOffset: 0, cur: 0,
    hasFile: !!source,
  };
  const msgs = recipients.map((r, i) => ({ id: `${id}:${i}`, cid: id, i, to: r.to, name: r.name || '', text: r.text, row: r.row, shared: r.shared > 1 ? r.shared : 0, status: 'queued', a: 0, tQueued: now, sim: null }));
  await db.put('campaigns', c);
  await db.putMany('messages', msgs);
  live.set(id, { c, msgs, dirty: new Map() });
  // حفظ الملف الأصلي وإعداداته لإعادة استخدامه في حملة لاحقة (تذكير ثم تأكيد…)
  if (source) await db.put('files', { cid: id, name: fileName, data: source.data, config: source.config, created: now }).catch((e) => console.warn('file not saved', e));
  if (isNative) {
    const items = msgs.map((m) => ({ i: m.i, to: m.to, text: m.text, a: 0 }));
    const res = scheduleAt ? bridge.scheduleCampaign(id, items, subIds, delayMs, scheduleAt) : bridge.startCampaign(id, items, subIds, delayMs);
    if (res && res.ok === false) {
      await removeCampaign(id);
      throw new Error(res.error || 'تعذر بدء الخدمة');
    }
  }
  return id;
}

/** إعادة إرسال الفاشل فقط (مع إمكانية اختيار شريحة أخرى) */
export async function retryFailed(cid, subIds) {
  const L = await ensureLoaded(cid);
  const failed = L.msgs.filter((m) => m.status === 'failed');
  if (!failed.length) return 0;
  for (const m of failed) {
    L.c.counts.failed--; L.c.counts.queued++;
    m.status = 'queued'; m.a = (m.a || 0) + 1; m.code = ''; m.err = ''; m.tFailed = null;
    L.dirty.set(m.id, { id: m.id, status: 'queued', a: m.a, code: '', err: '', tFailed: null });
  }
  L.c.state = 'running';
  L.c.finishedAt = null;
  L.c.synced = false;
  if (subIds) L.c.subIds = subIds;
  L.cDirty = true;
  await flush();
  if (L.c.mode === 'native') bridge.startCampaign(cid, failed.map((m) => ({ i: m.i, to: m.to, text: m.text, a: m.a })), L.c.subIds, L.c.delayMs);
  emit(cid, 'retry', { n: failed.length });
  return failed.length;
}

export async function setManual(cid, i, st, extra = {}) {
  await handle({ type: 'status', cid, i, st, t: Date.now(), ...extra });
  const L = live.get(cid);
  if (L && !L.msgs.some((m) => m.status === 'queued' || m.status === 'sending')) await handle({ type: 'campaign', cid, state: 'done', t: Date.now() });
}
export async function setState(cid, state) {
  const L = await ensureLoaded(cid);
  if (!L) return;
  if (L.c.mode === 'native') {
    if (state === 'paused') bridge.pause();
    else if (state === 'running') bridge.resume();
    else if (state === 'cancelled') bridge.cancel();
  }
  await handle({ type: 'campaign', cid, state, t: Date.now() });
}

export async function removeCampaign(cid) {
  live.delete(cid);
  await db.deleteCampaign(cid);
}

/** الحملات المجدولة: إلغاء أو بدء فوري */
export async function cancelScheduled(cid) {
  const r = bridge.cancelSchedule(cid);
  await handle({ type: 'campaign', cid, state: 'cancelled', t: Date.now() });
  return r;
}
export async function startScheduledNow(cid) {
  const r = bridge.startScheduledNow(cid);
  if (r.ok) await handle({ type: 'campaign', cid, state: 'running', t: Date.now() });
  return r;
}

export function sentCount(c) { return (c.counts.sent || 0) + (c.counts.delivered || 0); }
export { S };
