// Renders assets/src/*.svg to PNG with the preinstalled Chromium (Playwright).
// Usage: node scripts/render-assets.cjs
const { readFileSync } = require('node:fs');
const { chromium } = require('playwright');

(async () => {
const jobs = [
  { src: 'assets/src/icon.svg', out: 'assets/icon.png', size: 1024, bg: null },
  { src: 'assets/src/splash.svg', out: 'assets/splash-icon.png', size: 1024, bg: 'transparent' },
  { src: 'assets/src/icon.svg', out: 'assets/favicon.png', size: 48, bg: null },
  // PWA icons (full-bleed square; iOS rounds corners itself)
  { src: 'assets/src/icon.svg', out: 'public/icons/apple-touch-icon.png', size: 180, bg: null },
  { src: 'assets/src/icon.svg', out: 'public/icons/icon-192.png', size: 192, bg: null },
  { src: 'assets/src/icon.svg', out: 'public/icons/icon-512.png', size: 512, bg: null },
];
const browser = await chromium.launch();
const page = await browser.newPage();
for (const j of jobs) {
  const svg = readFileSync(j.src, 'utf8');
  await page.setViewportSize({ width: j.size, height: j.size });
  await page.setContent(`<html><body style="margin:0;background:transparent"><img src="data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}" width="${j.size}" height="${j.size}" style="display:block"></body></html>`);
  await page.screenshot({ path: j.out, omitBackground: j.bg === 'transparent', clip: { x: 0, y: 0, width: j.size, height: j.size } });
  console.log('wrote', j.out);
}
await browser.close();
})();
