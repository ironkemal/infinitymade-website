// @ts-check
/**
 * rezept-vordruck.js — Muster 13 an seinen gedruckten Beschriftungen ausrichten und nur die Felder lesen.
 *
 * Auf einer ganzen Seite übergeht der Leser kurze Nummern zwischen Linien und kleiner Schrift; die Beschriftungen findet
 * er fast immer (an echten Handyfotos gemessen, 30.12.2026). Der Vordruck ist genormt: Aus der Lage der Beschriftungen
 * folgt der Ort jedes Felds. Die Felder werden gerade gerückt, von Linien befreit und untereinander auf einen weißen
 * Bogen gesetzt. Ein Durchgang über den Bogen ersetzt mehrere über die Seite.
 *
 * @typedef {import('./rezept-personalienfeld.js').Wort} Wort
 * @typedef {(x: number, y: number) => { x: number, y: number }} Abbildung Vorlage (0 bis 1) → Seite (0 bis 1)
 */
// @ts-ignore TS2307: tsc löst Import mit ?v=-Query nicht auf
import { abstand } from './rezept-felder.js?v=20261230pp1';

/** Linker Rand und Zeilenmitte der Beschriftungen, als Anteil der Seite. @type {[string, string, number, number][]} */
export const SCHILDER = [
  ['krankenkasse', 'Krankenkasse', 0.067, 0.0299], ['kostentrager', 'Kostenträger', 0.197, 0.0302], ['versicherten', 'Versicherten', 0.202, 0.076],
  ['vorname', 'Vorname', 0.114, 0.076], ['kostentragerkennung', 'Kostenträgerkennung', 0.067, 0.1728], ['versichertennr', 'Versicherten-Nr.', 0.255, 0.173],
  ['status', 'Status', 0.481, 0.1725], ['betriebsstattennr', 'Betriebsstätten-Nr.', 0.066, 0.2138], ['arztnr', 'Arzt-Nr.', 0.2545, 0.2137],
  ['datum', 'Datum', 0.448, 0.2117], ['behandlungsrelevante', 'Behandlungsrelevante', 0.061, 0.257], ['diagnosen', 'Diagnose(n)', 0.2705, 0.2584],
  ['icd10', 'ICD-10', 0.061, 0.2697], ['leitsymptomatik', 'Leitsymptomatik', 0.251, 0.3513], ['kataloges', 'Kataloges', 0.3345, 0.4723],
  ['massgabe', 'Maßgabe', 0.204, 0.472], ['behandlungseinheiten', 'Behandlungseinheiten', 0.802, 0.4827], ['erganzendes', 'Ergänzendes', 0.061, 0.5952],
  ['therapiebericht', 'Therapiebericht', 0.1015, 0.6665], ['hausbesuch', 'Hausbesuch', 0.303, 0.6644], ['leistungserbringers', 'Leistungserbringers', 0.121, 0.9514],
  ['heilmittelverordnung', 'Heilmittelverordnung', 0.63, 0.0343], ['physiotherapie', 'Physiotherapie', 0.673, 0.0848], ['ergotherapie', 'Ergotherapie', 0.673, 0.1768],
];

/**
 * Felder als Ausschnitt der Vorlage: links, oben, rechts, unten. Der Praxisdrucker trifft den Vordruck nie genau, darum mit Luft.
 * Einzeln geschnittene Kästchen lesen kleine Nummern besser, ganze Zeilen zerschneiden keinen verrutschten Druck: Es gibt beide.
 */
export const FELDER = {
  eng: [[0.05, 0.079, 0.485, 0.1675], [0.485, 0.106, 0.63, 0.15],
    [0.05, 0.1775, 0.235, 0.2095], [0.235, 0.1775, 0.46, 0.2095], [0.46, 0.1775, 0.63, 0.2095],
    [0.05, 0.218, 0.235, 0.2515], [0.235, 0.218, 0.43, 0.2515], [0.43, 0.2155, 0.63, 0.2515],
    [0.05, 0.274, 0.25, 0.334], [0.13, 0.334, 0.249, 0.372],
    [0.05, 0.478, 0.785, 0.59], [0.785, 0.4885, 0.96, 0.59], [0.7, 0.645, 0.97, 0.695]],
  weit: [[0.44, 0.078, 0.645, 0.17], [0.045, 0.1765, 0.645, 0.2115], [0.045, 0.2165, 0.645, 0.254],
    [0.045, 0.272, 0.26, 0.345], [0.12, 0.326, 0.252, 0.378]],
  ik: [[0.045, 0.955, 0.35, 0.992]],
};
const BREITE = 1800, HOEHE = 2546, LUFT = 26;

