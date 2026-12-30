// @ts-check
/**
 * blatt-rand.js — den Blattrand auf dem Foto von Hand setzen (Kemal 30.12.2026).
 *
 * Meist findet das Programm das Blatt selbst (module/blatt-erkennung.js). Liegt es daneben, zieht man hier vier Ecken auf
 * die Blattecken. Eine Lupe zeigt beim Ziehen, was der Finger verdeckt; mit der Tastatur bewegen die Pfeiltasten eine Ecke.
 */
// @ts-ignore TS2307: tsc löst Import mit ?v=-Query nicht auf
import { flaeche, ordneEcken } from './blatt-erkennung.js?v=20261226ks1';

/** @typedef {import('./blatt-erkennung.js').Punkt} Punkt @typedef {import('./blatt-erkennung.js').Ecken} Ecken */

const NS = 'http://www.w3.org/2000/svg';
const NAMEN = ['oben links', 'oben rechts', 'unten rechts', 'unten links'];
const LUPE = 116;

/** Ein brauchbares Viereck: nicht verdreht, nicht eingeknickt, nicht winzig. @param {Punkt[]} e @param {number} b @param {number} h */
export function randGueltig(e, b, h) {
  if (e.length !== 4 || flaeche(e) < 0.04 * b * h) return false;
  const seiten = e.map((p, i) => { const q = e[(i + 1) % 4], r = e[(i + 2) % 4]; return (q.x - p.x) * (r.y - q.y) - (q.y - p.y) * (r.x - q.x); });
  return seiten.every((s) => s > 0) || seiten.every((s) => s < 0);
}

/**
 * @param {HTMLElement} host Fläche, in der das Foto liegt
 * @param {HTMLCanvasElement} foto wird nur gelesen
 * @param {Ecken} start
 * @param {(gueltig: boolean) => void} [geaendert] nach jeder Bewegung
 * @returns {{ ecken: () => Ecken | null, ganz: () => void, entferne: () => void }} `ecken()` ist `null`, solange das Viereck nicht stimmt
 */
