// @ts-check
/**
 * barcode-feld.js — sucht auf dem Foto eines ganzen Blatts die Stelle, an der ein 2D-Barcode (PDF417) steht.
 *
 * Der Leser (vendor/zxing.js) findet einen kleinen Barcode auf einer ganzen Seite oft nicht (26.12.2026 gemessen:
 * 45 mm breit auf einem 12-MP-Foto nie). Schneidet man das Feld aus und vergrößert es, liest er ihn. Dieses Modul
 * liefert nur die Stelle; gelesen und geprüft wird in module/rezept-barcode-scan.js.
 *
 * Merkmal: Nirgends auf dem Blatt wechseln hell und dunkel waagerecht so dicht UND so gleichmäßig wie im Barcode.
 * Textzeilen haben Lücken dazwischen.
 */

/** @typedef {{ x: number, y: number, b: number, h: number, hoch: boolean }} Feld  Anteile 0..1, `hoch`: Barcode steht senkrecht */

const RASTER = 8;

/**
 * @param {Uint8ClampedArray} rgba @param {number} breite @param {number} hoehe
 * @returns {Feld[]} beste Stelle zuerst, höchstens vier
 */
export function findeBarcodeFelder(rgba, breite, hoehe) {
  const g = new Int16Array(breite * hoehe);
  for (let i = 0, j = 0; j < g.length; i += 4, j++) g[j] = (rgba[i] + 2 * rgba[i + 1] + rgba[i + 2]) >> 2;
  const sb = Math.floor(breite / RASTER), sh = Math.floor(hoehe / RASTER);
  /** @type {Feld[]} */ const treffer = [];
  for (const hoch of [false, true]) {
    const dicht = new Float32Array(sb * sh), schritt = hoch ? breite : 1;
    for (let zy = 0; zy < sh; zy++) {
      for (let zx = 0; zx < sb; zx++) {
        let summe = 0, schwach = Infinity;
        // Je Zeile zählen und die schwächste Hälfte doppelt werten: Zeilenabstände im Text fallen so heraus.
        for (let halb = 0; halb < 2; halb++) {
          let teil = 0;
          for (let y = 0; y < RASTER / 2; y++) {
            let p = (zy * RASTER + halb * RASTER / 2 + y) * breite + zx * RASTER;
            for (let x = 0; x < RASTER; x++, p++) { const d = g[p + schritt] - g[p]; if (d === d) teil += d < 0 ? -d : d; }
          }
          summe += teil; if (teil < schwach) schwach = teil;
        }
        dicht[zy * sb + zx] = summe / 2 + schwach;
      }
    }
    // Mittel über ein Fenster in Barcodegröße (rund 6 x 3 Kästchen), quer oder hochkant.
    const fx = hoch ? 2 : 4, fy = hoch ? 4 : 2, glatt = new Float32Array(sb * sh);
    let spitze = 0;
    for (let y = 0; y < sh; y++) {
      for (let x = 0; x < sb; x++) {
        let s = 0;
        for (let dy = -fy; dy <= fy; dy++) for (let dx = -fx; dx <= fx; dx++) { const xx = x + dx, yy = y + dy; if (xx >= 0 && yy >= 0 && xx < sb && yy < sh) s += dicht[yy * sb + xx]; }
        s /= (2 * fx + 1) * (2 * fy + 1);
        glatt[y * sb + x] = s; if (s > spitze) spitze = s;
      }
    }
    if (spitze <= 0) continue;
    const gesehen = new Uint8Array(sb * sh);
    for (let start = 0; start < glatt.length; start++) {
      if (gesehen[start] || glatt[start] < spitze * 0.55) continue;
      const stapel = [start]; gesehen[start] = 1;
      let x0 = sb, x1 = 0, y0 = sh, y1 = 0, hoechst = 0;
      while (stapel.length) {
        const p = /** @type {number} */ (stapel.pop()), x = p % sb, y = (p - x) / sb;
        x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); hoechst = Math.max(hoechst, glatt[p]);
        for (const q of [x > 0 ? p - 1 : -1, x < sb - 1 ? p + 1 : -1, p - sb, p + sb]) if (q >= 0 && q < glatt.length && !gesehen[q] && glatt[q] >= spitze * 0.55) { gesehen[q] = 1; stapel.push(q); }
      }
      // Ruhezone und Unschärfe: großzügig aufweiten, ein zu enges Feld wäre unlesbar.
      const mx = hoch ? 2 : 4, my = hoch ? 4 : 2;
      x0 = Math.max(0, x0 - mx); y0 = Math.max(0, y0 - my); x1 = Math.min(sb - 1, x1 + mx); y1 = Math.min(sh - 1, y1 + my);
      treffer.push({ x: x0 / sb, y: y0 / sh, b: (x1 - x0 + 1) / sb, h: (y1 - y0 + 1) / sh, hoch, /** @ts-ignore */ wert: hoechst });
    }
  }
  return treffer.sort((a, b) => /** @type {any} */ (b).wert - /** @type {any} */ (a).wert).slice(0, 4);
}
