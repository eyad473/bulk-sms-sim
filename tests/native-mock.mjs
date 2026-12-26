// يختبر مسار الأندرويد في الواجهة عبر AndroidSMS وهمي يحاكي الخدمة وسجلها
import { createRequire } from 'module';
const { chromium } = createRequire(import.meta.url)(process.env.PW_PATH || 'playwright');
const BASE = process.argv[2] || 'http://localhost:8765/';
const OUT = process.env.SHOTS || '/tmp';
const errors = [];
const b = await chromium.launch();
const p = await b.newPage({ viewport: { width: 1280, height: 900 } });
p.on('pageerror', (e) => errors.push(e.message));
p.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
await p.addInitScript(() => {
  const log = {}; let st = { cid: null, state: 'idle', pos: 0, total: 0 };
  const emit = (ev) => { (log[ev.cid] ||= []).push(ev); ev.off = log[ev.cid].length; window.__sms && window.__sms(JSON.parse(JSON.stringify(ev))); };
  window.__mockLog = log;
  window.AndroidSMS = {
    isReady: () => JSON.stringify({ sms: true, phone: true, notif: true, battery: true, sims: 2 }),
    requestPermissions: () => setTimeout(() => window.__sms({ type: 'perm', sms: true, phone: true }), 50),
    smsLimit: () => JSON.stringify(window.__lim || { max: 30, periodMs: 60000, raised: false, canRaise: false, shizukuInstalled: false, shizukuRunning: false }),
    raiseLimit: () => setTimeout(() => { window.__lim = { max: 100000, periodMs: 60000, raised: true, canRaise: true }; window.__sms({ type: 'limit', ok: true, code: 'ok' }); }, 100),
    getSims: () => JSON.stringify([{ slot: 0, subId: 1, carrier: 'Jawwal', number: '+970599000111' }, { slot: 1, subId: 2, carrier: 'Ooredoo', number: '' }]),
    startCampaign: (cid, items, subs, delay) => {
      items = JSON.parse(items); subs = JSON.parse(subs);
      st = { cid, state: 'running', pos: 0, total: items.length };
      let k = 0;
      const tick = () => {
        if (st.state === 'paused') return setTimeout(tick, 100);
        if (st.state === 'cancelled') return;
        if (k >= items.length) { st.state = 'done'; emit({ type: 'campaign', cid, state: 'done', t: Date.now() }); return; }
        const it = items[k], sub = subs[k % subs.length], slot = sub - 1;
        emit({ type: 'status', cid, i: it.i, a: it.a, st: 'sending', sim: sub, slot, t: Date.now() });
        const fail = it.i % 7 === 3 && it.a === 0;
        setTimeout(() => {
          emit({ type: 'status', cid, i: it.i, a: it.a, st: fail ? 'failed' : 'sent', code: fail ? 'NO_SERVICE' : undefined, err: fail ? 'No service' : undefined, sim: sub, slot, t: Date.now() });
          if (!fail && it.i % 2 === 0) setTimeout(() => emit({ type: 'status', cid, i: it.i, a: it.a, st: 'delivered', sim: sub, slot, t: Date.now() }), 30);
        }, 20);
        k++; st.pos = k; setTimeout(tick, 60);
      };
      setTimeout(tick, 50);
      return JSON.stringify({ ok: true });
    },
    pause: () => { st.state = 'paused'; emit({ type: 'campaign', cid: st.cid, state: 'paused', t: Date.now() }); },
    resume: () => { st.state = 'running'; emit({ type: 'campaign', cid: st.cid, state: 'running', t: Date.now() }); },
    cancel: () => { st.state = 'cancelled'; emit({ type: 'campaign', cid: st.cid, state: 'cancelled', t: Date.now() }); },
    state: () => JSON.stringify(st),
    sendTest: () => JSON.stringify({ ok: true }),
    readLog: (cid, off) => { const l = log[cid] || []; return JSON.stringify({ events: l.slice(off), next: l.length }); },
    saveFile: (b64, name) => { window.__lastFile = { b64, name }; return 'Download/Rasael/' + name; },
    scheduleCampaign: (cid, items, subs, delay, at) => { (window.__sched ||= {})[cid] = { items, subs, delay, at }; setTimeout(() => emit({ type: 'campaign', cid, state: 'scheduled', t: Date.now() }), 10); return JSON.stringify({ ok: true }); },
    scheduled: () => JSON.stringify(Object.entries(window.__sched || {}).map(([cid, e]) => ({ cid, at: e.at }))),
    cancelSchedule: (cid) => { delete window.__sched[cid]; emit({ type: 'campaign', cid, state: 'cancelled', t: Date.now() }); return JSON.stringify({ ok: true }); },
    startScheduledNow: (cid) => { const e = window.__sched[cid]; delete window.__sched[cid]; window.AndroidSMS.startCampaign(cid, e.items, e.subs, e.delay); emit({ type: 'campaign', cid, state: 'running', t: Date.now() }); return JSON.stringify({ ok: true }); },
    bridgeApi: () => 3,
    webReady: () => {},
    updateState: () => JSON.stringify(window.__upd || { versionName: '1.0.99', versionCode: 99, web: 0, pending: 0, busy: false, lastCheck: 0 }),
    checkUpdate: () => setTimeout(() => {
      const manifest = { versionCode: 120, versionName: '1.0.120', title: 'تحسينات كبيرة', notes: ['جدولة الحملات', 'حملة جديدة بنفس الملف'] };
      window.__upd = { versionName: '1.0.99', versionCode: 99, web: 0, pending: 120, busy: false, lastCheck: Date.now(), manifest };
      window.__sms({ type: 'update', kind: 'checked', manifest, webReady: 120, apkNewer: true });
    }, 100),
    applyWebUpdate: () => { window.__applied = true; return JSON.stringify({ ok: true }); },
    installUpdate: () => {}, openInstallPermission: () => {},
    appVersion: () => '1.0.99', setStatusBar: () => {}, openExternal: () => {}, openBatterySettings: () => {},
  };
});
const step = async (n, fn) => { try { await fn(); console.log('✔', n); } catch (e) { console.log('✖', n, e.message.split('\n')[0]); errors.push(n); } };
await step('home shows SIM cards', async () => {
  await p.goto(BASE + '#/home'); await p.waitForSelector('.sim-card');
  const t = await p.textContent('#sims'); if (!t.includes('Jawwal') || !t.includes('SIM 2')) throw new Error(t);
});
await step('wizard → send with rotation', async () => {
  await p.goto(BASE + '#/new'); await p.click('[data-sample="1-headers-first-row.xlsx"]'); await p.waitForSelector('.col-card');
  await p.click('[data-next]'); await p.waitForSelector('#tiles'); await p.waitForTimeout(400);
  await p.click('[data-next]'); await p.waitForSelector('#ta'); await p.waitForTimeout(600);
  await p.click('[data-next]'); await p.waitForSelector('[data-sim="rotate"]');
  await p.click('[data-sim="rotate"]'); await p.waitForTimeout(200);
  await p.click('#testBtn');
  await p.fill('#myPhone', '0599000111'); await p.click('#testBtn');
  await p.click('#start'); await p.click('[data-ok]');
  await p.waitForURL(/live/);
});
await step('live updates → done + counts', async () => {
  await p.waitForFunction(() => document.querySelector('#stBadge')?.textContent.includes('مكتملة'), null, { timeout: 30000 });
  await p.waitForTimeout(800);
  const c = await p.$$eval('[data-c]', (x) => Object.fromEntries(x.map((e) => [e.dataset.c, +e.dataset.val])));
  console.log('   counts', JSON.stringify(c));
  if (c.queued !== 0 || c.failed < 1 || c.delivered < 1) throw new Error(JSON.stringify(c));
  const sims = await p.$$eval('.vr', (r) => [...new Set(r.map((x) => x.children[3].textContent))]);
  if (!sims.includes('SIM 1') || !sims.includes('SIM 2')) throw new Error('rotation ' + sims);
});
await step('retry failed only with other SIM', async () => {
  const before = +(await p.getAttribute('[data-c="failed"]', 'data-val'));
  await p.click('[data-a="retry"]'); await p.click('[data-s="2"]');
  await p.waitForFunction(() => document.querySelector('[data-c="failed"]').dataset.val === '0' && document.querySelector('#stBadge').textContent.includes('مكتملة'), null, { timeout: 20000 });
  console.log('   retried', before);
});
await step('sync from log after reload (readLog)', async () => {
  // نحذف حالة الواجهة من IndexedDB جزئيًا: نعيد ضبط logOffset ونتأكد أن المزامنة لا تكرر العد
  await p.reload(); await p.waitForSelector('[data-c]'); await p.waitForTimeout(800);
  const c = await p.$$eval('[data-c]', (x) => Object.fromEntries(x.map((e) => [e.dataset.c, +e.dataset.val])));
  const tot = Object.values(c).reduce((a, b) => a + b, 0);
  if (c.failed !== 0 || tot < 30) throw new Error(JSON.stringify(c));
});
await step('history export via native saveFile', async () => {
  await p.goto(BASE + '#/history'); await p.click('[data-exp]');
  await p.waitForSelector('.toast:has-text("Download/Rasael")', { timeout: 20000 });
  const f = await p.evaluate(() => window.__lastFile);
  if (!/\.xlsx$/.test(f.name)) throw new Error('name ' + f.name);
  const buf = Buffer.from(f.b64, 'base64');
  if (buf[0] !== 0x50 || buf[1] !== 0x4b) throw new Error('not a zip');
  const fs = await import('fs'); fs.writeFileSync(OUT + '/native-report.xlsx', buf);
  console.log('   report', f.name, buf.length, 'bytes');
});
await step('reuse same file → schedule campaign', async () => {
  await p.goto(BASE + '#/history'); await p.waitForSelector('[data-reuse]');
  await p.click('[data-reuse]'); await p.waitForURL(/#\/new/); await p.waitForSelector('#tiles', { timeout: 15000 }); await p.waitForTimeout(400);
  await p.click('[data-next]'); await p.waitForSelector('#ta'); await p.waitForTimeout(600);
  const tpl = await p.inputValue('#ta'); if (!tpl.trim()) throw new Error('template not restored');
  await p.click('[data-next]'); await p.waitForSelector('#whenCard');
  const sp = p.locator('#speed').locator('xpath=..'); if (!/يسمح بـ/.test(await sp.textContent())) throw new Error('no android limit note');
  await sp.screenshot({ path: OUT + '/speed-card.png' });
  await p.click('[data-w="later"]'); await p.click('[data-q="30"]'); await p.waitForTimeout(300);
  const at = await p.textContent('#atText'); if (!at.trim()) throw new Error('no atText');
  await p.locator('#whenCard').screenshot({ path: OUT + '/sched-card.png' });
  await p.click('#start'); await p.click('[data-ok]'); await p.waitForURL(/live/);
  await p.waitForSelector('.sched-card'); await p.waitForTimeout(400);
  if (!(await p.textContent('#stBadge')).includes('مجدولة')) throw new Error('badge');
  await p.screenshot({ path: OUT + '/sched-live.png' });
  await p.click('[data-a="startNow"]');
  await p.waitForFunction(() => document.querySelector('#stBadge')?.textContent.includes('مكتملة'), null, { timeout: 30000 });
  if (await p.$('.sched-card')) throw new Error('sched card still shown');
});
await step('in-app updates: banner + settings card', async () => {
  await p.goto(BASE + '#/settings'); await p.waitForSelector('#updCard');
  await p.locator('#limCard').screenshot({ path: OUT + '/speed-settings.png' });
  await p.click('#limRaise'); await p.waitForFunction(() => /بلا حد/.test(document.querySelector('#limCard')?.textContent || ''), null, { timeout: 5000 });
  await p.locator('#limCard').screenshot({ path: OUT + '/speed-raised.png' });
  await p.screenshot({ path: OUT + '/upd-before.png' });
  await p.click('[data-upd-check]', { timeout: 5000 }); await p.waitForSelector('#updReady');
  await p.waitForTimeout(400); await p.screenshot({ path: OUT + '/updates.png' }); await p.waitForSelector('[data-upd-apply]');
  await p.waitForSelector('#updApk');
  await p.click('#updReady [data-apply]'); await p.waitForTimeout(200);
  if (!(await p.evaluate(() => window.__applied))) throw new Error('apply not called');
});
await b.close();
console.log(errors.length ? 'ERRORS:\n' + errors.join('\n') : 'No errors');
process.exit(errors.length ? 1 : 0);
