// @ts-check
/**
 * rezept-feldweise.js — Muster 13 Feld für Feld lesen, auf der an den Linien ausgerichteten Seite (rezept-linien.js).
 *
 * Der Vordruck ist rot, damit Lesegeräte ihn ausblenden können. Genau das geschieht hier: Aus Rot- und Grünanteil wird je
 * Punkt berechnet, wie viel schwarze Schrift dort steht. Übrig bleibt nur, was die Arztpraxis gedruckt hat, auch wo es über einer
 * Beschriftung oder Linie steht. Jede Zeile steht an einem bekannten Ort, wird einzeln ausgeschnitten und zweimal gelesen:
 * einmal ohne den Vordruck, einmal so wie fotografiert.
 *
 * @typedef {import('./rezept-zeilen.js').Kasten} Kasten
 * @typedef {import('./rezept-zeilen.js').Wort} Wort
 * @typedef {{ l: number, o: number, r: number, u: number, n: number }} Fleck
 * @typedef {{ flecke: Fleck[], l: number, r: number, o: number, u: number, y: number, h: number, w: number, vor?: number, nach?: number }} Zeile in Bildpunkten; y: Mitte, h: Höhe der Großbuchstaben, w: Neigung, vor/nach: Ende und Anfang der Nachbarn
 * @typedef {{ text: string, sicher: number, woerter: Wort[] }} Gelesen
 */
// @ts-ignore TS2307: tsc löst Import mit ?v=-Query nicht auf
import { EINHEITEN, STUECKE, weich, ziehGerade } from './rezept-linien.js?v=20261231f';
// @ts-ignore TS2307
import { alsDatum, alsFrequenz, alsIcd, alsKvnr, DG, ikStimmt } from './rezept-felder.js?v=20261231f';
// @ts-ignore TS2307
import { ohneLinien } from './rezept-vordruck.js?v=20261231f';
import { isValidLanr } from './lanr-pruefung.js?v=20260929r';

export const BREITE = 1800;
const F = BREITE / EINHEITEN[0], HOEHE = Math.round(BREITE * EINHEITEN[1] / EINHEITEN[0]);
/** Einheiten der Vorlage → Bildpunkte. */
const px = (/** @type {number} */ x) => (x + 5.5) * F, py = (/** @type {number} */ y) => (y + 5.3) * F;

/** Kästchen: linke obere Ecke, in Einheiten. @type {Record<string, Record<string, [number, number]>>} */
const KAESTCHEN = {
  bereich: { physio: [393, 54], podo: [393, 82], stimme: [393, 109], ergo: [393, 136], ernaehrung: [393, 163] },
  leit: { a: [305, 299], b: [349, 299], c: [393, 299], d: [578, 299] },
  hausbesuch: { ja: [262, 571], nein: [316.5, 571] }, dringend: { ja: [33, 607] }, bericht: { ja: [33, 571] },
};

/**
 * Schwarze Schrift ohne den Vordruck.
 * @param {Uint8ClampedArray} d RGBA der geraden Seite
 * @returns {{ k: Float32Array, farbig: boolean, druck: Float32Array }} `k`: Tinte je Punkt, 0 bis 1; `druck`: alles Gedruckte samt Vordruck; `farbig`: Vordruck ließ sich an der Farbe erkennen
 */
export function schriftOhneVordruck(d, b = BREITE, h = HOEHE) {
  const n = b * h, R = new Float32Array(n), G = new Float32Array(n);
  for (let i = 0; i < n; i++) { R[i] = d[4 * i]; G[i] = (d[4 * i + 1] * 2 + d[4 * i + 2]) / 3; }
  const r = Math.round(b / 50), mr = weich(R, b, h, r), mg = weich(G, b, h, r);
  for (let i = 0; i < n; i++) { R[i] = Math.max(0, 1 - R[i] / (mr[i] * 1.03 || 1)); G[i] = Math.max(0, 1 - G[i] / (mg[i] * 1.03 || 1)); }
  // Wie rot der Vordruck auf diesem Foto ist, zeigen seine eigenen Linien.
  /** @type {number[]} */ const q = [];
  for (const t of STUECKE) for (let m = -0.8; m <= 0.8; m += 0.2) {
    const x = Math.round((t.x + (t.quer ? m * t.l : 0)) * b), y = Math.round((t.y + (t.quer ? 0 : m * t.l)) * h); let best = 0, wo = -1;
    for (let o = -3; o <= 3; o++) { const p = t.quer ? (y + o) * b + x : y * b + x + o; if (G[p] > best) { best = G[p]; wo = p; } }
    if (best > 0.12) q.push(R[wo] / G[wo]);
  }
  q.sort((x, y) => x - y);
  const rho = q.length > 60 ? q[q.length >> 1] : 1, farbig = rho < 0.68, k = new Float32Array(n);
  // Handys speichern Farbe gröber als Helligkeit: Neben roten Linien entsteht ein Saum, der nur im Rotkanal dunkel ist und sich wie
  // eine 1 läse. Schwarze Schrift ist in allen Kanälen dunkel, darum zählt höchstens, was auch Grün und Blau zeigen.
  if (farbig) for (let i = 0; i < n; i++) k[i] = Math.min(1, Math.max(0, (R[i] - rho * G[i]) / (1 - rho)), 1.5 * G[i]);
  else for (let i = 0; i < n; i++) k[i] = G[i];
  return { k, farbig, druck: G };
}

/** Dunkler Tisch neben dem Blatt: Er geht senkrecht durch, Schrift nie. Abschnittsweise, weil der Blattrand selten gerade ist. @param {Float32Array} k wird geändert @param {number} b */
function ohneTisch(k, b) {
  const h = k.length / b, hoch = Math.round(40 * F), weit = Math.round(px(14));
  for (let o = 0; o < h; o += hoch) {
    const u = Math.min(h, o + hoch); let bis = 0;
    for (let x = 0; x < weit; x++) { let n = 0; for (let y = o; y < u; y++) if (k[y * b + x] > 0.13) n++; if (n > 0.55 * (u - o)) bis = x + 2; }
    for (let y = o; y < u; y++) k.fill(0, y * b, y * b + bis);
  }
}

/** Zusammenhängende Tinte in einem Bereich (Bildpunkte). @param {Float32Array} k @param {number} b @param {number[]} feld @param {number} schwelle @returns {Fleck[]} */
function flecke(k, b, [l, o, r, u], schwelle) {
  l = Math.max(0, Math.round(l)); o = Math.max(0, Math.round(o)); r = Math.min(b, Math.round(r)); u = Math.min(k.length / b, Math.round(u));
  const B = r - l, H = u - o, weg = new Uint8Array(B * H);
  /** @type {Fleck[]} */ const aus = [];
  /** @type {number[]} */ const st = [];
  for (let s = 0; s < weg.length; s++) {
    if (weg[s] || k[(o + (s / B | 0)) * b + l + s % B] <= schwelle) continue;
    const f = { l: B, o: H, r: 0, u: 0, n: 0 }; st.push(s); weg[s] = 1;
    while (st.length) {
      const p = /** @type {number} */ (st.pop()), x = p % B, y = p / B | 0; f.n++; if (x < f.l) f.l = x; if (x > f.r) f.r = x; if (y < f.o) f.o = y; if (y > f.u) f.u = y;
      for (let j = y - 1; j <= y + 1; j++) for (let i = x - 1; i <= x + 1; i++) if (i >= 0 && j >= 0 && i < B && j < H) { const z = j * B + i; if (!weg[z] && k[(o + j) * b + l + i] > schwelle) { weg[z] = 1; st.push(z); } }
    }
    aus.push({ l: f.l + l, r: f.r + l + 1, o: f.o + o, u: f.u + o + 1, n: f.n });
  }
  return aus;
}

/** Schwelle zwischen Papier und Schrift: Anteil der dunkelsten Punkte im Feld. @param {Float32Array} k @param {number} b @param {number[]} feld */
function schwelleIn(k, b, [l, o, r, u]) {
  const h = new Uint32Array(101); let n = 0;
  for (let y = Math.max(0, Math.round(o)); y < u; y++) for (let x = Math.round(l); x < r; x++) { h[Math.round(k[y * b + x] * 100)]++; n++; }
  let s = 0, v = 100; while (v > 0 && (s += h[v]) < n * 0.004) v--;
  return { schwelle: Math.max(0.13, v / 100 * 0.45), voll: v / 100 };
}

/**
 * Schriftzeilen in einem Feld. @param {Float32Array} k @param {number} b @param {number[]} feld in Einheiten der Vorlage @returns {Zeile[]}
 */
