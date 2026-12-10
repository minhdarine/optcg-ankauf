'use strict';
// OP Ankauf – Suche, Warenkorb, Ankaufswerte. Alles läuft lokal im Browser.

const COND = { NM: 1, EX: 0.85, GD: 0.7, PL: 0.5 };
const COND_LABEL = { NM: 'NM', EX: 'EX', GD: 'Good', PL: 'Played' };
const CHIPS = ['Normal', 'Alt Art', 'Manga', 'SP', 'TR', 'Promo'];
// Welche Karten ein Filter-Chip zeigt: SP nach Bandai-Seltenheit (+ SSP), Wanted/Serial/Gold ohne SP unter Alt Art
const chipMatch = (c, chip) => {
  if (chip === 'SP') return c.r === 'SP' || c.k === 'SSP';
  if (chip === 'Alt Art') return c.r !== 'SP' && ['Alt Art', 'Wanted', 'Serial', 'Gold'].includes(c.k);
  return c.k === chip;
};
const TALK_KINDS = new Set(['SP', 'SSP', 'TR', 'Manga', 'Wanted', 'Serial', 'Gold']);
const MAX_RESULTS = 120;

const $ = (s) => document.querySelector(s);
const eur = (v) => (v == null ? '–' : v.toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' €');
const store = {
  get: (k, d) => { try { const v = JSON.parse(localStorage.getItem(k)); return v ?? d; } catch { return d; } },
  set: (k, v) => localStorage.setItem(k, JSON.stringify(v)),
};

let cards = [];
let byId = new Map();
let meta = {};
const state = {
  ratio: store.get('ratio', 75),
  market: store.get('market', 'de'),
  cart: store.get('cart', []), // [{ id, qty, cond, ov }]
  chip: null,
  q: '',
};

// ---------- Hilfsfunktionen
const norm = (s) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim();
const numKey = (s) => s.toLowerCase().replace(/[^a-z0-9]/g, '');
function lev(a, b, max) {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    let best = i;
    for (let j = 1; j <= b.length; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      best = Math.min(best, cur[j]);
    }
    if (best > max) return max + 1;
    prev = cur;
  }
  return prev[b.length];
}
const isTalk = (c) => TALK_KINDS.has(c.k) || !!c.sw;
const talkLabel = (c) => (c.sw && !TALK_KINDS.has(c.k) ? 'absprechen – Preis schwankt' : c.sw ? 'absprechen · schwankt' : 'absprechen');
// Preis nur anzeigen, wenn die Version sicher zugeordnet ist; sonst "Preis prüfen"
const shownPrice = (c) => (c.u ? null : c.t);
const hasImg = (c) => !!(c.img || c.limg || c.ib); // ohne Bild (nur bei Cardmarket gelistet): Platzhalter
// ib: gestempelter Nachdruck -> Bild der normalen Karte, mit Hinweis
const imgUrl = (c) => `img/${c.ib || c.id}.webp`;
const noImg = (c) => `<div>${c.n}<br>${c.name}<br><small>kein Bild</small></div>`;
// Mit bekannter Version: direkt deren Angebotsliste (Englisch, ab Near Mint, ggf. nur DE),
// Cardmarket sortiert nach Preis -> das oberste Angebot ist der 1. Wert. Sonst Suche nach Nummer.
const cmUrl = (c) => {
  const p = new URLSearchParams({ language: '1', minCondition: '2' });
  if (state.market === 'de') p.set('sellerCountry', '7');
  if (c.cm) return `https://www.cardmarket.com/en/OnePiece/Products/Singles/${c.cm}?${p}`;
  p.set('searchString', c.n);
  return `https://www.cardmarket.com/en/OnePiece/Products/Search?${p}`;
};
// Seltenheit (von Bandai) + Variante, z. B. "SP · Wanted", "SEC · Manga", "SR · Alt Art"
const kindLabel = (c) => (c.k === 'Normal' || c.k === c.r ? c.r : `${c.r} · ${c.k}`);

