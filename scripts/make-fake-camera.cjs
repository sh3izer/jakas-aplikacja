/**
 * Generates an MJPEG "fake camera" stream for Chromium
 * (--use-file-for-fake-video-capture), used by the UI smoke test:
 *   node scripts/make-fake-camera.cjs ean:5901234123457 barcode.mjpeg
 *   node scripts/make-fake-camera.cjs src/__tests__/fixtures/pl-100g-porcja.png table.mjpeg
 */
const { chromium } = require('playwright');
const fs = require('node:fs');

const L = ['0001101', '0011001', '0010011', '0111101', '0100011', '0110001', '0101111', '0111011', '0110111', '0001011'];
const R = L.map((c) => c.replace(/./g, (b) => (b === '0' ? '1' : '0')));
const G = R.map((c) => c.split('').reverse().join(''));
const PARITY = ['LLLLLL', 'LLGLGG', 'LLGGLG', 'LLGGGL', 'LGLLGG', 'LGGLLG', 'LGGGLL', 'LGLGLG', 'LGLGGL', 'LGGLGL'];

function ean13Bits(code) {
  const d = code.split('').map(Number);
  let bits = '101';
  for (let i = 1; i <= 6; i++) bits += (PARITY[d[0]][i - 1] === 'L' ? L : G)[d[i]];
  bits += '01010';
  for (let i = 7; i <= 12; i++) bits += R[d[i]];
  return bits + '101';
}

(async () => {
  const [src = 'ean:5901234123457', out = 'camera.mjpeg'] = process.argv.slice(2);
  const browser = await chromium.launch();
  let page;
  if (src.startsWith('ean:')) {
    const code = src.slice(4);
    const bits = ean13Bits(code);
    const W = 640, H = 480, module = 4;
    const x0 = (W - bits.length * module) / 2;
    const bars = bits.split('').map((b, i) => (b === '1' ? `<div style="position:absolute;left:${x0 + i * module}px;top:140px;width:${module}px;height:200px;background:#000"></div>` : '')).join('');
    page = await browser.newPage({ viewport: { width: W, height: H } });
    await page.setContent(`<body style="margin:0;background:#fff;width:${W}px;height:${H}px;position:relative">${bars}<div style="position:absolute;top:350px;width:100%;text-align:center;font:24px monospace">${code}</div></body>`);
  } else {
    const b64 = fs.readFileSync(src).toString('base64');
    page = await browser.newPage({ viewport: { width: 1280, height: 960 } });
    await page.setContent(`<body style="margin:0;background:#fff;display:flex;align-items:center;justify-content:center;width:1280px;height:960px"><img src="data:image/png;base64,${b64}" style="max-width:1240px;max-height:920px"></body>`);
  }
  const jpg = await page.screenshot({ type: 'jpeg', quality: 95 });
  await browser.close();
  fs.writeFileSync(out, Buffer.concat(Array.from({ length: 30 }, () => jpg)));
  console.log('wrote', out);
})();
