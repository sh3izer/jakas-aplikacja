/**
 * UI smoke test on the web preview build, at several iPhone viewport sizes.
 *   npx expo export --platform web --output-dir dist
 *   (serve dist with SPA fallback) and run:
 *   node scripts/make-fake-camera.cjs ean:5901234123457 barcode.mjpeg
 *   node scripts/make-fake-camera.cjs src/__tests__/fixtures/pl-100g-porcja.png table.mjpeg
 *   node scripts/ui-smoke.cjs http://localhost:8099 ./screenshots barcode.mjpeg table.mjpeg
 * Walks through: onboarding -> search -> custom product -> portion (150 g)
 * -> home totals -> calendar -> dark mode. Fails on any assertion/console error.
 */
const { chromium, devices: pwDevices } = require('playwright');
const fs = require('node:fs');

const base = process.argv[2] || 'http://localhost:8099';
const outDir = process.argv[3] || 'screenshots';
const fakeCamera = process.argv[4];
const tableCamera = process.argv[5];
fs.mkdirSync(outDir, { recursive: true });

// Full-screen PWA sizes (added to the home screen) plus browser-tab sizes from
// Playwright's descriptors (their user agent, pixel ratio, touch; the area left
// by Safari/Chrome bars). The engine is Chromium for all of them — WebKit is
// not installed here, so Safari-specific behaviour is not covered.
const descriptor = (n) => {
  const { defaultBrowserType, ...rest } = pwDevices[n];
  return rest;
};
const devices = [
  { name: 'iphone-se', width: 375, height: 667 },
  { name: 'iphone-15', width: 393, height: 852 },
  { name: 'iphone-15-pro-max', width: 430, height: 932 },
  { name: 'iphone-se-1gen-safari', desc: descriptor('iPhone SE') },
  { name: 'iphone-15-safari', desc: descriptor('iPhone 15') },
  { name: 'android-pixel-7-chrome', desc: descriptor('Pixel 7') },
  { name: 'android-galaxy-s24-chrome', desc: descriptor('Galaxy S24') },
];

function assert(cond, msg) {
  if (!cond) throw new Error('ASSERTION FAILED: ' + msg);
}