// ---------- Suche
function search() {
  const q = norm(state.q);
  const chip = state.chip;
  let list = chip ? cards.filter((c) => chipMatch(c, chip)) : cards;
  if (!q) {
    if (!chip) return [];
    return [...list].sort((a, b) => (b.t ?? 0) - (a.t ?? 0)).slice(0, MAX_RESULTS);
  }
  const qk = numKey(q);
  const looksLikeNumber = /^[a-z]{1,4}\d/.test(qk) || /^\d{2,3}$/.test(qk);
  const qTokens = q.split(' ');
  const scored = [];
  for (const c of list) {
    let score = 0;
    if (looksLikeNumber) {
      if (c._nk === qk) score = 100;
      else if (c._nk.startsWith(qk)) score = 80;
      else if (/^\d+$/.test(qk) && c._nk.endsWith(qk)) score = 50;
    }
    if (!score) {
      let ok = true, s = 0;
      for (const t of qTokens) {
        let best = 0;
        for (const w of c._words) {
          if (w === t) { best = 3; break; }
          if (w.startsWith(t)) best = Math.max(best, 2.5);
          else if (t.length >= 4) {
            // Tippfehler: ab 4 Zeichen 1 Fehler, ab 6 Zeichen 2 Fehler erlaubt
            const max = t.length >= 6 ? 2 : 1;
            if (lev(t, w, max) <= max || lev(t, w.slice(0, t.length + 1), max) <= max) best = Math.max(best, 1.5);
          }
        }
        if (!best) { ok = false; break; }
        s += best;
      }
      if (ok) score = s * 10;
    }
    if (score) scored.push([score, c]);
  }
  scored.sort((a, b) => b[0] - a[0] || a[1]._order - b[1]._order);
  return scored.slice(0, MAX_RESULTS).map((x) => x[1]);
}

// ---------- Darstellung Suche
function renderChips() {
  $('#chips').innerHTML = CHIPS.map((k) => `<button data-k="${k}" class="${state.chip === k ? 'on' : ''}">${k}</button>`).join('');
}
function qtyInCart(id) { return state.cart.filter((i) => i.id === id).reduce((s, i) => s + i.qty, 0); }

function renderResults() {
  const res = search();
  const hint = $('#hint');
  if (!cards.length) { hint.textContent = 'Keine Kartendaten geladen.'; $('#results').innerHTML = ''; return; }
  $('#mascot').hidden = !!(state.q || state.chip); // Blob als Begrüßung, solange nichts gesucht wird
  if (!state.q && !state.chip) hint.textContent = 'Tippe einen Namen oder eine Kartennummer.';
  else if (!res.length) hint.textContent = 'Keine Treffer.';
  else hint.textContent = res.length >= MAX_RESULTS ? `Erste ${MAX_RESULTS} Treffer, genauer suchen für mehr.` : '';
  $('#results').innerHTML = res.map((c) => {
    const n = qtyInCart(c.id);
    const badges = (isTalk(c) ? `<span class="badge talk">${c.sw ? 'schwankt' : 'absprechen'}</span>` : '') +
      (c.ib ? '<span class="badge">Bild ohne Stempel</span>' : '');
    const sp = shownPrice(c);
    // Karte = Knopf zum Hinzufügen; das "−" ist ein eigener Knopf daneben (nicht darin),
    // weil Safari Tipps auf Elemente innerhalb eines Knopfs dem äußeren Knopf zuschreibt.
    return `<div class="tile">
      <button class="add" data-id="${c.id}">
        <div class="img">${hasImg(c) ? `<img loading="lazy" src="${imgUrl(c)}" alt="${c.name}" onerror="this.replaceWith(document.createTextNode('${c.n} ${c.name.replace(/'/g, '')}'))">` : noImg(c)}</div>
        ${badges.trim() ? `<div class="badges">${badges}</div>` : ''}
        <div class="meta"><span class="num">${c.n} · ${kindLabel(c)} · ${c.set}</span><br>${sp != null ? `<span class="p">${eur(sp)}</span> <span class="num">Trend</span>` : '<span class="p unsure">Preis prüfen</span>'}</div>
      </button>
      ${n ? `<div class="incart"><button class="minus" data-minus="${c.id}" aria-label="Eins entfernen">−</button><span>${n}</span></div>` : ''}
    </div>`;
  }).join('');
}

