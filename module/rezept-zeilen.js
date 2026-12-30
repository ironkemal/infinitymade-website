// @ts-check
/**
 * rezept-zeilen.js — Rechenteile des Lesers PP-OCRv6 für Muster 13: Textzeilen aus der Trefferkarte, Zeile ausschneiden,
 * Zeichenfolge aus den Wahrscheinlichkeiten. Ohne DOM und ohne Netz, damit es im Worker und im Test läuft.
 *
 * Der Leser besteht aus zwei Netzen: Das erste sagt je Bildpunkt, ob dort Text steht. Das zweite liest eine Zeile
 * von 48 Punkten Höhe. Dazwischen und danach wird nur gerechnet, und zwar hier.
 *
 * @typedef {{ cx: number, cy: number, b: number, h: number, w: number }} Kasten Mitte, Breite, Höhe, Winkel (Bogenmaß)
 * @typedef {{ text: string, confidence: number, rect: { left: number, top: number, right: number, bottom: number } }} Wort
 */
/** Werte aus der Modellbeschreibung (inference.yml): Schwelle, Mindestgüte eines Kastens, Aufweitung. */
const SCHWELLE = 0.2, GUETE = 0.45, WEITER = 1.4;
export const ZEILENHOEHE = 48;

/**
 * Zusammenhängende Textflächen als gedrehte Rechtecke, in Punkten der Karte.
 * @param {ArrayLike<number>} karte Wahrscheinlichkeit je Punkt @param {number} b @param {number} h @returns {Kasten[]}
 */
export function kaesten(karte, b, h) {
  const gesehen = new Uint8Array(b * h), stapel = new Int32Array(b * h);
  /** @type {Kasten[]} */ const aus = [];
  for (let start = 0; start < b * h; start++) {
    if (gesehen[start] || karte[start] <= SCHWELLE) continue;
    let voll = 1, n = 0, summe = 0, sx = 0, sy = 0, sxx = 0, syy = 0, sxy = 0; stapel[0] = start; gesehen[start] = 1;
    /** @type {number[]} */ const rand = [];
    const nimm = (/** @type {number} */ q) => { if (karte[q] <= SCHWELLE) return true; if (!gesehen[q]) { gesehen[q] = 1; stapel[voll++] = q; } return false; };
    while (voll) {
      const p = stapel[--voll], x = p % b, y = (p - x) / b;
      n++; summe += karte[p]; sx += x; sy += y; sxx += x * x; syy += y * y; sxy += x * y;
      const l = x === 0 || nimm(p - 1), r = x === b - 1 || nimm(p + 1), o = y === 0 || nimm(p - b), u = y === h - 1 || nimm(p + b);
      if (l || r || o || u) rand.push(x, y);
    }
    if (n < 12 || summe / n < GUETE) continue;
    const mx = sx / n, my = sy / n, vx = sxx / n - mx * mx, vy = syy / n - my * my, c = sxy / n - mx * my;
    // Längsachse der Fläche. Fast quadratische Flecken (eine einzelne Ziffer) haben keine: dann waagerecht.
    let w = 0.5 * Math.atan2(2 * c, vx - vy);
    if (Math.max(vx, vy) < 3 * Math.min(vx, vy) + 1) w = 0;
    const co = Math.cos(w), si = Math.sin(w);
    let l = Infinity, r = -Infinity, o = Infinity, u = -Infinity;
    for (let i = 0; i < rand.length; i += 2) {
      const dx = rand[i] - mx, dy = rand[i + 1] - my, a = dx * co + dy * si, q = dy * co - dx * si;
      if (a < l) l = a; if (a > r) r = a; if (q < o) o = q; if (q > u) u = q;
    }
    const kb = r - l + 1, kh = u - o + 1, ma = (l + r) / 2, mq = (o + u) / 2;
    if (Math.min(kb, kh) < 3) continue;
    const auf = kb * kh * WEITER / (2 * (kb + kh));
    aus.push({ cx: mx + ma * co - mq * si + 0.5, cy: my + ma * si + mq * co + 0.5, b: kb + 2 * auf, h: kh + 2 * auf, w });
  }
  return aus;
}

/**
 * Eine Zeile gerade ausschneiden, 48 Punkte hoch, als Eingabe des zweiten Netzes (BGR, −1 bis 1).
 * @param {ArrayLike<number>} rgba @param {number} b @param {number} h @param {Kasten} k in Punkten des Bilds
 */