export function zeilenIn(k, b, [l, o, r, u]) {
  const feld = [px(l), py(o), px(r), py(u)], { schwelle } = schwelleIn(k, b, feld), alle = flecke(k, b, feld, schwelle);
  // Buchstaben sind 4 bis 19 Einheiten hoch; Punkte und Striche gehören zu ihren Nachbarn.
  const gross = alle.filter((f) => { const h = (f.u - f.o) / F, w = (f.r - f.l) / F; return h >= 4 && h <= 19 && (w <= 75 || (h > 6 && w < 300 && f.n > 0.15 * (f.r - f.l) * (f.u - f.o))) && f.n > 14; }).sort((a, c) => a.l - c.l);
  /** @type {Fleck[][]} */ const reihen = [];
  const mitte = (/** @type {Fleck} */ f) => (f.o + f.u) / 2;
  for (const f of gross) {
    let beste = null, ab = Infinity;
    for (const z of reihen) {
      const nah = z.slice(-4), m = nah.reduce((s, x) => s + mitte(x), 0) / nah.length, h = Math.max(...nah.map((x) => x.u - x.o), f.u - f.o), d = Math.abs(m - mitte(f));
      if (d < 0.52 * h && d < ab) { ab = d; beste = z; }
    }
    if (beste) beste.push(f); else reihen.push([f]);
  }
  // Ein Falz versetzt den Rest der Zeile um eine halbe Schrifthöhe: Stücke, die waagerecht aneinander anschließen, gehören zusammen.
  const maß = (/** @type {Fleck[]} */ z) => ({ l: Math.min(...z.map((f) => f.l)), r: Math.max(...z.map((f) => f.r)), h: Math.max(5.5 * F, z.map((f) => f.u - f.o).sort((a, c) => a - c)[Math.floor(z.length * 0.75)]) });
  const amRand = (/** @type {Fleck[]} */ z, /** @type {boolean} */ rechts) => { const t = [...z].sort((a, c) => (rechts ? c.r - a.r : a.l - c.l)).slice(0, 4); return t.reduce((q, f) => q + f.u, 0) / t.length; };
  for (let i = 0; i < reihen.length; i++) for (let j = 0; j < reihen.length; j++) {
    if (i === j || reihen[i].length < 3 || reihen[j].length < 3) continue;
    const a = maß(reihen[i]), c = maß(reihen[j]), h = Math.max(a.h, c.h);
    if (c.l < a.r - 0.3 * h || c.l > a.r + 1.3 * h || Math.abs(amRand(reihen[i], true) - amRand(reihen[j], false)) > 0.8 * h) continue;
    reihen[i].push(...reihen[j]); reihen.splice(j, 1); i = -1; break;
  }
  // Auf gewölbtem Papier zerfällt eine Zeile manchmal in zwei, die übereinander liegen. Beide Ausschnitte zeigten dann denselben Text.
  for (let i = 0; i < reihen.length; i++) for (let j = 0; j < reihen.length; j++) {
    if (i === j || reihen[i].length < reihen[j].length) continue;
    const a = maß(reihen[i]), c = maß(reihen[j]), um = [...reihen[i]].sort((p, q) => Math.abs(p.l - (c.l + c.r) / 2) - Math.abs(q.l - (c.l + c.r) / 2)).slice(0, 5);
    const hoehe = (/** @type {Fleck[]} */ t) => t.map((f) => f.u).sort((p, q) => p - q)[t.length >> 1];
    if (c.l > a.r || c.r < a.l || Math.abs(hoehe(um) - hoehe(reihen[j])) > 0.6 * Math.max(a.h, c.h)) continue;
    reihen[i].push(...reihen[j]); reihen.splice(j, 1); i = -1; break;
  }
  return reihen.map((z) => {
    const hoch = z.map((f) => f.u - f.o).sort((a, c) => a - c), h = Math.max(5.5 * F, hoch[Math.floor(hoch.length * 0.75)]);
    // Neigung aus den Unterkanten, nur bei genug Buchstaben.
    let w = 0; const sx = z.reduce((s, f) => s + f.l, 0) / z.length, sy = z.reduce((s, f) => s + f.u, 0) / z.length;
    if (z.length > 5) { const v = z.reduce((s, f) => s + (f.l - sx) ** 2, 0); w = Math.max(-0.05, Math.min(0.05, z.reduce((s, f) => s + (f.l - sx) * (f.u - sy), 0) / (v || 1))); }
    const unten = z.map((f) => f.u - w * (f.l - sx)).sort((a, c) => a - c)[Math.floor(z.length * 0.45)];
    const klein = alle.filter((f) => !gross.includes(f) && f.n > 5 && mitte(f) > unten - 1.5 * h && mitte(f) < unten + 0.35 * h && (f.r - f.l) / F < 20 && z.some((g) => f.l - g.r < 0.9 * h && g.l - f.r < 0.9 * h));
    const mit = [...z, ...klein].sort((a, c) => a.l - c.l);
    return { flecke: mit, l: Math.min(...mit.map((f) => f.l)), r: Math.max(...mit.map((f) => f.r)), o: unten - h, u: unten, y: unten - h / 2, h, w };
  }).sort((a, c) => a.y - c.y);
}

/** Eine Zeile an breiten Lücken teilen. @param {Zeile} z @param {number} mal Lücke in Buchstabenhöhen @returns {Zeile[]} */
function teile(z, mal) {
  /** @type {Fleck[][]} */ const aus = [[z.flecke[0]]]; let r = z.flecke[0].r;
  for (const f of z.flecke.slice(1)) { if (f.l - r > mal * z.h) aus.push([f]); else aus[aus.length - 1].push(f); r = Math.max(r, f.r); }
  return aus.map((t) => ausschnitt(z, t));
}
/** @param {Zeile} z @param {Fleck[]} t @returns {Zeile} */
function ausschnitt(z, t) {
  const l = Math.min(...t.map((f) => f.l)), r = Math.max(...t.map((f) => f.r)), dy = z.w * ((l + r) / 2 - (z.l + z.r) / 2);
  const m = (l + r) / 2, andere = z.flecke.filter((f) => !t.includes(f)), vor = andere.filter((f) => f.r < m).map((f) => f.r), nach = andere.filter((f) => f.l > m).map((f) => f.l);
  return { ...z, flecke: t, l, r, o: z.o + dy, u: z.u + dy, y: z.y + dy, ...(vor.length ? { vor: Math.max(...vor) } : {}), ...(nach.length ? { nach: Math.min(...nach) } : {}) };
}
/** Eine Zeile in ihre Wörter teilen: Zwischen Wörtern ist deutlich mehr Platz als zwischen Buchstaben. @param {Zeile} z @returns {Zeile[]} */
export function woerterIn(z) {
  let r = -Infinity; const luecken = []; for (const f of z.flecke) { if (r > 0) luecken.push(Math.max(0, f.l - r)); r = Math.max(r, f.r); }
  const mitte = luecken.sort((a, c) => a - c)[luecken.length >> 1] || 0;
  return teile(z, Math.max(0.24, 2.2 * mitte / z.h + 0.05));
}
/** An der größten Lücke nahe einer Spaltengrenze teilen. @param {Zeile} z @param {number[]} grenzen in Einheiten @returns {(Zeile | null)[]} */
function spalten(z, grenzen) {
  /** @type {Fleck[][]} */ const aus = grenzen.map(() => []); aus.push([]);
  const schnitte = grenzen.map((g) => {
    let r = -Infinity, best = 0, wo = px(g);
    for (const f of z.flecke) { const weg = Math.max(0, r - px(g), px(g) - f.l); if (r > 0 && weg < 16 * F) { const wert = f.l - r - 0.3 * weg; if (wert > best) { best = wert; wo = (r + f.l) / 2; } } r = Math.max(r, f.r); }
    return wo;
  });
  for (const f of z.flecke) aus[schnitte.filter((s) => (f.l + f.r) / 2 > s).length].push(f);
  return aus.map((t) => (t.some((f) => f.u - f.o > 4 * F) ? ausschnitt(z, t) : null));
}

/** Auf Kopien bleibt vom Spaltenstrich etwas stehen und sähe aus wie eine 1. Dann lieber keine Zahl. @param {Zeile} z */
function strichDabei(z) { return z.flecke.some((f) => f.r - f.l < 3.6 * F && f.u - f.o > 0.6 * z.h && (Math.abs((f.l + f.r) / 2 - px(501)) < 13 * F || f.r > px(596))); }

/** Schwarzweißkopie: Wo endet links der Rahmen samt Schatten? Er geht senkrecht durch, Text nie. @param {Float32Array} k @param {number} b */
function linkerRand(k, b) {
  let rand = 21;
  for (let x = 14; x < 60; x++) {
    let voll = 0;
    for (let y = 12; y < 150; y++) { let m = 0; for (let j = py(y); j < py(y + 1); j++) for (let i = px(x); i < px(x + 1); i++) m = Math.max(m, k[Math.round(j) * b + Math.round(i)]); if (m > 0.3) voll++; }
    if (voll > 0.6 * 138) rand = Math.max(rand, x + 2);
  }
  return rand;
}