// ---------- Warenkorb
const priceOf = (item, c) => (item.ov != null ? item.ov : shownPrice(c));
function buyOf(item, c) {
  const p = priceOf(item, c);
  if (p == null) return null;
  return p * (state.ratio / 100) * COND[item.cond];
}
function addToCart(id) {
  const ex = state.cart.find((i) => i.id === id && i.cond === 'NM' && i.ov == null);
  if (ex) ex.qty++;
  else state.cart.push({ id, qty: 1, cond: 'NM', ov: null });
  saveCart();
  const c = byId.get(id);
  toast(`${c.name} (${c.n}) hinzugefügt`, () => {
    const it = state.cart.find((i) => i.id === id && i.cond === 'NM' && i.ov == null);
    if (it) { it.qty--; if (!it.qty) state.cart.splice(state.cart.indexOf(it), 1); saveCart(); }
  });
}
// Ein Exemplar aus dem Warenkorb nehmen (zuletzt hinzugefügte Zeile dieser Karte zuerst)
function removeOne(id) {
  const it = [...state.cart].reverse().find((i) => i.id === id);
  if (!it) return;
  it.qty--;
  if (!it.qty) state.cart.splice(state.cart.indexOf(it), 1);
  saveCart();
  const c = byId.get(id);
  toast(`${c.name} (${c.n}): ${qtyInCart(id)} im Warenkorb`);
}
function saveCart() { store.set('cart', state.cart); renderCartBar(); renderResults(); if (!$('#cart').hidden) renderCart(); }

