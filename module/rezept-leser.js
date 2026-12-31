// @ts-check
/**
 * rezept-leser.js — Text auf einem Foto lesen: PP-OCRv6 (klein) im Browser, in einem eigenen Worker.
 *
 * Alles läuft auf dem Gerät des Benutzers; das Bild verlässt es nicht, und der Server rechnet nichts.
 * Die Dateien (rund 45 MB) lädt der Browser beim ersten Foto und behält sie danach im Zwischenspeicher.
 * Kann das Gerät den Leser nicht starten, meldet `liesBild` einen Fehler; rezept-text-scan.js nimmt dann Tesseract.
 *
 * @typedef {import('./rezept-zeilen.js').Wort} Wort
 * @typedef {{ text: string, woerter: Wort[], width: number, height: number }} Lesung
 */
// @ts-ignore TS2307: tsc löst Import mit ?v=-Query nicht auf
import { alsZeilentext } from './rezept-zeilen.js?v=20261231b';

/** Stand des Programms: worker.js und leser.js. */
const STAND = '20261231b';
/** Stand der Modelle (45 MB). Sie dürfen ein Jahr im Zwischenspeicher liegen: Wer eine dieser Dateien ändert, ändert auch ihn. */
const MODELLE = '20261230pp1';
/** So lange bleibt der Leser nach dem letzten Bild im Speicher: Oft folgt gleich die nächste Verordnung. */
const RUHE_MS = 60_000;

/** @typedef {{ worker: Worker, offen: Map<number, { gut: (l: any) => void, schlecht: (e: Error) => void }> }} Helfer */
/** @typedef {{ helfer: Helfer[], bereit: Promise<void> }} Leser */
/** @type {Leser | undefined} */ let leser;
/** @type {ReturnType<typeof setTimeout> | undefined} */ let ruhe;
let nummer = 0, laufend = 0;
/** Bilder nacheinander: Die Worker halten nur eines im Speicher. @type {Promise<unknown>} */ let reihe = Promise.resolve();

/** @param {string} name */
async function hole(name) {
  // Nur feste Dateien der eigenen Herkunft.
  const antwort = await fetch(new URL(`../modelle/rezept/${name}?v=${MODELLE}`, import.meta.url), { credentials: 'omit', redirect: 'error', signal: AbortSignal.timeout(90_000) });
  if (!antwort.ok) throw new Error(`Leser: ${name} fehlt`);
  return antwort;
}

/** Steht während des Lesens. Ist es beim Start noch da, hat das Gerät die Seite beim letzten Mal mittendrin beendet. */
const MERKER = 'px-leser-laeuft';
const merke = (/** @type {string | null} */ wert) => { try { if (wert) localStorage.setItem(MERKER, wert); else localStorage.removeItem(MERKER); } catch { /* kein Speicher: dann ohne */ } };
let knapp = (() => { try { return !!localStorage.getItem(MERKER); } catch { return false; } })();

/**
 * Mehrere Worker teilen sich die Zeilen. Schwache Geräte bekommen einen: Jeder braucht 100 bis 250 MB. Telefone bekommen höchstens
 * zwei, und nur einen, wenn dort schon einmal der Speicher ausging. Safari nennt seinen Speicher nicht.
 */
function anzahl() {
  const kerne = navigator.hardwareConcurrency || 1, speicher = /** @type {any} */ (navigator).deviceMemory ?? 4;
  if (kerne < 4 || speicher < 4 || knapp) return 1;
  if (matchMedia('(pointer: coarse)').matches) return 2;
  return kerne >= 8 && speicher >= 8 ? 3 : 2;
}

/** Worker beenden und Speicher freigeben. Offene Aufträge scheitern. */
export function beendeLeser() {
  clearTimeout(ruhe);
  const alt = leser; leser = undefined;
  for (const { worker, offen } of alt?.helfer ?? []) { worker.terminate(); for (const { schlecht } of offen.values()) schlecht(new Error('Leser beendet')); }
}