/** Ausschnitt zum Lesen: oben Platz für Umlautpunkte, seitlich nie bis zum Nachbarfeld. @param {Zeile} z @param {string} [nur] erlaubte Zeichen @returns {Kasten & { nur?: string }} */
function alsKasten(z, nur) {
  const luft = 0.55 * z.h, l = z.l - Math.min(luft, z.vor === undefined ? luft : (z.l - z.vor) / 2), r = z.r + Math.min(luft, z.nach === undefined ? luft : (z.nach - z.r) / 2);
  return { cx: (l + r) / 2, cy: z.y - 0.04 * z.h, b: r - l, h: 1.84 * z.h, w: z.w, ...(nur ? { nur } : {}) };
}

const ZIFFERN = '[0-9]', DATUM = '[0-9.]';

/** Kästchen, die auf dem Papier so dicht beieinander stehen, dass sie sich gemeinsam verschieben. */
const RUDEL = Object.entries(KAESTCHEN).flatMap(([g, f]) => (g === 'leit' ? [['a', 'b', 'c'], ['d']] : [Object.keys(f)]).map((n) => ({ g, n })));

/**
 * Wo die Kästchen wirklich stehen. Neben einem Falz rutscht das Netz leicht um eine ganze Kästchenbreite, dann liegt die linke
 * Kante auf der rechten. Darum zählen alle vier Kanten zugleich, und zwar bei allen Kästchen einer Reihe.
 * @param {Float32Array} druck @param {number} b @returns {Record<string, Record<string, [number, number] | null>>} linke obere Ecke, `null`: nicht gefunden
 */
function sucheKaestchen(druck, b) {
  const h = druck.length / b, B = 21, H = 22;
  // Kante: Mittel über die Länge, abzüglich der Umgebung zu beiden Seiten.
  const kante = (/** @type {number} */ x, /** @type {number} */ y, /** @type {boolean} */ quer) => {
    let s = 0; const n = 14;
    for (let i = 0; i < n; i++) {
      const X = Math.round(px(x + (quer ? 2 + i * 17 / (n - 1) : 0))), Y = Math.round(py(y + (quer ? 0 : 2 + i * 18 / (n - 1)))), q = Math.round(3.2 * F);
      const an = (/** @type {number} */ o) => { const u = quer ? X : X + o, v = quer ? Y + o : Y; return u < 0 || v < 0 || u >= b || v >= h ? 0 : druck[v * b + u]; };
      s += Math.max(-0.2, Math.max(an(-1), an(0), an(1)) - Math.max(an(-q), an(q)));
    }
    return s / n;
  };
  const vier = (/** @type {number} */ x, /** @type {number} */ y) => [kante(x, y, false), kante(x + B, y, false), kante(x, y, true), kante(x, y + H, true)];
  const wert = (/** @type {number[]} */ k) => { const s = [...k].sort((a, c) => a - c); return s[0] + s[1] + s[2] + s[3] + 2 * s[1]; };
  const funde = RUDEL.map(({ g, n }) => {
    const orte = n.map((x) => KAESTCHEN[g][x]), summe = (/** @type {number} */ dx, /** @type {number} */ dy) => orte.reduce((s, [x, y]) => s + wert(vier(x + dx, y + dy)), 0) - 0.004 * n.length * Math.hypot(dx, dy);
    let best = -Infinity, wo = [0, 0];
    const pruefe = (/** @type {number} */ dx, /** @type {number} */ dy) => { const s = summe(dx, dy); if (s > best) { best = s; wo = [dx, dy]; } };
    for (let dy = -10; dy <= 10; dy++) for (let dx = -28; dx <= 28; dx++) pruefe(dx, dy);
    const [gx, gy] = wo; for (let dy = -0.6; dy <= 0.6; dy += 0.3) for (let dx = -0.6; dx <= 0.6; dx += 0.3) pruefe(gx + dx, gy + dy);
    // Danach darf jedes für sich noch etwas rücken.
    return { g, n: n.map((name, i) => {
      const [x, y] = orte[i]; let b1 = -Infinity, e = [0, 0];
      for (let dy = -2.5; dy <= 2.5; dy += 0.5) for (let dx = -2.5; dx <= 2.5; dx += 0.5) { const s = wert(vier(x + wo[0] + dx, y + wo[1] + dy)) - 0.01 * Math.hypot(dx, dy); if (s > b1) { b1 = s; e = [dx, dy]; } }
      const ort = /** @type {[number, number]} */ ([x + wo[0] + e[0], y + wo[1] + e[1]]); return { name, ort, kanten: vier(...ort) };
    }) };
  });
  const alle = funde.flatMap((f) => f.n.flatMap((k) => k.kanten)).sort((a, c) => a - c), ueblich = alle[alle.length >> 1];
  /** @type {Record<string, Record<string, [number, number] | null>>} */ const aus = {};
  for (const { g, n } of funde) for (const { name, ort, kanten } of n) (aus[g] ??= {})[name] = ueblich > 0.03 && kanten.filter((k) => k > 0.42 * ueblich).length >= 3 ? ort : null;
  return aus;
}

/** Sieht der Fleck aus wie ein Kreuz? Es hat Tinte in der Mitte; Reste von Rahmen und Linien sind dort leer. @param {Float32Array} k @param {number} b @param {number} schwelle @param {Fleck} f */
function istKreuzfleck(k, b, schwelle, f) {
  const B = f.r - f.l, H = f.u - f.o;
  if (B < 4 * F || H < 4 * F || B > 26 * F || H > 26 * F || B > 2.2 * H || H > 2.2 * B) return false;
  let mitte = 0; for (let y = Math.round(f.o + H / 3); y < f.o + 2 * H / 3; y++) for (let x = Math.round(f.l + B / 3); x < f.l + 2 * B / 3; x++) if (k[y * b + x] > schwelle) mitte++;
  return mitte > 0.25 * B * H / 9;
}

/**
 * Kreuze. Der Drucker trifft den Vordruck selten genau, das Kreuz sitzt dann neben der Mitte oder halb auf dem Rahmen. Darum
 * zählt nicht nur Tinte im Kästchen: Ein freistehendes Kreuz gehört zu dem Kästchen, dessen Mitte ihm am nächsten liegt.
 * @param {Float32Array} k @param {number} b @param {Float32Array} druck
 */