/** @param {string} t */
const glatt = (t) => t.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/ß/g, 'ss').replace(/[^a-z0-9]/g, '');

/** Kleinste Quadrate für u = a·x + b·y + c. @param {{ x: number, y: number, u: number }[]} p */
function ebene(p) {
  const m = [[0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0]];
  for (const { x, y, u } of p) [x, y, 1].forEach((a, i) => [x, y, 1, u].forEach((b, j) => { m[i][j] += a * b; }));
  for (let i = 0; i < 3; i++) {
    const k = [0, 1, 2].slice(i).reduce((a, b) => (Math.abs(m[b][i]) > Math.abs(m[a][i]) ? b : a)); [m[i], m[k]] = [m[k], m[i]];
    if (Math.abs(m[i][i]) < 1e-9) return null;
    for (let z = 0; z < 3; z++) if (z !== i) { const f = m[z][i] / m[i][i]; for (let j = i; j < 4; j++) m[z][j] -= f * m[i][j]; }
  }
  return [m[0][3] / m[0][0], m[1][3] / m[1][1], m[2][3] / m[2][2]];
}

/**
 * Vorlage auf die gelesene Seite legen. Zu wenige oder unstimmige Beschriftungen ergeben `null`.
 * @param {{ woerter: Wort[], width: number, height: number }} seite @returns {{ bild: Abbildung, linear: number[][], treffer: number } | null}
 */
export function legeVorlage({ woerter, width, height }) {
  /** @type {{ x: number, y: number, u: number, v: number }[]} */ const paare = [];
  const w = woerter.map((x) => ({ g: glatt(x.text), u: x.rect.left / width, v: (x.rect.top + x.rect.bottom) / 2 / height }));
  for (const [name, , x, y] of SCHILDER) for (const k of w) if (abstand(k.g, name) <= name.length * 0.2) paare.push({ x, y, u: k.u, v: k.v });
  /** @param {number[][]} m @param {{ x: number, y: number, u: number, v: number }} p */
  const fehler = (m, p) => Math.max(Math.abs(m[0][0] * p.x + m[0][1] * p.y + m[0][2] - p.u), Math.abs(m[1][0] * p.x + m[1][1] * p.y + m[1][2] - p.v));
  /** @type {typeof paare} */ let beste = [];
  // Zwei Beschriftungen legen Größe und Lage fest; die Drehung ist nach dem Geraderücken klein.
  for (const a of paare) for (const b of paare) {
    if (b.x - a.x < 0.12 || Math.abs(b.y - a.y) < 0.12) continue;
    const sx = (b.u - a.u) / (b.x - a.x), sy = (b.v - a.v) / (b.y - a.y);
    if (sx < 0.5 || sx > 1.7 || sy < 0.5 || sy > 1.7) continue;
    const m = [[sx, 0, a.u - sx * a.x], [0, sy, a.v - sy * a.y]], dabei = paare.filter((p) => fehler(m, p) < 0.022);
    if (dabei.length > beste.length) beste = dabei;
  }
  if (beste.length < 6) return null;
  /** @type {number[][] | null} */ let m = null;
  for (let runde = 0; runde < 3; runde++) {
    const u = ebene(beste), v = ebene(beste.map((p) => ({ ...p, u: p.v })));
    if (!u || !v) return null;
    m = [u, v]; const neu = paare.filter((p) => fehler(/** @type {number[][]} */ (m), p) < 0.018);
    if (neu.length < 6) return null;
    beste = neu;
  }
  if (Math.max(...beste.map((p) => p.y)) - Math.min(...beste.map((p) => p.y)) < 0.2) return null;
  const l = /** @type {number[][]} */ (m), rest = beste.map((p) => ({ ...p, du: p.u - (l[0][0] * p.x + l[0][1] * p.y + l[0][2]), dv: p.v - (l[1][0] * p.x + l[1][1] * p.y + l[1][2]) }));
  // Papier wölbt sich: Was von der Ebene übrig bleibt, gleichen die nächsten Beschriftungen aus.
  return { linear: l, treffer: beste.length, bild: (x, y) => {
    let s = 0.4, du = 0, dv = 0;
    for (const p of rest) { const g = 1 / (1 + ((p.x - x) ** 2 + 4 * (p.y - y) ** 2) / 0.006); s += g; du += g * p.du; dv += g * p.dv; }
    return { x: l[0][0] * x + l[0][1] * y + l[0][2] + du / s, y: l[1][0] * x + l[1][1] * y + l[1][2] + dv / s };
  } };
}

