// يولّد أيقونات PNG من icons/icon.svg (يتطلب Playwright)
import { createRequire } from 'module';
const { chromium } = createRequire(import.meta.url)(process.env.PW_PATH || 'playwright');
import fs from 'fs';
const svg = fs.readFileSync('web/icons/icon.svg', 'utf8');
const inner = svg.replace(/^[\s\S]*?<svg[^>]*>/, '').replace(/<\/svg>\s*$/, '');
const maskable = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512"><rect width="512" height="512" fill="#0b6a60"/><g transform="translate(51.2 51.2) scale(.8)">${inner}</g></svg>`;
const b = await chromium.launch();
const p = await b.newPage();
async function shot(src, size, out) {
  await p.setViewportSize({ width: size, height: size });
  await p.setContent(`<html><body style="margin:0;background:transparent">${src.replace('<svg ', `<svg width="${size}" height="${size}" `)}</body></html>`);
  await p.screenshot({ path: out, omitBackground: true, clip: { x: 0, y: 0, width: size, height: size } });
}
await shot(svg, 192, 'web/icons/icon-192.png');
await shot(svg, 512, 'web/icons/icon-512.png');
await shot(maskable, 512, 'web/icons/maskable-512.png');
await b.close();
console.log('icons ok');

// أيقونات أندرويد القديمة (API 24–25) — mipmap PNG
const b2 = await chromium.launch();
const p2 = await b2.newPage();
const sizes = { mdpi: 48, hdpi: 72, xhdpi: 96, xxhdpi: 144, xxxhdpi: 192 };
const round = svg.replace('<rect width="512" height="512" rx="116" fill="url(#bg)"/>', '<circle cx="256" cy="256" r="256" fill="url(#bg)"/>').replace('<rect width="512" height="512" rx="116" fill="url(#glow)"/>', '<circle cx="256" cy="256" r="256" fill="url(#glow)"/>');
for (const [d, s] of Object.entries(sizes)) {
  const dir = `android/app/src/main/res/mipmap-${d}`;
  fs.mkdirSync(dir, { recursive: true });
  for (const [src, name] of [[svg, 'ic_launcher'], [round, 'ic_launcher_round']]) {
    await p2.setViewportSize({ width: s, height: s });
    await p2.setContent(`<html><body style="margin:0;background:transparent">${src.replace('<svg ', `<svg width="${s}" height="${s}" `)}</body></html>`);
    await p2.screenshot({ path: `${dir}/${name}.png`, omitBackground: true, clip: { x: 0, y: 0, width: s, height: s } });
  }
}
await b2.close();
console.log('mipmaps ok');
