// يلتقط صور الشاشات للـ README (يستخدم جسرًا وهميًا لعرض الشرائح)
import { createRequire } from 'module';
import fs from 'fs';
const { chromium } = createRequire(import.meta.url)(process.env.PW_PATH || 'playwright');
const BASE = process.argv[2] || 'http://localhost:8765/';
const mockSrc = fs.readFileSync(new URL('../tests/native-mock.mjs', import.meta.url), 'utf8');
const mock = mockSrc.slice(mockSrc.indexOf('await p.addInitScript(') + 'await p.addInitScript('.length, mockSrc.indexOf('});\nconst step') + 1);
const b = await chromium.launch();
async function run(name, vp, fn, native = true) {
  const ctx = await b.newContext({ viewport: vp, deviceScaleFactor: 2, colorScheme: name.includes('dark') ? 'dark' : 'light', reducedMotion: 'reduce' });
  const p = await ctx.newPage();
  if (native) await p.addInitScript(eval(mock));
  await fn(p);
  await p.screenshot({ path: `docs/screens/${name}.jpg`, type: 'jpeg', quality: 80 });
  await ctx.close();
}
const toCompose = async (p, sample = '2-logo-and-titles.xlsx') => {
  await p.goto(BASE + '#/new'); await p.click(`[data-sample="${sample}"]`); await p.waitForSelector('.col-card');
  await p.click('[data-next]'); await p.waitForSelector('#tiles'); await p.waitForTimeout(500);
  await p.click('[data-next]'); await p.waitForSelector('.phone'); await p.waitForTimeout(900);
};
const D = { width: 1440, height: 900 }, M = { width: 390, height: 844 };
await run('desktop-columns', D, async (p) => { await p.goto(BASE + '#/new'); await p.click('[data-sample="3-merged-two-row-headers.xlsx"]'); await p.waitForSelector('.col-card'); await p.waitForTimeout(900); await p.evaluate(() => document.querySelector('#cols').scrollIntoView()); await p.evaluate(() => scrollBy(0, -260)); await p.waitForTimeout(300); });
await run('desktop-compose', D, async (p) => { await toCompose(p); await p.evaluate(() => scrollTo(0, 150)); });
await run('desktop-live', D, async (p) => {
  await toCompose(p, '1-headers-first-row.xlsx'); await p.click('[data-next]'); await p.waitForSelector('[data-sim="rotate"]');
  await p.click('[data-sim="rotate"]'); await p.click('#start'); await p.click('[data-ok]'); await p.waitForURL(/live/); await p.waitForTimeout(1300);
});
await run('desktop-home-dark', D, async (p) => {
  await toCompose(p, '4-windows-1256.csv'); await p.click('[data-next]'); await p.waitForSelector('#start'); await p.click('#start'); await p.click('[data-ok]'); await p.waitForURL(/live/);
  await p.waitForFunction(() => document.querySelector('#stBadge')?.textContent.includes('مكتملة'), null, { timeout: 30000 });
  await p.goto(BASE + '#/home'); await p.waitForTimeout(1200);
});
await run('mobile-compose', M, async (p) => { await toCompose(p); await p.evaluate(() => document.querySelector('#pv').scrollIntoView()); await p.evaluate(() => scrollBy(0, -80)); await p.waitForTimeout(400); });
await run('mobile-report', M, async (p) => { await p.goto(BASE + '#/new'); await p.click('[data-sample="1-headers-first-row.xlsx"]'); await p.waitForSelector('.col-card'); await p.click('[data-next]'); await p.waitForSelector('#tiles'); await p.waitForTimeout(1500); });
await b.close();
console.log('screens ok');