export function zeileAlsEingabe(rgba, b, h, k) {
  const H = ZEILENHOEHE, breite = Math.max(16, Math.min(3200, Math.round(H * k.b / k.h))), daten = new Float32Array(3 * H * breite);
  const co = Math.cos(k.w), si = Math.sin(k.w), s = k.b / breite, t = k.h / H;
  // Verkleinern braucht Mittelung, sonst fallen dünne Striche zwischen die Abtastpunkte.
  const mal = Math.max(1, Math.min(4, Math.round(t)));
  for (let y = 0; y < H; y++) for (let x = 0; x < breite; x++) {
    let R = 0, G = 0, B = 0;
    for (let j = 0; j < mal; j++) for (let i = 0; i < mal; i++) {
      const a = (x + (i + 0.5) / mal) * s - k.b / 2, q = (y + (j + 0.5) / mal) * t - k.h / 2;
      const u = Math.max(0, Math.min(b - 1.001, k.cx + a * co - q * si - 0.5)), v = Math.max(0, Math.min(h - 1.001, k.cy + a * si + q * co - 0.5));
      const x0 = Math.floor(u), y0 = Math.floor(v), fx = u - x0, fy = v - y0, p = 4 * (y0 * b + x0), z = p + 4 * b;
      const w0 = (1 - fx) * (1 - fy), w1 = fx * (1 - fy), w2 = (1 - fx) * fy, w3 = fx * fy;
      R += rgba[p] * w0 + rgba[p + 4] * w1 + rgba[z] * w2 + rgba[z + 4] * w3;
      G += rgba[p + 1] * w0 + rgba[p + 5] * w1 + rgba[z + 1] * w2 + rgba[z + 5] * w3;
      B += rgba[p + 2] * w0 + rgba[p + 6] * w1 + rgba[z + 2] * w2 + rgba[z + 6] * w3;
    }
    const i = y * breite + x, m = mal * mal * 127.5;
    daten[i] = B / m - 1; daten[H * breite + i] = G / m - 1; daten[2 * H * breite + i] = R / m - 1;
  }
  return { daten, breite };
}

/** Zeichen, die auf einer deutschen Verordnung vorkommen. Das Netz kennt 18.000, auch chinesische; die stünden nur falsch da. */
export const ERLAUBT = /^[\x20-\x7eÀ-žẞ§€°µ²³½–—„“”‚‘’…×•]$/u;

/**
 * Wörter einer Zeile aus den Wahrscheinlichkeiten je Schritt (CTC: Wiederholungen und Leerschritte fallen weg).
 * @param {ArrayLike<number>} p @param {number} schritte @param {number} klassen
 * @param {{ i: number, z: string }[]} alphabet erlaubte Klassen, Klasse 0 ist „nichts“ @param {Kasten} k
 * @returns {Wort[]}
 */
export function woerterAus(p, schritte, klassen, alphabet, k) {
  /** @type {Wort[]} */ const aus = [];
  /** @type {{ z: string, t: number, s: number }[]} */ let wort = [];
  const co = Math.cos(k.w), si = Math.sin(k.w);
  const fertig = () => {
    if (!wort.length) return;
    const a = Math.max(0, (wort[0].t - 0.3) / schritte) - 0.5, e = Math.min(1, (wort[wort.length - 1].t + 1.3) / schritte) - 0.5, hoch = k.h * 0.36;
    const x0 = k.cx + a * k.b * co, x1 = k.cx + e * k.b * co, y = k.cy + (a + e) / 2 * k.b * si;
    aus.push({ text: wort.map((x) => x.z).join(''), confidence: wort.reduce((s, x) => s + x.s, 0) / wort.length, rect: { left: Math.min(x0, x1), right: Math.max(x0, x1), top: y - hoch, bottom: y + hoch } });
    wort = [];
  };
  for (let t = 0, vor = 0; t < schritte; t++) {
    const ab = t * klassen; let i = 0, z = '', s = p[ab];
    for (const c of alphabet) if (p[ab + c.i] > s) { s = p[ab + c.i]; i = c.i; z = c.z; }
    if (i && i !== vor) { if (z === ' ') fertig(); else wort.push({ z, t, s }); }
    vor = i;
  }
  fertig();
  return aus;
}

/** Wörter zeilenweise als Text. @param {Wort[]} woerter */
export function alsZeilentext(woerter) {
  /** @type {{ m: number, w: Wort[] }[]} */ const zeilen = [];
  for (const w of [...woerter].sort((a, b) => a.rect.top + a.rect.bottom - b.rect.top - b.rect.bottom)) {
    const m = (w.rect.top + w.rect.bottom) / 2, z = zeilen.find((r) => Math.abs(r.m - m) < (w.rect.bottom - w.rect.top) / 2);
    if (z) z.w.push(w); else zeilen.push({ m, w: [w] });
  }
  return zeilen.map((z) => z.w.sort((a, b) => a.rect.left - b.rect.left).map((w) => w.text).join(' ')).join('\n');
}