export function kreuzeIn(k, b, druck) {
  const orte = sucheKaestchen(druck, b);
  /** @type {Record<string, Record<string, boolean | null>>} */ const aus = {};
  const { voll } = schwelleIn(k, b, [px(28), py(8), px(604), py(630)]), schwelle = Math.max(0.13, voll * 0.4);
  /** @type {{ gruppe: string, name: string, x: number, y: number, innen: number, kreuz: number, offen?: boolean }[]} */ const alle = [];
  for (const { g: gruppe, n } of RUDEL) {
    // Ein einzelnes Kästchen ohne erkennbaren Rahmen steht dort, wo seine Nachbarn es erwarten lassen.
    const da = n.filter((name) => orte[gruppe][name]), ruck = [0, 1].map((i) => da.reduce((s, name) => s + /** @type {[number, number]} */ (orte[gruppe][name])[i] - KAESTCHEN[gruppe][name][i], 0) / (da.length || 1));
    for (const name of n) {
      const [x0, y0] = KAESTCHEN[gruppe][name], ort = orte[gruppe][name] || (da.length > 1 ? [x0 + ruck[0], y0 + ruck[1]] : null);
      (aus[gruppe] ??= {})[name] = null; if (!ort) continue;
      const [x, y] = ort;
      // Gezählt wird innen: Vom Rahmen bleibt manchmal ein Rest stehen.
      let tinte = 0; for (let j = Math.round(py(y + 3.5)); j < py(y + 18.5); j++) for (let i = Math.round(px(x + 3.5)); i < px(x + 17.5); i++) if (k[j * b + i] > schwelle) tinte++;
      alle.push({ gruppe, name, x: x + 10.5, y: y + 11, innen: tinte / F / F, kreuz: 0 });
    }
  }
  /** @type {{ x: number, y: number, n: number }[]} */ const kreuze = [];
  for (const a of alle) {
    const feld = [px(a.x - 38), py(a.y - 34), px(a.x + 38), py(a.y + 34)], nahe = flecke(k, b, feld, schwelle);
    for (const f of nahe) {
      const x = (f.l + f.r) / 2 / F - 5.5, y = (f.o + f.u) / 2 / F - 5.3;
      // Am Rand des Ausschnitts ist der Fleck nur ein Stück von etwas Größerem.
      if (f.l <= feld[0] + 1 || f.o <= feld[1] + 1 || f.r >= feld[2] - 1 || f.u >= feld[3] - 1 || f.n < 8 * F * F) continue;
      if (kreuze.some((q) => Math.hypot(q.x - x, q.y - y) < 1) || !istKreuzfleck(k, b, schwelle, f) || nahe.some((q) => istNachbar(q, f))) continue;
      kreuze.push({ x, y, n: f.n / F / F });
    }
  }
  // Und alle sind gleich kräftig: Was viel blasser ist, ist Schmutz oder ein Rest vom Vordruck.
  const stark = 0.4 * Math.max(0, ...kreuze.map((c) => c.n)); for (let i = kreuze.length; i--;) if (kreuze[i].n < stark) kreuze.splice(i, 1);
  // Alle Kreuze sind im selben Durchgang gedruckt, also gleich weit verrutscht. Gesucht ist die Verschiebung, bei der die meisten
  // auf einem Kästchen sitzen, bei Gleichstand die kleinste.
  const wege = kreuze.flatMap((c) => alle.map((a) => [c.x - a.x, c.y - a.y])).filter(([dx, dy]) => Math.abs(dx) < 17 && Math.abs(dy) < 17).map(([dx, dy]) => {
    const wer = kreuze.map((c) => { let best = 9, wo = null; for (const a of alle) { const d = Math.hypot(c.x - a.x - dx, c.y - a.y - dy); if (d < best) { best = d; wo = a; } } return { wo, d: best }; });
    return { wer, wert: wer.reduce((s, q) => s + 1 - q.d / 9, 0) - 0.012 * Math.hypot(dx, 1.2 * dy) };
  }).sort((p, q) => q.wert - p.wert);
  // Liegt überall Tinte herum, ist die Farbtrennung misslungen: Dann zählt nur, was eindeutig im Kästchen steht.
  const treffer = wege[0]?.wer.filter((w) => w.wo).length ?? 0;
  if (kreuze.length - treffer <= Math.max(2, treffer)) kreuze.forEach((c, i) => {
    const a = wege[0]?.wer[i].wo; if (!a) return;
    // Genau zwischen zwei Kästchen: keines.
    const anders = wege.find((w) => w.wer[i].wo && w.wer[i].wo !== a);
    if (anders && wege[0].wert - anders.wert < 0.05) { a.offen = true; if (anders.wer[i].wo) anders.wer[i].wo.offen = true; } else a.kreuz += c.n;
  });
  // Viel weniger Tinte als im kräftigsten Kästchen derselben Reihe: eher Schmutz als ein zweites Kreuz.
  for (const a of alle) {
    const mit = alle.filter((q) => q.gruppe === a.gruppe), stärkstes = Math.max(...mit.map((q) => q.innen)), klar = mit.some((q) => q.kreuz >= 8 && !q.offen);
    const schwach = !a.kreuz && a.innen > 5 && a.innen < 0.4 * stärkstes;
    aus[a.gruppe][a.name] = a.offen || (schwach && !klar) ? null : a.kreuz >= 8 || (!schwach && a.innen >= 10) ? true : schwach || a.innen <= 5 ? false : null;
  }
  return aus;
}
/** Ein dichter Nachbar von ähnlicher Höhe macht aus dem Kreuz einen Buchstaben in einem Wort. @param {Fleck} q @param {Fleck} f */
function istNachbar(q, f) {
  const a = q.u - q.o, h = f.u - f.o, luecke = Math.max(q.l - f.r, f.l - q.r);
  return q !== f && a > 0.6 * h && a < 1.5 * h && a > 4.5 * F && q.r - q.l > 2.5 * F && luecke < 0.6 * h && luecke > -0.2 * h && Math.min(q.u, f.u) - Math.max(q.o, f.o) > 0.5 * h;
}

/** Links neben dem Personalienfeld, von oben: Mitte je Kästchen. */
const ZUZAHLUNG = { frei: 26.5, pflicht: 68.5, unfall: 111.5, bvg: 154.5 };
/**
 * Die vier Kästchen links neben dem Personalienfeld. Bei verrutschtem Druck stehen ihre Kreuze vor Name oder Kasse und läsen sich
 * wie ein Buchstabe. Was links vom gemeinsamen Zeilenanfang frei steht, ist aber keine Schrift dieser Zeilen. Entfernt die Kreuze aus `k`.
 * @param {Float32Array} k @param {number} b @returns {Record<string, boolean>}
 */
export function zuzahlungAus(k, b) {
  /** @type {Record<string, boolean>} */ const aus = {};
  const anfang = zeilenIn(k, b, [0, 6, 388, 219]).map((z) => {
    // Der Zeilenanfang ist der erste Buchstabe, dem dicht ein zweiter folgt.
    const t = z.flecke.filter((f) => f.u - f.o > 4 * F), i = t.findIndex((f, n) => t[n + 1] && t[n + 1].l - f.r < 0.6 * z.h);
    return t.length > 3 && i >= 0 ? t[i].l : Infinity;
  }).filter((l) => l < px(75)).sort((a, c) => a - c);
  if (anfang.length < 3) return aus;
  const links = anfang[anfang.length >> 1], { voll } = schwelleIn(k, b, [px(28), py(8), px(604), py(630)]), schwelle = Math.max(0.13, voll * 0.4);
  // Neben dem Blatt liegt manchmal der dunkle Tisch: Er geht senkrecht durch und klebt sonst am Kreuz.
  let rand = 0; for (let x = 0; x < px(14); x++) { let n = 0; for (let y = Math.round(py(4)); y < py(184); y++) if (k[y * b + x] > schwelle) n++; if (n > 0.5 * 180 * F) rand = x + 1; }
  const alle = flecke(k, b, [rand, py(4), links - 0.5 * F, py(184)], schwelle).filter((f) => f.n > 1.5 * F * F);
  // Der Aufdruck in diesen Kästchen ist klein und rot. Bleibt von ihm etwas stehen, ist es blasser als ein Kreuz und in Stücken.
  const kraft = (/** @type {Fleck} */ f) => { let v = 0, n = 0; for (let j = f.o; j < f.u; j++) for (let i = f.l; i < f.r; i++) { const t = k[j * b + i]; if (t > schwelle) { v += t; n++; } } return v / n; };
  const kreuze = alle.filter((f) => f.r <= links - 2 * F && f.l > 1 && f.u - f.o > 5.5 * F && f.n > 9 * F * F && istKreuzfleck(k, b, schwelle, f) && kraft(f) > 0.6 * voll && !alle.some((q) => istNachbar(q, f)));
  const klar = kreuze.length <= 2 && alle.length - kreuze.length <= 4;
  for (const f of kreuze) {
    const y = (f.o + f.u) / 2 / F - 5.3, [name, mitte] = Object.entries(ZUZAHLUNG).sort((p, q) => Math.abs(p[1] - y) - Math.abs(q[1] - y))[0];
    if (klar && Math.abs(mitte - y) <= 19) aus[name] = true;
    for (let j = Math.max(0, f.o - 2); j < f.u + 2; j++) for (let i = Math.max(0, f.l - 2); i < f.r + 2; i++) k[j * b + i] = 0;
  }
  return aus;
}

/** Der Arztstempel steht frei und oft schräg: Seine Zeilen sucht der Leser selbst. @param {Uint8ClampedArray} daten ausgerichtetes Blatt @param {number} [b] */
export function stempelBild(daten, b = BREITE) {
  const sx = Math.round(px(386)), sy = Math.round(py(686)), sb = Math.round(222 * F), sh = Math.min(HOEHE - sy, Math.round(168 * F)), stempel = { pixels: new Uint8ClampedArray(4 * sb * sh), width: sb, height: sh };
  for (let y = 0; y < sh; y++) stempel.pixels.set(daten.subarray(4 * ((sy + y) * b + sx), 4 * ((sy + y) * b + sx + sb)), 4 * y * sb);
  return stempel;
}
/** Nur der Stempel, wenn der Vordruck an seinen Beschriftungen liegt. @param {HTMLCanvasElement} canvas @param {Pick<ReturnType<typeof import('./rezept-linien.js').legeAnLinien>, 'bild'>} lage */
export function stempelVon(canvas, { bild }) { return stempelBild(ziehGerade(canvas, bild, BREITE).daten); }

/**
 * @param {HTMLCanvasElement} canvas @param {Pick<ReturnType<typeof import('./rezept-linien.js').legeAnLinien>, 'bild'>} lage
 * @param {(bild: { pixels: ArrayBufferLike, width: number, height: number }, kaesten: (Kasten & { nur?: string })[]) => Promise<Wort[][]>} liesZeilen
 */
