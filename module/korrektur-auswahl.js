/**
 * Korrekturrechnung (VKZ 04): Auswahl der gekürzten Termine bei Teilabsetzung, Hinweise, Heilbarkeit und Fristen.
 *
 * Die Seite wählt nur Zeilennummern und Mengen; Preise, Zuzahlung und die Prüfung der Summe macht der Server
 * (`POST /abrechnung/korrektur`). Die Summe hier ist eine Anzeige.
 */
import { fmtEur } from './geld.js?v=20260909';

/** @param {unknown} s */
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c] || c));
const cent = (/** @type {any} */ n) => Math.round(Number(n) * 100);
const datum = (/** @type {string} */ d) => d.split('-').reverse().join('.');

/**
 * Was sich nach einer Absetzung noch berichtigen lässt. Belegt nur für Logopädie
 * (Anlage 3a/3b Ziffer 4, plan-gkv302 18.1 a); für die anderen Bereiche steht hier bewusst nichts.
 */
export const HEILBARKEIT = {
  stimme: {
    nachher: ['Einheiten', 'Heilmittel, Minuten, Einzel oder Gruppe', 'Doppelbehandlung (Unterschrift Ärztin, Arzt, Zahnärztin oder Zahnarzt)', 'Frequenz',
      'Leitsymptomatik', 'Behandlungsdatum, Leistungen, Initialen', 'Abbruch der Behandlung', 'Rechnungsdaten oder IK', 'Stempel und Unterschrift der Praxis',
      'Betriebsstättennummer (nur durch die Arztpraxis)'],
    vorher: ['Übrige Angaben zur Person', 'Hausbesuch', 'Therapiebericht', 'Diagnosegruppe oder Indikationsschlüssel', 'Diagnose',
      'Arztstempel und -unterschrift', 'Unterschrift der versicherten Person'],
  },
};

/** @param {Array<{ therapie_bereich?: string }>} zeilen */
function heilbarkeitHtml(zeilen) {
  if (!zeilen.some(z => z.therapie_bereich === 'stimme' || z.therapie_bereich === 'logo')) return '';
  const { nachher, vorher } = HEILBARKEIT.stimme;
  const optionen = (/** @type {string} */ titel, /** @type {string[]} */ liste, /** @type {string} */ art) =>
    `<optgroup label="${titel}">${liste.map(t => `<option value="${art}">${esc(t)}</option>`).join('')}</optgroup>`;
  return `<label class="ab-kor-feld">Was hat die Kasse beanstandet? (Logopädie)
      <select id="abKorBeanstandung" class="ab-kor-eingabe">
        <option value="">Bitte wählen …</option>
        ${optionen('Nachträglich heilbar (einmal)', nachher, 'nachher')}
        ${optionen('Nur vor der Einreichung heilbar', vorher, 'vorher')}
      </select>
    </label>
    <p id="abKorHeilbar" class="ab-kor-hinweis" role="status"></p>`;
}

/** Die 3 Monate für die Berichtigung sind belegt für Logopädie und Physio (Anlage 3a) und Podologie (Anlage 3), nicht für Ergo. */
const DREI_MONATE = ['stimme', 'logo', 'physio', 'podo'];

/** @param {Array<{ therapie_bereich?: string }>} zeilen */
function fristText(zeilen) {
  const belegt = zeilen.map(z => DREI_MONATE.includes(String(z.therapie_bereich)));
  const saetze = [];
  if (belegt.includes(true)) saetze.push('Berichtigung der Verordnung: 3 Monate, nur einmal.');
  if (belegt.includes(false)) saetze.push(`${belegt.includes(true) ? 'Ergotherapie: ' : ''}Frist im Schreiben der Kasse beachten.`);
  return `${saetze.join(' ')} Widerspruch: 9 Monate ab Bekanntgabe, in Textform. Rechnen Sie ab dem Schreiben der Kasse.`;
}