/**
 * Zusammenhängende dunkle Flecken einer Aufbereitung, als Kästen. Vier Nachbarn genügen: Gesucht sind ganze Ziffern.
 * @param {Uint8ClampedArray} d @param {number} b @param {number} h
 */
export function flecken(d, b, h, schwelle = 205) {
  const gesehen = new Uint8Array(b * h), aus = [], stapel = new Int32Array(b * h);
  for (let start = 0; start < b * h; start++) {
    if (gesehen[start] || d[4 * start] > schwelle) continue;
    let voll = 1; stapel[0] = start; gesehen[start] = 1;
    let l = b, r = 0, o = h, u = 0, n = 0;
    const nimm = (/** @type {number} */ q) => { if (!gesehen[q] && d[4 * q] <= schwelle) { gesehen[q] = 1; stapel[voll++] = q; } };
    while (voll) {
      const p = stapel[--voll], x = p % b, y = (p - x) / b;
      n++; if (x < l) l = x; if (x > r) r = x; if (y < o) o = y; if (y > u) u = y;
      if (x > 0) nimm(p - 1); if (x < b - 1) nimm(p + 1); if (y > 0) nimm(p - b); if (y < h - 1) nimm(p + b);
    }
    aus.push({ l, r, o, u, n });
  }
  return aus;
}

/** Lange waagerechte und senkrechte Striche löschen, Buchstaben bleiben. @param {Uint8ClampedArray} d RGBA @param {number} b @param {number} h */
export function ohneLinien(d, b, h, schwelle = 200) {
  const weg = new Uint8Array(b * h);
  /** @param {number} laengs @param {number} quer @param {number} schritt @param {number} sprung @param {number} min */
  const suche = (laengs, quer, schritt, sprung, min) => {
    for (let q = 0; q < quer; q++) for (let i = 0, ab = 0, luecke = 9; i <= laengs; i++) {
      const dunkel = i < laengs && d[4 * (q * sprung + i * schritt)] < schwelle;
      if (dunkel) { if (luecke > 2) ab = i; luecke = 0; continue; }
      if (luecke === 2 || (i === laengs && luecke <= 2)) { const bis = i - luecke; if (bis - ab >= min) for (let k = ab; k < bis; k++) weg[q * sprung + k * schritt] = 1; }
      luecke++;
    }
  };
  suche(b, h, 1, b, 90); suche(h, b, b, 1, 75);
  // Schräge Linien zerfallen in kurze Stücke: Zusammenhängendes, das lang und dünn ist, fällt ganz weg.
  for (const k of flecken(d, b, h, schwelle)) {
    const zb = k.r - k.l + 1, zh = k.u - k.o + 1;
    if ((zh > 50 && zb < 16 && k.n < zh * 9) || (zb > 60 && zh < 16 && k.n < zb * 9)) for (let y = k.o; y <= k.u; y++) for (let x = k.l; x <= k.r; x++) weg[y * b + x] = 1;
  }
  for (let i = 0; i < weg.length; i++) if (weg[i]) d[4 * i] = d[4 * i + 1] = d[4 * i + 2] = 255;
}