function totals() {
  const t = { safeP: 0, safeB: 0, allP: 0, allB: 0, talkCount: 0, count: 0, missing: 0 };
  for (const it of state.cart) {
    const c = byId.get(it.id);
    if (!c) continue;
    const p = priceOf(it, c), b = buyOf(it, c);
    t.count += it.qty;
    if (p == null) { t.missing += it.qty; continue; }
    t.allP += p * it.qty; t.allB += b * it.qty;
    if (isTalk(c)) t.talkCount += it.qty;
    else { t.safeP += p * it.qty; t.safeB += b * it.qty; }
  }
  return t;
}
function renderCartBar() {
  const t = totals();
  const bar = $('#cartBar');
  bar.hidden = !t.count;
  $('#cartCount').textContent = `${t.count} ${t.count === 1 ? 'Karte' : 'Karten'}`;
  $('#cartSum').textContent = eur(t.talkCount ? t.allB : t.safeB) + (t.talkCount ? ' *' : '');
}
function renderCart() {
  const rows = state.cart.map((it, idx) => {
    const c = byId.get(it.id);
    if (!c) return '';
    const p = priceOf(it, c), b = buyOf(it, c);
    const edited = it.ov != null ? 'edited' : '';
    return `<div class="crow" data-idx="${idx}">
      <div class="thumb">${hasImg(c) ? `<img src="${imgUrl(c)}" alt="" onerror="this.remove()">` : ''}</div>
      <div>
        <div class="name">${c.name} ${isTalk(c) ? `<span class="badge talk">${talkLabel(c)}</span>` : ''}</div>
        <div class="sub">${c.n} · ${kindLabel(c)} · ${c.set}${c.u ? ' · <b>Version prüfen</b>' : ''}</div>
        <div class="vals">
          <div><small>${it.ov != null ? 'Preis (geändert)' : p == null ? 'Preis prüfen' : 'Trend'} ${it.qty > 1 ? '× ' + it.qty : ''}</small><b class="${edited}">${eur(p == null ? null : p * it.qty)}</b></div>
          <div class="buy"><small>Ankauf ${state.ratio} %${it.cond !== 'NM' ? ' · ' + COND_LABEL[it.cond] + ' ' + Math.round(COND[it.cond] * 100) + ' %' : ''}</small><b class="${edited}">${eur(b == null ? null : b * it.qty)}</b></div>
        </div>
        <div class="ctrls">
          <span class="step"><button data-act="minus">−</button><span>${it.qty}</span><button data-act="plus">+</button></span>
          <select data-act="cond">${Object.keys(COND).map((k) => `<option value="${k}" ${k === it.cond ? 'selected' : ''}>${COND_LABEL[k]}</option>`).join('')}</select>
          <button class="pill" data-act="edit">✎ Preis</button>
          <a class="pill" href="${cmUrl(c)}" target="_blank" rel="noopener">Cardmarket ↗</a>
          <button class="pill danger" data-act="del">Entfernen</button>
        </div>
      </div>
    </div>`;
  }).join('');
  $('#cartRows').innerHTML = rows || '<p class="hint">Der Warenkorb ist leer.</p>';
  const t = totals();
  $('#sums').innerHTML = !t.count ? '' : `
    <div class="sumbox">
      <h3>Summe sicher${t.talkCount ? ' (ohne „absprechen“-Karten)' : ''}</h3>
      <div class="line"><span>Trend</span><span>${eur(t.safeP)}</span></div>
      <div class="line"><span>Ankauf (${state.ratio} %)</span><span class="big">${eur(t.safeB)}</span></div>
    </div>
    ${t.talkCount ? `<div class="sumbox talk">
      <h3>Summe inkl. Absprache</h3>
      <div class="line"><span>Trend</span><span>${eur(t.allP)}</span></div>
      <div class="line"><span>Ankauf (${state.ratio} %)</span><span class="big">${eur(t.allB)}</span></div>
      <div class="note">${t.talkCount} ${t.talkCount === 1 ? 'Karte' : 'Karten'} verhandeln</div>
    </div>` : ''}
    ${t.missing ? `<div class="sumbox talk"><div class="note">${t.missing} ${t.missing === 1 ? 'Karte' : 'Karten'} mit „Preis prüfen“ – nicht in den Summen. Preis auf Cardmarket nachsehen, bei Bedarf per ✎ eintragen.</div></div>` : ''}`;
}

// ---------- Toast
let toastTimer;
function toast(msg, undo) {
  const el = $('#toast');
  el.innerHTML = `<span>${msg}</span>${undo ? '<button>Rückgängig</button>' : ''}`;
  el.hidden = false;
  if (undo) el.querySelector('button').onclick = () => { undo(); el.hidden = true; };
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (el.hidden = true), 2500);
}