/**
 * Die Hinweise über der Auswahl.
 * @param {Array<{ therapie_bereich?: string }>} zeilen
 */
export function korrekturHinweiseHtml(zeilen) {
  return `
    <p class="ab-kor-text"><strong>Hat die Kasse gekürzt?</strong> Dann hier die gekürzten Termine wählen. Haben Sie selbst etwas
      vergessen oder zu wenig berechnet, ist das eine Nachforderung und gehört nicht in diese Korrektur.
      Dafür gibt es darunter „Vergessene Leistung nachfordern“ (VKZ 02).</p>
    <p class="ab-kor-text"><strong>Urbeleg beilegen:</strong> Zur Korrektur gehört ein Beleg: die berichtigte Verordnung (Original oder Kopie), ein Fax der Arztpraxis oder die nachgeholte Unterschrift.</p>
    <p class="ab-kor-text">${fristText(zeilen)}</p>
    ${heilbarkeitHtml(zeilen)}`;
}

/** Unter einer Zeile mit Teilabsetzung: hier erscheinen nach dem Anhaken die Termine der eingereichten Datei. @param {{ id: string, absetzung_eur?: any }} z */
export const terminWahlHtml = (z) => `<div class="ab-kor-termine" data-termine="${esc(z.id)}" data-abgesetzt="${esc(z.absetzung_eur)}" hidden></div>`;

/** Der Haken für den höheren Preis, nur wenn es eine Teilabsetzung gibt. */
export const hoehererPreisHtml = () => `<label class="ab-kor-zeile"><input type="checkbox" id="abKorHoeher">
  <span>Der richtige Preis ist höher als der berechnete. Ich habe die Verordnung berichtigt.</span></label>`;

/** @param {HTMLElement} box @param {any[]} positionen */
function zeichneTermine(box, positionen) {
  const id = box.dataset.termine;
  box.innerHTML = `<p class="ab-kor-leise">Welche Termine hat die Kasse nicht bezahlt?</p>
    ${positionen.map(p => `<div class="ab-kor-position">
      <label class="ab-kor-zeile"><input type="checkbox" class="ab-kor-termin" value="${p.i}" data-netto="${cent(p.einzelbetrag) - cent(p.zuzahlung)}" data-anzahl="${p.anzahl}">
        <span>${esc(datum(p.datum))} · Position ${esc(p.positionsnummer)} · ${esc(fmtEur((cent(p.einzelbetrag) - cent(p.zuzahlung)) / 100))} Kassenanteil${p.anzahl > 1 ? ' je Einheit' : ''}</span></label>
      ${p.anzahl > 1 && Number.isInteger(p.anzahl) ? `<select class="ab-kor-menge ab-kor-eingabe" aria-label="Gekürzte Einheiten am ${esc(datum(p.datum))}">
        ${Array.from({ length: p.anzahl }, (_, k) => p.anzahl - k).map(n => `<option value="${n}">${n} Einheit${n > 1 ? 'en' : ''}</option>`).join('')}</select>` : ''}
    </div>`).join('')}
    <p class="ab-kor-summe" data-summe="${esc(id)}" role="status"></p>`;
  zeigeSumme(box);
}

/** @param {HTMLElement} box */
function gewaehlteTermine(box) {
  return [...box.querySelectorAll('.ab-kor-termin:checked')].map((el) => {
    const cb = /** @type {HTMLInputElement} */ (el);
    const menge = /** @type {HTMLSelectElement | null} */ (cb.closest('.ab-kor-position')?.querySelector('.ab-kor-menge'));
    return { i: Number(cb.value), anzahl: Number(menge?.value || cb.dataset.anzahl), netto: Number(cb.dataset.netto) };
  });
}

/** @param {HTMLElement} box */
function zeigeSumme(box) {
  const el = box.querySelector('.ab-kor-summe');
  if (!el) return;
  const summe = gewaehlteTermine(box).reduce((a, t) => a + Math.round(t.netto * t.anzahl), 0);
  el.textContent = `Ausgewählt ${fmtEur(summe / 100)} von ${fmtEur(Number(box.dataset.abgesetzt))} abgesetzt`;
}

