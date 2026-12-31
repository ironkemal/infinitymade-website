// @ts-check
/**
 * neuigkeiten.js — lokale, offlinefähige Übersicht „Neuigkeiten“ im Support-Bereich (`#panel-feedback`).
 *
 * Warum (28.12.2026, BuchnerFlow-Abgleich, Phase 3d):
 *   Praxen sehen Änderungen an der Software gebündelt an einem Ort statt nur über Rückfragen.
 *   Die Liste liegt bewusst lokal im Code (On-Prem G8: kein CDN, keine Cloud-Abfrage, offlinefähig).
 *
 * Datenschutz:
 *   In `localStorage` wird ausschließlich die ID des zuletzt gelesenen Eintrags gespeichert —
 *   keine Benutzer-, Praxis- oder Patientendaten.
 */

export const NEUIGKEITEN_SPEICHER = 'praxura_neuigkeiten_gelesen';

/** @typedef {'kalender' | 'dokumentation' | 'berichte' | 'praxis'} NeuigkeitKategorie */
/** @typedef {{ id: string, datum: string, kategorie: NeuigkeitKategorie, titel: string, text: string }} Neuigkeit */

/** @type {Readonly<Record<'alle' | NeuigkeitKategorie, string>>} */
export const NEUIGKEITEN_KATEGORIEN = Object.freeze({
  alle: 'Alle',
  kalender: 'Kalender',
  dokumentation: 'Dokumentation',
  berichte: 'Berichte',
  praxis: 'Praxis & Post',
});

/** Neueste Einträge stehen oben (ID wird zum Merken des Lesestands genutzt). @type {readonly Neuigkeit[]} */
export const NEUIGKEITEN = Object.freeze([
  Object.freeze({
    id: '2026-12-31-dokumentation-ablauf',
    datum: '2026-12-31',
    kategorie: 'dokumentation',
    titel: 'Dokumentation von der Aufnahme bis heute in einem Zug',
    text: 'In Physiotherapie, Ergotherapie und Logopädie steht oben die Aufnahme, darunter jeder Termin. Beim Schreiben setzen Sie mit einem Tippen Abschnitte wie Maßnahmen, Reaktion oder Ziel. Schneller geht es mit „M:“ am Zeilenanfang.',
  }),
  Object.freeze({
    id: '2026-12-31-hilfe-wie-geht-das',
    datum: '2026-12-31',
    kategorie: 'praxis',
    titel: 'Hilfe, die Ihnen den richtigen Knopf zeigt',
    text: 'Tippen Sie oben auf das Fragezeichen und schreiben Sie, was Sie suchen. Praxura führt Sie Schritt für Schritt und markiert den Knopf. Am Handy: Feedback & Support, dann „Wie geht das?“.',
  }),
  Object.freeze({
    id: '2026-12-28-fristen-startseite',
    datum: '2026-12-28',
    kategorie: 'praxis',
    titel: 'Verordnungsfristen auf der Startseite verlässlicher',
    text: 'Eine einzelne unklare Verordnung blendet die übrigen Fristen nicht mehr aus. Entwürfe, Blanko- und LHB/BVB-Verordnungen werden bei der Beginnfrist berücksichtigt.',
  }),
  Object.freeze({
    id: '2026-12-28-kalender-blocker',
    datum: '2026-12-28',
    kategorie: 'kalender',
    titel: 'Kalendereinträge ohne Patient',
    text: 'Teamsitzung, Fahrtzeit und Verwaltung lassen sich direkt im Kalender eintragen. Sie blockieren die Zeit für Patiententermine und erscheinen nicht in der Abrechnung.',
  }),
  Object.freeze({
    id: '2026-12-28-kalender-schnellstatus',
    datum: '2026-12-28',
    kategorie: 'kalender',
    titel: 'Ein-Tipp-Aktionen direkt am Terminblock',
    text: 'Über die drei Punkte am Termin in Tag und Woche öffnen sich Status, Verschieben und Absagen mit einem Klick. Alle Abrechnungsprüfungen bleiben unverändert aktiv.',
  }),
  Object.freeze({
    id: '2026-12-28-diktat-behandlungsdoku',
    datum: '2026-12-28',
    kategorie: 'dokumentation',
    titel: 'Lokales Diktat in der Behandlungsdokumentation',
    text: 'Wenn das lokale Praxura-Diktat auf Ihrer Box aktiv ist, steht das Mikrofon jetzt auch beim neuen Eintrag und beim Sitzungsabschluss bereit. Es werden keine Sprachdaten in die Cloud übertragen.',
  }),
  Object.freeze({
    id: '2026-12-27-therapiebericht-daneben',
    datum: '2026-12-27',
    kategorie: 'berichte',
    titel: 'Therapiebericht mit Dokumentation daneben',
    text: 'Beim Schreiben eines Therapieberichts steht die Behandlungsdokumentation direkt neben dem Textfeld und lässt sich über „Von“ und „Bis“ eingrenzen. Vorhandene Zeilen werden beim Einfügen nicht verdoppelt.',
  }),
  Object.freeze({
    id: '2026-12-27-kalender-rezepte',
    datum: '2026-12-27',
    kategorie: 'kalender',
    titel: 'Zu planende Rezepte direkt im Kalender',
    text: 'Der Knopf „Zu planen“ in der Kalenderleiste zeigt die Zahl offener Verordnungen. Aus Datenschutzgründen bleibt die Liste eingeklappt, bis Sie sie bewusst öffnen.',
  }),
  Object.freeze({
    id: '2026-12-27-mail-vorschau',
    datum: '2026-12-27',
    kategorie: 'praxis',
    titel: 'Übersichtlichere Vorschau bei Mail-Entwürfen',
    text: 'Die Vorschau trennt jetzt Auftrag, freie Termine, Angaben der Praxis und Kontakte klar voneinander, sodass sich der Text vor der Freigabe schneller prüfen lässt.',
  }),
  Object.freeze({
    id: '2026-12-26-woche-zuletzt',
    datum: '2026-12-26',
    kategorie: 'kalender',
    titel: 'Mo–Fr-Wochenansicht und zuletzt geöffnete Patienten',
    text: 'Die Wochenansicht lässt sich zwischen Mo–Fr und Mo–So umschalten (mit Zähler für Wochenendtermine). In der Patientenliste erscheinen zuletzt geöffnete Datensätze für schnellen Zugriff.',
  }),
]);

