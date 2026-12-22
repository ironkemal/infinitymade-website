/**
 * freie-zeiten-wahl.js — bis zu drei freie Zeiten als Kacheln, darunter ein Knopf „Einbuchen: …".
 *
 * Gemeinsam für Termin-Anfragen, Warteliste und Patienten (geteilter Aufbau, 22.12.2026). Hier steht nur
 * Anzeige und Auswahl; welche Zeiten frei sind, liefert `laden` der Seite. Gebucht wird NICHT hier:
 * Der Hauptknopf öffnet die vorhandene Maske mit vorbelegter Zeit, dort laufen alle Prüfungen.
 */
import { esc, kachelnHtml, kachelnLadenHtml } from './geteilte-ansicht.js?v=20261222gc1';

/** @typedef {{ datum: string, zeit: string, passt?: boolean }} FreieZeit */

export const MONATSTAG = (/** @type {string} */ iso) => `${iso.slice(8, 10)}.${iso.slice(5, 7)}.`;
export const TAG_KURZ = (/** @type {string} */ iso) => new Date(`${iso}T12:00:00Z`).toLocaleDateString('de-DE', { weekday: 'short', timeZone: 'UTC' }).replace('.', '');
/** „Di 27.10., 09:20 Uhr" @param {FreieZeit} z */
export const zeitText = (z) => `${TAG_KURZ(z.datum)} ${MONATSTAG(z.datum)}, ${z.zeit} Uhr`;

/**
 * Höchstens drei Kacheln: die beste Zeit zuerst, danach möglichst verschiedene Tage.
 * @param {FreieZeit[]} zeiten
 * @returns {FreieZeit[]}
 */
export function dreiZeiten(zeiten) {
  const wahl = zeiten.slice(0, 1);
  for (const z of zeiten) if (wahl.length < 3 && !wahl.some((w) => w.datum === z.datum)) wahl.push(z);
  for (const z of zeiten) if (wahl.length < 3 && !wahl.includes(z)) wahl.push(z);
  const [erste, ...rest] = wahl;
  return erste ? [erste, ...rest.sort((a, b) => `${a.datum}${a.zeit}`.localeCompare(`${b.datum}${b.zeit}`))] : [];
}

/**
 * Die Seite zeichnet in ihr Detail einen leeren Platz und einen Hauptknopf (`.ga-btn-haupt`, ohne Zeit);
 * dieser Baustein füllt beides, sobald Zeiten da sind.
 *
 * @template {{ id: string }} T
 * @param {object} o
 * @param {string} o.detail   id des Detailbereichs
 * @param {string} o.platz    id des leeren Platzes darin
 * @param {(e: T) => Promise<FreieZeit[]>} o.laden  wirft bei einem Fehler
 * @param {(e: T, drei: FreieZeit[]) => string} o.frage  Überschrift der Kacheln
 * @param {string} o.leer     Satz, wenn nichts frei ist
 * @param {string} [o.verb]   Anfang des Hauptknopfs, dahinter steht die gewählte Zeit
 */
export function zeitenWahl({ detail, platz, laden, frage, leer, verb = 'Einbuchen' }) {
  const el = (/** @type {string} */ id) => document.getElementById(id);
  /** @type {Map<string, FreieZeit[]>} */
  const cache = new Map();
  /** @type {T | null} */
  let eintrag = null;
  let lauf = 0, kachel = 0;
  /** @type {ReturnType<typeof setTimeout> | undefined} */
  let warten;

  const drei = () => (eintrag ? dreiZeiten(cache.get(eintrag.id) || []) : []);

  function markiere() {
    const box = el(detail), z = drei()[kachel], haupt = box?.querySelector('.ga-btn-haupt');
    if (!z || !haupt) return;
    haupt.textContent = `${verb}: ${zeitText(z)}`;
    box?.querySelectorAll('[data-ga-kachel]').forEach((k, i) => k.setAttribute('aria-pressed', String(i === kachel)));
  }

  function zeichne() {
    const ort = el(platz);
    if (!ort || !eintrag) return;
    const wahl = drei();
    if (!wahl.length) { ort.innerHTML = `<p class="ga-unter ga-abstand">${esc(leer)}</p>`; return; }
    ort.innerHTML = kachelnHtml(frage(eintrag, wahl), wahl.map((z) => [`${z.zeit} Uhr`, `${TAG_KURZ(z.datum)} ${MONATSTAG(z.datum)}`]), kachel);
    const haupt = /** @type {HTMLElement | null} */ (el(detail)?.querySelector('.ga-btn-haupt'));
    if (!haupt) return;
    haupt.dataset.gaAkt = 'einbuchen';
    const andere = document.createElement('button');
    andere.type = 'button';
    andere.className = 'ga-btn';
    andere.dataset.gaAkt = 'festlegen';
    andere.textContent = 'Andere Zeit';
    haupt.after(andere);
    markiere();
  }

  /** Erst nach kurzer Ruhe laden, damit Blättern mit den Pfeiltasten keine Abfragen stapelt. */
  function suche() {
    const ort = el(platz), e = eintrag;
    if (!ort || !e) return;
    clearTimeout(warten);
    ort.innerHTML = kachelnLadenHtml('Freie Zeiten werden gesucht …');
    const meiner = ++lauf;
    warten = setTimeout(async () => {
      /** @type {FreieZeit[]} */
      let zeiten = [], fehler = false;
      try { zeiten = await laden(e); } catch (f) { fehler = true; console.warn('[freie-zeiten]', f); }
      // Auch bei A → B → A nur die letzte Suche zeichnen, sonst stehen die Knöpfe doppelt da.
      if (meiner !== lauf) return;
      if (fehler) {
        const jetzt = el(platz);
        if (jetzt) jetzt.innerHTML = '<p class="ga-unter ga-abstand">Freie Zeiten konnten nicht geladen werden. <button type="button" class="ga-link" data-ga-akt="zeiten-neu">Erneut versuchen</button></p>';
        return;
      }
      cache.set(e.id, zeiten);
      zeichne();
    }, 200);
  }

  return {
    /** Nach dem Zeichnen des Details aufrufen. @param {T} e */
    zeige(e) {
      eintrag = e; kachel = 0;
      clearTimeout(warten); lauf++;
      if (cache.has(e.id)) zeichne(); else suche();
    },
    /** Laufende Suche verwerfen (andere Person gewählt, Liste neu geladen). @param {boolean} [auchSpeicher] */
    stoppe(auchSpeicher = false) {
      clearTimeout(warten); lauf++; eintrag = null;
      if (auchSpeicher) cache.clear();
    },
    erneut: suche,
    /** @param {number} i */
    waehle(i) { kachel = i; markiere(); },
    /** Die gedrückte Kachel. @returns {FreieZeit | null} */
    gewaehlt: () => drei()[kachel] || null,
  };
}