/**
 * Lädt beim Anhaken die Termine einer teilabgesetzten Zeile. Ein Ladefehler steht an der Zeile, mit neuem Versuch.
 * @param {HTMLElement} wurzel @param {(zeilenId: string) => Promise<{ positionen: any[] }>} holePositionen
 */
export function verdrahteAuswahl(wurzel, holePositionen) {
  const lade = async (/** @type {HTMLElement} */ box) => {
    box.dataset.stand = 'laedt';
    box.innerHTML = '<p class="ab-kor-leise" role="status">Termine werden geladen …</p>';
    try {
      const { positionen } = await holePositionen(String(box.dataset.termine));
      box.dataset.stand = 'da';
      zeichneTermine(box, positionen);
    } catch (e) {
      console.error('[korrektur-auswahl]', e);
      box.dataset.stand = '';
      box.innerHTML = `<p class="ab-kor-fehler" role="alert">Die Termine konnten nicht geladen werden: ${esc(/** @type {Error} */ (e).message)}</p>
        <button type="button" class="btn-ghost btn-sm" data-termine-neu>Erneut versuchen</button>`;
      box.querySelector('[data-termine-neu]')?.addEventListener('click', () => lade(box));
    }
  };
  wurzel.addEventListener('change', (ev) => {
    const el = /** @type {HTMLInputElement} */ (ev.target);
    if (el.classList.contains('ab-kor-check')) {
      const box = /** @type {HTMLElement | null} */ (wurzel.querySelector(`[data-termine="${CSS.escape(el.dataset.id || '')}"]`));
      if (!box) return;
      box.hidden = !el.checked;
      if (el.checked && !box.dataset.stand) lade(box);
    } else if (el.classList.contains('ab-kor-termin') || el.classList.contains('ab-kor-menge')) {
      const box = /** @type {HTMLElement | null} */ (el.closest('.ab-kor-termine'));
      if (box) zeigeSumme(box);
    } else if (el.id === 'abKorBeanstandung') {
      const ziel = wurzel.querySelector('#abKorHeilbar');
      if (ziel) {
        ziel.textContent = el.value === 'vorher' ? 'Das lässt sich nach der Einreichung nicht mehr heilen. Eine Berichtigung hilft hier nicht. War die Kürzung falsch, bleibt der Widerspruch.'
          : el.value === 'nachher' ? 'Das lässt sich einmal berichtigen. Berichtigen Sie zuerst die Verordnung, dann erstellen Sie die Korrektur.' : '';
      }
    }
  });
}

/**
 * Die Angaben für `POST /abrechnung/korrektur`.
 * @param {HTMLElement} wurzel @param {string[]} zeilenIds
 * @returns {{ auswahl: Record<string, Array<{ i: number, anzahl: number }>>, hoehererPreis: boolean, fehlt: string }}
 */
export function leseAuswahl(wurzel, zeilenIds) {
  /** @type {Record<string, Array<{ i: number, anzahl: number }>>} */
  const auswahl = {};
  let fehlt = '';
  for (const id of zeilenIds) {
    const box = /** @type {HTMLElement | null} */ (wurzel.querySelector(`[data-termine="${CSS.escape(id)}"]`));
    if (!box) continue;
    const termine = gewaehlteTermine(box).map(({ i, anzahl }) => ({ i, anzahl }));
    if (!termine.length) fehlt = 'Bitte bei jedem teilabgesetzten Beleg die gekürzten Termine wählen.';
    auswahl[id] = termine;
  }
  const hoeher = /** @type {HTMLInputElement | null} */ (wurzel.querySelector('#abKorHoeher'));
  return { auswahl, hoehererPreis: !!hoeher?.checked, fehlt };
}
