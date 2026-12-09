// Ordnet jede Bandai-Version (Bild) der passenden Limitless-Version (Preis) über das Kartenbild zu.
// Limitless hat pro Version ein eigenes Bild: one-piece/<Set>/<Nummer>[_p<v>]_EN.webp (sonst _JP).
// Beide Bilder werden auf 12x16 Farbpunkte verkleinert und verglichen; je Kartennummer gewinnt
// das ähnlichste Paar. So passen Bild und Preis zusammen, egal in welcher Reihenfolge Bandai,
// Limitless und Cardmarket ihre Versionen anlegen.
// Ergebnis: .cache/imgmatch.json  { "<Bandai-ID>": { v, d } }   (v = Limitless-Version, d = Abstand 0..1)
// Merkmale der Limitless-Bilder werden in .cache/ll-features.json zwischengespeichert.
import fs from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { chromium } from 'playwright';

const CDN = 'https://limitlesstcg.nyc3.cdn.digitaloceanspaces.com/one-piece/';
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36';
const FEAT_FILE = '.cache/ll-features.json';
const MAX_DIST = 0.07; // darüber gilt ein Bild nicht als gleich (99 % der Treffer liegen unter 0,062)
const SET_BONUS = 0.02; // gleiche Illustration in mehreren Sets (Nachdrucke): passendes Set gewinnt
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const limitless = JSON.parse(await fs.readFile('.cache/limitless.json', 'utf8'));
const bandai = JSON.parse(await fs.readFile('.cache/bandai-cards.json', 'utf8'));
const feats = existsSync(FEAT_FILE) ? JSON.parse(await fs.readFile(FEAT_FILE, 'utf8')) : {};

const browser = await chromium.launch({ channel: 'chrome' });
const page = await browser.newPage();
await page.setContent('<html><body></body></html>');
// 12x16 RGB, Werte 0..255; Rand (5 %) wird abgeschnitten, damit Rahmen/Skalierung weniger stören
const feature = (b64, type) => page.evaluate(async ({ b64, type }) => {
  const bin = Uint8Array.from(atob(b64), (ch) => ch.charCodeAt(0));
  const bmp = await createImageBitmap(new Blob([bin], { type }));
  const W = 12, H = 16, cx = bmp.width * 0.05, cy = bmp.height * 0.05;
  const cv = new OffscreenCanvas(W, H);
  const ctx = cv.getContext('2d');
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(bmp, cx, cy, bmp.width - 2 * cx, bmp.height - 2 * cy, 0, 0, W, H);
  const d = ctx.getImageData(0, 0, W, H).data;
  const out = [];
  for (let i = 0; i < d.length; i += 4) out.push(d[i], d[i + 1], d[i + 2]);
  return out;
}, { b64, type });
const STOP = new Set(['one', 'piece', 'card', 'cards', 'the', 'of', 'information', 'obtained', 'product', 'booster', 'pack', 'deck', 'starter', 'premium', 'extra', 'and', 'a', 'in', 'aa', 'fa', 'jr', 'sp', 'manga', 'wanted', 'serial']);
const tokens = (s) => new Set((s || '').toLowerCase().replace(/[’']/g, '').replace(/[.*?]/g, ' ').split(/[^a-z0-9.]+/).filter((t) => t && !STOP.has(t)));
const setScore = (a, b) => { if (!a.size || !b.size) return 0; let h = 0; for (const t of a) if (b.has(t)) h++; return Math.min(h / a.size, h / b.size); };
const dist = (a, b) => { let s = 0; for (let i = 0; i < a.length; i++) s += Math.abs(a[i] - b[i]); return s / a.length / 255; };

// ---------- Limitless-Bilder laden (nur fehlende)
const folder = (num) => num.split('-')[0];
const todo = [];
for (const [num, rows] of Object.entries(limitless)) {
  for (const r of rows) {
    const key = `${num}#${r.v}`;
    if (!feats[key]) todo.push({ num, v: r.v, key });
  }
}
console.log(`Limitless-Bilder: ${todo.length} neu zu laden`);
let done = 0, missing = 0;
async function worker() {
  for (let t = todo.shift(); t; t = todo.shift()) {
    const base = `${CDN}${folder(t.num)}/${t.num}${t.v ? `_p${t.v}` : ''}`;
    let f = null;
    for (const lang of ['EN', 'JP']) {
      try {
        const res = await fetch(`${base}_${lang}.webp`, { headers: { 'User-Agent': UA } });
        if (!res.ok) continue;
        f = await feature(Buffer.from(await res.arrayBuffer()).toString('base64'), 'image/webp');
        break;
      } catch { /* nächste Sprache */ }
    }
    if (f) feats[t.key] = f; else missing++;
    if (++done % 250 === 0) {
      console.log(`${done} geladen`);
      await fs.writeFile(FEAT_FILE, JSON.stringify(feats));
    }
    await sleep(100);
  }
}
await Promise.all([worker(), worker(), worker(), worker()]);
await fs.writeFile(FEAT_FILE, JSON.stringify(feats));
if (missing) console.log(`${missing} Limitless-Bilder nicht gefunden`);

// ---------- Bandai-Bilder (lokal in app/img) vergleichen
const byNum = new Map();
for (const c of bandai) byNum.set(c.number, [...(byNum.get(c.number) || []), c]);
const match = {};
let matched = 0, total = 0;
for (const [num, variants] of byNum) {
  const rows = (limitless[num] || []).filter((r) => feats[`${num}#${r.v}`]);
  total += variants.length;
  if (!rows.length) continue;
  const pairs = [];
  for (const v of variants) {
    const file = `app/img/${v.id}.webp`;
    if (!existsSync(file)) continue;
    const bf = await feature((await fs.readFile(file)).toString('base64'), 'image/webp');
    const bt = tokens(v.set);
    for (const r of rows) {
      const d = dist(bf, feats[`${num}#${r.v}`]);
      pairs.push({ id: v.id, v: r.v, d, c: d - (setScore(bt, tokens(r.label)) >= 0.5 ? SET_BONUS : 0) });
    }
  }
  // Gleiches Bild mehrfach (z. B. Nachdruck mit gleicher Illustration): Abstand fast gleich ->
  // dann entscheidet die Reihenfolge (Bandai-ID vs. Limitless-Version), nicht der Zufall.
  const q = (d) => Math.round(d / 0.005);
  pairs.sort((a, b) => q(a.c) - q(b.c) || a.v - b.v || a.id.localeCompare(b.id));
  const usedId = new Set(), usedV = new Set();
  for (const p of pairs) {
    if (p.d > MAX_DIST || usedId.has(p.id) || usedV.has(p.v)) continue;
    usedId.add(p.id); usedV.add(p.v);
    match[p.id] = { v: p.v, d: Math.round(p.d * 1000) / 1000 };
    matched++;
  }
}
await browser.close();
await fs.writeFile('.cache/imgmatch.json', JSON.stringify(match));
console.log(`Bildabgleich: ${matched} von ${total} Bandai-Versionen einer Limitless-Version zugeordnet`);
