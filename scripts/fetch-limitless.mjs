// Lädt pro Kartennummer die Versionsliste von Limitless TCG (onepiece.limitlesstcg.com/cards/<Nummer>).
// Limitless nennt pro Version Set, Typ (aa/manga/wanted …) und den Cardmarket-Preis in Euro.
// Darüber ordnet build-data.mjs jeder Bandai-Version das richtige Cardmarket-Produkt zu.
// Ergebnis: .cache/limitless.json. Seiten werden 7 Tage zwischengespeichert, 1 Anfrage pro Sekunde.
// Aufruf: node scripts/fetch-limitless.mjs [Nummer …]   (ohne Argumente: alle Nummern)
import fs from 'node:fs/promises';
import { existsSync, statSync } from 'node:fs';

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36';
const DIR = '.cache/limitless';
const MAX_AGE = 7 * 24 * 3600 * 1000;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const unesc = (s) => s.replace(/&amp;/g, '&').replace(/&#0?39;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>');

export function parsePrints(html) {
  const start = html.indexOf('card-prints');
  if (start < 0) return [];
  let t = html.slice(start);
  const end = t.indexOf('Latest Decks');
  if (end > 0) t = t.slice(0, end);
  const rows = [];
  for (const m of t.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/g)) {
    const row = m[1];
    if (!/card-price/.test(row) && !/\?v=\d+/.test(row) && !/class="current"/.test(m[0])) continue;
    const v = Number(row.match(/\?v=(\d+)/)?.[1] ?? 0);
    const firstCell = row.match(/<td[^>]*>([\s\S]*?)<\/td>/)?.[1] || '';
    const label = unesc(firstCell.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim());
    const eurM = row.match(/card-price eur"[^>]*href="([^"]+)"[^>]*>([^<]*)</);
    const eur = eurM ? Number(eurM[2].replace(/[^\d.,]/g, '').replace(/,/g, '')) : null;
    const slug = eurM ? eurM[1].split('/Singles/')[1]?.split('?')[0] : null;
    rows.push({ v, label, eur: Number.isFinite(eur) ? eur : null, slug });
  }
  return rows;
}

async function main() {
  await fs.mkdir(DIR, { recursive: true });
  const bandai = JSON.parse(await fs.readFile('.cache/bandai-cards.json', 'utf8'));
  const nums = process.argv.length > 2 ? process.argv.slice(2) : [...new Set(bandai.map((c) => c.number))].sort();
  const out = existsSync('.cache/limitless.json') ? JSON.parse(await fs.readFile('.cache/limitless.json', 'utf8')) : {};
  let fetched = 0;
  const t0 = Date.now();
  for (const [i, n] of nums.entries()) {
    const file = `${DIR}/${n}.html`;
    let html;
    if (existsSync(file) && Date.now() - statSync(file).mtimeMs < MAX_AGE) {
      html = await fs.readFile(file, 'utf8');
    } else {
      try {
        const res = await fetch(`https://onepiece.limitlesstcg.com/cards/${n}`, { headers: { 'User-Agent': UA } });
        html = res.ok ? await res.text() : '';
        await fs.writeFile(file, html);
      } catch { html = ''; }
      fetched++;
      await sleep(1000);
    }
    out[n] = parsePrints(html);
    if ((i + 1) % 200 === 0) console.log(`${i + 1}/${nums.length} (${fetched} abgerufen, ${Math.round((Date.now() - t0) / 1000)} s)`);
  }
  await fs.writeFile('.cache/limitless.json', JSON.stringify(out));
  console.log(`Fertig: ${nums.length} Nummern, ${fetched} neu abgerufen`);
}

if (process.argv[1]?.endsWith('fetch-limitless.mjs')) await main();
