// @ts-check
/**
 * rezept-linien.js — Muster 13 an seinen gedruckten Linien ausrichten, Stück für Stück.
 *
 * Echtes Papier ist gewölbt und gefaltet. Eine einzige Verzerrung für das ganze Blatt trifft dann manche Felder und
 * verfehlt andere: Auf einem Foto vom 30.12.2026 blieben so Menge, Leitsymptomatik und Therapiebericht leer. Der
 * Vordruck hat überall Linien. Jede zeigt, wie weit das Papier an ihrer Stelle verrutscht ist; daraus entsteht ein Netz
 * aus Stützpunkten, und die Seite wird überall gerade. Die Beschriftungen müssen dafür nicht lesbar sein.
 *
 * Einheiten: Punkte der Musterabbildung (Anlage zum Physiotherapie-Vertrag), siehe `ANTEIL`.
 */

/** Einheiten der Vorlage → Anteil der Seite. @type {(x: number, y: number) => [number, number]} */
export const ANTEIL = (x, y) => [(x + 5.5) / 631.5, (y + 5.3) / 883.6];
export const EINHEITEN = [631.5, 883.6];

/** @param {number} l @param {number} o @param {number} r @param {number} u */
const kasten = (l, o, r, u) => [[l, o, r, o], [l, u, r, u], [l, o, l, u], [r, o, r, u]];
/** Gedruckte Linien: x0, y0, x1, y1. */
const LINIEN = [
  ...kasten(33, 12, 376, 212), [33, 54, 376, 54], [33, 140, 376, 140], [33, 176, 376, 176],
  [153, 163, 153, 176], [295, 163, 295, 176], [153, 200, 153, 212], [273, 200, 273, 212],
  ...[12, 54, 97, 140].flatMap((y) => [[3, y, 33, y], [3, y + 29, 33, y + 29], [3, y, 3, y + 29]]),
  ...[54, 82, 109, 136, 163].flatMap((y) => kasten(393, y, 414, y + 22)),
  [33, 267, 142, 267], [33, 294, 142, 294], [99, 321, 142, 321],
  ...[305, 349, 393, 578].flatMap((x) => kasten(x, 299, x + 21, 321)),
  [33, 457, 600, 457], [33, 485, 600, 485], [33, 512, 600, 512], [501, 430, 501, 512], [33, 557, 600, 557], [501, 530, 501, 557],
  ...kasten(33, 571, 54, 593), ...kasten(262, 571, 283, 593), ...kasten(316, 571, 338, 593), ...kasten(33, 607, 54, 629), [452, 593, 600, 593],
  ...kasten(393, 694, 600, 847), [186, 847, 382, 847], ...Array.from({ length: 10 }, (_, i) => [186 + 21.8 * i, 821, 186 + 21.8 * i, 847]),
];
/** @typedef {{ x: number, y: number, l: number, quer: boolean, s: number }} Stueck Mitte und halbe Länge als Anteil; `quer`: waagerecht; `s`: Länge in Einheiten */
/** @type {Stueck[]} */
export const STUECKE = LINIEN.flatMap(([x0, y0, x1, y1]) => {
  const quer = y0 === y1, lang = quer ? x1 - x0 : y1 - y0, n = Math.max(1, Math.round(lang / 48));
  return Array.from({ length: n }, (_, i) => {
    const m = (i + 0.5) / n, [x, y] = ANTEIL(x0 + (x1 - x0) * m, y0 + (y1 - y0) * m);
    return { x, y, quer, s: lang / n, l: lang / n / 2 / (quer ? EINHEITEN[0] : EINHEITEN[1]) };
  });
});

const BREITE = 900, NX = 13, NY = 19;

/**
 * Wie viel gedruckte Linie je Punkt, gegenüber der Umgebung (0 bis 0.3). `rot`: Buntheit des roten Vordrucks, so bleiben Schatten,
 * Falze und schwarze Schrift außen vor. `grau`: Dunkelheit, für Kopien und schwarz gedruckte Vordrucke.
 * @param {HTMLCanvasElement} canvas
 */