export async function liesFeldweise(canvas, { bild }, liesZeilen) {
  const { daten } = ziehGerade(canvas, bild, BREITE), b = BREITE, { k, farbig, druck } = schriftOhneVordruck(daten);
  let rand = 17;
  if (!farbig) {
    rand = linkerRand(k, b);
    // Kopie oder schwarzer Vordruck: Die Farbe hilft nicht, also die Linien selbst entfernen.
    const g = new Uint8ClampedArray(4 * k.length); for (let i = 0; i < k.length; i++) g[4 * i] = 255 * (1 - k[i]);
    ohneLinien(g, b, HOEHE, 205); for (let i = 0; i < k.length; i++) if (g[4 * i] === 255) k[i] = 0;
  }
  if (farbig) ohneTisch(k, b);
  const zuzahlung = farbig ? zuzahlungAus(k, b) : {};
  /** @type {{ feld: string, z: Zeile, nur?: string }[]} */ const plan = [];
  const nimm = (/** @type {string} */ feld, /** @type {Zeile | null | undefined} */ z, /** @type {string} */ nur = '') => { if (z) plan.push({ feld, z, nur }); };

  // So weit links kann verrutschter Druck beginnen. Wo der Bereich zu knapp war, fehlte jeder Zeile der erste Buchstabe.
  const LINKS = 3;
  // ── Personalienfeld ──
  const inKopf = (/** @type {number} */ ab) => zeilenIn(k, b, [ab, 6, 388, 219]).filter((z) => z.r - z.l > 3 * F), kopf = inKopf(farbig ? LINKS : 29);
  const einheit = (/** @type {Zeile} */ z) => z.y / F - 5.3;
  const nah = (/** @type {number} */ y, /** @type {number} */ tol) => kopf.filter((z) => Math.abs(einheit(z) - y) < tol && z.r - z.l > 40 * F).sort((a, c) => (c.r - c.l) - (a.r - a.l))[0];
  const nummern = nah(159, 13), arzt = nah(195, 13);
  if (nummern) { const [a, v, s] = spalten(nummern, [150, 290]); nimm('ik', a, ZIFFERN); nimm('kvnr', v); nimm('status', s, ZIFFERN); }
  if (arzt) { const [a, l, d] = spalten(arzt, [150, 268]); nimm('bsnr', a, ZIFFERN); nimm('lanr', l, ZIFFERN); nimm('datum', d, DATUM); }
  // Nur bei Name und Anschrift stört der Rahmen; bei den Nummern schnitte der engere Rand die erste Ziffer ab.
  const oben = (farbig ? kopf : inKopf(rand)).filter((z) => einheit(z) < (nummern ? einheit(nummern) - 9 : 146));
  oben.forEach((z) => {
    // Rechts steht das Geburtsdatum, oft auf der Höhe von Name oder Vorname.
    const t = teile(z, 1.6), rechts = t.filter((q) => q.l > px(225)), links = t.filter((q) => q.l <= px(225));
    if (rechts.length) nimm('geb', ausschnitt(z, rechts.flatMap((q) => q.flecke)), DATUM);
    if (links.length) nimm('kopf', ausschnitt(z, links.flatMap((q) => q.flecke)));
  });

  // ── Verordnung ──
  // Bei verrutschtem Druck ragt der Anfang des Diagnosetexts herein: Es zählt das erste Stück der Zeile.
  zeilenIn(k, b, [farbig ? LINKS : 27, 236, 147, 298]).slice(0, 3).forEach((z) => nimm('icd', farbig ? teile(z, 1.6)[0] : z));
  // Nur wo der Vordruck ausgeblendet ist: Auf Kopien stünden sonst die Beschriftungen mit im Ausschnitt.
  // Verrutscht der Druck, rückt die Zeile um bis zu einer halben Zeilenhöhe: Der Ausschnitt ist weiter, es entscheidet ihre Mitte.
  const mitte = (/** @type {number[]} */ feld, /** @type {number} */ ab, /** @type {number} */ bis) => zeilenIn(k, b, feld).filter((z) => einheit(z) > ab && einheit(z) < bis);
  if (farbig) mitte([84, 270, 152, 345], 297, 331).sort((p, q) => Math.abs(einheit(p) - 312) - Math.abs(einheit(q) - 312)).slice(0, 2).forEach((z) => nimm('dg', teile(z, 0.9).at(-1)));
  else zeilenIn(k, b, [96, 296, 149, 327]).slice(0, 2).forEach((z) => nimm('dg', z));
  mitte([farbig ? LINKS : 30, 332, farbig ? 606 : 597, 408], farbig ? 340 : 343, 400).filter((z) => z.r - z.l > 20 * F).slice(0, 4).forEach((z) => nimm('leit', z));
  // Die Menge steht rechts vom Strich, aber der Druck kann verrutscht sein: Es trennt die breite Lücke in der Nähe des Strichs.
  /** @type {Zeile[]} */ const mengen = [];
  for (const z of farbig ? mitte([LINKS, 424, 608, 524], 430, 511) : zeilenIn(k, b, [27, 427, 606, 516])) { const [name, zahl] = spalten(z, [498]); nimm('heilmittel', name); if (zahl && zahl.r - zahl.l < 40 * F && !(!farbig && strichDabei(zahl))) mengen.push(zahl); }
  zeilenIn(k, b, [farbig ? 25 : 27, 528, 500, farbig ? 564 : 561]).slice(0, 1).forEach((z) => nimm('ergaenzend', z));
  (farbig ? mitte([436, 556, 608, 610], 566, 602) : zeilenIn(k, b, [449, 563, 608, 600])).forEach((z) => nimm('frequenz', z));

  // Eine einzelne Ziffer liest niemand sicher: Sie steht dreimal nebeneinander, in zwei Größen, und muss jedes Mal gleich sein.
  const ZUSATZ = 80, hoehe = HOEHE + ZUSATZ * Math.max(1, mengen.length * 2);
  const frei = new Uint8ClampedArray(4 * b * hoehe).fill(255);
  // Blasse Schrift auf volles Schwarz bringen, je Zeile nach ihrer eigenen Stärke.
  const { voll } = schwelleIn(k, b, [px(28), py(8), px(604), py(630)]), stark = 0.9 / Math.max(0.25, voll);
  for (let i = 0; i < k.length; i++) { const v = 255 * (1 - Math.min(0.92, Math.max(0, k[i] * stark - 0.04))); frei[4 * i] = frei[4 * i + 1] = frei[4 * i + 2] = v; }
  /** @type {(Kasten & { nur?: string })[]} */ const streifen = [];
  mengen.forEach((z, i) => [34, 44].forEach((gross, j) => {
    const l = z.l - 2, o = Math.min(...z.flecke.map((f) => f.o)) - 2, zb = z.r - z.l + 4, zh = Math.max(...z.flecke.map((f) => f.u)) + 2 - o, m = gross / zh, breit = zb * m, schritt = breit + gross * 0.9, y0 = HOEHE + ZUSATZ * (2 * i + j) + 16;
    for (let y = 0; y < gross; y++) for (let x = 0; x < 3 * schritt; x++) {
      const t = x % schritt; if (t >= breit) continue;
      const qx = l + t / m, qy = o + y / m, x0 = Math.floor(qx), y1 = Math.floor(qy), u = qx - x0, v = qy - y1, p = 4 * (y1 * b + x0), q = p + 4 * b, zi = 4 * ((y0 + y) * b + 60 + Math.round(x));
      frei[zi] = frei[zi + 1] = frei[zi + 2] = (frei[p] * (1 - u) + frei[p + 4] * u) * (1 - v) + (frei[q] * (1 - u) + frei[q + 4] * u) * v;
    }
    const lang = 2 * schritt + breit; streifen.push({ cx: 60 + lang / 2, cy: y0 + gross / 2, b: lang + gross, h: gross * 1.6, w: 0, nur: ZIFFERN });
  }));

  // Vor dem Lesen kopieren: Der Leser übernimmt den Speicher des Bildes.
  const stempel = stempelBild(daten, b);
  const alsGelesen = (/** @type {Wort[]} */ w) => ({ text: w.map((x) => x.text).join(' '), sicher: w.length ? w.reduce((s, x) => s + x.confidence * x.text.length, 0) / w.reduce((s, x) => s + x.text.length, 0) : 0, woerter: w });
  const eins = await liesZeilen({ pixels: frei.buffer, width: b, height: hoehe }, [...plan.map(({ z, nur }) => alsKasten(z, nur)), ...streifen]);
  const zeilenZahl = plan.length, steht = plan.map(({ feld }, i) => stehtFest(feld, alsGelesen(eins[i])));
  // Eine Spalte unklar: Dann hilft die ganze Zeile, sofern dort die Lücken zu sehen sind.
  const unklar = (/** @type {string[]} */ ...felder) => felder.some((x) => !plan.some(({ feld }, i) => feld === x && (steht[i] || (['bsnr', 'status'].includes(x) && /^(?:\d{9}|[135]\d{4,6})$/.test(alsGelesen(eins[i]).text.replace(/\D/g, ''))))));
  if (nummern && unklar('ik', 'kvnr', 'status')) nimm('nummern', nummern);
  if (arzt && unklar('bsnr', 'lanr')) nimm('arztzeile', arzt);
  // Der zweite Blick, auf das Foto wie es ist, nur für Zeilen, die nach dem ersten noch offen sind.
  const offen = plan.map((_, i) => i).filter((i) => !steht[i]), zweite = offen.length ? await liesZeilen({ pixels: daten.buffer, width: b, height: HOEHE }, offen.map((i) => alsKasten(plan[i].z, plan[i].nur))) : [];
  const zwei = plan.map((_, i) => (steht[i] ? eins[i] : zweite[offen.indexOf(i)]));
  // Sehen die beiden Blicke Verschiedenes, entscheidet ein dritter: weichere Schrift, etwas enger geschnitten. Freier Text, bei dem
  // zwischen den Wörtern mehr Lücken sind als im Gelesenen, wird Wort für Wort gelesen.
  /** @type {Map<number, Wort[]>} */ const drei = new Map();
  const glatt = (/** @type {Wort[]} */ w) => w.map((x) => x.text).join('').replace(/[^\p{L}\d]/gu, '').toLowerCase(), leer = (/** @type {Wort[]} */ w) => !w.length || alsGelesen(w).sicher < 0.5;
  const strittig = farbig ? offen.filter((i) => i < zeilenZahl && ['kopf', 'geb', 'kvnr', 'bsnr', 'icd', 'dg', 'frequenz', 'heilmittel'].includes(plan[i].feld) && glatt(eins[i]) !== glatt(zwei[i]) && !(leer(eins[i]) && leer(zwei[i]))) : [];
  const geteilt = plan.slice(0, zeilenZahl).map(({ feld, z }, i) => ({ i, t: feld === 'leit' ? woerterIn(z) : [] })).filter(({ i, t }) => t.length > Math.max(eins[i].length, zwei[i].length) && t.length < 25);
  /** @type {Map<number, string>} */ const luecken = new Map();
  if (strittig.length || geteilt.length) {
    const weich3 = new Uint8ClampedArray(4 * b * HOEHE).fill(255), sanft = 0.75 / Math.max(0.25, voll);
    for (let i = 0; i < k.length; i++) weich3[4 * i] = weich3[4 * i + 1] = weich3[4 * i + 2] = 255 * (1 - Math.min(0.85, k[i] * sanft));
    const dritte = await liesZeilen({ pixels: weich3.buffer, width: b, height: HOEHE }, [...strittig.map((i) => { const q = alsKasten(plan[i].z, plan[i].nur); return { ...q, h: q.h * 0.9, b: q.b - 0.3 * plan[i].z.h }; }), ...geteilt.flatMap(({ t }) => t.map((z) => alsKasten(z)))]);
    strittig.forEach((i, n) => drei.set(i, dritte[n]));
    let ab = strittig.length;
    for (const { i, t } of geteilt) {
      const w = zusammen(t.map((z, n) => ({ z, x: dritte[ab + n] })).filter(({ x }) => x.length).map(({ z, x }) => ({ z, w: { ...x[0], text: x.map((y) => y.text).join(' '), confidence: Math.min(...x.map((y) => y.confidence)) } }))); ab += t.length;
      // Es muss derselbe Text sein, nur mit den Lücken.
      if ([eins[i], zwei[i]].some((x) => glatt(x) === glatt(w))) eins[i] = zwei[i] = w; else luecken.set(i, w.map((x) => x.text).join(' '));
    }
  }
  return {
    farbig, stempel, zuzahlung, kreuze: farbig ? kreuzeIn(k, b, druck) : null,
    zeilen: plan.map(({ feld, z }, i) => ({ feld, y: einheit(z), x: z.l / F - 5.5, h: z.h / F, ...(luecken.has(i) ? { luecken: luecken.get(i) } : {}), lesungen: [alsGelesen(i < zeilenZahl ? eins[i] : []), alsGelesen(zwei[i]), ...(drei.has(i) ? [alsGelesen(/** @type {Wort[]} */ (drei.get(i)))] : [])] })),
    mengen: mengen.map((z, i) => ({ y: einheit(z), lesungen: [0, 1].map((j) => alsGelesen(eins[zeilenZahl + 2 * i + j])) })),
  };
}

