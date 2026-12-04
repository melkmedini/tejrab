/**
 * Smoke test for Our Kitchen.
 *
 * Runs the real app in a headless browser and checks the things that would
 * actually ruin a shopping trip if they broke. Serves the files straight from
 * disk through Playwright's router, so no web server is needed.
 *
 *   node tests/smoke.mjs
 *
 * Exits 0 if everything passed, 1 otherwise. Needs Playwright with Chromium
 * available (it is pre-installed in Claude Code cloud sessions).
 */
import { createRequire } from 'node:module';
import { readFileSync, existsSync } from 'node:fs';
import { join, extname, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

// Playwright is installed globally in cloud sessions, which ESM imports do not
// see, so resolve it the CommonJS way.
const { chromium } = createRequire(import.meta.url)('playwright');

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const TYPES = {
  '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css',
  '.png': 'image/png', '.webmanifest': 'application/manifest+json', '.json': 'application/json',
};

let failed = 0;
const check = (name, ok, detail = '') => {
  console.log(`${ok ? '  ok  ' : '  FAIL'} ${name}${ok || !detail ? '' : `\n         ${detail}`}`);
  if (!ok) failed++;
};

const browser = await chromium.launch();
// A phone-sized viewport, but not Playwright's mobile emulation: that gives the
// headless page a short "visual viewport", which puts the fixed tab bar out of
// clicking range even though it is fine on a real phone.
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });

await ctx.route('http://ourkitchen.test/**', (route) => {
  let f = new URL(route.request().url()).pathname;
  if (f.endsWith('/')) f += 'index.html';
  const fp = join(ROOT, f);
  if (!fp.startsWith(ROOT) || !existsSync(fp)) return route.fulfill({ status: 404 });
  route.fulfill({ body: readFileSync(fp), contentType: TYPES[extname(fp)] || 'application/octet-stream' });
});

const page = await ctx.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(String(e.message)));
page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
page.on('dialog', (d) => d.accept());

const tab = (name) => page.evaluate((n) => document.querySelector(`[data-tab=${n}]`).click(), name);

// The app writes to IndexedDB 200ms after the last change, so give it room
// before reading the database back.
const stored = async (kind) => {
  await page.waitForTimeout(400);
  return page.evaluate(async (k) => {
    const db = await new Promise((r) => { const q = indexedDB.open('our-kitchen', 1); q.onsuccess = () => r(q.result); });
    const items = await new Promise((r) => { const q = db.transaction('kv').objectStore('kv').get('items'); q.onsuccess = () => r(q.result || []); });
    return items.filter((i) => i.kind === k);
  }, kind);
};