function linienbilder(canvas) {
  const b = BREITE, h = Math.round(canvas.height * b / canvas.width), klein = document.createElement('canvas');
  klein.width = b; klein.height = h;
  try {
    const ctx = /** @type {CanvasRenderingContext2D} */ (klein.getContext('2d', { willReadFrequently: true, alpha: false }));
    ctx.imageSmoothingQuality = 'high'; ctx.drawImage(canvas, 0, 0, b, h);
    const { data } = ctx.getImageData(0, 0, b, h), v = new Float32Array(b * h), c = new Float32Array(b * h);
    for (let i = 0; i < v.length; i++) { const r = data[4 * i], g = data[4 * i + 1], bl = data[4 * i + 2]; v[i] = Math.min(r, g, bl); c[i] = (r - Math.min(g, bl)) / (r + 24); }
    const mv = weich(v, b, h, 14), mc = weich(c, b, h, 14), grau = new Float32Array(b * h), rot = new Float32Array(b * h);
    for (let i = 0; i < v.length; i++) { grau[i] = Math.min(0.3, Math.max(0, 1 - v[i] / (mv[i] || 1))); rot[i] = Math.min(0.3, Math.max(0, c[i] - mc[i])); }
    return { grau, rot, b, h };
  } finally { klein.width = klein.height = 0; }
}

/** Mittel über ein Quadrat mit Halbkante r. @param {Float32Array} v @param {number} b @param {number} h @param {number} r */
export function weich(v, b, h, r) {
  const s = new Float64Array((b + 1) * (h + 1)), aus = new Float32Array(b * h);
  for (let y = 0; y < h; y++) for (let x = 0, z = 0; x < b; x++) { z += v[y * b + x]; s[(y + 1) * (b + 1) + x + 1] = s[y * (b + 1) + x + 1] + z; }
  for (let y = 0; y < h; y++) {
    const o = Math.max(0, y - r) * (b + 1), y1 = Math.min(h, y + r + 1), u = y1 * (b + 1), hoch = y1 - Math.max(0, y - r);
    for (let x = 0; x < b; x++) { const l = Math.max(0, x - r), q = Math.min(b, x + r + 1); aus[y * b + x] = (s[u + q] - s[o + q] - s[u + l] + s[o + l]) / ((q - l) * hoch); }
  }
  return aus;
}

/** @typedef {(x: number, y: number) => { x: number, y: number }} Abbildung Vorlage (0 bis 1) → Seite (0 bis 1) */

/** Je Linienstück bis zu drei Messpunkte. */
const PROBEN = STUECKE.flatMap((t) => (t.s > 20 ? [-0.7, 0, 0.7] : [0]).map((m) => ({ quer: t.quer, x: t.x + (t.quer ? m * t.l : 0), y: t.y + (t.quer ? 0 : m * t.l) })));

/** Liegt an einem Ort eine Linie der erwarteten Richtung? −1 bis 1. @param {Float32Array} d @param {number} b @param {number} h @param {number} r Unschärfe */
function bewertung(d, b, h, r) {
  const w = weich(d, b, h, r), a = Math.min(19, Math.round(2.6 * r));
  // Wie viele Linien getroffen sind, zählt mehr als wie kräftig: Sonst gewinnt eine Lage, die nur oben links stimmt.
  const probe = Float32Array.from({ length: 4000 }, (_, i) => w[Math.floor(i * w.length / 4000)]).sort(), kappe = Math.max(0.004, probe[3800] * 0.5);
  const an = (/** @type {number} */ i, /** @type {number} */ j) => (i < 0 || j < 0 || i >= b || j >= h ? 0 : w[j * b + i]);
  return (/** @type {number} */ x, /** @type {number} */ y, /** @type {boolean} */ quer) => {
    const i = Math.round(x * b), j = Math.round(y * h), v = (an(i, j) - 0.5 * (quer ? an(i, j - a) + an(i, j + a) : an(i - a, j) + an(i + a, j))) / kappe;
    return v > 1 ? 1 : v < -1 ? -1 : v;
  };
}

/**
 * Ein Gitter aus Stützpunkten so verschieben, dass möglichst viele Linien liegen. `straff` hält Nachbarn beieinander.
 * @param {Abbildung} vor @param {ReturnType<typeof bewertung>} wert @param {number} nx @param {number} ny @param {number[]} schritte @param {number} straff @returns {Abbildung}
 */
