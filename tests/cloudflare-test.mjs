// Cloudflare-Machbarkeitstest: Kommen wir an die echten 1. Werte (EN, NM) auf Cardmarket?
// Läuft mit installiertem Chrome und einem eigenen Profil (.browser-profile), sichtbar (nicht headless).
import { chromium } from 'playwright';
import path from 'node:path';

const PROFILE = path.resolve('.browser-profile');
const CARDS = process.argv.slice(2).length ? process.argv.slice(2) : ['OP05-119', 'OP01-120', 'ST01-012'];
const BASE = 'https://www.cardmarket.com/en/OnePiece';
// Cardmarket-Filter: language=1 Englisch, minCondition=2 Near Mint, sellerCountry=7 Deutschland
const FILTER = 'language=1&minCondition=2';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const pause = () => sleep(4000 + Math.random() * 4000); // schonend

async function waitPastCloudflare(page) {
  for (let i = 0; i < 90; i++) {
    const title = await page.title();
    if (!/just a moment|einen moment|attention required/i.test(title)) {
      if (i > 0) { await page.waitForLoadState('domcontentloaded').catch(() => {}); await sleep(2000); }
      return true;
    }
    if (i === 0) console.log('  Cloudflare-Prüfung sichtbar, warte (ggf. im Fenster bestätigen) ...');
    await sleep(1000);
  }
  return false;
}

async function offers(page, url) {
  await page.goto(url, { waitUntil: 'domcontentloaded' });
  if (!(await waitPastCloudflare(page))) return { blocked: true };
  await page.waitForSelector('.article-row, .noResults, #table', { timeout: 20000 }).catch(() => {});
  const prices = await page.$$eval('.article-row', (rows) =>
    rows.map((r) => {
      const t = r.querySelector('.price-container')?.textContent || '';
      const m = t.match(/([\d.]+,\d{2})/);
      return m ? parseFloat(m[1].replace(/\./g, '').replace(',', '.')) : null;
    }).filter((p) => p != null)
  );
  return { prices };
}

const ctx = await chromium.launchPersistentContext(PROFILE, {
  channel: 'chrome',
  headless: false,
  viewport: { width: 1280, height: 900 },
  locale: 'de-DE',
});
const page = ctx.pages()[0] || (await ctx.newPage());
const t0 = Date.now();

for (const card of CARDS) {
  console.log(`\n== ${card}`);
  await page.goto(`${BASE}/Products/Search?searchString=${encodeURIComponent(card)}`, { waitUntil: 'domcontentloaded' });
  if (!(await waitPastCloudflare(page))) { console.log('  BLOCKIERT (Suche)'); continue; }
  let productUrl = page.url().includes('/Products/Singles/') ? page.url().split('?')[0] : null;
  const links = productUrl ? [productUrl] : await page.$$eval('a[href*="/Products/Singles/"]', (as) => [...new Set(as.map((a) => a.href.split('?')[0]))]);
  console.log(`  Produkte gefunden: ${links.length}`, links.slice(0, 4));
  if (!links.length) continue;
  productUrl = links[0];
  await pause();
  const intl = await offers(page, `${productUrl}?${FILTER}`);
  await pause();
  const de = await offers(page, `${productUrl}?${FILTER}&sellerCountry=7`);
  const fmt = (r) => (r.blocked ? 'BLOCKIERT' : `${r.prices.length} Angebote, günstigste: ${r.prices.slice(0, 3).join(' / ') || '-'}`);
  console.log(`  International: ${fmt(intl)}`);
  console.log(`  Deutschland:   ${fmt(de)}`);
  await pause();
}

console.log(`\nDauer: ${((Date.now() - t0) / 1000).toFixed(0)} s für ${CARDS.length} Karten`);
await ctx.close();