export function montiereRand(host, foto, start, geaendert) {
  const { width: b, height: h } = foto, f = Math.min(1, 2000 / Math.max(b, h));
  const klein = document.createElement('canvas');
  klein.width = Math.round(b * f); klein.height = Math.round(h * f);
  const kc = klein.getContext('2d');
  if (kc) { kc.imageSmoothingQuality = 'high'; kc.drawImage(foto, 0, 0, klein.width, klein.height); }
  klein.className = 'px-kam-randbild'; klein.setAttribute('aria-hidden', 'true');
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('class', 'px-kam-rand'); svg.setAttribute('viewBox', `0 0 ${b} ${h}`);
  const lupe = document.createElement('canvas'); lupe.className = 'px-kam-lupe'; lupe.width = lupe.height = LUPE * 2; lupe.hidden = true; lupe.setAttribute('aria-hidden', 'true');
  const e = start.map((p) => ({ x: Math.min(b, Math.max(0, p.x)), y: Math.min(h, Math.max(0, p.y)) }));
  const dunkel = document.createElementNS(NS, 'path'), linie = document.createElementNS(NS, 'polygon');
  dunkel.setAttribute('class', 'px-kam-rand-aussen'); dunkel.setAttribute('fill-rule', 'evenodd');
  const griffe = NAMEN.map((name, i) => {
    const g = document.createElementNS(NS, 'g');
    g.setAttribute('tabindex', '0'); g.setAttribute('role', 'button'); g.setAttribute('aria-label', `Ecke ${name}, mit den Pfeiltasten verschieben`);
    g.dataset.ecke = String(i);
    for (const k of ['px-kam-griff-flaeche', 'px-kam-griff']) { const c = document.createElementNS(NS, 'circle'); c.setAttribute('class', k); g.append(c); }
    return g;
  });
  svg.append(dunkel, linie, ...griffe);
  host.append(klein, svg, lupe);

  function zeichne() {
    const punkte = e.map((p) => `${Math.round(p.x)},${Math.round(p.y)}`);
    linie.setAttribute('points', punkte.join(' '));
    dunkel.setAttribute('d', `M0 0H${b}V${h}H0ZM${punkte.join('L')}Z`);
    svg.toggleAttribute('data-ungueltig', !randGueltig(e, b, h));
    // Griffe bleiben auf jedem Bildschirm gleich groß.
    const eins = 1 / (svg.getScreenCTM()?.a || 1);
    griffe.forEach((g, i) => {
      g.setAttribute('transform', `translate(${e[i].x} ${e[i].y})`);
      g.children[0].setAttribute('r', String(26 * eins)); g.children[1].setAttribute('r', String(11 * eins));
    });
  }
  function zeigeLupe(/** @type {number} */ i) {
    const ctx = lupe.getContext('2d'); if (!ctx) return;
    const weit = 0.09 * Math.max(klein.width, klein.height), g = lupe.width;
    ctx.fillStyle = '#0b0f17'; ctx.fillRect(0, 0, g, g);
    ctx.drawImage(klein, e[i].x * f - weit / 2, e[i].y * f - weit / 2, weit, weit, 0, 0, g, g);
    ctx.strokeStyle = '#4ade80'; ctx.lineWidth = 4; ctx.beginPath();
    for (const n of [(i + 3) % 4, (i + 1) % 4]) { ctx.moveTo(g / 2, g / 2); ctx.lineTo(g / 2 + (e[n].x - e[i].x) * f / weit * g, g / 2 + (e[n].y - e[i].y) * f / weit * g); }
    ctx.stroke();
    // Immer auf der anderen Seite als der Finger.
    lupe.dataset.seite = e[i].x < b / 2 ? 'rechts' : 'links';
    lupe.hidden = false;
  }
  const setze = (/** @type {number} */ i, /** @type {number} */ x, /** @type {number} */ y) => { e[i] = { x: Math.min(b, Math.max(0, x)), y: Math.min(h, Math.max(0, y)) }; zeichne(); geaendert?.(randGueltig(e, b, h)); };

  griffe.forEach((g, i) => {
    /** @type {{ x: number, y: number } | null} */ let versatz = null;
    const punkt = (/** @type {PointerEvent} */ ev) => { const m = svg.getScreenCTM(); return m ? new DOMPoint(ev.clientX, ev.clientY).matrixTransform(m.inverse()) : null; };
    g.addEventListener('pointerdown', (ev) => {
      const p = punkt(ev); if (!p) return;
      ev.preventDefault(); g.setPointerCapture(ev.pointerId); g.focus({ preventScroll: true });
      versatz = { x: e[i].x - p.x, y: e[i].y - p.y }; g.setAttribute('data-zieht', ''); zeigeLupe(i);
    });
    g.addEventListener('pointermove', (ev) => { const p = versatz && punkt(ev); if (p && versatz) { setze(i, p.x + versatz.x, p.y + versatz.y); zeigeLupe(i); } });
    for (const ende of ['pointerup', 'pointercancel', 'lostpointercapture']) g.addEventListener(ende, () => { versatz = null; g.removeAttribute('data-zieht'); lupe.hidden = true; });
    g.addEventListener('keydown', (ev) => {
      const weg = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[ev.key];
      if (!weg) return;
      ev.preventDefault(); const s = Math.max(b, h) * (ev.shiftKey ? 0.02 : 0.004); setze(i, e[i].x + weg[0] * s, e[i].y + weg[1] * s);
    });
  });
  const beobachter = new ResizeObserver(zeichne); beobachter.observe(host);
  zeichne();
  return {
    ecken: () => (randGueltig(e, b, h) ? ordneEcken(e) : null),
    ganz: () => { [[0, 0], [b, 0], [b, h], [0, h]].forEach(([x, y], i) => { e[i] = { x, y }; }); zeichne(); },
    entferne: () => { beobachter.disconnect(); klein.width = klein.height = 0; klein.remove(); svg.remove(); lupe.remove(); },
  };
}
