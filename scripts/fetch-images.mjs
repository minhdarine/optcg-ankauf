// Lädt die Kartenbilder von Bandai und speichert sie verkleinert (240 px, WebP) unter app/img/.
// Bandai erlaubt kein Einbinden auf fremden Seiten (Cross-Origin-Resource-Policy: same-site),
// daher bringt die App die Bilder selbst mit. Vorhandene Bilder werden übersprungen.
import fs from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { chromium } from 'playwright';

const BASE = 'https://en.onepiece-cardgame.com/images/cardlist/card/';
// Versionen, die nur Cardmarket listet: Bild von Limitless (gleiche Version), sonst keins
const LL = 'https://limitlesstcg.nyc3.cdn.digitaloceanspaces.com/one-piece/';
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36';
const WIDTH = 240;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const { cards } = JSON.parse(await fs.readFile('app/data/cards.json', 'utf8'));
await fs.mkdir('app/img', { recursive: true });
const todo = cards.filter((c) => (c.img || c.limg) && !existsSync(`app/img/${c.id}.webp`));
console.log(`${cards.length} Karten, ${todo.length} Bilder fehlen`);
if (!todo.length) process.exit(0);

const browser = await chromium.launch({ channel: 'chrome' });
const page = await browser.newPage();
await page.setContent('<html><body></body></html>');

let done = 0, failed = [];
const t0 = Date.now();
const queue = [...todo];
async function worker() {
  for (let c = queue.shift(); c; c = queue.shift()) await one(c);
}
async function one(c) {
  try {
    const urls = c.img ? [BASE + c.img] : [`${LL}${c.limg}_EN.webp`, `${LL}${c.limg}_JP.webp`];
    let res;
    for (const u of urls) { res = await fetch(u, { headers: { 'User-Agent': UA } }); if (res.ok) break; }
    if (!res.ok) throw new Error(res.status);
    const type = res.headers.get('content-type') || 'image/png';
    const b64 = Buffer.from(await res.arrayBuffer()).toString('base64');
    const out = await page.evaluate(async ({ b64, width, type }) => {
      const bin = Uint8Array.from(atob(b64), (ch) => ch.charCodeAt(0));
      const bmp = await createImageBitmap(new Blob([bin], { type }));
      const h = Math.round((bmp.height / bmp.width) * width);
      const cv = new OffscreenCanvas(width, h);
      const ctx = cv.getContext('2d');
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(bmp, 0, 0, width, h);
      const blob = await cv.convertToBlob({ type: 'image/webp', quality: 0.78 });
      const buf = new Uint8Array(await blob.arrayBuffer());
      let s = ''; for (let i = 0; i < buf.length; i += 0x8000) s += String.fromCharCode(...buf.subarray(i, i + 0x8000));
      return btoa(s);
    }, { b64, width: WIDTH, type });
    await fs.writeFile(`app/img/${c.id}.webp`, Buffer.from(out, 'base64'));
  } catch (e) {
    failed.push(`${c.id} (${e.message})`);
  }
  done++;
  if (done % 250 === 0) console.log(`${done}/${todo.length} (${Math.round((Date.now() - t0) / 1000)} s)`);
  await sleep(250);
}
await Promise.all([worker(), worker(), worker()]); // 3 parallele Abrufe
await browser.close();
console.log(`Fertig: ${done - failed.length} Bilder in ${Math.round((Date.now() - t0) / 60000)} Min.${failed.length ? ` | Fehler: ${failed.length} ${failed.slice(0, 10).join(', ')}` : ''}`);