function starte() {
  if (leser) return leser;
  const helfer = Array.from({ length: anzahl() }, () => ({ worker: new Worker(new URL(`../vendor/rezept-ocr/worker.js?v=${STAND}`, import.meta.url), { type: 'module' }), offen: new Map() }));
  /** @type {Leser} */ const neu = { helfer, bereit: Promise.resolve() };
  const start = helfer.map(({ worker, offen }) => new Promise((/** @type {(v: void) => void} */ gut, schlecht) => {
    worker.onmessage = ({ data }) => {
      if (data.bereit) return gut();
      if (data.nr == null) return schlecht(new Error('Leser startet nicht'));
      const auftrag = offen.get(data.nr); offen.delete(data.nr);
      if (data.fehler) auftrag?.schlecht(new Error('Leser: Bild nicht gelesen')); else auftrag?.gut(data.ergebnis);
    };
    worker.onerror = (e) => { e.preventDefault(); schlecht(new Error('Leser startet nicht')); if (leser === neu) beendeLeser(); };
  }));
  const dateien = Promise.all([hole('ort.wasm').then((a) => a.arrayBuffer()), hole('finden.onnx').then((a) => a.arrayBuffer()),
    hole('lesen.onnx').then((a) => a.arrayBuffer()), hole('zeichen.txt').then((a) => a.text())]);
  neu.bereit = dateien.then(([wasm, finden, lesen, zeichen]) => {
    // Hier bleibt nichts liegen: Der nächste Start holt die Dateien aus dem Zwischenspeicher des Browsers.
    helfer.slice(1).forEach(({ worker }) => worker.postMessage({ art: 'zeilen', laden: { wasm, lesen, zeichen } }));
    helfer[0].worker.postMessage({ art: 'zeilen', laden: { wasm, finden, lesen, zeichen } }, [wasm, finden, lesen]);
    return Promise.all(start);
  }).then(() => undefined);
  start.forEach((s) => s.catch(() => {}));
  neu.bereit.catch(() => { if (leser === neu) beendeLeser(); });
  leser = neu;
  return neu;
}

/** @param {Helfer} h @param {Record<string, any>} auftrag @param {Transferable[]} [mit] @returns {Promise<any>} */
function frage(h, auftrag, mit = []) {
  const nr = ++nummer;
  return new Promise((gut, schlecht) => { h.offen.set(nr, { gut, schlecht }); h.worker.postMessage({ art: 'zeilen', nr, ...auftrag }, mit); });
}

/** Schon laden und starten, während noch fotografiert wird. Bleibt es dabei, gibt sich der Speicher von selbst wieder frei. */
export function waermeLeser() {
  const l = starte(); clearTimeout(ruhe); if (!laufend) ruhe = setTimeout(beendeLeser, 3 * RUHE_MS);
  return l.bereit.catch(() => {});
}

/**
 * @param {{ pixels: ArrayBufferLike, width: number, height: number }} bild RGBA; der Speicher geht an den Worker über
 * @param {number} seite längste Seite, auf der nach Zeilen gesucht wird; 0: das Bild ist genau eine Zeile @param {AbortSignal} [signal]
 * @param {number[][]} [zonen] nur Zeilen lesen, deren Mitte hier liegt: links, oben, rechts, unten als Anteil des Bilds @returns {Promise<Lesung>}
 */
export function liesBild(bild, seite, signal, zonen) { return auftrag(bild, seite, signal, zonen); }

/**
 * Zeilen lesen, deren Ort schon bekannt ist. @param {{ pixels: ArrayBufferLike, width: number, height: number }} bild
 * @param {(import('./rezept-zeilen.js').Kasten & { nur?: string })[]} kaesten `nur`: erlaubte Zeichen als Muster @param {AbortSignal} [signal]
 * @returns {Promise<Wort[][]>} je Kasten seine Wörter
 */