/** Ein einzelner kleiner Buchstabe ist kein Wort („m it“): zurück an den näheren Nachbarn. @param {{ z: Zeile, w: Wort }[]} t @returns {Wort[]} */
function zusammen(t) {
  for (let i = 0; i < t.length; i++) {
    if (!/^\p{Ll}$/u.test(t[i].w.text) || t.length < 2) continue;
    const links = i ? t[i].z.l - t[i - 1].z.r : Infinity, rechts = i + 1 < t.length ? t[i + 1].z.l - t[i].z.r : Infinity, j = links < rechts ? i - 1 : i, a = t[j], c = t[j + 1];
    t.splice(j, 2, { z: { ...a.z, r: c.z.r }, w: { ...a.w, text: a.w.text + c.w.text, confidence: Math.min(a.w.confidence, c.w.confidence) } }); i = Math.max(-1, j - 1);
  }
  return t.map(({ w }) => w);
}

/** Genügt eine Lesung? Ja, wo eine Prüfziffer sie bestätigt, und bei freiem Text in sauberer Schrift. @param {string} feld @param {Gelesen} l */
function stehtFest(feld, { text, sicher }) {
  const ziffern = text.replace(/\D/g, '');
  if (feld === 'ik') return ikStimmt(ziffern);
  if (feld === 'lanr') return /^\d{9}$/.test(ziffern) && isValidLanr(ziffern);
  if (feld === 'kvnr') return (alsKvnr(text.replace(/[^\p{L}\d]/gu, ''))?.sicher ?? 0) >= 0.9;
  return feld === 'leit' && sicher >= 0.9;
}

/** @param {string} t */
const DG_LESEFEHLER = (t) => { const m = !DG.test(t) && t.match(/^([A-Z]{2})([SIlL|zZB])$/); return m ? m[1] + ({ S: '5', I: '1', l: '1', L: '1', '|': '1', z: '2', Z: '2', B: '3' }[m[2]] || '') : t; };
/** Beschriftungen des Vordrucks. Auf Schwarzweißkopien lassen sie sich nicht über die Farbe entfernen. */
const SCHILD = /des Versicherten|Kostentr[äa]ger|Krankenkasse bzw|Name, ?Vorname|Versicherten-?Nr|Betriebsst|^geb\.? ?am/iu;
/** Der Rahmen links vom Text, als Buchstaben gelesen. */
const RAHMEN = /^[lIi|1!\[\]jJft]{1,4}[ .:-]*(?=\p{Lu}[\p{Ll}. ]|\d{5} )/u;
const NAME = /^\p{L}[\p{L}'’.-]*(?: [\p{L}'’.-]+){0,4}$/u;

/**
 * Angaben aus den gelesenen Zeilen, je Lesung ein Satz Funde für `vereinige` (rezept-felder.js).
 * @param {Pick<Awaited<ReturnType<typeof liesFeldweise>>, 'zeilen' | 'mengen' | 'farbig'> & { zuzahlung?: Record<string, boolean> }} gelesen @param {(plz: string, ort: string) => Promise<string>} ortZu amtlicher Ort, oder '' wenn er nicht passt
 * @param {Date} [heute]
 * @returns {Promise<import('./rezept-felder.js').Funde[]>}
 */