/**
 * Felder von der Seite auf einen Bogen setzen.
 * @param {HTMLCanvasElement} canvas @param {NonNullable<ReturnType<typeof legeVorlage>>} lage
 * @param {(c: HTMLCanvasElement) => { pixels: ArrayBufferLike, width: number, height: number }} aufbereiten gleicht den Hintergrund aus
 * @param {number[][]} [felder]
 * @returns {{ bogen: HTMLCanvasElement, stuecke: { x: number, y: number, o: number, b: number, h: number }[] }}
 */
export function baueBogen(canvas, lage, aufbereiten, felder = FELDER.eng) {
  const gerade = document.createElement('canvas'), bogen = document.createElement('canvas');
  const teile = felder.map(([l, o, r, u]) => ({ x: l, y: o, b: Math.round((r - l) * BREITE), h: Math.round((u - o) * HOEHE), o: 0 }));
  let y = LUFT; for (const t of teile) { t.o = y; y += t.h + LUFT; }
  gerade.width = BREITE; gerade.height = HOEHE; bogen.width = Math.max(...teile.map((t) => t.b)) + 2 * LUFT; bogen.height = y;
  try {
    const g = /** @type {CanvasRenderingContext2D} */ (gerade.getContext('2d', { alpha: false }));
    g.fillStyle = '#fff'; g.fillRect(0, 0, BREITE, HOEHE); g.imageSmoothingQuality = 'high';
    // Jedes Feld mit seiner eigenen Verschiebung zeichnen, mit Rand für den Hintergrundausgleich.
    const [[a, c, e], [b2, d2, f]] = lage.linear, det = a * d2 - b2 * c;
    const inv = [d2 / det, -c / det, -b2 / det, a / det];
    for (const t of teile) {
      const mx = t.x + t.b / BREITE / 2, my = t.y + t.h / HOEHE / 2, p = lage.bild(mx, my), du = p.x - (a * mx + c * my + e), dv = p.y - (b2 * mx + d2 * my + f);
      const ex = e + du, ey = f + dv;
      g.save(); g.beginPath(); g.rect(t.x * BREITE - 12, t.y * HOEHE - 8, t.b + 24, t.h + 16); g.clip();
      // Seite (0..1) → Vorlage: x = inv·(u − e)
      g.setTransform(inv[0] * BREITE / canvas.width, inv[2] * HOEHE / canvas.width, inv[1] * BREITE / canvas.height, inv[3] * HOEHE / canvas.height,
        -(inv[0] * ex + inv[1] * ey) * BREITE, -(inv[2] * ex + inv[3] * ey) * HOEHE);
      g.drawImage(canvas, 0, 0); g.restore();
    }
    const { pixels, width, height } = aufbereiten(gerade), daten = new Uint8ClampedArray(pixels);
    ohneLinien(daten, width, height);
    g.putImageData(new ImageData(/** @type {any} */ (daten), width, height), 0, 0);
    const z = /** @type {CanvasRenderingContext2D} */ (bogen.getContext('2d', { alpha: false }));
    z.fillStyle = '#fff'; z.fillRect(0, 0, bogen.width, bogen.height);
    for (const t of teile) z.drawImage(gerade, Math.round(t.x * BREITE), Math.round(t.y * HOEHE), t.b, t.h, LUFT, t.o, t.b, t.h);
    return { bogen, stuecke: teile };
  } finally { gerade.width = gerade.height = 0; }
}

/** Zerrissene Nummern, Kodes und Daten („08.0“ „3.75“) wieder zusammensetzen. @param {Wort[]} woerter @returns {Wort[]} */
export function verbinde(woerter) {
  const nr = /^[A-Z]?[\d.,]+$/;
  /** @type {Wort[]} */ const aus = [];
  for (const w of [...woerter].sort((a, b) => a.rect.left - b.rect.left)) {
    const h = w.rect.bottom - w.rect.top;
    const vor = nr.test(w.text) && /\d/.test(w.text) ? aus.find((v) => nr.test(v.text) && w.rect.left - v.rect.right < 0.55 * h && w.rect.left > v.rect.right - 0.3 * h
      && Math.abs((v.rect.top + v.rect.bottom) - (w.rect.top + w.rect.bottom)) < h) : undefined;
    if (!vor) { aus.push({ ...w, rect: { ...w.rect } }); continue; }
    vor.text += w.text; vor.confidence = Math.min(vor.confidence, w.confidence);
    vor.rect = { left: vor.rect.left, right: w.rect.right, top: Math.min(vor.rect.top, w.rect.top), bottom: Math.max(vor.rect.bottom, w.rect.bottom) };
  }
  return aus;
}

