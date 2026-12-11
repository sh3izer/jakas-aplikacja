/**
 * Renders nutrition-table images used by src/__tests__/ocr.e2e.test.ts.
 *   node scripts/render-ocr-fixtures.cjs
 */
const { chromium } = require('playwright');
const tables = {
  'pl-100g-porcja': [['Wartość odżywcza', 'w 100 g', 'w porcji 30 g'], ['Wartość energetyczna', '1554 kJ / 368 kcal', '466 kJ / 110 kcal'], ['Tłuszcz', '6,5 g', '2,0 g'], ['w tym kwasy tłuszczowe nasycone', '1,1 g', '0,3 g'], ['Węglowodany', '60 g', '18 g'], ['w tym cukry', '1,2 g', '0,4 g'], ['Błonnik', '9,8 g', '2,9 g'], ['Białko', '13 g', '3,9 g'], ['Sól', '0,02 g', '0,01 g']],
  'pl-napoj-100ml': [['Informacja żywieniowa', '100 ml'], ['Energia', '180 kJ / 42 kcal'], ['Tłuszcz', '0 g'], ['Węglowodany', '10,6 g'], ['w tym cukry', '10,6 g'], ['Białko', '0 g'], ['Sól', '0 g']],
  'pl-bez-ramek': [['Wartości odżywcze w 100 g produktu', ''], ['Wartość energetyczna', '1046 kJ / 250 kcal'], ['Tłuszcz', '12 g'], ['– w tym kwasy nasycone', '7,5 g'], ['Węglowodany', '3,5 g'], ['– w tym cukry', '3,5 g'], ['Białko', '32 g'], ['Sól', '1,6 g']],
};
(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 900, height: 700 }, deviceScaleFactor: 2 });
  for (const [name, rows] of Object.entries(tables)) {
    const border = name.includes('bez-ramek') ? 'none' : '1px solid #000';
    await page.setContent(`<body style="margin:0;background:#fff"><table style="font:22px Helvetica,Arial;border-collapse:collapse;margin:30px">${rows.map((r) => `<tr>${r.map((c) => `<td style="border:${border};padding:6px 14px">${c}</td>`).join('')}</tr>`).join('')}</table></body>`);
    await page.locator('table').screenshot({ path: `src/__tests__/fixtures/${name}.png` });
    console.log('wrote', name);
  }
  await browser.close();
})();