function gitter(vor, wert, nx, ny, schritte, straff) {
  const v = new Float64Array(2 * nx * ny);
  const lage = (/** @type {number} */ x, /** @type {number} */ y) => {
    const a = Math.max(0, Math.min(nx - 1.0001, x * (nx - 1))), c = Math.max(0, Math.min(ny - 1.0001, y * (ny - 1))), i = Math.floor(a), j = Math.floor(c), u = a - i, w = c - j, k = j * nx + i;
    return { k: [k, k + 1, k + nx, k + nx + 1], g: [(1 - u) * (1 - w), u * (1 - w), (1 - u) * w, u * w] };
  };
  const proben = PROBEN.map((t) => ({ quer: t.quer, p: vor(t.x, t.y), ...lage(t.x, t.y) })), je = Array.from({ length: nx * ny }, (_, n) => proben.filter((t) => t.k.some((k, i) => k === n && t.g[i] > 0.02)));
  const summe = (/** @type {number} */ n) => {
    let s = 0;
    for (const t of je[n]) { let x = t.p.x, y = t.p.y; for (let i = 0; i < 4; i++) { x += t.g[i] * v[2 * t.k[i]]; y += t.g[i] * v[2 * t.k[i] + 1]; } s += wert(x, y, t.quer); }
    if (straff) {
      const i = n % nx, j = (n - i) / nx;
      for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const q = (j + dj) * nx + i + di; if (i + di >= 0 && i + di < nx && j + dj >= 0 && j + dj < ny) s -= straff * 1e4 * ((v[2 * n] - v[2 * q]) ** 2 + (v[2 * n + 1] - v[2 * q + 1]) ** 2); }
    }
    return s;
  };
  for (const schritt of schritte) for (let runde = 0, neu = true; neu && runde < 8; runde++) {
    neu = false;
    for (let n = 0; n < nx * ny; n++) for (const achse of [0, 1]) {
      let best = summe(n), um = 0; const alt = v[2 * n + achse];
      for (const o of [schritt, -schritt, 2 * schritt, -2 * schritt]) { v[2 * n + achse] = alt + o; const s = summe(n); if (s > best + 1e-3) { best = s; um = o; } }
      v[2 * n + achse] = alt + um; if (um) neu = true;
    }
  }
  return (x, y) => { const p = vor(x, y), { k, g } = lage(x, y); let px = p.x, py = p.y; for (let i = 0; i < 4; i++) { px += g[i] * v[2 * k[i]]; py += g[i] * v[2 * k[i] + 1]; } return { x: px, y: py }; };
}

/**
 * Lage des Vordrucks auf der Seite.
 * @param {HTMLCanvasElement} canvas zugeschnittene, aufrechte Seite
 * @param {Abbildung} [start] ungefähre Lage; ohne sie gilt der Blattrand
 * @returns {{ bild: Abbildung, linear: number[][], guete: number }} `guete`: Anteil der Linien, die am erwarteten Ort liegen
 */
export function legeAnLinien(canvas, start) {
  const { grau, rot, b, h } = linienbilder(canvas);
  /** @type {ReturnType<typeof anLinien> | undefined} */ let beste;
  for (const d of [rot, grau]) {
    let l = anLinien(d, b, h, start);
    // Schon halb richtig: Von dort aus rücken weitere Linien in Reichweite.
    for (let i = 0; i < 3 && l.guete > 0.45 && l.guete < 0.97; i++) { const n = anLinien(d, b, h, l.bild); if (n.guete < l.guete + 0.01) break; l = n; }
    if (!beste || l.guete > beste.guete) beste = l;
    if (beste.guete >= 0.9) break;
  }
  return /** @type {ReturnType<typeof anLinien>} */ (beste);
}

