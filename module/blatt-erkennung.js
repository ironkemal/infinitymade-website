// @ts-check
/**
 * blatt-erkennung.js — findet ein Blatt Papier auf einem Foto und richtet es gerade.
 *
 * Für das eine Foto, mit dem am Handy eine Verordnung erfasst wird (module/verordnung-kamera.js): Aus dem
 * schrägen Bild auf dem Tisch wird eine rechteckige Seite für die Akte. Alles läuft im Browser, ohne Bibliothek.
 *
 * Vorgehen: Papier ist heller und farbloser als die Unterlage. Gesucht wird die größte helle Fläche, deren
 * Umriss sich gut durch vier Ecken beschreiben lässt. Ist das Ergebnis nicht eindeutig (weißer Tisch, Blatt
 * weit außerhalb), kommt `null`. Dann bleibt das Foto, wie es ist: lieber Rand im Bild als ein fehlendes Stück.
 */

/** @typedef {{ x: number, y: number }} Punkt */
/** @typedef {[Punkt, Punkt, Punkt, Punkt]} Ecken  oben links, oben rechts, unten rechts, unten links */

/** Lange Kante, auf die zum Suchen verkleinert wird. */
export const SUCH_KANTE = 360;
/** Lange Kante der begradigten Seite: A4 bei rund 250 dpi, wie der Beleg (module/rezept-beleg.js). */
const ZIEL_KANTE = 3000;

/** @param {Uint8Array} grau */
function otsu(grau) {
  const h = new Float64Array(256);
  for (const v of grau) h[v]++;
  let summe = 0;
  for (let i = 0; i < 256; i++) summe += i * h[i];
  let links = 0, sLinks = 0, best = 0, schwelle = 128;
  for (let i = 0; i < 256; i++) {
    links += h[i];
    const rechts = grau.length - links;
    if (!links || !rechts) continue;
    sLinks += i * h[i];
    const d = sLinks / links - (summe - sLinks) / rechts, trennung = links * rechts * d * d;
    if (trennung > best) { best = trennung; schwelle = i; }
  }
  return schwelle;
}

/**
 * Helligkeit, leicht geglättet. Kleinster Farbkanal: Holz, Haut und bunte Unterlagen werden dunkel, Papier (auch rosa) bleibt hell.
 * Rotkanal: trennt rosa Papier von grüner, blauer und grauer Unterlage, auch bei warmem Licht.
 */
function helligkeit(/** @type {Uint8ClampedArray} */ rgba, /** @type {number} */ b, /** @type {number} */ h, nurRot = false) {
  const roh = new Uint8Array(b * h), glatt = new Uint8Array(b * h);
  for (let i = 0, j = 0; j < roh.length; i += 4, j++) roh[j] = nurRot ? rgba[i] : Math.min(rgba[i], rgba[i + 1], rgba[i + 2]);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < b; x++) {
      let s = 0, n = 0;
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const xx = x + dx, yy = y + dy;
          if (xx >= 0 && yy >= 0 && xx < b && yy < h) { s += roh[yy * b + xx]; n++; }
        }
      }
      glatt[y * b + x] = s / n;
    }
  }
  return glatt;
}

/** Größte zusammenhängende Fläche über der Schwelle: ihre Randpunkte je Zeile und ihre Größe. */
function groessteFlaeche(/** @type {Uint8Array} */ grau, /** @type {number} */ b, /** @type {number} */ h, /** @type {number} */ schwelle) {
  const gesehen = new Uint8Array(b * h), stapel = new Int32Array(b * h);
  let best = 0, /** @type {Punkt[]} */ rand = [];
  for (let start = 0; start < grau.length; start++) {
    if (gesehen[start] || grau[start] <= schwelle) continue;
    let oben = 0, anzahl = 0;
    const links = new Int32Array(h).fill(-1), rechts = new Int32Array(h).fill(-1);
    stapel[oben++] = start; gesehen[start] = 1;
    while (oben) {
      const p = stapel[--oben], x = p % b, y = (p - x) / b;
      anzahl++;
      if (links[y] < 0 || x < links[y]) links[y] = x;
      if (x > rechts[y]) rechts[y] = x;
      for (const q of [x > 0 ? p - 1 : -1, x < b - 1 ? p + 1 : -1, p - b, p + b]) {
        if (q >= 0 && q < grau.length && !gesehen[q] && grau[q] > schwelle) { gesehen[q] = 1; stapel[oben++] = q; }
      }
    }
    if (anzahl > best) {
      best = anzahl; rand = [];
      // Kanten des Pixels, nicht seine Mitte: sonst fehlte an jeder Seite ein halber Punkt.
      for (let y = 0; y < h; y++) if (links[y] >= 0) rand.push({ x: links[y], y }, { x: links[y], y: y + 1 }, { x: rechts[y] + 1, y }, { x: rechts[y] + 1, y: y + 1 });
    }
  }
  return { anzahl: best, rand };
}

