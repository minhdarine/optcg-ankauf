// Baut app/data/cards.json aus
//  - .cache/bandai-cards.json      (Kartenpool, scripts/fetch-cards.mjs)
//  - Cardmarket-Produktkatalog + Preisübersicht (öffentliche Downloads, werden hier frisch geladen)
// Zuordnung Bandai-Version <-> Cardmarket-Produkt: pro Kartennummer, pro Set, in Reihenfolge.
import fs from 'node:fs/promises';
import { existsSync } from 'node:fs';

const CM = 'https://downloads.s3.cardmarket.com/productCatalog';
const getJson = async (url) => { const r = await fetch(url); if (!r.ok) throw new Error(`${r.status} ${url}`); return r.json(); };

const bandai = JSON.parse(await fs.readFile('.cache/bandai-cards.json', 'utf8'));
const [singles, sealed, guide] = await Promise.all([
  getJson(`${CM}/productList/products_singles_18.json`),
  getJson(`${CM}/productList/products_nonsingles_18.json`),
  getJson(`${CM}/priceGuide/price_guide_18.json`),
]);

// ---------- Cardmarket-Sets: Name + Sprache aus den Display-/Booster-Produkten ableiten
const STOP = new Set(['one', 'piece', 'card', 'cards', 'the', 'of', 'booster', 'box', 'case', 'pack', 'deck', 'starter', 'extra', 'premium', 'ultra', 'x', 'set', 'edition', 'game', 'in', 'a', 'and', 'non', 'english', 'sleeved', 'double', 'display', 'vol', 'collection']);
const tokens = (s) => new Set((s || '').toLowerCase().replace(/[’']/g, '').replace(/&/g, ' and ').split(/[^a-z0-9.]+/).filter((t) => t && !STOP.has(t)));
const exp = new Map(); // idExpansion -> { names[], jp }
for (const p of sealed.products) {
  const e = exp.get(p.idExpansion) || { names: [], jp: false };
  e.names.push(p.name);
  if (/non-english|japanese|asia region/i.test(p.name)) e.jp = true;
  exp.set(p.idExpansion, e);
}
for (const e of exp.values()) e.tokens = tokens(e.names.join(' '));

// ---------- Cardmarket-Singles nach Kartennummer gruppieren (nur nicht-japanische Sets)
const NUM = /\(([A-Z0-9]+-\d{3})\)/;
const cmByNum = new Map();
for (const p of singles.products) {
  const m = p.name.match(NUM);
  if (!m) continue;
  if (exp.get(p.idExpansion)?.jp) continue;
  const list = cmByNum.get(m[1]) || [];
  list.push(p);
  cmByNum.set(m[1], list);
}
for (const l of cmByNum.values()) l.sort((a, b) => a.idProduct - b.idProduct);

const price = new Map(guide.priceGuides.map((g) => [g.idProduct, g]));
const trendOf = (p) => { const g = price.get(p.idProduct); return g ? (g.trend || g.avg30 || g.low || Infinity) : Infinity; };
const cheapestFirst = (list) => { const c = list.reduce((a, b) => (trendOf(b) < trendOf(a) ? b : a)); return [c, ...list.filter((p) => p !== c)]; };

// ---------- Bandai: Set-Herkunft aufbereiten
const cleanSet = (s) => s.replace(/^Information Obtained\s*/, '').replace(/\s*CARDS Product Information$/, '').replace(/\s*CARDS$/, '').trim();
const setCode = (s) => (s.match(/\[([A-Z]+-?\d+(?:-EB\d+)?)\]/)?.[1] || '').replace(/^([A-Z]+)-(\d)/, '$1$2');
const setTitle = (s) => (s.match(/-([^\[]+?)-\s*\[/)?.[1] || s.replace(/\[.*$/, '')).trim();
const variantRank = (id) => {
  if (/_cm\d+$/.test(id)) return 900; // nur bei Cardmarket gelistet: hinter die Bandai-Versionen
  const m = id.match(/_([a-z])(\d+)$/);
  if (!m) return 0;
  return (m[1] === 'p' ? 100 : 200) + Number(m[2]);
};

const byNum = new Map();
for (const c of bandai) {
  c.setClean = cleanSet(c.set || c.series || '');
  const list = byNum.get(c.number) || [];
  list.push(c);
  byNum.set(c.number, list);
}

// ---------- Limitless: Versionsliste mit Set, Typ und Cardmarket-Preis (scripts/fetch-limitless.mjs)
const limitless = existsSync('.cache/limitless.json') ? JSON.parse(await fs.readFile('.cache/limitless.json', 'utf8')) : {};
const imgMatch = existsSync('.cache/imgmatch.json') ? JSON.parse(await fs.readFile('.cache/imgmatch.json', 'utf8')) : {};
const TAGS = { aa: 'Alt Art', manga: 'Manga', wanted: 'Wanted', serial: 'Serial', sp: 'SP', fa: 'Alt Art', gold: 'Gold', tr: 'TR' };
const splitLabel = (label) => {
  const words = label.split(' ');
  const tags = [];
  while (words.length > 1 && TAGS[words[words.length - 1].toLowerCase()]) tags.unshift(words.pop().toLowerCase());
  return { setLabel: words.join(' '), tag: tags[0] || null };
};
// Variante aus einer Limitless-Zeile: Limitless-Typ, verfeinert über den TCGplayer-Produktnamen
// (Limitless nennt z. B. die EB02-Gold-Leader und die Gold-Signatur-Karten nur ohne Typ).
const rowKind = (r) => {
  if (!r) return null;
  const tcg = r.tcg || '';
  if (/-spr$/.test(tcg)) return 'Gold';                 // EB02 Special Parallel Rare (Gold-Leader)
  if (/gold-stamped/.test(tcg)) return 'SSP';           // Gold-Signatur, z. B. ST01-012 in OP05
  if (/-alternate-art-gold$/.test(tcg)) return 'Gold';  // Gold-Alt-Art, z. B. OP18-119
  return r.tag ? TAGS[r.tag] : null;
};
// Crew-SSPs: Super-Alt-Art mit der ganzen Crew im Bild. TCGplayer nennt die OP13-Mangas genauso
// ("super-alternate-art"), daher feste Liste statt Namensregel. Neue Sets hier ergänzen.
const CREW_SSP = new Set(['EB04-061_p2', 'OP17-118_p2', 'OP18-065_p2']);
const trendVal = (p) => { const g = price.get(p.idProduct); return g ? (g.trend || g.avg30 || g.low || null) : null; };

// ---------- Zuordnen
const stats = { bild: 0, limitless: 0, sicher: 0, reihenfolge: 0, ohne: 0 };
const out = [];
const pidRow = new Map(); // Cardmarket-Produkt -> Limitless-Zeile (über den Preis gefunden)
// Preis schwankt: ab 10 € liegen Trend, 7- und 30-Tage-Schnitt mehr als 50 % auseinander
// (z. B. einzelne PSA-Verkäufe oder echter Preissprung) -> in der App "absprechen"
const swOf = (trend, g) => {
  const vals = [trend, g?.avg7, g?.avg30].filter((x) => x > 0);
  return trend >= 10 && vals.length > 1 && Math.max(...vals) > 1.5 * Math.min(...vals) ? 1 : 0;
};
for (const [num, variants] of byNum) {
  const cmList = [...(cmByNum.get(num) || [])];
  const used = new Set();
  const match = new Map(); // bandai id -> { p, sicher, tag }

  const groups = new Map();
  for (const v of variants) {
    const k = v.setClean;
    groups.set(k, [...(groups.get(k) || []), v]);
  }

  // 0) Limitless: jede Version über den exakten Cardmarket-Preis einem Produkt zuordnen,
  //    dann Limitless-Sets mit Bandai-Sets abgleichen (gleiche Anzahl Versionen = eindeutig)
  const llRows = (limitless[num] || []).map((r) => ({ ...r, ...splitLabel(r.label) }));
  for (const r of llRows) {
    if (r.eur == null) continue;
    let best = null, bestDiff = Infinity;
    for (const p of cmList) {
      if (used.has(p.idProduct)) continue;
      const t = trendVal(p);
      if (t == null) continue;
      const diff = Math.abs(t - r.eur);
      if (diff < bestDiff) { bestDiff = diff; best = p; }
    }
    if (best && bestDiff <= Math.max(0.011, r.eur * 0.01)) { r.p = best; used.add(best.idProduct); pidRow.set(best.idProduct, r); }
  }
  // 0a) Bildabgleich (scripts/match-images.mjs): Bandai-Bild == Limitless-Bild -> genau diese Version.
  //     Das ist die sicherste Zuordnung: Bild und Preis stammen dann aus derselben Limitless-Zeile.
  const rowUsed = new Set();
  for (const v of variants) {
    const im = imgMatch[v.id];
    if (!im) continue;
    const r = llRows.find((x) => x.v === im.v);
    if (!r) continue;
    // Ohne Cardmarket-Produkt (Limitless-Preis passt nicht zur Preisübersicht) -> normale Zuordnung unten
    if (!r.p) continue;
    rowUsed.add(r);
    match.set(v.id, { p: r.p, sicher: true, row: r, ll: true, img: true, slug: r.slug });
  }
  const llGroups = new Map();
  for (const r of llRows) if (!rowUsed.has(r)) llGroups.set(r.setLabel, [...(llGroups.get(r.setLabel) || []), r]);
  for (const [setName, vs0] of groups) {
    const vs = vs0.filter((v) => !match.has(v.id));
    if (!vs.length) continue;
    const bt = tokens(setCode(setName) ? setTitle(setName) : setName);
    if (!bt.size) continue;
    let best = null, bestScore = 0;
    for (const [label, rs] of llGroups) {
      const lt = tokens(label);
      if (!lt.size) continue;
      let hit = 0; for (const t of bt) if (lt.has(t)) hit++;
      const score = Math.min(hit / bt.size, hit / lt.size);
      if (score > bestScore) { bestScore = score; best = rs; }
    }
    if (!best || bestScore < 0.6 || best.length !== vs.length) continue;
    const sorted = [...vs].sort((a, b) => variantRank(a.id) - variantRank(b.id));
    const rows = [...best].sort((a, b) => a.v - b.v);
    sorted.forEach((v, i) => { if (rows[i].p) match.set(v.id, { p: rows[i].p, sicher: true, row: rows[i], ll: true, slug: rows[i].slug }); });
  }

  // 1) Rest: pro Bandai-Set das passende Cardmarket-Set über den Namen finden
  for (const [setName, vs0] of groups) {
    const vs = vs0.filter((v) => !match.has(v.id));
    if (!vs.length) continue;
    const bt = tokens(setCode(setName) ? setTitle(setName) : setName);
    if (!bt.size) continue;
    const byExp = new Map();
    for (const p of cmList) byExp.set(p.idExpansion, [...(byExp.get(p.idExpansion) || []), p]);
    let best = null, bestScore = 0;
    for (const [idExp, ps] of byExp) {
      const et = exp.get(idExp)?.tokens;
      if (!et) continue;
      let hit = 0; for (const t of bt) if (et.has(t)) hit++;
      const score = hit / bt.size;
      if (score > bestScore) { bestScore = score; best = ps; }
    }
    if (best && bestScore >= 0.6) {
      const sorted = [...vs].sort((a, b) => variantRank(a.id) - variantRank(b.id));
      let free = best.filter((p) => !used.has(p.idProduct));
      // Die normale Karte bekommt immer die günstigste Version des Sets, der Rest in Reihenfolge.
      // (Cardmarket legt die Alt Art manchmal vor der normalen Karte an, z. B. OP03-099.)
      if (free.length > 1 && variantRank(sorted[0].id) === 0) free = cheapestFirst(free);
      sorted.forEach((v, i) => {
        if (!free[i]) return;
        used.add(free[i].idProduct);
        // sicher nur, wenn genau eine Version auf genau ein Produkt trifft
        match.set(v.id, { p: free[i], sicher: free.length === 1 && sorted.length === 1 });
      });
    }
  }
  // 2) Rest (v. a. Promos) in Reihenfolge auffüllen
  const restV = variants.filter((v) => !match.has(v.id)).sort((a, b) => variantRank(a.id) - variantRank(b.id));
  let restP = cmList.filter((p) => !used.has(p.idProduct));
  if (restV[0] && variantRank(restV[0].id) === 0 && restP.length > 1) restP = cheapestFirst(restP);
  restV.forEach((v, i) => { if (restP[i]) match.set(v.id, { p: restP[i], sicher: false }); });

  for (const v of variants) {
    const m = match.get(v.id);
    const g = m?.p ? price.get(m.p.idProduct) : null;
    const trend = g ? (g.trend || g.avg30 || g.avg7 || g.low || null) : null;
    if (!m?.p) stats.ohne++; else if (m.img) stats.bild++; else if (m.ll) stats.limitless++; else if (m.sicher) stats.sicher++; else stats.reihenfolge++;
    const rarity = v.rarity === 'SP CARD' ? 'SP' : v.rarity;
    const isPromo = rarity === 'P' || /promotion/i.test(v.series || '');
    let kind = rarity === 'SP' ? 'SP' : rarity === 'TR' ? 'TR' : isPromo ? 'Promo' : variantRank(v.id) ? 'Alt Art' : 'Normal';
    // Typ von Limitless/TCGplayer hat Vorrang. Kein Raten über den Preis.
    const llKind = rowKind(m?.row);
    if (llKind && ['Manga', 'Wanted', 'Serial', 'Gold', 'SSP', 'SP', 'TR'].includes(llKind)) kind = llKind;
    // Premium-Booster-Nachdruck (_r1, _r2 …) ohne Limitless-Zeile: Manga, wenn die Nummer eine Manga-Version
    // hat und der Nachdruck in derselben Preisklasse liegt (Alt-Art-Nachdrucke kosten einen Bruchteil)
    else if (!m?.row && /_r\d+$/.test(v.id) && trend) {
      const mangaEur = llRows.filter((r) => r.tag === 'manga' && r.eur).map((r) => r.eur);
      if (mangaEur.length && trend >= 0.25 * Math.min(...mangaEur)) kind = 'Manga';
    }
    if (CREW_SSP.has(v.id)) kind = 'SSP';
    out.push({
      id: v.id,
      n: num,
      name: v.name,
      r: rarity,
      k: kind,
      set: setCode(v.setClean) || v.setClean,
      img: v.img.replace('https://en.onepiece-cardgame.com/images/cardlist/card/', ''),
      pid: m?.p?.idProduct ?? null,
      cm: m?.p && m.slug ? m.slug : undefined, // Cardmarket-Produktseite genau dieser Version
      u: m?.p && !m.sicher ? 1 : 0,   // Zuordnung unsicher
      t: trend != null ? Math.round(trend * 100) / 100 : null,
      lo: g?.low ?? null,
      a30: g?.avg30 ?? null,
      sw: swOf(trend, g),
    });
  }
}

// ---------- Cardmarket-Versionen, die Bandai nicht listet (Stempel-Promos, Judge-/Dash-Packs,
// Turnier- und Treasure-Cup-Preise): als eigene Einträge. Preis ist sicher (genau dieses Produkt),
// Bild nur von Limitless, wenn dort dieselbe Version steht – sonst Platzhalter, nie ein fremdes Motiv.
const usedPid = new Set(out.map((c) => c.pid).filter(Boolean));
// Packs mit gestempelten Nachdrucken (gleiches Motiv wie die normale Karte): dort das Bild der normalen
// Karte zeigen. Nicht bei Dash-/Judge-/Theme-Packs u. a. – dort liegen auch ganz andere Motive.
const STAMP_PACK = /pre-?release|release event|tournament pack|pre-errata|revision pack|learn together/i;
const expLabel = (idExp) => {
  const names = exp.get(idExp)?.names || [];
  if (!names.some((n) => STAMP_PACK.test(n))) return null;
  return names.reduce((a, b) => (a.length <= b.length ? a : b)).replace(/^Super PreRelease /i, 'Super Pre-Release ');
};
const baseOf = new Map();
for (const c of out) if (!baseOf.has(c.n) || variantRank(c.id) === 0) baseOf.set(c.n, c);
let extra = 0, extraImg = 0;
for (const [num, list] of cmByNum) {
  const llFree = (limitless[num] || []).map((r) => ({ ...r, ...splitLabel(r.label) }));
  for (const p of list) {
    if (usedPid.has(p.idProduct)) continue;
    const g = price.get(p.idProduct);
    if (!g) continue;
    const trend = g.trend || g.avg30 || g.avg7 || g.low || null;
    // Limitless-Zeile: schon über den Preis zugeordnet, oder (bei Nummern ohne Bandai-Eintrag) jetzt suchen
    let r = pidRow.get(p.idProduct);
    if (!r && !byNum.has(num) && trend) {
      r = llFree.find((x) => x.eur != null && !x.taken && Math.abs(x.eur - trend) <= Math.max(0.011, x.eur * 0.01));
      if (r) r.taken = true;
    }
    const base = baseOf.get(num);
    const tag = rowKind(r);
    // Ohne Limitless-Bild: Stempel-Nachdruck? Dann Bild der normalen Karte – außer der Preis liegt weit
    // darüber (dann ist es vermutlich eine andere Version, z. B. die Pre-Errata-Alt-Art)
    const pack = !r ? expLabel(p.idExpansion) : null;
    const sameArt = pack && base?.img && variantRank(base.id) === 0 && !(trend >= 30 && trend > 10 * (base.t || 0.01));
    out.push({
      id: `${num}_cm${p.idProduct}`,
      n: num,
      name: base?.name || p.name.replace(/\s*\([A-Z0-9]+-\d{3}\)\s*/, '').trim(),
      r: base?.r || 'P',
      k: tag && tag !== 'Alt Art' ? tag : 'Promo',
      // Set-Name nur von Limitless: Cardmarket sammelt viele Promos in Sets mit unpassendem Namen
      // (z. B. 7.500-€-Bonney unter "Dash Pack"), das wäre irreführend
      set: r?.setLabel || (sameArt ? pack : 'Promo (nur Cardmarket)'),
      img: null,
      ib: sameArt ? base.id : undefined, // Bild der normalen Karte (Stempel fehlt darauf)
      limg: r ? `${num.split('-')[0]}/${num}${r.v ? `_p${r.v}` : ''}` : undefined, // Limitless-Bild (ohne _EN/_JP)
      pid: p.idProduct,
      cm: r?.slug || undefined,
      u: 0,
      t: trend != null ? Math.round(trend * 100) / 100 : null,
      lo: g.low ?? null,
      a30: g.avg30 ?? null,
      sw: swOf(trend, g),
      x: 1, // nur bei Cardmarket gelistet
    });
    usedPid.add(p.idProduct);
    extra++;
    if (r) extraImg++;
  }
}
console.log(`Zusätzlich von Cardmarket: ${extra} Versionen (${extraImg} mit Limitless-Bild)`);

out.sort((a, b) => a.n.localeCompare(b.n) || variantRank(a.id) - variantRank(b.id));
const meta = { prices: guide.createdAt, catalog: singles.createdAt, built: new Date().toISOString(), count: out.length };
await fs.mkdir('app/data', { recursive: true });
await fs.writeFile('app/data/cards.json', JSON.stringify({ meta, cards: out }));
console.log(`Karten: ${out.length} | über Bild: ${stats.bild} | über Limitless-Set: ${stats.limitless} | eindeutig: ${stats.sicher} | unsicher: ${stats.reihenfolge} | ohne Preis: ${stats.ohne}`);
console.log(`Preise vom ${meta.prices}`);