/** @param {unknown} s */
function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
  }[c] || c));
}

/** @param {string} iso */
export function formatiereDatumDe(iso) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(iso || ''));
  return m ? `${m[3]}.${m[2]}.${m[1]}` : String(iso || '');
}

/** @typedef {Pick<Storage, 'getItem' | 'setItem'> | null | undefined} SpeicherKurz */
/** @param {SpeicherKurz} [storage] */
export function leseGelesenId(storage = globalThis.localStorage) {
  try {
    const wert = storage?.getItem?.(NEUIGKEITEN_SPEICHER);
    return typeof wert === 'string' && wert.trim() ? wert.trim() : '';
  } catch {
    return '';
  }
}

/** @param {string} id @param {SpeicherKurz} [storage] */
export function speichereGelesenId(id, storage = globalThis.localStorage) {
  const sauber = String(id || '').trim();
  if (!sauber) return false;
  try {
    storage?.setItem?.(NEUIGKEITEN_SPEICHER, sauber);
    return true;
  } catch {
    return false;
  }
}

/**
 * Zählt Einträge oberhalb der zuletzt gelesenen ID.
 * Fehlt die ID oder ist sie unbekannt, gelten alle Einträge als ungelesen.
 * @param {readonly Neuigkeit[]} eintraege
 * @param {string} gelesenId
 */
export function zaehleUngelesene(eintraege, gelesenId) {
  const liste = Array.isArray(eintraege) ? eintraege : [];
  if (!liste.length) return 0;
  if (!gelesenId) return liste.length;
  const idx = liste.findIndex((e) => e.id === gelesenId);
  return idx === -1 ? liste.length : idx;
}

/**
 * @param {readonly Neuigkeit[]} eintraege
 * @param {string} [kategorie]
 * @returns {Neuigkeit[]}
 */
export function filtereNeuigkeiten(eintraege, kategorie = 'alle') {
  const liste = Array.isArray(eintraege) ? eintraege : [];
  if (!kategorie || kategorie === 'alle') return [...liste];
  return liste.filter((e) => e.kategorie === kategorie);
}