/** @param {Float32Array} d @param {number} b @param {number} h @param {Abbildung} [start] */
export function anLinien(d, b, h, start) {
  /** @type {Abbildung} */ let bild = start || ((x, y) => ({ x, y }));
  // Grob: ganze Linien gegen ein weichgezeichnetes Bild. Erst Verschiebung, Größe und Schräge, dann ein immer dichteres Gitter.
  if (!start) {
    const weit = bewertung(d, b, h, 11), eng = bewertung(d, b, h, 5);
    /** @param {Abbildung} f @param {boolean} [nur] nur waagerechte bzw. senkrechte Linien @param {boolean} [scharf] */
    const wert = (f, nur, scharf) => { const w = scharf ? eng : weit; let s = 0; for (const t of PROBEN) if (nur === undefined || t.quer === nur) { const p = f(t.x, t.y); s += w(p.x, p.y, t.quer); } return s; };
    const basis = bild;
    const finde = (/** @type {boolean} */ quer, /** @type {(t: number, s: number, k: number) => Abbildung} */ f) => {
      /** @type {{ n: number, g: number[] }[]} */ let liste = [];
      for (let i = -9; i <= 9; i++) for (let j = -5; j <= 5; j++) for (let m = -4; m <= 4; m++) { const g = [i * 0.01, 1 + j * 0.025, m * 0.015]; liste.push({ n: wert(f(g[0], g[1], g[2]), quer), g }); }
      liste.sort((x, y) => y.n - x.n);
      // Die besten, die sich wirklich unterscheiden, werden genauer angesehen.
      /** @type {typeof liste} */ const wahl = [];
      for (const l of liste) if (wahl.length < 5 && wahl.every((q) => Math.abs(q.g[0] - l.g[0]) + Math.abs(q.g[1] - l.g[1]) / 2 + Math.abs(q.g[2] - l.g[2]) / 2 > 0.024)) wahl.push(l);
      for (const l of wahl) for (const fein of [0.5, 0.25]) {
        const [t0, s0, k0] = l.g;
        for (let i = -2; i <= 2; i++) for (let j = -2; j <= 2; j++) for (let m = -1; m <= 1; m++) { const g = [t0 + i * 0.008 * fein, s0 + j * 0.02 * fein, k0 + m * 0.012 * fein], n = wert(f(g[0], g[1], g[2]), quer, fein < 0.4); if (n > l.n) { l.n = n; l.g = g; } }
        if (fein === 0.5) l.n = wert(f(l.g[0], l.g[1], l.g[2]), quer, true);
      }
      return wahl.sort((x, y) => y.n - x.n).map((l) => l.g);
    };
    // Welcher Anfang der richtige ist, zeigt sich erst, wenn er zurechtgerückt ist.
    const w6 = bewertung(d, b, h, 6), w3 = bewertung(d, b, h, 3); let best = -Infinity; const guter = 0.8 * PROBEN.length;
    suche: for (const [ty, sy, ky] of finde(true, (t, s, k) => (x, y) => { const p = basis(x, y); return { x: p.x, y: 0.5 + (p.y - 0.5) * s + t + k * (x - 0.5) }; }).slice(0, 3)) {
      const hoch = (/** @type {number} */ x, /** @type {{ y: number }} */ p) => 0.5 + (p.y - 0.5) * sy + ty + ky * (x - 0.5);
      for (const [tx, sx, kx] of finde(false, (t, s, k) => (x, y) => { const p = basis(x, y); return { x: 0.5 + (p.x - 0.5) * s + t + k * (y - 0.5), y: hoch(x, p) }; }).slice(0, 2)) {
        /** @type {Abbildung} */ let f = (x, y) => { const p = basis(x, y); return { x: 0.5 + (p.x - 0.5) * sx + tx + kx * (y - 0.5), y: hoch(x, p) }; };
        f = gitter(gitter(f, w6, 2, 2, [0.02, 0.01, 0.005], 0), w6, 3, 3, [0.012, 0.006, 0.003], 0.6);
        let n = 0; for (const t of PROBEN) { const p = f(t.x, t.y); n += w3(p.x, p.y, t.quer); }
        if (n > best) { best = n; bild = f; }
        if (best > guter) break suche;
      }
    }
  } else bild = gitter(gitter(bild, bewertung(d, b, h, 8), 2, 2, [0.01, 0.005], 0), bewertung(d, b, h, 6), 3, 3, [0.012, 0.006, 0.003], 0.6);
  const w = weich(d, b, h, 1), w3 = bewertung(d, b, h, 3), mittel = gitter(bild, bewertung(d, b, h, 4), 3, 4, [0.008, 0.004, 0.002], 1);
  // Ein dichtes Gitter folgt Falzen, kann sich aber auch an die Nachbarlinie hängen: Es zählt, was am Ende besser sitzt.
  const lose = feineLage(gitter(mittel, w3, 5, 6, [0.006, 0.003, 0.0015], 1.6), w, b, h);
  if (lose.guete > 0.97) return lose;
  const fest = feineLage(mittel, w, b, h);
  return fest.guete > lose.guete ? fest : lose;
}

