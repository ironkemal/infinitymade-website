// @ts-check
/**
 * rezept-kreuze.js — angekreuzte Kästchen auf dem ausgerichteten Muster 13 erkennen.
 *
 * Die Texterkennung liest Kästchen nicht. Der Vordruck ist genormt: Aus seiner Lage (rezept-vordruck.js) folgt, wo jedes
 * Kästchen liegt. Dort wird der gedruckte Rahmen gesucht und gemessen, wie viel Tinte innen steht.
 * Jede Gruppe zählt nur als Ganzes: Ist ein Kästchen unklar, bleibt die ganze Gruppe leer.
 */

/** Mitte jedes Kästchens als Anteil der Seite. @type {Record<string, Record<string, [number, number]>>} */
export const KAESTCHEN = {
  bereich: { physio: [0.6463, 0.0808], podo: [0.6463, 0.1114], stimme: [0.6463, 0.142], ergo: [0.6463, 0.1725], ernaehrung: [0.6463, 0.2032] },
  leit: { a: [0.5095, 0.3575], b: [0.5785, 0.3575], c: [0.648, 0.3575], d: [0.942, 0.3575] },
  hausbesuch: { ja: [0.436, 0.663], nein: [0.5205, 0.663] },
  dringend: { ja: [0.0765, 0.7035] },
  bericht: { ja: [0.0765, 0.663] },
};
/** Seitenverhältnis des Blatts, Kantenlänge des abgetasteten Quadrats (Anteil der Breite) und seine Punkte. */
const HOCH = 1.414, FELD = 0.062;
export const N = 72;

/**
 * Tinte in einem Kästchen. `g`: Helligkeit eines Quadrats aus N × N Punkten, das Kästchen etwa in der Mitte.
 * @param {ArrayLike<number>} g @returns {{ rahmen: number, tinte: number }} Deutlichkeit des Rahmens und Anteil dunkler Punkte innen
 */
export function messeKaestchen(g) {
  const hell = Array.from(g).sort((a, b) => a - b)[Math.floor(N * N * 0.8)] || 1;
  const d = Float32Array.from(g, (v) => Math.max(0, 1 - v / hell));
  const an = (/** @type {number} */ x, /** @type {number} */ y) => { const i = Math.round(x), j = Math.round(y); return i < 0 || j < 0 || i >= N || j >= N ? 0 : d[j * N + i]; };
  // Der Rahmen ist ein Quadrat, leicht gekippt. Eine Kante ist so gut wie ihr Mittel, der Rahmen wie seine schwächste Kante.
  let bester = { wert: 0, x: 0, y: 0, s: 0, k: 0 };
  const pruefe = (/** @type {number} */ x, /** @type {number} */ y, /** @type {number} */ s, /** @type {number} */ k) => {
    const kante = [0, 0, 0, 0];
    for (let i = 1; i < 12; i++) {
      const t = (i / 12) * s, n = k * (i / 12);
      kante[0] += an(x + t, y + n); kante[1] += an(x + t - k, y + s + n); kante[2] += an(x - n, y + t); kante[3] += an(x + s - n, y + t + k);
    }
    const wert = (Math.min(...kante) + (kante[0] + kante[1] + kante[2] + kante[3]) / 4) / 22;
    if (wert > bester.wert) bester = { wert, x, y, s, k };
  };
  // Erst grob, dann um den besten Fund herum fein.
  for (let s = 34; s <= 46; s += 3) for (let k = -8; k <= 8; k += 4) for (let x = (N - s) / 2 - 13; x <= (N - s) / 2 + 13; x += 1.5) for (let y = (N - s) / 2 - 13; y <= (N - s) / 2 + 13; y += 1.5) pruefe(x, y, s, k);
  const g0 = { ...bester };
  for (const s of [-2, -1, 0, 1, 2]) for (const k of [-2, 0, 2]) for (const x of [-2, -1, 0, 1, 2]) for (const y of [-2, -1, 0, 1, 2]) pruefe(g0.x + x, g0.y + y, g0.s + s, g0.k + k);
  const { x, y, s, k, wert } = bester;
  let dunkel = 0, alle = 0;
  const schwelle = Math.max(0.16, wert * 0.5);
  for (let i = 0; i <= 24; i++) for (let j = 0; j <= 24; j++) {
    const u = 0.2 + (0.6 * i) / 24, v = 0.2 + (0.6 * j) / 24;
    alle++; if (an(x + u * s - v * k, y + v * s + u * k) > schwelle) dunkel++;
  }
  return { rahmen: wert, tinte: dunkel / alle };
}