const kreuz = (/** @type {Punkt} */ o, /** @type {Punkt} */ a, /** @type {Punkt} */ b) => (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
const abstand = (/** @type {Punkt} */ a, /** @type {Punkt} */ b) => Math.hypot(a.x - b.x, a.y - b.y);

/** Konvexe Hülle (Andrew), im Bild im Uhrzeigersinn. @param {Punkt[]} punkte */
function huelle(punkte) {
  const p = [...punkte].sort((a, b) => a.x - b.x || a.y - b.y);
  const halb = (/** @type {Punkt[]} */ liste) => {
    /** @type {Punkt[]} */ const r = [];
    for (const q of liste) { while (r.length > 1 && kreuz(r[r.length - 2], r[r.length - 1], q) <= 0) r.pop(); r.push(q); }
    r.pop();
    return r;
  };
  return [...halb(p), ...halb(p.reverse())];
}

/** @param {Punkt[]} p */
export function flaeche(p) {
  let s = 0;
  for (let i = 0; i < p.length; i++) { const q = p[(i + 1) % p.length]; s += p[i].x * q.y - q.x * p[i].y; }
  return Math.abs(s) / 2;
}

/** Schnittpunkt der Geraden a-b und c-d. @returns {Punkt | null} */
function schnitt(/** @type {Punkt} */ a, /** @type {Punkt} */ b, /** @type {Punkt} */ c, /** @type {Punkt} */ d) {
  const n = (a.x - b.x) * (c.y - d.y) - (a.y - b.y) * (c.x - d.x);
  if (Math.abs(n) < 1e-6) return null;
  const e = a.x * b.y - a.y * b.x, f = c.x * d.y - c.y * d.x;
  return { x: (e * (c.x - d.x) - (a.x - b.x) * f) / n, y: (e * (c.y - d.y) - (a.y - b.y) * f) / n };
}

/**
 * Aus der Hülle vier Ecken machen: immer die Kante entfernen, deren Wegfall am wenigsten Fläche dazunimmt,
 * und die Nachbarkanten bis zum Schnittpunkt verlängern. Eine umgeknickte Ecke wird so ergänzt statt abgeschnitten.
 * @param {Punkt[]} h
 */
function vierEcken(h) {
  const p = [...h];
  while (p.length > 4) {
    let best = Infinity, wo = -1, /** @type {Punkt | null} */ neu = null;
    for (let i = 0; i < p.length; i++) {
      const a = p[(i + p.length - 1) % p.length], b = p[i], c = p[(i + 1) % p.length], d = p[(i + 2) % p.length];
      const s = schnitt(a, b, c, d);
      // Der Schnittpunkt muss außen liegen, sonst öffnen sich die Kanten voneinander weg.
      if (!s || (s.x - b.x) * (b.x - a.x) + (s.y - b.y) * (b.y - a.y) < -1e-6 || (s.x - c.x) * (c.x - d.x) + (s.y - c.y) * (c.y - d.y) < -1e-6) continue;
      const dazu = flaeche([b, s, c]);
      if (dazu < best) { best = dazu; wo = i; neu = s; }
    }
    if (wo < 0 || !neu) return null;
    const weg = (wo + 1) % p.length;
    p[wo] = neu; p.splice(weg, 1);
  }
  return p.length === 4 ? p : null;
}

/** Oben links zuerst, dann im Uhrzeigersinn. @param {Punkt[]} p @returns {Ecken} */
export function ordneEcken(p) {
  const mx = p.reduce((s, q) => s + q.x, 0) / 4, my = p.reduce((s, q) => s + q.y, 0) / 4;
  const rund = [...p].sort((a, b) => Math.atan2(a.y - my, a.x - mx) - Math.atan2(b.y - my, b.x - mx));
  let start = 0;
  for (let i = 1; i < 4; i++) if (rund[i].x + rund[i].y < rund[start].x + rund[start].y) start = i;
  return /** @type {Ecken} */ ([0, 1, 2, 3].map((i) => rund[(start + i) % 4]));
}

/** Sieht das Viereck aus wie ein Blatt? @param {Ecken} e @param {number} b @param {number} h */
function istBlatt(e, b, h) {
  const teil = flaeche(e) / (b * h);
  if (teil < 0.15 || teil > 0.97) return false;
  const rand = 0.04 * Math.max(b, h);
  if (e.some((p) => p.x < -rand || p.y < -rand || p.x > b + rand || p.y > h + rand)) return false;
  for (let i = 0; i < 4; i++) {
    const p = e[i], v = e[(i + 3) % 4], n = e[(i + 1) % 4];
    const cos = ((v.x - p.x) * (n.x - p.x) + (v.y - p.y) * (n.y - p.y)) / (abstand(v, p) * abstand(n, p) || 1);
    if (Math.abs(cos) > 0.5) return false;   // Winkel zwischen 60 und 120 Grad
  }
  const breit = (abstand(e[0], e[1]) + abstand(e[3], e[2])) / 2, hoch = (abstand(e[1], e[2]) + abstand(e[0], e[3])) / 2;
  const verhaeltnis = Math.max(breit, hoch) / Math.max(1, Math.min(breit, hoch));
  return verhaeltnis < 2;
}

/**
 * Wie deutlich ist es entlang der vier Kanten innen heller als außen? 0 bis 1. Läuft die Fläche über den Blattrand hinaus auf den
 * Tisch, liegt mindestens eine Kante im Leeren oder am Bildrand und zählt fast nichts.
 * @param {Uint8Array} grau @param {number} b @param {number} h @param {Ecken} e
 */
function kantenTreue(grau, b, h, e) {
  const mx = e.reduce((s, p) => s + p.x, 0) / 4, my = e.reduce((s, p) => s + p.y, 0) / 4;
  const an = (/** @type {number} */ x, /** @type {number} */ y) => { const i = Math.floor(x), j = Math.floor(y); return i < 0 || j < 0 || i >= b || j >= h ? -1 : grau[j * b + i]; };
  let summe = 0, schwach = 1;
  for (let k = 0; k < 4; k++) {
    const p = e[k], q = e[(k + 1) % 4], l = abstand(p, q) || 1;
    let nx = (q.y - p.y) / l, ny = (p.x - q.x) / l;
    if ((mx - p.x) * nx + (my - p.y) * ny < 0) { nx = -nx; ny = -ny; }
    let s = 0; const n = 40;
    for (let i = 0; i < n; i++) {
      const t = 0.04 + 0.92 * (i + 0.5) / n, x = p.x + (q.x - p.x) * t, y = p.y + (q.y - p.y) * t;
      const innen = Math.max(an(x + 3 * nx, y + 3 * ny), an(x + 5 * nx, y + 5 * ny)), aussen = an(x - 3 * nx, y - 3 * ny);
      s += innen < 0 || aussen < 0 ? 0.2 : Math.max(-0.5, Math.min(1, (innen - aussen) / (0.12 * innen + 3)));
    }
    summe += s / n; schwach = Math.min(schwach, s / n);
  }
  return Math.max(0, 0.6 * summe / 4 + 0.4 * schwach);
}

/**
 * Das Blatt in einem (kleinen) Bild suchen.
 * @param {Uint8ClampedArray} rgba @param {number} breite @param {number} hoehe
 * @param {boolean} [gruendlich] auch bei starkem Lichtgefälle suchen; für die laufende Vorschau zu langsam
 * @returns {Ecken | null} Ecken in Bildpunkten dieses Bildes
 */
export function findeBlatt(rgba, breite, hoehe, gruendlich = true) {
  /** @type {Ecken | null} */ let best = null;
  let bester = 0, treue = 0;
  const karten = [helligkeit(rgba, breite, hoehe), helligkeit(rgba, breite, hoehe, true)];
  // Fällt das Licht von einer Seite, ist der Tisch dort so hell wie das Papier gegenüber: Ist noch kein Rand deutlich, das Gefälle ausgleichen.
  for (const [dx, dy] of [[0, 0], [0, 0.8], [0, -0.8], [0.8, 0], [-0.8, 0], [0, 1.3], [0, -1.3], [1.3, 0], [-1.3, 0]]) for (const karte of karten) {
    if ((dx || dy) && (treue > 0.8 || !gruendlich)) return best;
    const grau = dx || dy ? karte.map((v, i) => Math.min(255, v * Math.exp(dx * ((i % breite) / breite - 0.5) + dy * (i / breite / hoehe - 0.5)))) : karte, mitte = otsu(grau);
    // Ein Schatten halbiert das Blatt bei einer einzigen Schwelle, eine helle Unterlage läuft mit hinein. Darum viele Schwellen;
    // es gewinnt nicht die größte Fläche, sondern die mit den deutlichsten Kanten.
    for (let schritt = -7; schritt <= 7; schritt++) {
      const schwelle = Math.round(mitte + schritt * Math.max(3, mitte * 0.06));
      if (schwelle < 12 || schwelle > 245) continue;
      const { anzahl, rand } = groessteFlaeche(grau, breite, hoehe, schwelle);
      if (anzahl < 0.1 * breite * hoehe) continue;
      const h = huelle(rand), vier = vierEcken(h);
      if (!vier) continue;
      const e = ordneEcken(vier), f = flaeche(e), hf = flaeche(h);
      // Umriss muss fast ein Viereck sein und weitgehend aus Papier bestehen (Druck und Schrift sind Löcher).
      if (hf / f < 0.93 || anzahl / hf < 0.62 || !istBlatt(e, breite, hoehe)) continue;
      // Verordnungen sind DIN-Blätter. Ein halbes Blatt (Schatten, Falz) hat ein anderes Seitenverhältnis.
      const breit = (abstand(e[0], e[1]) + abstand(e[3], e[2])) / 2, hoch = (abstand(e[1], e[2]) + abstand(e[0], e[3])) / 2, schief = (Math.max(breit, hoch) / Math.min(breit, hoch) - Math.SQRT2) / 0.3;
      const deutlich = kantenTreue(karte, breite, hoehe, e);
      // Das Ausgleichen kann Ränder vortäuschen. Darum zählt der Rand im Foto selbst.
      if ((dx || dy) && deutlich < 0.6) continue;
      const wert = deutlich * Math.sqrt(f / (breite * hoehe)) / (1 + schief * schief);
      if (wert > bester) { bester = wert; best = e; treue = deutlich / (1 + schief * schief); }
    }
  }
  return best;
}

/** Maße der begradigten Seite. Fast-DIN-Formate werden genau DIN. @param {Ecken} e */
export function seitenMass(e) {
  let b = Math.max(abstand(e[0], e[1]), abstand(e[3], e[2])), h = Math.max(abstand(e[1], e[2]), abstand(e[0], e[3]));
  const v = Math.max(b, h) / Math.max(1, Math.min(b, h));
  if (Math.abs(v - Math.SQRT2) < 0.16) { if (h >= b) b = h / Math.SQRT2; else h = b / Math.SQRT2; }
  const f = Math.min(1, ZIEL_KANTE / Math.max(b, h));
  return { breite: Math.max(1, Math.round(b * f)), hoehe: Math.max(1, Math.round(h * f)) };
}

/** Projektive Abbildung Zielrechteck (0..1) auf das Viereck (Heckbert). @param {Ecken} e */
export function abbildung([p0, p1, p2, p3]) {
  const sx = p0.x - p1.x + p2.x - p3.x, sy = p0.y - p1.y + p2.y - p3.y;
  const dx1 = p1.x - p2.x, dx2 = p3.x - p2.x, dy1 = p1.y - p2.y, dy2 = p3.y - p2.y;
  const n = dx1 * dy2 - dx2 * dy1 || 1e-9;
  const g = (sx * dy2 - dx2 * sy) / n, i = (dx1 * sy - sx * dy1) / n;
  return { a: p1.x - p0.x + g * p1.x, b: p3.x - p0.x + i * p3.x, c: p0.x, d: p1.y - p0.y + g * p1.y, e: p3.y - p0.y + i * p3.y, f: p0.y, g, h: i };
}

/** @param {CanvasImageSource} quelle @param {number} b @param {number} h */
export function sucheInQuelle(quelle, b, h, /** @type {HTMLCanvasElement} */ canvas = document.createElement('canvas'), kante = SUCH_KANTE) {
  const f = Math.min(1, kante / Math.max(b, h));
  canvas.width = Math.max(1, Math.round(b * f)); canvas.height = Math.max(1, Math.round(h * f));
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return null;
  ctx.drawImage(quelle, 0, 0, canvas.width, canvas.height);
  const e = findeBlatt(ctx.getImageData(0, 0, canvas.width, canvas.height).data, canvas.width, canvas.height, kante >= SUCH_KANTE);
  return e && /** @type {Ecken} */ (e.map((p) => ({ x: p.x / canvas.width * b, y: p.y / canvas.height * h })));
}

/**
 * Die Seite aus dem Foto herausziehen und gerade richten.
 * @param {HTMLCanvasElement} foto @param {Ecken} ecken
 * @param {{ signal?: AbortSignal, mass?: { breite: number, hoehe: number } }} [o] `mass`: feste Zielgröße (Ausschnitt vergrößern)
 * @returns {Promise<HTMLCanvasElement>} Der Aufrufer gibt die Leinwand frei.
 */
export async function richteGerade(foto, ecken, { signal, mass } = {}) {
  const { breite, hoehe } = mass || seitenMass(ecken);
  // Nur den Teil des Fotos lesen, in dem das Viereck liegt.
  const kx = Math.max(0, Math.floor(Math.min(...ecken.map((p) => p.x))) - 1), ky = Math.max(0, Math.floor(Math.min(...ecken.map((p) => p.y))) - 1);
  const fb = Math.min(foto.width, Math.ceil(Math.max(...ecken.map((p) => p.x))) + 2) - kx, fh = Math.min(foto.height, Math.ceil(Math.max(...ecken.map((p) => p.y))) + 2) - ky;
  const m = abbildung(/** @type {Ecken} */ (ecken.map((p) => ({ x: p.x - kx, y: p.y - ky }))));
  const quelle = /** @type {CanvasRenderingContext2D} */ (foto.getContext('2d', { willReadFrequently: true }));
  const src = new Uint32Array(quelle.getImageData(kx, ky, fb, fh).data.buffer);
  const ziel = document.createElement('canvas');
  ziel.width = breite; ziel.height = hoehe;
  const ctx = /** @type {CanvasRenderingContext2D} */ (ziel.getContext('2d'));
  const maxX = fb - 1.001, maxY = fh - 1.001, STREIFEN = 160;
  for (let oben = 0; oben < hoehe; oben += STREIFEN) {
    if (signal?.aborted) { ziel.width = ziel.height = 0; throw new DOMException('Abgebrochen', 'AbortError'); }
    const zeilen = Math.min(STREIFEN, hoehe - oben), bild = ctx.createImageData(breite, zeilen), aus = bild.data;
    for (let y = 0, o = 0; y < zeilen; y++) {
      const v = (oben + y + 0.5) / hoehe;
      for (let x = 0; x < breite; x++, o += 4) {
        const u = (x + 0.5) / breite, w = m.g * u + m.h * v + 1;
        const sx = Math.min(maxX, Math.max(0, (m.a * u + m.b * v + m.c) / w - 0.5)), sy = Math.min(maxY, Math.max(0, (m.d * u + m.e * v + m.f) / w - 0.5));
        const x0 = sx | 0, y0 = sy | 0, fx = sx - x0, fy = sy - y0, p = y0 * fb + x0;
        const a = src[p], b = src[p + 1], c = src[p + fb], d = src[p + fb + 1];
        const wa = (1 - fx) * (1 - fy), wb = fx * (1 - fy), wc = (1 - fx) * fy, wd = fx * fy;
        aus[o] = (a & 255) * wa + (b & 255) * wb + (c & 255) * wc + (d & 255) * wd;
        aus[o + 1] = (a >> 8 & 255) * wa + (b >> 8 & 255) * wb + (c >> 8 & 255) * wc + (d >> 8 & 255) * wd;
        aus[o + 2] = (a >> 16 & 255) * wa + (b >> 16 & 255) * wb + (c >> 16 & 255) * wc + (d >> 16 & 255) * wd;
        aus[o + 3] = 255;
      }
    }
    ctx.putImageData(bild, 0, oben);
    await new Promise((weiter) => setTimeout(weiter, 0));   // Bedienung (Abbrechen) zwischen den Streifen zulassen
  }
  return ziel;
}