/** @param {Abbildung} bild @param {Float32Array} w @param {number} b @param {number} h */
function feineLage(bild, w, b, h) {
  // Fein: Jedes Linienstück misst seinen Versatz quer zu sich selbst; ein Netz aus Stützpunkten gleicht ihn aus.
  const netz = new Float64Array(2 * NX * NY);
  for (let j = 0; j < NY; j++) for (let i = 0; i < NX; i++) { const p = bild(i / (NX - 1), j / (NY - 1)); netz[2 * (j * NX + i)] = p.x; netz[2 * (j * NX + i) + 1] = p.y; }
  bild = ausNetz(netz);
  const an = (/** @type {number} */ x, /** @type {number} */ y) => {
    const i = Math.floor(x), j = Math.floor(y), u = x - i, v = y - j; if (i < 0 || j < 0 || i >= b - 1 || j >= h - 1) return 0;
    const p = j * b + i; return (w[p] * (1 - u) + w[p + 1] * u) * (1 - v) + (w[p + b] * (1 - u) + w[p + b + 1] * u) * v;
  };
  const messe = (/** @type {number} */ weit) => STUECKE.map((t) => {
    const n = Math.max(6, Math.round(t.s / 3)), punkte = Array.from({ length: n }, (_, i) => { const m = ((i + 0.5) / n * 2 - 1) * 0.94 * t.l, p = bild(t.x + (t.quer ? m : 0), t.y + (t.quer ? 0 : m)); return [p.x * b - 0.5, p.y * h - 0.5]; });
    const profil = Array.from({ length: 2 * weit + 9 }, (_, k) => { const o = k - weit - 4; let s = 0; for (const [x, y] of punkte) s += (t.quer ? an(x, y + o) : an(x + o, y)); return s / n; });
    let best = 0, wo = 0;
    for (let k = 4; k < profil.length - 4; k++) { const v = profil[k] - Math.max(0, (profil[k - 4] + profil[k + 4]) / 2) - 0.002 * Math.abs(k - weit - 4); if (v > best) { best = v; wo = k; } }
    if (best < 0.035) return null;
    const l = profil[wo - 1], m = profil[wo], r = profil[wo + 1], nenner = l - 2 * m + r, fein = nenner < 0 ? Math.max(-0.5, Math.min(0.5, 0.5 * (l - r) / nenner)) : 0;
    return { t, o: (wo - weit - 4 + fein) / (t.quer ? h : b), g: Math.min(0.15, best) * Math.min(1, t.s / 30) };
  });
  for (const [weit, sigma] of [[7, 0.12], [6, 0.08], [5, 0.06], [4, 0.05]]) {
    const alle = messe(weit).filter((m) => !!m);
    const nah = (/** @type {number} */ x, /** @type {number} */ y, /** @type {boolean} */ quer, /** @type {any[]} */ liste, /** @type {number} */ halt) => {
      let s = halt, o = 0; for (const m of liste) if (m.t.quer === quer) { const g = m.g * Math.exp(-((m.t.x - x) ** 2 + 2 * (m.t.y - y) ** 2) / (2 * sigma * sigma)); s += g; o += g * m.o; } return o / s;
    };
    // Wer deutlich anders liegt als seine Nachbarn, hat eine fremde Linie oder Schrift getroffen.
    const gut = alle.filter((m) => Math.abs(m.o - nah(m.t.x, m.t.y, m.t.quer, alle.filter((q) => q !== m), 1e-6)) < 0.55 * weit / (m.t.quer ? h : b));
    for (let j = 0; j < NY; j++) for (let i = 0; i < NX; i++) { const x = i / (NX - 1), y = j / (NY - 1), k = 2 * (j * NX + i); netz[k] += nah(x, y, false, gut, 0.004); netz[k + 1] += nah(x, y, true, gut, 0.004); }
  }
  const ende = messe(3), treffer = ende.reduce((s, m) => s + (m && Math.abs(m.o * (m.t.quer ? h : b)) < 2.2 ? m.t.s : 0), 0);
  const l = bild(0, 0.5), r = bild(1, 0.5), o = bild(0.5, 0), u = bild(0.5, 1), m = bild(0.5, 0.5);
  /** Dieselbe Lage als Ebene, für Rückrechnungen. */
  const linear = [[r.x - l.x, u.x - o.x, m.x - (r.x - l.x + u.x - o.x) / 2], [r.y - l.y, u.y - o.y, m.y - (r.y - l.y + u.y - o.y) / 2]];
  return { bild, linear, guete: treffer / STUECKE.reduce((s, t) => s + t.s, 0) };
}