/**
 * @param {readonly Neuigkeit[]} eintraege
 * @param {{ kategorie?: string, gelesenId?: string }} [opts]
 */
export function neuigkeitenHtml(eintraege = NEUIGKEITEN, { kategorie = 'alle', gelesenId = '' } = {}) {
  const liste = Array.isArray(eintraege) ? eintraege : [];
  const aktiv = Object.hasOwn(NEUIGKEITEN_KATEGORIEN, kategorie) ? kategorie : 'alle';
  const ungelesen = zaehleUngelesene(liste, gelesenId);
  const ungelesenIds = new Set(liste.slice(0, ungelesen).map((e) => e.id));
  const sichtbar = filtereNeuigkeiten(liste, aktiv);

  const filter = Object.entries(NEUIGKEITEN_KATEGORIEN).map(([schluessel, label]) => (
    `<button type="button" class="neu-chip" data-neu-kat="${esc(schluessel)}" aria-pressed="${schluessel === aktiv ? 'true' : 'false'}">${esc(label)}</button>`
  )).join('');

  const karten = sichtbar.length
    ? sichtbar.map((e) => {
      const neu = ungelesenIds.has(e.id);
      const katLabel = NEUIGKEITEN_KATEGORIEN[e.kategorie] || e.kategorie;
      return `<article class="neu-karte${neu ? ' neu-karte--ungelesen' : ''}" data-neu-id="${esc(e.id)}">
        <div class="neu-karte-kopf">
          <span class="neu-datum">${esc(formatiereDatumDe(e.datum))}</span>
          <span class="neu-kat">${esc(katLabel)}</span>
          ${neu ? '<span class="neu-badge">Neu</span>' : ''}
        </div>
        <h4 class="neu-titel">${esc(e.titel)}</h4>
        <p class="neu-text">${esc(e.text)}</p>
      </article>`;
    }).join('')
    : '<p class="neu-leer">Keine Neuigkeiten in dieser Kategorie.</p>';

  return `<div class="neu-kopf">
      <div>
        <h3>Neuigkeiten</h3>
        <p class="neu-unter">Aktuelle Verbesserungen und Änderungen an Praxura — offline verfügbar.</p>
      </div>
      ${ungelesen > 0 ? '<button type="button" class="btn-ghost btn-sm" id="neuAlleGelesenBtn">Alle als gelesen markieren</button>' : ''}
    </div>
    <div class="neu-filter" role="group" aria-label="Kategorien">${filter}</div>
    <div class="neu-liste">${karten}</div>`;
}

/**
 * Montiert die Neuigkeiten-Ansicht in einem Container.
 * @param {HTMLElement | null} container
 * @param {{
 *   eintraege?: readonly Neuigkeit[],
 *   storage?: SpeicherKurz,
 *   onStandGeaendert?: (ungelesen: number) => void,
 * }} [deps]
 */
export function montiereNeuigkeiten(container, {
  eintraege = NEUIGKEITEN,
  storage = globalThis.localStorage,
  onStandGeaendert,
} = {}) {
  if (!container) return null;
  let kategorie = 'alle';
  let gelesenId = leseGelesenId(storage);

  const meldeStand = () => {
    const n = zaehleUngelesene(eintraege, gelesenId);
    onStandGeaendert?.(n);
    return n;
  };

  const zeichne = () => {
    container.innerHTML = neuigkeitenHtml(eintraege, { kategorie, gelesenId });
    meldeStand();
  };

  if (container.dataset.neuMounted !== '1') {
    container.dataset.neuMounted = '1';
    container.addEventListener('click', (ev) => {
      const target = /** @type {HTMLElement | null} */ (ev.target);
      const chip = target?.closest?.('[data-neu-kat]');
      if (chip) {
        kategorie = chip.getAttribute('data-neu-kat') || 'alle';
        zeichne();
        return;
      }
      if (target?.closest?.('#neuAlleGelesenBtn') && eintraege.length) {
        gelesenId = eintraege[0].id;
        speichereGelesenId(gelesenId, storage);
        zeichne();
      }
    });
  }

  zeichne();
  return {
    zeichne,
    ungelesen: () => zaehleUngelesene(eintraege, gelesenId),
  };
}