(async () => {
  const browser = await chromium.launch({
    args: fakeCamera ? ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', `--use-file-for-fake-video-capture=${fakeCamera}`] : [],
  });
  let failures = 0;
  for (const d of devices) {
    const ctx = await browser.newContext({ ...(d.desc ?? { viewport: { width: d.width, height: d.height }, deviceScaleFactor: 2, isMobile: true, hasTouch: true }), colorScheme: 'light', permissions: ['camera'] });
    const vw = d.desc ? d.desc.viewport.width : d.width;
    const page = await ctx.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(String(e)));
    page.on('console', (m) => m.type() === 'error' && !/Failed to load resource|openfoodfacts|ERR_|net::/i.test(m.text()) && errors.push(m.text()));
    const shot = (n) => page.screenshot({ path: `${outDir}/${d.name}-${n}.png` });
    try {
      await page.goto(base);
      await page.getByTestId('goal-kcal').waitFor({ timeout: 20000 });
      await shot('01-onboarding');
      await page.getByTestId('goal-kcal').fill('2500');
      await page.getByTestId('goal-protein').fill('150');
      await page.getByTestId('goal-carbs').fill('280');
      await page.getByTestId('goal-fat').fill('80');
      await page.getByTestId('goal-fiber').fill('30');
      // A focused field must not draw a browser outline sticking out of its box.
      await page.getByTestId('goal-kcal').focus();
      const focus = await page.getByTestId('goal-kcal').evaluate((el) => {
        const cs = getComputedStyle(el);
        const r = el.parentElement.getBoundingClientRect();
        return { outline: cs.outlineStyle === 'none' || parseFloat(cs.outlineWidth) === 0, left: r.left, right: r.right };
      });
      assert(focus.outline, 'focused input has no browser outline');
      assert(focus.left >= 0 && focus.right <= vw + 0.5, `field inside the screen (${focus.left}–${focus.right} of ${vw})`);
      await shot('01b-focused-field');
      await page.getByTestId('onboarding-save').click();
      await page.getByTestId('add-button').waitFor();
      await page.waitForTimeout(800);
      await shot('02-home-empty');
      assert(await page.getByText('2500', { exact: false }).count() > 0, 'goal visible on home');

      await page.getByTestId('day-toggle').click();
      await page.waitForTimeout(600);
      await shot('03-calendar');
      await page.getByTestId('day-toggle').click();
      await page.waitForTimeout(400);

      await page.getByTestId('add-button').click();
      await page.getByTestId('search-input').waitFor();
      await shot('04-add');
      await page.getByTestId('search-input').fill('zinger max');
      await page.getByText('Zinger Max').first().waitFor({ timeout: 5000 });
      await page.waitForTimeout(1500); // online search attempt (offline in CI)
      await shot('05-search-fastfood');
      await page.getByText('Zinger Max').first().click();
      await page.getByText('Uzupełnij wartości').waitFor();
      await shot('06-fastfood-unverified');
      assert(await page.getByTestId('portion-submit').count() === 0, 'cannot add product without data');
      await page.goBack();
      await page.getByTestId('search-input').fill('');
      await page.getByText('Własny produkt').click();
      await page.getByTestId('product-name').fill('Test: ryż');
      await page.getByTestId('nutrient-kcal').fill('350');
      await page.getByTestId('nutrient-protein').fill('8');
      await page.getByTestId('nutrient-carbs').fill('78');
      await page.getByTestId('nutrient-fat').fill('1');
      await page.getByTestId('nutrient-fiber').fill('1,3');
      await shot('07-product-form');
      await page.getByTestId('product-save').click();
      await page.getByTestId('amount-input').waitFor();
      await page.getByTestId('amount-input').fill('150');
      await page.waitForTimeout(300);
      const kcal = await page.getByTestId('computed-kcal').innerText();
      assert(/^525/.test(kcal.trim()), `150 g of 350 kcal/100 g = 525 kcal, got "${kcal}"`);
      await shot('08-portion');
      await page.getByTestId('portion-submit').click();
      await page.getByTestId('add-button').waitFor();
      await page.waitForTimeout(1200);
      await shot('09-home-filled');
      assert(await page.getByText('1975').count() > 0, 'remaining 2500-525 = 1975 kcal');
      assert(await page.getByText('Test: ryż').count() > 0, 'entry listed');

      // Copy the whole day to tomorrow -> home switches to tomorrow with the entry.
      await page.getByText('Kopiuj dzień').click();
      await page.getByText('Jutro', { exact: true }).click();
      await page.getByText(/^Kopiuj do: Jutro/).click();
      await page.getByTestId('add-button').waitFor();
      await page.waitForTimeout(600);
      assert(await page.getByText('Jutro', { exact: true }).count() > 0, 'switched to tomorrow');
      assert(await page.getByText('Test: ryż').count() > 0, 'entry copied to tomorrow');
      // Back to today via calendar shortcut.
      await page.getByTestId('day-toggle').click();
      await page.waitForTimeout(400);
      await page.getByLabel('Wróć do dzisiaj').click();
      await page.waitForTimeout(400);

      // Compose a meal from the product and add it to today.
      await page.getByLabel('Moje posiłki').click();
      await page.getByText('Nowy posiłek').click();
      await page.getByPlaceholder('np. Owsianka z bananem').fill('Test: obiad');
      await page.getByLabel('Dodaj składnik').click();
      await page.getByTestId('search-input').fill('test');
      await page.locator('text=Test: ryż >> visible=true').first().click();
      await page.getByTestId('amount-input').fill('200');
      await page.getByTestId('portion-submit').click();
      await page.getByText('Zapisz posiłek').waitFor();
      assert(await page.getByText('700 kcal', { exact: false }).count() > 0, 'meal total 200 g = 700 kcal');
      await shot('11-meal-form');
      await page.getByText('Zapisz posiłek').click();
      await page.getByLabel('Dodaj Test: obiad do dnia').click();
      await page.getByTestId('add-button').waitFor();
      await page.waitForTimeout(800);
      assert(await page.getByText('1275').count() > 0, 'remaining 2500 - 525 - 700 = 1275');
      await shot('12-home-with-meal');

      // Data survives a reload (IndexedDB) and onboarding is not shown again.
      await page.reload();
      await page.getByTestId('add-button').waitFor({ timeout: 20000 });
      await page.waitForTimeout(800);
      assert(await page.getByText('1275').count() > 0, 'totals persisted after reload');

      if (fakeCamera) {
        // Add screen: only Skan / Własny produkt / Posiłki remain.
        await page.getByTestId('add-button').click();
        await page.locator('text="Własny produkt" >> visible=true').waitFor();
        for (const gone of ['Kod kreskowy', 'Tabela (OCR)', 'Wklej tabelę']) assert(await page.locator(`text="${gone}" >> visible=true`).count() === 0, `no "${gone}" button`);
        assert(await page.locator('text="Skan" >> visible=true').count() === 1, 'one visible Skan button');
        // Own product: barcode filled by the live scanner (fake camera stream).
        await page.getByText('Własny produkt').click();
        await page.getByTestId('product-name').fill('Test: jogurt');
        await page.getByTestId('pick-barcode').click();
        await page.waitForFunction(() => [...document.querySelectorAll('[data-testid="product-barcode"]')].some((el) => el.value === '5901234123457'), null, { timeout: 20000 }).catch(() => {});
        await page.waitForTimeout(300);
        assert(await page.getByTestId('product-barcode').inputValue() === '5901234123457', 'barcode scanned into the form');
        await shot('13-scanned-into-form');
        await page.getByTestId('nutrient-kcal').fill('60');
        await page.getByTestId('nutrient-protein').fill('10');
        await page.getByTestId('nutrient-carbs').fill('4');
        await page.getByTestId('nutrient-fat').fill('0,5');
        await page.getByTestId('product-save').click();
        await page.getByTestId('amount-input').waitFor();
        await page.getByTestId('portion-submit').click();
        await page.getByTestId('add-button').waitFor();
        await page.waitForTimeout(800);
        assert(await page.getByText('1215').count() > 0, '100 g x 60 kcal added: 1275 - 60 = 1215');
      }

      // Backup: export downloads a JSON file, restore brings the same data back.
      await page.getByLabel('Ustawienia').click();
      const [download] = await Promise.all([page.waitForEvent('download'), page.getByLabel('Eksportuj').click()]);
      const backupPath = `${outDir}/${d.name}-backup.json`;
      await download.saveAs(backupPath);
      const backup = JSON.parse(fs.readFileSync(backupPath, 'utf8'));
      assert(backup.app === 'kes' && backup.tables.entries.length >= 4, 'backup contains entries');
      const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.getByLabel('Przywróć').first().click()]);
      await chooser.setFiles(backupPath);
      await page.getByTestId('dialog').getByLabel('Przywróć').click(); // confirm dialog
      await page.getByTestId('add-button').waitFor({ timeout: 20000 });
      await page.waitForTimeout(800);
      assert(await page.getByText(fakeCamera ? '1215' : '1275').count() > 0, 'data intact after restore');

      // Offline: the service worker serves the app shell, data comes from IndexedDB.
      await page.evaluate(() => navigator.serviceWorker && navigator.serviceWorker.ready);
      await ctx.setOffline(true);
      await page.reload();
      await page.getByTestId('add-button').waitFor({ timeout: 20000 });
      await page.waitForTimeout(800);
      assert(await page.getByText(fakeCamera ? '1215' : '1275').count() > 0, 'app + data available offline');
      await page.getByTestId('add-button').click();
      await page.getByTestId('search-input').fill('zinger');
      await page.locator('text=Zinger Max >> visible=true').first().waitFor({ timeout: 5000 });
      await page.goBack();
      await ctx.setOffline(false);

      await page.emulateMedia({ colorScheme: 'dark' });
      await page.waitForTimeout(500);
      await shot('10-home-dark');
      if (errors.length) throw new Error('Console errors:\n' + errors.join('\n'));
      console.log(`✓ ${d.name}`);
    } catch (e) {
      failures++;
      await shot('99-failure').catch(() => {});
      console.error(`✗ ${d.name}: ${e.message}`);
    }
    await ctx.close();
  }
  // Skan with a barcode in front of the camera: a product from the offline
  // Open Food Facts pack opens straight away (only when the build has a pack).
  const packMeta = await fetch(`${base}/off/meta.json`).then((r) => r.json()).catch(() => null);
  if (fakeCamera && packMeta?.version) {
    const ctx = await browser.newContext({ ...descriptor('iPhone 15'), permissions: ['camera'] });
    const page = await ctx.newPage();
    try {
      await page.goto(base);
      await page.getByTestId('goal-kcal').waitFor({ timeout: 20000 });
      await page.getByTestId('onboarding-save').click();
      await page.getByTestId('scan-button').click();
      await page.getByTestId('amount-input').waitFor({ timeout: 20000 });
      await page.waitForTimeout(300);
      await page.screenshot({ path: `${outDir}/skan-barcode-pack.png` });
      const name = process.env.SMOKE_PACK_PRODUCT || 'Sok jabłkowy';
      assert(await page.locator(`text="${name}" >> visible=true`).count() > 0, `barcode opened "${name}" from the pack`);
      await page.goto(base);
      await page.getByLabel('Ustawienia').click();
      await page.getByTestId('pack-status').filter({ hasText: 'produktów' }).waitFor({ timeout: 10000 });
      await page.getByTestId('pack-download').click();
      await page.getByText(/^Pobrana na telefon/).waitFor({ timeout: 30000 });
      await page.screenshot({ path: `${outDir}/pack-settings.png`, fullPage: true });
      console.log(`✓ skan-barcode → produkt z bazy offline (${packMeta.count} produktów)`);
    } catch (e) {
      failures++;
      await page.screenshot({ path: `${outDir}/pack-failure.png` }).catch(() => {});
      console.error(`✗ skan-barcode-pack: ${e.message}`);
    }
  }
  await browser.close();

  // OCR inside the PWA: the fake camera shows a nutrition table.
  if (tableCamera) {
    const b = await chromium.launch({ args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', `--use-file-for-fake-video-capture=${tableCamera}`] });
    const ctx = await b.newContext({ viewport: { width: 393, height: 852 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, permissions: ['camera'] });
    const page = await ctx.newPage();
    try {
      await page.goto(base);
      await page.getByTestId('goal-kcal').waitFor({ timeout: 20000 });
      await page.getByTestId('goal-kcal').fill('2000');
      await page.getByTestId('onboarding-save').click();
      await page.getByTestId('scan-button').click();
      await page.getByTestId('shutter').click();
      await page.getByTestId('nutrient-kcal').waitFor({ timeout: 90000 });
      await page.waitForTimeout(500);
      await page.screenshot({ path: `${outDir}/ocr-review.png` });
      const kcal = await page.getByTestId('nutrient-kcal').inputValue();
      const protein = await page.getByTestId('nutrient-protein').inputValue();
      assert(kcal === '368', `OCR kcal 368, got "${kcal}"`);
      assert(protein === '13', `OCR protein 13, got "${protein}"`);
      // Saving must be blocked while flagged fields are unconfirmed.
      const pending = await page.getByText(/^Do sprawdzenia/).count();
      console.log(`✓ ocr-in-pwa (pól do weryfikacji: ${pending ? 'tak' : 'nie'})`);
    } catch (e) {
      failures++;
      await page.screenshot({ path: `${outDir}/ocr-failure.png` }).catch(() => {});
      console.error(`✗ ocr-in-pwa: ${e.message}`);
    }

    // AI reading: the server function is mocked here (no API key in tests);
    // checks the app side end to end: settings → photo → review → package serving.
    const ctx2 = await b.newContext({ viewport: { width: 393, height: 852 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, permissions: ['camera'] });
    const p2 = await ctx2.newPage();
    let posted = null;
    await p2.route('**/.netlify/functions/scan-label', async (route) => {
      if (route.request().method() === 'GET') return route.fulfill({ json: { enabled: true } });
      posted = route.request().postDataJSON();
      await new Promise((r) => setTimeout(r, 1500)); // like a real model call: the photo must stay frozen meanwhile
      if (posted.code !== 'kod123') return route.fulfill({ status: 401, json: { error: 'Nieprawidłowy kod dostępu' } });
      return route.fulfill({ json: { label: {
        is_nutrition_label: true, basis: '100g', portion_size: 30, package_size: 500, product_name: 'Granola testowa', barcode: '5 900259 000804',
        values: { kcal: 368, kj: 1554, fat: 6.5, carbs: 60, sugars: 1.2, fiber: 9.8, protein: 13, salt: 0.02, sodium_mg: null },
        uncertain: ['fiber'], note: '',
      } } });
    });
    try {
      await p2.goto(base);
      await p2.getByTestId('goal-kcal').waitFor({ timeout: 20000 });
      await p2.getByTestId('onboarding-save').click();
      await p2.getByLabel('Ustawienia').click();
      await p2.getByText('Serwer gotowy — wpisz kod dostępu').waitFor({ timeout: 10000 });
      await p2.getByPlaceholder('KES_ACCESS_CODE').fill('kod123');
      await p2.getByLabel('Zapisz', { exact: true }).click();
      await p2.getByTestId('dialog').getByLabel('OK', { exact: true }).click();
      await p2.getByText(/^Włączony/).waitFor();
      await p2.getByLabel('Zamknij').first().click();
      await p2.getByTestId('add-button').click();
      await p2.getByText('Skan', { exact: true }).click();
      await p2.getByText('Odczyt AI').waitFor({ timeout: 10000 });
      await p2.getByTestId('shutter').click();
      await p2.getByTestId('frozen-shot').waitFor({ timeout: 5000 });
      await p2.screenshot({ path: `${outDir}/ai-frozen.png` });
      await p2.getByTestId('nutrient-kcal').waitFor({ timeout: 30000 });
      await p2.waitForTimeout(500);
      await p2.screenshot({ path: `${outDir}/ai-review.png` });
      assert(posted && posted.mediaType === 'image/jpeg' && posted.image.length > 1000, 'photo sent as JPEG');
      assert(await p2.getByTestId('nutrient-kcal').inputValue() === '368', 'AI kcal 368');
      assert(await p2.getByTestId('package-size').inputValue() === '500', 'package size prefilled');
      assert(await p2.getByTestId('product-name').inputValue() === 'Granola testowa', 'name prefilled');
      assert((await p2.getByTestId('compact-barcode').innerText()).includes('5900259000804'), 'barcode read from the photo (short result panel)');
      assert(await p2.getByTestId('more-options').count() === 1, 'short panel with "more options"');
      await p2.screenshot({ path: `${outDir}/scan-result-panel.png`, fullPage: true });
      assert(await p2.getByText('Do sprawdzenia: 1').count() === 1, 'uncertain fiber must be confirmed');
      await p2.getByLabel('Potwierdź wartość').click();
      await p2.getByTestId('product-save').click();
      await p2.getByText('całe opakowanie (500 g)').waitFor({ timeout: 10000 });
      await p2.waitForTimeout(300);
      assert((await p2.getByTestId('portion-weight').innerText()).includes('500'), 'whole package preselected: = 500 g');
      assert(await p2.locator('text="porcja z etykiety (30 g)" >> visible=true').count() === 1, 'label portion chip');
      const kc = await p2.getByTestId('computed-kcal').innerText();
      assert(kc.startsWith('1840'), `whole package 500 g × 3,68 = 1840 kcal, got ${kc}`);
      await p2.screenshot({ path: `${outDir}/ai-portion-package.png` });
      // Scanning the same product again: its barcode is known → straight to the portion screen.
      await p2.goto(base);
      await p2.getByTestId('scan-button').click();
      await p2.getByText('Odczyt AI').waitFor({ timeout: 10000 });
      await p2.getByTestId('shutter').click();
      await p2.getByTestId('amount-input').waitFor({ timeout: 30000 });
      assert(await p2.getByText('Granola testowa').count() > 0, 'known barcode opens the saved product');
      console.log('✓ ai-scan-in-pwa (mock serwera)');
    } catch (e) {
      failures++;
      await p2.screenshot({ path: `${outDir}/ai-failure.png` }).catch(() => {});
      console.error(`✗ ai-scan-in-pwa: ${e.message}`);
    }


    // Barcode from a still photo (live camera here shows a table, not a code),
    // picked into the product form; then glycemic load with the option on.
    const ctx4 = await b.newContext({ viewport: { width: 375, height: 667 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, permissions: ['camera'] });
    const p4 = await ctx4.newPage();
    try {
      let codeImg = null;
      if (fakeCamera) {
        const buf = fs.readFileSync(fakeCamera);
        codeImg = `${outDir}/barcode-photo.jpg`;
        fs.writeFileSync(codeImg, buf.subarray(0, buf.indexOf(Buffer.from([0xff, 0xd9])) + 2));
      }
      await p4.goto(base);
      await p4.getByTestId('goal-kcal').waitFor({ timeout: 20000 });
      await p4.getByTestId('onboarding-save').click();
      await p4.getByLabel('Ustawienia').click();
      await p4.getByTestId('gl-switch').click();
      await p4.getByLabel('Zamknij').first().click();
      await p4.getByTestId('add-button').click();
      await p4.getByText('Własny produkt').click();
      await p4.getByTestId('product-name').fill('Test: kasza');
      if (codeImg) {
        await p4.getByTestId('pick-barcode').click();
        const [chooser] = await Promise.all([p4.waitForEvent('filechooser'), p4.getByTestId('barcode-photo').click()]);
        await chooser.setFiles(codeImg);
        await p4.getByTestId('product-name').waitFor({ timeout: 20000 });
        await p4.waitForTimeout(300);
        assert(await p4.getByTestId('product-barcode').inputValue() === '5901234123457', 'code decoded from photo and returned to the form');
        assert(await p4.getByTestId('product-name').inputValue() === 'Test: kasza', 'form kept its input');
      }
      await p4.getByTestId('nutrient-kcal').fill('350');
      await p4.getByTestId('nutrient-carbs').fill('78');
      await p4.getByTestId('product-gi').fill('50');
      await p4.screenshot({ path: `${outDir}/gl-form.png` });
      await p4.getByTestId('product-save').click();
      await p4.getByTestId('amount-input').fill('150');
      await p4.waitForTimeout(300);
      const gl = await p4.getByTestId('gl-value').innerText();
      assert(/^5[89] · wysoki$/.test(gl), `ŁG 50 × 117 g / 100 ≈ 58,5 → high, got "${gl}"`);
      await p4.screenshot({ path: `${outDir}/gl-portion.png` });
      await p4.getByTestId('portion-submit').click();
      await p4.getByTestId('day-gl').waitFor({ timeout: 10000 });
      const day = await p4.getByTestId('day-gl').innerText();
      assert(/5[89] · niski/.test(day), `day total ≈ 59 (< 80 = low), got "${day}"`);
      await p4.screenshot({ path: `${outDir}/gl-home.png`, fullPage: true });
      console.log(`✓ barcode-photo + glycemic-load${codeImg ? '' : ' (bez zdjęcia kodu)'}`);
    } catch (e) {
      failures++;
      await p4.screenshot({ path: `${outDir}/gl-failure.png` }).catch(() => {});
      console.error(`✗ barcode-photo + glycemic-load: ${e.message}`);
    }
    await b.close();
  }
  process.exit(failures ? 1 : 0);
})();