export async function fundeAus({ zeilen, mengen, farbig, zuzahlung = {} }, ortZu, heute = new Date()) {
  const heuteIso = heute.toISOString().slice(0, 10);
  return Promise.all((zeilen.some((z) => z.lesungen[2]) ? [0, 1, 2] : [0, 1]).map(async (v) => {
    /** @type {import('./rezept-felder.js').Funde} */ const f = {};
    const setze = (/** @type {string} */ k, /** @type {any} */ wert, /** @type {number} */ sicher) => { if (wert && (!f[k] || f[k].sicher < sicher)) f[k] = { wert, sicher }; };
    const alle = (/** @type {string} */ feld) => zeilen.filter((z) => z.feld === feld).map((z) => ({ ...(z.lesungen[v] ?? z.lesungen[0]), y: z.y })).filter((z) => z.text);
    const eine = (/** @type {string} */ feld) => alle(feld)[0] || { text: '', sicher: 0, y: 0 };
    const nur = (/** @type {string} */ t) => t.replace(/\D/g, '');

    // ── Nummern: jede Spalte für sich, sonst aus der ganzen Zeile ──
    const ik = eine('ik'), ganz = eine('nummern').text.toUpperCase().replace(/[^A-Z0-9]/g, '').match(/^\D*(\d{9})([A-Z]\d{9})([135]\d{4,6})$/);
    if (ikStimmt(nur(ik.text))) setze('krankenkasse_ik', nur(ik.text), 1); else if (ganz && ikStimmt(ganz[1])) setze('krankenkasse_ik', ganz[1], 0.8);
    // Ohne Linien im Bild ist eine 1 vorn keine Linie, sondern ein I. Die Prüfziffer bestätigt es.
    const kt = eine('kvnr').text.replace(/[^\p{L}\d]/gu, ''), kv = alsKvnr(kt) || (farbig && /^[1l]\d{9}$/.test(kt) && alsKvnr('I' + kt.slice(1))) || (ganz && alsKvnr(ganz[2]));
    if (kv) setze('versichertennummer', kv.wert, kv.sicher);
    const st = nur(eine('status').text) || ganz?.[3] || '';
    if (/^[135]\d{4,6}$/.test(st)) setze('versichertenstatus', st[0], Math.max(0.6, eine('status').sicher));
    const bs = eine('bsnr'), la = eine('lanr'), da = eine('datum');
    // Klebt ein Strich an einer Spalte, hilft die ganze Zeile, sofern dort die Lücken zu sehen sind.
    // Nur der zweite Blick hat die ganze Zeile. Ihre Prüfziffer bestätigt sie, darum zählt sie in jeder Lesung.
    const reihe = arztzeileAus(zeilen.find((z) => z.feld === 'arztzeile')?.lesungen[1]?.text || '', heute);
    if (!/^\d{9}$/.test(nur(bs.text))) { if (reihe) setze('bsnr', reihe.bsnr, 0.8); else setze('bsnr', ohneStrich(nur(bs.text)), Math.min(0.6, bs.sicher)); }
    if (!/^\d{9}$/.test(nur(la.text))) { const ohne = ohneStrich(nur(la.text), isValidLanr); if (reihe) setze('lanr', reihe.lanr, 0.8); else setze('lanr', ohne, Math.min(0.8, la.sicher)); }
    if (/^\d{9}$/.test(nur(bs.text))) setze('bsnr', nur(bs.text), bs.sicher);
    if (/^\d{9}$/.test(nur(la.text))) setze('lanr', nur(la.text), isValidLanr(nur(la.text)) ? Math.max(0.8, la.sicher) : Math.min(0.7, la.sicher));
    const aus = alsDatum(da.text.replace(/\s/g, ''), heute);
    if (aus && aus.iso <= heuteIso) setze('ausstellungsdatum', aus.iso, aus.genau ? da.sicher : Math.min(0.7, da.sicher));

    // ── Name und Anschrift: von der Postleitzahl aus nach oben ──
    const geb = alle('geb').map((z) => ({ d: alsDatum(z.text.replace(/\s/g, ''), heute), s: z.sicher })).filter((z) => z.d);
    if (geb.length === 1 && geb[0].d) setze('geburtsdatum', geb[0].d.iso, geb[0].d.genau ? geb[0].s : Math.min(0.7, geb[0].s));
    const kopf = alle('kopf').filter((z) => !SCHILD.test(z.text)).map((z) => ({ ...z, text: (farbig ? z.text.replace(/^[Xx×] (?=\p{Lu})/u, '') : z.text.replace(RAHMEN, '')).replace(/^[^\p{L}\d]+|[^\p{L}\d.)]+$/gu, '').replace(/\s+/g, ' ') })).filter((z) => /\p{L}{2}/u.test(z.text) && z.sicher >= 0.55);
    const kasse = kopf.filter((z) => z.y < 51), rest = kopf.filter((z) => z.y >= 51);
    if (kasse[0]) setze('krankenkasse', kasse[0].text, kasse[0].sicher);
    const wo = rest.map((z) => /^(?:D[-–\s]?)?\d{5} ?\p{L}/u.test(z.text)).lastIndexOf(true);
    if (wo > 0) {
      const [, plz, gedruckt] = /** @type {RegExpMatchArray} */ (rest[wo].text.match(/^(?:D[-–\s]?)?(\d{5}) ?(.+)$/)), amtlich = await ortZu(plz, gedruckt);
      // Ein Ortsteil steht in keiner amtlichen Liste. Dann gilt das Gedruckte, wenn beide Lesungen es gleich und sicher sehen.
      const ort = amtlich || (rest[wo].sicher >= 0.9 && /^\p{Lu}[\p{L} .()/-]{2,24}$/u.test(gedruckt) ? gedruckt : ''), str = rest[wo - 1];
      const strasse = wo > 1 && str.text.length <= 30 && /\p{L}{2}/u.test(str.text) ? str.text.replace(/(\d) (?=[a-z]$)/, '$1') : '';
      if (ort) setze('plzort', `${plz}|${ort}`, amtlich ? rest[wo].sicher : 0.6);
      if (ort) setze('anschrift', [strasse, plz, ort].join('|'), amtlich ? Math.min(rest[wo].sicher, strasse ? str.sicher : 1) : 0.6);
      // Kleines l am Wortanfang gibt es in Namen nicht, das ist ein großes I.
      const namen = rest.slice(0, strasse ? wo - 1 : wo).map((z) => ({ ...z, text: z.text.replace(/(^|[ ,-])l(?=\p{Ll})/gu, '$1I').replace(/(^|[ ,-])Ii/g, '$1Il') })), komma = namen[0]?.text.match(/^([^,.]{2,45}), ?([^,]{2,45})$/);
      if (namen.length === 1 && komma && NAME.test(komma[1]) && NAME.test(komma[2])) { setze('last_name', komma[1], namen[0].sicher); setze('first_name', komma[2], namen[0].sicher); }
      else if (namen.length === 2) {
        const [n, w] = namen.map((z) => z.text.replace(/,$/, ''));
        if (NAME.test(n) && NAME.test(w)) { setze('last_name', n, namen[0].sicher); setze('first_name', w, namen[1].sicher); }
      }
    }

    // ── Verordnung ──
    const icd = alle('icd').map((z) => ({ kode: alsIcd(z.text.replace(/\s/g, '')), s: z.sicher })).filter((z) => z.kode);
    if (icd[0]) setze('icd10', icd[0].kode, icd[0].s);
    if (icd[1] && icd[1].kode !== icd[0].kode) setze('icd10_2', icd[1].kode, icd[1].s);
    for (const z of alle('dg')) { const t = DG_LESEFEHLER(z.text.replace(/[^\p{L}\d|]/gu, '')); if (DG.test(t)) { setze('diagnosegruppe', t, z.sicher); continue; }
      // Viele Praxisprogramme drucken die Leitsymptomatik gleich dahinter („WSa“) und kreuzen kein Kästchen an.
      const mit = t.match(/^(.{2,3})([abc])$/i), gruppe = mit && DG_LESEFEHLER(mit[1].toUpperCase());
      if (mit && gruppe && DG.test(gruppe)) { setze('diagnosegruppe', gruppe, z.sicher); setze('leitbuchstabe', mit[2].toLowerCase(), z.sicher); }
    }
    // Freier Text: je Zeile die bessere der beiden Lesungen. Handschrift und Halbgelesenes bleibt weg.
    const leit = zeilen.filter((x) => x.feld === 'leit').map(leitzeile).filter((x) => /\p{L}{3}/u.test(x.text) && !/Leitsymptomatik|als Freitext|Ma(?:ß|ss|B)gabe des/i.test(x.text));
    if (leit.length && leit.every((x) => x.sicher >= 0.75)) setze('pat_leitsymptomatik', leit.map((x) => x.text.trim()).join('\n').replace(/(\p{Ll})-\n(?=\p{Ll})/gu, '$1').replace(/\n/g, ' '), Math.min(...leit.map((x) => x.sicher)));
    // Zuzahlungsfrei oder -pflichtig: Sind beide angekreuzt, gilt keines.
    if (!!zuzahlung.frei !== !!zuzahlung.pflicht) setze('zuzahlung', zuzahlung.frei ? 'frei' : 'pflicht', 1);
    const hm = alle('heilmittel').map((z) => ({ ...z, text: z.text.replace(/^[^\p{L}\d]+|[^\p{L}\d).]+$/gu, '') })).filter((z) => /\p{L}{2}/u.test(z.text) && z.sicher >= 0.6);
    if (hm[0]) {
      const dahinter = mengen.length ? null : hm[0].text.match(/^(.*\p{L}.*?) +([1-9]\d?)$/u);
      setze('heilmittel', dahinter ? dahinter[1] : hm[0].text, hm[0].sicher);
      if (dahinter) setze('anzahl_einheiten', Number(dahinter[2]), hm[0].sicher);
    }
    // Beide Größen müssen dreimal dieselbe Zahl zeigen. Schmutz in der Spalte tut das nicht.
    const alleZahlen = mengen.map((m) => ({ y: m.y, z: m.lesungen.map((l) => nur(l.text).match(/^([1-9]\d?)\1\1$/)?.[1]) })).filter(({ z }) => z[0] && z[0] === z[1]);
    // Nur ein Heilmittel: Dann gehört die Zahl in dessen Zeile.
    const daneben = hm.length ? alleZahlen.filter((m) => Math.abs(m.y - hm[0].y) < 9) : [], zahlen = (hm.length === 1 ? daneben : alleZahlen).map((m) => m.z);
    if (zahlen.length === 1) setze('anzahl_einheiten', Number(zahlen[0][0]), 1);
    if (hm.filter((z) => z.sicher >= 0.8).length > 1 && zahlen.length !== 1) setze('mehrere', true, 1);
    const fr = alle('frequenz'), wert = alsFrequenz(fr.map((z) => z.text).join(' ').replace(/(\d) ?[.,·] ?(?=\d)/g, '$1-'));
    if (wert) setze('frequenz', wert, Math.max(0.6, Math.min(...fr.map((z) => z.sicher))));
    return f;
  }));
}