// ---------- Einstellungen
function renderSettings() {
  $('#ratio').value = state.ratio;
  $('#ratioVal').textContent = state.ratio + ' %';
  document.querySelectorAll('#market button').forEach((b) => b.classList.toggle('on', b.dataset.v === state.market));
  $('#dataInfo').textContent = meta.prices ? `${cards.length} Karten · Preise vom ${fmtDate(meta.prices)} · Katalog vom ${fmtDate(meta.catalog)}` : '';
}
const fmtDate = (iso) => { const d = new Date(iso); return isNaN(d) ? '?' : d.toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric' }); };

// ---------- Events
$('#q').addEventListener('input', (e) => { state.q = e.target.value; renderResults(); window.scrollTo(0, 0); });
$('#chips').addEventListener('click', (e) => {
  const b = e.target.closest('button'); if (!b) return;
  state.chip = state.chip === b.dataset.k ? null : b.dataset.k;
  renderChips(); renderResults();
});
$('#results').addEventListener('click', (e) => {
  const m = e.target.closest('[data-minus]');
  if (m) { removeOne(m.dataset.minus); return; }
  const t = e.target.closest('.add'); if (t) addToCart(t.dataset.id);
});
$('#cartBar').onclick = () => { renderCart(); $('#cart').hidden = false; };
$('#cartClose').onclick = () => ($('#cart').hidden = true);
$('#cartClear').onclick = () => { if (confirm('Warenkorb wirklich leeren?')) { state.cart = []; saveCart(); } };
$('#cartRows').addEventListener('click', (e) => {
  const b = e.target.closest('button[data-act]'); if (!b) return;
  const it = state.cart[+b.closest('.crow').dataset.idx];
  const act = b.dataset.act;
  if (act === 'plus') it.qty++;
  if (act === 'minus') { it.qty--; if (!it.qty) state.cart.splice(state.cart.indexOf(it), 1); }
  if (act === 'del') state.cart.splice(state.cart.indexOf(it), 1);
  if (act === 'edit') {
    const c = byId.get(it.id);
    const cur = priceOf(it, c);
    const v = prompt(`Preis pro Karte für ${c.name} (${c.n}) in €.\nLeer lassen = zurück zum Trend (${eur(c.t)}).`, cur != null ? String(cur).replace('.', ',') : '');
    if (v === null) return;
    const num = parseFloat(v.replace(/\s|€/g, '').replace(',', '.'));
    it.ov = v.trim() === '' || isNaN(num) ? null : num;
  }
  saveCart();
});
$('#cartRows').addEventListener('change', (e) => {
  if (e.target.dataset.act !== 'cond') return;
  state.cart[+e.target.closest('.crow').dataset.idx].cond = e.target.value;
  saveCart();
});
$('#settingsBtn').onclick = () => { renderSettings(); $('#settings').hidden = false; };
$('#settingsClose').onclick = () => ($('#settings').hidden = true);
$('#ratio').addEventListener('input', (e) => { state.ratio = +e.target.value; store.set('ratio', state.ratio); renderSettings(); renderCartBar(); });
$('#market').addEventListener('click', (e) => { const b = e.target.closest('button'); if (!b) return; state.market = b.dataset.v; store.set('market', state.market); renderSettings(); });

// ---------- Start
async function load() {
  try {
    const res = await fetch('data/cards.json', { cache: 'no-cache' });
    const data = await res.json();
    meta = data.meta;
    cards = data.cards;
    cards.forEach((c, i) => {
      c._order = i;
      c._nk = numKey(c.n);
      c._words = norm(c.name).split(' ');
      byId.set(c.id, c);
    });
    $('#date').textContent = `Preise vom ${fmtDate(meta.prices).slice(0, 6)}`;
  } catch (e) {
    $('#date').textContent = 'Keine Daten (offline?)';
  }
  renderChips(); renderResults(); renderCartBar();
}
load();

if ('serviceWorker' in navigator && location.protocol !== 'file:') {
  navigator.serviceWorker.register('sw.js');
}

// ---------- Himmel gleitet langsam mit; Suchleiste bekommt Milchglas, sobald sie oben klebt
(() => {
  const sky = $('.sky'), hero = $('.hero'), top = $('.top');
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  let busy = false;
  const update = () => {
    busy = false;
    const y = window.scrollY;
    if (!still) sky.style.transform = `translate3d(0, ${-Math.min(y * 0.12, innerHeight * 0.45)}px, 0)`;
    top.classList.toggle('stuck', hero.getBoundingClientRect().bottom < top.getBoundingClientRect().top - 1);
  };
  addEventListener('scroll', () => { if (!busy) { busy = true; requestAnimationFrame(update); } }, { passive: true });
  addEventListener('resize', update);
  update();
})();
