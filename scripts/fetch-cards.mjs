// Lädt den Kartenpool von der offiziellen Bandai-Kartenliste (alle englischen Serien)
// und speichert ihn als .cache/bandai-cards.json. Langsam (1,5 s Pause pro Serie).
import fs from 'node:fs/promises';

const BASE = 'https://en.onepiece-cardgame.com';
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const entities = (s) => s
  .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#0?39;/g, "'").replace(/&amp;/g, '&');
const decode = (s) => entities(entities(s)).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();

async function get(url) {
  const res = await fetch(url, { headers: { 'User-Agent': UA } });
  if (!res.ok) throw new Error(`${res.status} ${url}`);
  return res.text();
}

function parseCards(html) {
  const cards = [];
  const re = /<dl class="modalCol" id="([^"]+)">([\s\S]*?)<\/dl>/g;
  let m;
  while ((m = re.exec(html))) {
    const [, id, body] = m;
    const info = [...body.matchAll(/<div class="infoCol">([\s\S]*?)<\/div>/g)][0]?.[1] || '';
    const spans = [...info.matchAll(/<span>([^<]*)<\/span>/g)].map((x) => decode(x[1]));
    const name = decode(body.match(/<div class="cardName">([\s\S]*?)<\/div>/)?.[1] || '');
    const img = body.match(/data-src="\.\.([^"]+)"/)?.[1] || '';
    const getInfo = decode(body.match(/<div class="getInfo">([\s\S]*?)<\/div>/)?.[1] || '').replace(/^Card Set\(s\)\s*/, '');
    cards.push({
      id,                       // z. B. OP18-001_p1
      number: spans[0] || id.split('_')[0],
      rarity: spans[1] || '',
      type: spans[2] || '',
      name,
      img: img ? BASE + img.split('?')[0] : '',
      set: getInfo,
    });
  }
  return cards;
}

const start = await get(`${BASE}/cardlist/`);
const series = [...start.matchAll(/<option value="(\d{6})"[^>]*>([^<]*)/g)].map((m) => ({ id: m[1], label: decode(m[2]) }));
console.log(`${series.length} Serien gefunden`);

const all = new Map();
for (const s of series) {
  const html = s.id === '569118' ? start : await get(`${BASE}/cardlist/?series=${s.id}`);
  const cards = parseCards(html);
  let neu = 0;
  for (const c of cards) {
    if (!all.has(c.id)) { all.set(c.id, { ...c, series: s.label }); neu++; }
  }
  console.log(`${s.label.slice(0, 70).padEnd(70)} ${String(cards.length).padStart(4)} Karten, ${neu} neu`);
  await sleep(1500);
}

await fs.mkdir('.cache', { recursive: true });
await fs.writeFile('.cache/bandai-cards.json', JSON.stringify([...all.values()], null, 1));
console.log(`\nGesamt: ${all.size} Karten (inkl. Alt Arts) -> .cache/bandai-cards.json`);