/** Zehn Ziffern: Der Strich neben der Spalte wurde als 1 mitgelesen. Ohne ihn, falls eindeutig ist, an welchem Ende er steht. @param {string} t @param {(s: string) => boolean} [gilt] */
export function ohneStrich(t, gilt = () => true) {
  if (!/^\d{10}$/.test(t)) return '';
  const wege = new Set([t[0] === '1' ? t.slice(1) : '', t[9] === '1' ? t.slice(0, 9) : ''].filter((s) => s && gilt(s)));
  return wege.size === 1 ? [...wege][0] : '';
}

/**
 * Betriebsstätten- und Arztnummer aus der ganzen Zeile, auch ohne Lücken dazwischen und mit mitgelesenen Spaltenstrichen. Es gilt nur,
 * wenn die Prüfziffer der Arztnummer und das Datum aufgehen und genau eine Aufteilung passt. @param {string} text @param {Date} heute
 */
export function arztzeileAus(text, heute) {
  const m = text.replace(/[^\d.]/g, '').match(/^(\d{18,21}?)(\d\d\.\d\d\.(?:\d{4}|\d\d))$/);
  if (!m || !alsDatum(m[2], heute)?.genau) return null;
  /** @type {Map<string, { bsnr: string, lanr: string }>} */ const wege = new Map();
  for (const w of [/^(\d{9})(\d{9})$/, /^1(\d{9})(\d{9})$/, /^(\d{9})1(\d{9})$/, /^(\d{9})(\d{9})1$/, /^(\d{9})1(\d{9})1$/, /^1(\d{9})1(\d{9})$/, /^1(\d{9})1(\d{9})1$/]) { const t = m[1].match(w); if (t && isValidLanr(t[2])) wege.set(t[1] + t[2], { bsnr: t[1], lanr: t[2] }); }
  return wege.size === 1 ? [...wege.values()][0] : null;
}

const GLATT = (/** @type {string} */ t) => t.replace(/[^\p{L}\d]/gu, '').toLowerCase();
/**
 * Fehlende Wortlücken aus einer zweiten Lesung einsetzen, auch wenn sich beide in einzelnen Buchstaben unterscheiden.
 * @param {string} text @param {string} quelle @returns {string}
 */
export function mitLuecken(text, quelle) {
  const a = [...text], w = quelle.trim().split(/\s+/), b = [...w.join('')];
  if (w.length <= text.trim().split(/\s+/).length || w.some((x) => /^\p{Ll}$/u.test(x))) return text;
  const t = a.map((c, i) => ({ c, i })).filter((x) => /\S/.test(x.c)), D = Array.from({ length: t.length + 1 }, (_, i) => Array.from({ length: b.length + 1 }, (_, j) => (i && j ? 0 : i + j)));
  for (let i = 1; i <= t.length; i++) for (let j = 1; j <= b.length; j++) D[i][j] = Math.min(D[i - 1][j] + 1, D[i][j - 1] + 1, D[i - 1][j - 1] + (t[i - 1].c.toLowerCase() === b[j - 1].toLowerCase() ? 0 : 1));
  if (D[t.length][b.length] > Math.max(2, 0.12 * b.length)) return text;
  const grenzen = new Set(); let summe = 0; for (const x of w.slice(0, -1)) { summe += [...x].length; grenzen.add(summe); }
  const vor = new Set();
  for (let i = t.length, j = b.length; i && j;) {
    if (D[i][j] === D[i - 1][j - 1] + (t[i - 1].c.toLowerCase() === b[j - 1].toLowerCase() ? 0 : 1)) { i--; j--; if (grenzen.has(j) && i) vor.add(t[i].i); } else if (D[i][j] === D[i - 1][j] + 1) i--; else j--;
  }
  return a.map((c, i) => (vor.has(i) && a[i - 1] !== ' ' ? ` ${c}` : c)).join('');
}

/** Übliche Anfänge der Leitsymptomatik ohne ihr S. */
const OHNE_S = /^(?=chmerz|chädig|törung|chwäch|chwell|chwindel|teifig|ensib|turz|pasti)/;
/**
 * Eine Zeile der Leitsymptomatik aus ihren Lesungen: die sicherste, mit den Wortlücken und dem ersten Buchstaben der anderen.
 * @param {{ lesungen: { text: string, sicher: number }[], luecken?: string }} zeile
 */
export function leitzeile({ lesungen, luecken = '' }) {
  const beste = lesungen.reduce((p, q) => (q.sicher > p.sicher ? q : p)); let text = beste.text.trim();
  for (const q of [...lesungen.map((l) => l.text), luecken]) {
    const andere = q.trim();
    if (/^\p{Lu}/u.test(andere) && GLATT(andere).slice(1) === GLATT(text)) text = andere[0] + text;
    text = mitLuecken(text, andere);
  }
  return { ...beste, text: text.replace(OHNE_S, 'S') };
}

const TITEL = /(?:\b(?:Prof|PD|Priv|Dres|Dr|Dipl)\b\.?|\b(?:med|dent|univ|habil|Univ)\b\.)/u;
const FACH = /^(?:Fach(?:arzt|ärztin|ärzte)|FA(?: für|\. )|Arzt für|Ärztin für|Praktische[rn]? (?:Arzt|Ärztin))/iu;
/**
 * Name aus dem Arztstempel. Stehen mehrere Ärzte darauf, ist offen, wer verordnet hat: Dann kein Name.
 * @param {{ text: string, sicher: number }[]} zeilen von oben nach unten @returns {string}
 */
export function arztAus(zeilen) {
  const t = zeilen.map((z) => ({ ...z, text: z.text.replace(/\s+/g, ' ').replace(/(?<=\b(?:Dr|med|Prof)\.)(?=\p{L})/gu, ' ').replace(/^[^\p{L}]+|[^\p{L}.]+$/gu, '') })).map((z) => (TITEL.test(z.text) ? { ...z, text: z.text.replace(/(?<=\p{Lu}\p{Ll}+) (?!von|van|der|zu)\p{Ll}{1,3}$/u, '') } : z));   // Rest der Unterschrift am Zeilenende
  const name = (/** @type {string} */ s) => { const rest = s.replace(/\b(?:Prof|PD|Priv|Doz|Dres|Dr|Dipl|med|dent|univ|Univ|habil|rer|nat|h|c)\b\.?-?/gu, ' ').replace(/[.\s]+$/, '').trim(); return /^\p{Lu}[\p{L}.'’-]*(?: (?:von|van|der|de|zu|\p{Lu}[\p{L}.'’-]*)){1,4}$/u.test(rest); };
  const mit = t.filter((z) => z.sicher >= 0.85 && TITEL.test(z.text) && !FACH.test(z.text) && !/versorgungszentrum|praxis|str\.|\d/i.test(z.text));
  if (mit.length > 1 || /\bDres\b/.test(t.map((z) => z.text).join(' '))) return '';
  if (mit.length) return name(mit[0].text) ? mit[0].text : '';
  const fach = t.findIndex((z) => FACH.test(z.text)), davor = t[fach - 1];
  return fach > 0 && t.filter((z) => FACH.test(z.text)).length === 1 && davor.sicher >= 0.85 && !/praxis|zentrum|gemeinschaft|\d/i.test(davor.text) && name(davor.text) ? davor.text : '';
}
