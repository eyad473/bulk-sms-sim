// اختبار واجهة شامل عبر Playwright: node tests/e2e.mjs [baseUrl]
import { createRequire } from 'module';
const { chromium } = createRequire(import.meta.url)(process.env.PW_PATH || 'playwright');
const BASE = process.argv[2] || 'http://localhost:8765/';
const OUT = process.env.SHOTS || '/tmp';
const errors = [];
const b = await chromium.launch();
const ctx = await b.newContext({ viewport: { width: 1366, height: 900 }, locale: 'ar' });
await ctx.addInitScript(() => { try { localStorage.setItem('intro', 'off'); } catch {} }); // شاشة الترحيب لها اختبار مستقل
const p = await ctx.newPage();
p.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
p.on('console', (m) => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
const step = async (name, fn) => { try { await fn(); console.log('✔', name); } catch (e) { console.log('✖', name, e.message.split('\n')[0]); errors.push(name + ': ' + e.message.split('\n')[0]); } };

await step('home loads', async () => {
  await p.goto(BASE + '#/home');
  await p.waitForSelector('#stats .stat');
  await p.waitForTimeout(900);
  await p.screenshot({ path: OUT + '/01-home.png' });
});
await step('wizard upload sample 2 (logo + titles)', async () => {
  await p.goto(BASE + '#/new');
  await p.waitForSelector('[data-sample]');
  await p.click('[data-sample="2-logo-and-titles.xlsx"]');
  await p.waitForSelector('.col-card', { timeout: 15000 });
  const banner = await p.textContent('.alert.ok b');
  if (!/الصف رقم\s*6/.test(banner)) throw new Error('banner: ' + banner);
  await p.waitForTimeout(800);
  await p.screenshot({ path: OUT + '/02-columns.png' });
});
await step('pick header row manually then restore', async () => {
  await p.click('tr[data-raw="0"]');
  await p.waitForTimeout(500);
  await p.click('tr[data-raw="5"]');
  await p.waitForTimeout(500);
  const banner = await p.textContent('.alert b');
  if (!/6/.test(banner)) throw new Error(banner);
});
await step('cleaning report', async () => {
  await p.click('[data-next]');
  await p.waitForSelector('#tiles .stat');
  await p.waitForTimeout(1300);
  await p.screenshot({ path: OUT + '/03-report.png' });
});
await step('compose + autocomplete + unknown var fix', async () => {
  await p.click('[data-next]');
  await p.waitForSelector('#ta');
  await p.fill('#ta', '');
  await p.type('#ta', 'مرحبا {{');
  await p.waitForSelector('.ac button');
  await p.keyboard.press('Enter');
  await p.type('#ta', ' مبلغك {{المبلع}} شكرا');
  await p.waitForSelector('#unknownBox .alert');
  await p.click('[data-fix="0"]');
  await p.waitForTimeout(700);
  const bubble = await p.textContent('.bubble');
  if (!bubble.includes('مبلغك') || bubble.includes('{{')) throw new Error('bubble: ' + bubble);
  await p.click('[data-nav="next"]');
  await p.click('[data-nav="rand"]');
  await p.waitForSelector('#segTotal');
  await p.waitForTimeout(600);
  await p.screenshot({ path: OUT + '/04-compose.png' });
});
await step('empty-values warning & table view', async () => {
  await p.fill('#ta', 'مرحبا {{اسم رب الأسرة|الأول}}، صرف {{المبلغ (شيكل)|رقم}} شيكل. الرقم {{م}}');
  await p.waitForTimeout(900);
  await p.click('[data-v="table"]');
  await p.waitForSelector('#pv table');
  await p.click('[data-v="phone"]');
  await p.waitForTimeout(300);
});
await step('send step (web manual mode)', async () => {
  await p.click('[data-next]');
  await p.waitForSelector('#start');
  await p.waitForTimeout(600);
  await p.screenshot({ path: OUT + '/05-send.png' });
  await p.click('#start');
  await p.waitForSelector('[data-ok]');
  await p.click('[data-ok]');
  await p.waitForURL(/#\/live\//, { timeout: 20000 });
  await p.waitForSelector('#mNext');
});
await step('manual sending flow', async () => {
  for (let i = 0; i < 3; i++) { await p.click('#mNext'); await p.waitForTimeout(200); }
  await p.click('#mSkip');
  await p.waitForTimeout(900);
  const sent = await p.textContent('[data-c="sent"]');
  if (+sent < 3) throw new Error('sent=' + sent);
  await p.screenshot({ path: OUT + '/06-live.png' });
  await p.click('#filters [data-f="failed"]');
  await p.waitForTimeout(400);
  const rows = await p.$$('.vr');
  if (rows.length !== 1) throw new Error('failed rows ' + rows.length);
});
await step('history + export xlsx', async () => {
  await p.goto(BASE + '#/history');
  await p.waitForSelector('[data-exp]');
  const [dl] = await Promise.all([p.waitForEvent('download', { timeout: 10000 }).catch(async (e) => { throw new Error('no download; toasts=' + JSON.stringify(await p.$$eval('.toast', (x) => x.map((t) => t.textContent)))); }), p.click('[data-exp]')]);
  if (!/\.xlsx$/.test(dl.suggestedFilename())) throw new Error(dl.suggestedFilename());
  await p.screenshot({ path: OUT + '/07-history.png' });
});
await step('library + blacklist + settings + dark', async () => {
  await p.goto(BASE + '#/library');
  await p.waitForSelector('#newT');
  await p.click('#lt [data-t="blacklist"]');
  await p.fill('#bin', '0599123456\n+970567123456\nabc');
  await p.click('#badd');
  await p.waitForTimeout(400);
  await p.goto(BASE + '#/settings');
  await p.click('[data-seg="theme"] [data-v="dark"]');
  await p.waitForTimeout(300);
  await p.goto(BASE + '#/home');
  await p.waitForTimeout(1000);
  await p.screenshot({ path: OUT + '/08-home-dark.png' });
});
await step('intro: welcome screen shows, reacts, exits', async () => {
  const m = await b.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  const q = await m.newPage();
  q.on('pageerror', (e) => errors.push('intro pageerror: ' + e.message));
  await q.goto(BASE);
  await q.waitForSelector('#intro.run');
  await q.waitForTimeout(5400);
  const g = await q.textContent('#inGreet'); if (!/صباح|مساء|نهارك/.test(g)) throw new Error('greeting ' + g);
  if ((await q.$$('.in-chip')).length !== 3) throw new Error('chips');
  if (+(await q.$eval('#inName .nm-txt', (e) => getComputedStyle(e).getPropertyValue('--rv'))) < 0.99) throw new Error('name not shown');
  await q.tap('#inEmblem'); await q.waitForTimeout(150);
  await q.screenshot({ path: OUT + '/00-intro.png' });
  await q.tap('#inSlide'); await q.waitForSelector('#intro', { state: 'detached', timeout: 3000 });
  await q.reload(); await q.waitForTimeout(400);
  if (await q.$('#intro')) throw new Error('intro shown twice in one session');
  await m.close();
});
await step('mobile layout', async () => {
  const m = await b.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  await m.addInitScript(() => { try { localStorage.setItem('intro', 'off'); } catch {} });
  const q = await m.newPage();
  q.on('pageerror', (e) => errors.push('m pageerror: ' + e.message));
  await q.goto(BASE + '#/new');
  await q.click('[data-sample="3-merged-two-row-headers.xlsx"]');
  await q.waitForSelector('.col-card');
  await q.waitForTimeout(800);
  await q.screenshot({ path: OUT + '/09-mobile-columns.png' });
  await q.click('[data-next]'); await q.waitForSelector('#tiles'); await q.waitForTimeout(600);
  await q.click('[data-next]'); await q.waitForSelector('.phone'); await q.waitForTimeout(1000);
  await q.screenshot({ path: OUT + '/10-mobile-compose.png', fullPage: true });
  await m.close();
});
await b.close();
console.log(errors.length ? '\nERRORS:\n' + errors.join('\n') : '\nNo errors');
process.exit(errors.length ? 1 : 0);