/** Angekreuzt, leer oder unklar (`null`). @param {{ rahmen: number, tinte: number }} m */
export const istKreuz = ({ rahmen, tinte }) => (rahmen < 0.12 ? null : tinte >= 0.08 ? true : tinte <= 0.03 ? false : null);

/**
 * Gemessene Kästchen als Angaben der Verordnung.
 * @param {Record<string, Record<string, boolean | null>>} k
 * @returns {{ therapiebereich?: string, leitsymptomatik?: string, hausbesuch?: boolean, is_dringend?: boolean, bericht_angefordert?: boolean }}
 */
export function kreuzeAuswerten(k) {
  /** @type {ReturnType<typeof kreuzeAuswerten>} */ const aus = {};
  const gewaehlt = (/** @type {string} */ name) => { const g = Object.entries(k[name] || {}); return !g.length || g.some(([, v]) => v === null) ? null : g.filter(([, v]) => v).map(([n]) => n); };
  // „patientenindividuell“ liegt weit rechts und ist auf gewölbtem Papier oft nicht zu finden: Für a, b, c genügen diese drei.
  const { d, ...abc } = k.leit || {};
  if (d === null && Object.values(abc).some((v) => v)) k = { ...k, leit: abc };
  const bereich = gewaehlt('bereich'), leit = gewaehlt('leit'), haus = gewaehlt('hausbesuch');
  if (bereich?.length === 1) aus.therapiebereich = bereich[0];
  // Vier Stellen a, b, c, patientenindividuell: dieselbe Form, die die Maske speichert.
  if (leit?.length) aus.leitsymptomatik = ['a', 'b', 'c', 'd'].map((b) => (leit.includes(b) ? '1' : '0')).join('');
  if (haus?.length === 1) aus.hausbesuch = haus[0] === 'ja';
  if (k.dringend?.ja) aus.is_dringend = true;
  if (k.bericht?.ja) aus.bericht_angefordert = true;
  return aus;
}

/**
 * Kästchen auf der Seite messen.
 * @param {HTMLCanvasElement} canvas @param {{ bild: (x: number, y: number) => { x: number, y: number } }} lage aus legeVorlage()
 */
export function messeKreuze(canvas, lage) {
  const ctx = /** @type {CanvasRenderingContext2D} */ (canvas.getContext('2d')), B = canvas.width, H = canvas.height;
  /** @type {Record<string, Record<string, { rahmen: number, tinte: number }>>} */ const aus = {};
  for (const [gruppe, felder] of Object.entries(KAESTCHEN)) {
    aus[gruppe] = {};
    for (const [name, [mx, my]] of Object.entries(felder)) {
      const punkte = Array.from({ length: N * N }, (_, i) => { const p = lage.bild(mx + ((i % N) / N - 0.5) * FELD, my + ((Math.floor(i / N) / N - 0.5) * FELD) / HOCH); return { x: p.x * B, y: p.y * H }; });
      const l = Math.floor(Math.min(...punkte.map((p) => p.x))), o = Math.floor(Math.min(...punkte.map((p) => p.y)));
      const b = Math.ceil(Math.max(...punkte.map((p) => p.x))) - l + 2, h = Math.ceil(Math.max(...punkte.map((p) => p.y))) - o + 2;
      // Liegt das Kästchen am Bildrand, ist es abgeschnitten: unklar.
      if (l < 0 || o < 0 || l + b > B || o + h > H) { aus[gruppe][name] = { rahmen: 0, tinte: 0 }; continue; }
      const { data } = ctx.getImageData(l, o, b, h);
      // Dunkelster Farbkanal: So zählt auch der rote Vordruck als Linie.
      const wert = (/** @type {number} */ x, /** @type {number} */ y) => { const i = 4 * (y * b + x); return Math.min(data[i], data[i + 1], data[i + 2]); };
      aus[gruppe][name] = messeKaestchen(punkte.map((p) => {
        const x = p.x - l, y = p.y - o, i = Math.floor(x), j = Math.floor(y), u = x - i, v = y - j;
        return (wert(i, j) * (1 - u) + wert(i + 1, j) * u) * (1 - v) + (wert(i, j + 1) * (1 - u) + wert(i + 1, j + 1) * u) * v;
      }));
    }
  }
  return aus;
}

/** @param {HTMLCanvasElement} canvas @param {Parameters<typeof messeKreuze>[1]} lage */
export function liesKreuze(canvas, lage) {
  const roh = messeKreuze(canvas, lage);
  return kreuzeAuswerten(Object.fromEntries(Object.entries(roh).map(([g, f]) => [g, Object.fromEntries(Object.entries(f).map(([n, m]) => [n, istKreuz(m)]))])));
}