export async function liesZeilen(bild, kaesten, signal) {
  const { woerter } = await auftrag(bild, kaesten.map((k, nr) => ({ ...k, nr })), signal);
  return kaesten.map((_, nr) => woerter.filter((w) => /** @type {any} */ (w).zeile === nr));
}

/** @param {{ pixels: ArrayBufferLike, width: number, height: number }} bild @param {number | any[]} seite @param {AbortSignal} [signal] @param {number[][]} [zonen] @returns {Promise<Lesung>} */
function auftrag({ pixels, width, height }, seite, signal, zonen) {
  laufend++; clearTimeout(ruhe); merke('1');
  const lauf = reihe.then(async () => {
    signal?.throwIfAborted();
    const l = starte(), [erster, ...weitere] = l.helfer, ende = new AbortController();
    const abbruch = new Promise((_, schlecht) => {
      signal?.addEventListener('abort', () => schlecht(signal.reason), { once: true, signal: ende.signal });
    });
    abbruch.catch(() => {});
    /** @template T @param {Promise<T>} p @returns {Promise<T>} */
    const oder = (p) => /** @type {Promise<T>} */ (Promise.race([p, abbruch]));
    /** @type {ReturnType<typeof setTimeout> | undefined} */ let zeit;
    try {
      await oder(l.bereit);
      zeit = setTimeout(() => { if (leser === l) beendeLeser(); }, 60_000);
      const bild = { width, height };
      if (!seite) {
        const woerter = await oder(frage(erster, { ...bild, pixels, lesen: [{ cx: width / 2, cy: height / 2, b: width, h: height, w: 0 }] }, [/** @type {ArrayBuffer} */ (pixels)]));
        return { text: alsZeilentext(woerter), woerter, width, height };
      }
      const kopien = weitere.map(() => pixels.slice(0));
      /** @type {import('./rezept-zeilen.js').Kasten[]} */ let kaesten = Array.isArray(seite) ? seite : await oder(frage(erster, { ...bild, pixels, finden: seite }, [/** @type {ArrayBuffer} */ (pixels)]));
      // Lesen kostet je Zeile, Finden nur einmal: Was in keiner gefragten Zone liegt, bleibt ungelesen.
      if (zonen) kaesten = kaesten.filter((k) => zonen.some(([x0, y0, x1, y1]) => k.cx > x0 * width && k.cx < x1 * width && k.cy > y0 * height && k.cy < y1 * height));
      // Die Arbeit wächst mit der Länge der Zeile: die längsten zuerst, jeweils an den mit der wenigsten Arbeit.
      const stapel = l.helfer.map(() => ({ last: 0, liste: /** @type {typeof kaesten} */ ([]) }));
      for (const k of kaesten.sort((a, b) => b.b / b.h - a.b / a.h)) { const s = stapel.reduce((a, b) => (b.last < a.last ? b : a)); s.liste.push(k); s.last += k.b / k.h; }
      const teile = await oder(Promise.all(l.helfer.map((h, i) => (i ? frage(h, { ...bild, pixels: kopien[i - 1], lesen: stapel[i].liste }, [/** @type {ArrayBuffer} */ (kopien[i - 1])]) : (Array.isArray(seite) ? frage(h, { ...bild, pixels, lesen: stapel[0].liste }, [/** @type {ArrayBuffer} */ (pixels)]) : frage(h, { lesen: stapel[0].liste }))))));
      const woerter = teile.flat();
      return { text: alsZeilentext(woerter), woerter, width, height };
    } catch (e) {
      // Abgebrochen: Der laufende Auftrag würde den nächsten aufhalten.
      if (signal?.aborted && leser === l) beendeLeser();
      throw e;
    } finally { clearTimeout(zeit); ende.abort(); }
  }).finally(() => { if (!--laufend) merke(null); if (!laufend && leser) ruhe = setTimeout(beendeLeser, RUHE_MS); });
  reihe = lauf.catch(() => {});
  return lauf;
}