try {
  await page.goto('http://ourkitchen.test/');
  await page.waitForSelector('.day');
  check('app loads and shows the week', (await page.$$('.day')).length === 7);

  /* ---- recipes ---- */
  await tab('recipes');
  await page.click('text=+ New');
  await page.fill('[name=title]', 'Chicken tagine');
  await page.fill('[name=ingredients]', 'Chicken, 1 kg\nOnions, 2\nOlives\nCumin');
  await page.click('#sheet button[value=save]');
  check('recipe saved', (await page.$$('.recipe')).length === 1);

  /* ---- plan a meal and send its ingredients to the list ---- */
  await tab('plan');
  await page.click('.day.today .slot[data-slot=dinner]');
  await page.fill('[name=title]', 'Chicken tagine');
  await page.check('[name=toList]');
  await page.click('#sheet button[value=save]');
  await page.waitForTimeout(200);

  const cats = (await stored('grocery')).map((i) => `${i.name}:${i.category}`).sort();
  check('recipe ingredients land in the right aisles',
    cats.join(',') === 'Chicken:Meat & Fish,Cumin:Spices,Olives:Pantry,Onions:Produce', cats.join(','));

  /* ---- groceries, offers and price memory ---- */
  await tab('shop');
  const offers = await page.$$eval('.offers a', (as) => as.map((a) => a.href));
  check('offer links are present and absolute', offers.length > 0 && offers.every((u) => u.startsWith('http')), offers.join(' '));

  for (const [shop, price] of [['Lidl', '1,05'], ['Netto', '0,89']]) {
    await page.click('.gitem:has-text("Onions") [data-act=editGrocery]');
    await page.fill('#sheet [name=price]', price);
    await page.selectOption('#sheet select[name=priceShop]', shop);
    await page.click('#sheet button[value=save]');
    await page.waitForTimeout(100);
  }
  const hint = (await page.textContent('.gitem:has-text("Onions") .phint')).replace(/\s+/g, ' ').trim();
  check('cheapest remembered price is shown first', hint === '💶 Netto 0,89 € · Lidl 1,05 €', hint);

  await page.click('.gitem:has-text("Olives") .check');
  await page.waitForTimeout(100);
  check('ticking an item moves it to the cart', (await page.$$('.gname.done')).length === 1);

  /* ---- baby & drugstore ---- */
  await tab('drug');
  for (const n of ['Diapers size 2', 'Bodysuits', 'Vitamin D drops', 'Toothpaste']) {
    await page.fill('#dName', n);
    await page.press('#dName', 'Enter');
    await page.waitForTimeout(80);
  }
  const sections = (await stored('drug')).map((i) => `${i.name}:${i.section}`);
  check('drugstore items are filed in the right section',
    sections.join(',') === 'Diapers size 2:care,Bodysuits:clothes,Vitamin D drops:pharmacy,Toothpaste:drugstore', sections.join(','));

  /* ---- receipts and expenses ---- */
  await tab('money');
  const jpeg = await page.evaluate(() => {
    const c = document.createElement('canvas');
    c.width = 400; c.height = 700;
    const x = c.getContext('2d');
    x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height);
    x.fillStyle = '#000'; x.font = '18px sans-serif';
    x.fillText('dm drogerie markt', 20, 40);
    x.fillText('SUMME  23,45 EUR', 20, 100);
    return c.toDataURL('image/jpeg', 0.7).split(',')[1];
  });
  await page.setInputFiles('input[data-change=receipt]', { name: 'receipt.jpg', mimeType: 'image/jpeg', buffer: Buffer.from(jpeg, 'base64') });
  await page.waitForSelector('#sheet[open] img.preview');
  await page.selectOption('#sheet select[name=store]', 'dm');
  await page.fill('#sheet [name=amount]', '23,45');
  await page.click('#sheet button[value=save]');

  await page.click('[data-act=editExpense]:has-text("+ Expense")');
  await page.selectOption('#sheet select[name=store]', 'Apotheke');
  await page.fill('#sheet [name=amount]', '12.80');
  await page.click('#sheet button[value=save]');
  await page.waitForTimeout(200);

  const body = await page.textContent('#view');
  check('monthly total adds up', body.includes('36,25'), body.slice(0, 120));
  check('drugstore and Apotheke are totalled apart', body.includes('23,45') && body.includes('12,80'));

  await page.evaluate(() => document.querySelector('[data-act=moneyView][data-v=receipts]').click());
  await page.waitForTimeout(400);
  const thumb = await page.getAttribute('.rtile img.thumb', 'src');
  check('receipt photo is stored and shown', !!thumb && thumb.startsWith('data:image/'));

  /* ---- everything survives a restart ---- */
  await page.reload();
  await page.waitForSelector('.day');
  await tab('shop');
  await page.waitForTimeout(300);
  const after = (await page.textContent('.gitem:has-text("Onions") .phint')).replace(/\s+/g, ' ').trim();
  check('data and prices survive a reload', after === '💶 Netto 0,89 € · Lidl 1,05 €', after);

  check('no console or page errors', errors.length === 0, errors.join(' | '));
} catch (e) {
  check('test run completed', false, e.message);
} finally {
  await browser.close();
}

console.log(failed ? `\n${failed} check(s) FAILED` : '\nAll checks passed');
process.exit(failed ? 1 : 0);