/** @param {Float64Array} netz @returns {Abbildung} */
function ausNetz(netz) {
  return (x, y) => {
    const u = Math.max(0, Math.min(NX - 1.0001, x * (NX - 1))), v = Math.max(0, Math.min(NY - 1.0001, y * (NY - 1))), i = Math.floor(u), j = Math.floor(v), a = x * (NX - 1) - i, c = y * (NY - 1) - j, k = 2 * (j * NX + i), z = k + 2 * NX;
    const g0 = (1 - a) * (1 - c), g1 = a * (1 - c), g2 = (1 - a) * c, g3 = a * c;
    return { x: g0 * netz[k] + g1 * netz[k + 2] + g2 * netz[z] + g3 * netz[z + 2], y: g0 * netz[k + 1] + g1 * netz[k + 3] + g2 * netz[z + 1] + g3 * netz[z + 3] };
  };
}

/**
 * Die Seite gerade ziehen: jede Masche des Netzes einzeln.
 * @param {HTMLCanvasElement} canvas @param {Abbildung} bild @param {number} breite
 */
export function ziehGerade(canvas, bild, breite) {
  const hoehe = Math.round(breite * EINHEITEN[1] / EINHEITEN[0]), B = canvas.width, H = canvas.height;
  const q = new Uint32Array(/** @type {CanvasRenderingContext2D} */ (canvas.getContext('2d', { willReadFrequently: true })).getImageData(0, 0, B, H).data.buffer);
  const aus = new Uint8ClampedArray(4 * breite * hoehe).fill(255), M = 24;
  for (let oy = 0; oy < hoehe; oy += M) for (let ox = 0; ox < breite; ox += M) {
    const p0 = bild(ox / breite, oy / hoehe), p1 = bild((ox + M) / breite, oy / hoehe), p2 = bild(ox / breite, (oy + M) / hoehe), p3 = bild((ox + M) / breite, (oy + M) / hoehe);
    for (let j = 0; j < M && oy + j < hoehe; j++) for (let i = 0; i < M && ox + i < breite; i++) {
      const a = (i + 0.5) / M, c = (j + 0.5) / M, g0 = (1 - a) * (1 - c), g1 = a * (1 - c), g2 = (1 - a) * c, g3 = a * c;
      const x = (g0 * p0.x + g1 * p1.x + g2 * p2.x + g3 * p3.x) * B - 0.5, y = (g0 * p0.y + g1 * p1.y + g2 * p2.y + g3 * p3.y) * H - 0.5;
      if (x < 0 || y < 0 || x >= B - 1 || y >= H - 1) continue;
      const x0 = x | 0, y0 = y | 0, u = x - x0, v = y - y0, k = y0 * B + x0, A = q[k], C = q[k + 1], D = q[k + B], E = q[k + B + 1], z = 4 * ((oy + j) * breite + ox + i);
      const wa = (1 - u) * (1 - v), wb = u * (1 - v), wc = (1 - u) * v, wd = u * v;
      aus[z] = (A & 255) * wa + (C & 255) * wb + (D & 255) * wc + (E & 255) * wd;
      aus[z + 1] = (A >> 8 & 255) * wa + (C >> 8 & 255) * wb + (D >> 8 & 255) * wc + (E >> 8 & 255) * wd;
      aus[z + 2] = (A >> 16 & 255) * wa + (C >> 16 & 255) * wb + (D >> 16 & 255) * wc + (E >> 16 & 255) * wd;
    }
  }
  return { daten: aus, breite, hoehe };
}