/** Die Beschriftungen an ihrem Sollplatz. @returns {Wort[]} */
const sollSchilder = () => SCHILDER.map(([, text, x, y]) => ({ text, confidence: 1, rect: { left: x * BREITE, right: x * BREITE + text.length * 11, top: y * HOEHE - 11, bottom: y * HOEHE + 11 } }));
/** @param {Wort} w */
const istSchild = (w) => SCHILDER.some(([name]) => name.length > 5 && abstand(glatt(w.text), name) <= name.length * 0.2);

/**
 * Eine Lesung der ganzen Seite in die Maße der Vorlage umrechnen. Danach stehen alle Beschriftungen an ihrem Platz, auch die
 * nicht gelesenen, und kein Feld fällt aus, weil gerade seine Beschriftung fehlt.
 * @param {{ text: string, woerter: Wort[], width: number, height: number }} seite @param {NonNullable<ReturnType<typeof legeVorlage>>} lage
 */
export function aufVorlage({ woerter, width, height, text }, lage) {
  const [[a, c], [b, d]] = lage.linear, det = a * d - b * c;
  const zurueck = (/** @type {number} */ u, /** @type {number} */ v) => {
    let x = 0.5, y = 0.5;
    // `bild` ist fast eben: Wenige Schritte mit der Umkehrung der Ebene genügen.
    for (let i = 0; i < 6; i++) { const p = lage.bild(x, y), du = u - p.x, dv = v - p.y; x += (d * du - c * dv) / det; y += (a * dv - b * du) / det; }
    return { x: x * BREITE, y: y * HOEHE };
  };
  const aus = sollSchilder();
  for (const w of woerter) {
    if (istSchild(w)) continue;
    const m = (w.rect.top + w.rect.bottom) / 2 / height, p = zurueck(w.rect.left / width, m), q = zurueck(w.rect.right / width, m), hoch = (w.rect.bottom - w.rect.top) / height / d * HOEHE / 2;
    aus.push({ ...w, rect: { left: p.x, right: q.x, top: (p.y + q.y) / 2 - hoch, bottom: (p.y + q.y) / 2 + hoch } });
  }
  return { woerter: aus, width: BREITE, height: HOEHE, text };
}

/**
 * Wörter des Bogens an ihren Platz auf der Vorlage zurücklegen, dazu die Beschriftungen an ihrem Sollplatz.
 * So lesen dieselben Regeln wie bei einer ganzen Seite, nur dass keine Beschriftung fehlt.
 * @param {{ text: string, woerter: Wort[], width: number, height: number }} gelesen @param {ReturnType<typeof baueBogen>['stuecke']} stuecke
 */
export function alsSeite({ woerter }, stuecke) {
  const aus = sollSchilder();
  for (const w of verbinde(woerter)) {
    const m = (w.rect.top + w.rect.bottom) / 2, t = stuecke.find((s) => m >= s.o && m <= s.o + s.h);
    if (!t || istSchild(w)) continue;
    // An der Schnittkante kann ein Stück des Zeichens fehlen: Aus „E11“ würde „F11“. Das zählt nur schwach.
    const amRand = w.rect.left < LUFT + 3 || w.rect.right > LUFT + t.b - 3 || w.rect.top < t.o + 3 || w.rect.bottom > t.o + t.h - 3;
    const dx = Math.round(t.x * BREITE) - LUFT, dy = Math.round(t.y * HOEHE) - t.o;
    aus.push({ ...w, confidence: amRand && /\d/.test(w.text) ? Math.min(0.4, w.confidence) : w.confidence, rect: { left: w.rect.left + dx, right: w.rect.right + dx, top: w.rect.top + dy, bottom: w.rect.bottom + dy } });
  }
  return { woerter: aus, width: BREITE, height: HOEHE, text: '' };
}
