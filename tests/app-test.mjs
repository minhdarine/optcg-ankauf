// Klickt die App im iPhone-Format durch (lokaler Server muss auf :8765 laufen) und macht Screenshots.
import { chromium, devices } from 'playwright';

const browser = await chromium.launch({ channel: 'chrome' });
const ctx = await browser.newContext({ ...devices['iPhone 13'], defaultBrowserType: undefined });
const page = await ctx.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));

await page.goto('http://127.0.0.1:8765/');
await page.waitForFunction(() => document.querySelector('#date').textContent.startsWith('Preise'));
console.log('Kopfzeile:', await page.textContent('#date'));
console.log('Warenkorb-Leiste sichtbar bei 0:', await page.isVisible('#cartBar'));

const count = async () => page.$$eval('.tile', (t) => t.length);
for (const q of ['zorro', 'OP05-119', 'op05119', 'shanks', 'Monkey D Lufy', 'boa hankok']) {
  await page.fill('#q', q);
  const n = await count();
  const first = await page.$$eval('.tile .meta', (m) => m.slice(0, 3).map((x) => x.textContent.replace(/\s+/g, ' ').trim()));
  console.log(`Suche "${q}": ${n} Treffer`, first);
}

await page.fill('#q', 'OP05-119');
await page.waitForTimeout(2500);
await page.screenshot({ path: '.cache/test-suche.png' });
const imgsOk = await page.$$eval('.tile img', (is) => is.filter((i) => i.complete && i.naturalWidth > 0).length);
console.log('Bilder geladen:', imgsOk);

// 3 Karten in den Warenkorb: Normal, Alt Art, Manga
const tap = (i) => page.locator('.tile .add').nth(i).click();
await tap(0); await tap(1); await tap(1); await tap(2);
console.log('Leiste:', (await page.textContent('#cartBar')).replace(/\s+/g, ' ').trim());
await page.click('#cartBar');
await page.selectOption('.crow[data-idx="1"] select', 'EX');
await page.waitForTimeout(800);
await page.screenshot({ path: '.cache/test-warenkorb.png', fullPage: true });
console.log('Summen:', (await page.textContent('#sums')).replace(/\s+/g, ' ').trim());
console.log('Cardmarket-Link:', await page.getAttribute('.crow a.pill', 'href'));

// Offline-Test: warten bis der Service Worker bereit ist, dann ohne Netz neu laden
await page.evaluate(() => navigator.serviceWorker.ready);
await page.waitForTimeout(1500);
await ctx.setOffline(true);
await page.reload();
await page.waitForFunction(() => document.querySelector('#date').textContent.length > 0 && !document.querySelector('#date').textContent.startsWith('Lade'));
await page.fill('#q', 'OP05-119');
await page.waitForTimeout(1000);
console.log('Offline: Kopfzeile', await page.textContent('#date'), '| Treffer', await count(),
  '| Bilder', await page.$$eval('.tile img', (is) => is.filter((i) => i.complete && i.naturalWidth > 0).length),
  '| Warenkorb', (await page.textContent('#cartBar')).replace(/\s+/g, ' ').trim());
await page.screenshot({ path: '.cache/test-offline.png' });

const real = errors.filter((e) => !/404/.test(e));
console.log('JS-Fehler:', real.length ? real : 'keine', `(404 für fehlende Bilder: ${errors.length - real.length})`);
await browser.close();
