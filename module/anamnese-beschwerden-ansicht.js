/**
 * anamnese-beschwerden-ansicht.js — HTML der Beschwerden im Anamnese-Panel und Lesen des Bogens.
 * Regeln und Speichern: anamnese-beschwerden.js. Ablauf und Zustand: anamnese.js.
 * Links die Auswahl (Beschwerden + allgemeine Angaben), rechts die Details der Auswahl.
 */

import { fb } from './fachbereich-begriffe.js?v=20261229e13';
import {
  FELDER, FELD_LABEL, VERLAEUFE, REGION_AUSWAHL, SEITEN, SONSTIGE, sortiere, zustand, titel, findeGleiche, MAX_BESCHWERDE_REZEPT_SITZUNGEN,
} from './anamnese-beschwerden.js?v=20261229e13';
import { alsISODatum, datumDe } from './datum.js?v=20261001a';

export const ALLGEMEIN = 'allgemein';

const punkt = (id, auswahl, name, zusatz, esc) =>
  `<button type="button" class="ga-e anam-punkt" data-anam-auswahl="${esc(id)}" aria-pressed="${id === auswahl}">
    <span class="ga-e-name anam-punkt-name">${esc(name)}</span><span class="ga-e-unten">${esc(zusatz)}</span></button>`;

/**
 * Linke Spalte. Allergien und Medikamente stehen immer sichtbar dabei, egal welche Beschwerde offen ist.
 * `fehler`: Stand unbekannt — keine Liste, kein „Neue Beschwerde", aber die allgemeinen Angaben bleiben.
 */
export function auswahlHtml({ liste, auswahl, row, fehler = false, esc }) {
  const zeile = (b) => {
    const z = zustand(b); const n = z.angaben.length;
    const doppelt = z.region && z.status === 'aktiv' && findeGleiche(liste.filter((x) => zustand(x).status === 'aktiv'), z, b.id);
    return punkt(b.id, auswahl, titel(b), [z.neueste ? `${b.nurLesen ? 'Stand ' : ''}${datumDe(z.neueste.datum)}` : '',
      b.nurLesen ? 'nur Ansicht' : `${n} ${n === 1 ? 'Eintrag' : 'Einträge'}`, z.ungeprueft ? 'ungeprüft' : '', doppelt ? 'doppelt angelegt' : ''].filter(Boolean).join(' · '), esc);
  };
  const sortiert = sortiere(liste);
  const offen = sortiert.filter((b) => zustand(b).status === 'aktiv');
  const alte = sortiert.filter((b) => zustand(b).status !== 'aktiv');
  const beschwerden = fehler
    ? '<p class="anam-hinweis is-fehler">Beschwerden konnten nicht geladen werden. Es kann hier gerade nichts gespeichert werden.</p><button type="button" class="ga-btn anam-voll" data-anam-be="neuladen">Erneut laden</button>'
    : `${offen.length ? `<div class="anam-punkte">${offen.map(zeile).join('')}</div>` : '<p class="anam-hinweis">Noch keine aktive Beschwerde.</p>'}
    ${alte.length ? `<details class="anam-alle"${alte.some((b) => b.id === auswahl) ? ' open' : ''}><summary>Abgeschlossen (${alte.length})</summary><div class="anam-punkte">${alte.map(zeile).join('')}</div></details>` : ''}
    <button type="button" class="ga-btn anam-voll" data-anam-be="neu">Neue Beschwerde</button>`;
  return `<h3 class="ga-info">Beschwerden</h3>${beschwerden}
    <h3 class="ga-info ga-info--trenner">Für alle Beschwerden</h3>
    ${punkt(ALLGEMEIN, auswahl, 'Allgemeine Angaben', row ? `Aufnahme am ${datumDe(row.aufnahmedatum || row.created_at, '—')}${row.geprueft_am ? '' : ' · ungeprüft'}` : 'noch nicht erfasst', esc)}
    <dl class="anam-kurz anam-schmal">
      <div><dt>Allergien</dt><dd>${esc(row?.allergien || 'nicht erfasst')}</dd></div>
      <div><dt>Medikamente</dt><dd>${esc(row?.medikamente || 'nicht erfasst')}</dd></div>
    </dl>`;
}

const alleAngaben = (b) => { const z = zustand(b); return [...z.angaben, ...z.berichtigt]; };
export const findeEintrag = (b, eintragId) => alleAngaben(b).find((e) => e.id === eintragId) || zustand(b).neueste;

/** Eintragsdatum und Erfassung getrennt (§ 630f BGB); Person und Zeit der Erfassung setzt der Server. */
export function herkunft(e, name = '') {
  const erfasst = alsISODatum(e.created_at);
  return [`Datum ${datumDe(e.datum, '—')}`, e.quelle === 'kiosk' ? 'vom Patienten (Kiosk)' : 'Praxis',
    `erfasst am ${datumDe(erfasst, '—')}${name ? ` von ${name}` : ''}${erfasst && e.datum < erfasst ? ' (Nachtrag)' : ''}`,
    e.geprueft_am ? `geprüft am ${datumDe(e.geprueft_am)}` : 'ungeprüft'].join(' · ');
}

/** Rechte Spalte: eine Beschwerde mit ihren Daten; der gewählte Eintrag ist nur zur Ansicht. */
export function detailHtml({ b, eintragId, esc }) {
  const z = zustand(b);
  const gezeigt = findeEintrag(b, eintragId);
  const berichtigt = !!gezeigt && z.berichtigt.some((e) => e.id === gezeigt.id);
  const knopf = (e, zusatz) => `<button type="button" class="anam-tag" data-anam-eintrag="${esc(e.id)}" aria-pressed="${e.id === gezeigt?.id}">
    <span class="anam-tag-datum">${esc(datumDe(e.datum, 'ohne Datum'))}</span>${zusatz ? `<span class="anam-tag-zusatz">${esc(zusatz)}</span>` : ''}</button>`;
  const aktion = (art, text, haupt) => `<button type="button" class="${haupt ? 'btn-primary' : 'btn-ghost'}" data-anam-be="${art}">${text}</button>`;
  const hinweis = b.nurLesen ? 'Angaben aus früheren Anamnesen, nur zur Ansicht. Zum Berichtigen oder Ergänzen eine neue Beschwerde anlegen und diese hier abschließen.'
    : z.region ? '' : 'Noch keiner Körperregion zugeordnet.';
  return `<div class="anam-detail-kopf"><h3 class="anam-stand-titel">${esc(titel(b))}</h3>${z.status === 'aktiv' ? '' : '<span class="anam-tag-zusatz">abgeschlossen</span>'}</div>
    ${hinweis ? `<p class="anam-hinweis">${hinweis}</p>` : ''}
    ${gezeigt ? `<div class="anam-tage" role="group" aria-label="Einträge nach Datum">${z.angaben.map((e, i) =>
    knopf(e, [i === 0 ? 'neuester' : '', e.geprueft_am ? '' : 'ungeprüft'].filter(Boolean).join(' · '))).join('')}${z.berichtigt.map((e) => knopf(e, b.nurLesen ? 'frühere Fassung' : 'berichtigt')).join('')}</div>
      ${berichtigt ? `<p class="anam-hinweis">${b.nurLesen ? 'Frühere Fassung, sie gilt nicht mehr.' : 'Dieser Eintrag wurde berichtigt und gilt nicht mehr.'}</p>` : ''}
      <p class="anam-herkunft" id="anamBeHerkunft">${esc(herkunft(gezeigt))}</p>
      <dl class="anam-kurz">${FELDER.filter((f) => gezeigt[f] != null && gezeigt[f] !== '').map((f) =>
    `<div><dt>${esc(FELD_LABEL[f])}</dt><dd>${esc(f === 'schmerz_skala' ? `${gezeigt[f]}/10` : gezeigt[f])}</dd></div>`).join('')}</dl>` : '<p class="anam-hinweis">Noch kein Eintrag.</p>'}
    <div class="anam-aktionen">${b.nurLesen ? '' : `
      ${gezeigt && !gezeigt.geprueft_am && !berichtigt ? aktion('pruefen', 'Als geprüft markieren', true) : ''}
      ${aktion('eintrag', 'Neuer Eintrag', !gezeigt || !!gezeigt.geprueft_am || berichtigt)}
      ${gezeigt && !berichtigt ? aktion('korrektur', 'Eintrag berichtigen') : ''}
      ${aktion('zuordnung', z.region ? 'Zuordnung ändern' : 'Körperregion zuordnen')}`}
      ${aktion('status', z.status === 'aktiv' ? 'Abschließen' : 'Wieder aufnehmen')}
    </div>`;
}

const option = (w, l, gewaehlt, esc) => `<option value="${esc(w)}"${String(w) === String(gewaehlt ?? '') ? ' selected' : ''}>${esc(l)}</option>`;
const feld = (id, label, html) => `<div class="form-group"><label class="form-label" for="${id}">${label}</label>${html}</div>`;

/**
 * Bogen. modus: 'neu' (Zuordnung + Angaben) · 'eintrag' · 'korrektur' (nur Angaben) · 'zuordnung'.
 * Ein weiterer Eintrag übernimmt Diagnose und Arzt, aber nie Beschwerde, Schmerz oder Verlauf — und nur
 * aus einem geprüften Eintrag: Speichern gilt als geprüft, Kioskangaben würden sonst unbemerkt geprüft.
 */
export function bogenHtml({ modus, b = null, eintrag = null, heute, esc }) {
  const z = b ? zustand(b) : {};
  const n = z.angaben?.find((e) => e.geprueft_am) || {};
  const vor = modus === 'korrektur' ? eintrag || {}
    : modus === 'eintrag' ? { diagnose: n.diagnose, arzt_name: n.arzt_name, arzt_nummer: n.arzt_nummer } : {};
  const text = {
    neu: 'Neue Beschwerde', eintrag: `Neuer Eintrag: ${b ? titel(b) : ''}`, zuordnung: `Zuordnung: ${b ? titel(b) : ''}`,
    korrektur: `Eintrag vom ${datumDe(eintrag?.datum, '—')} berichtigen: ${b ? titel(b) : ''}. Der alte Eintrag bleibt sichtbar.`,
  }[modus];
  const inp = (id, w, attr = '') => `<input type="text" class="form-input" id="${id}" value="${esc(w ?? '')}" ${attr}/>`;
  const zuordnung = modus === 'neu' || modus === 'zuordnung' ? `<div class="anam-felder">
      ${feld('anamBeRegion', 'Körperregion', `<select class="form-select" id="anamBeRegion"><option value="">-- wählen --</option>${REGION_AUSWAHL.map((r) => option(r.id, r.label, z.region, esc)).join('')}</select>`)}
      <div data-anam-be-seite>${feld('anamBeSeite', 'Seite', `<select class="form-select" id="anamBeSeite"><option value="">-- wählen --</option>${SEITEN.map((s) => option(s.id, s.label, z.seite, esc)).join('')}</select>`)}</div>
      ${feld('anamBeBezeichnung', '<span data-anam-be-bez>Zusatz (freiwillig)</span>', inp('anamBeBezeichnung', z.bezeichnung, 'placeholder="z. B. nach Sturz"'))}
    </div>` : '';
  const angaben = modus !== 'zuordnung' ? `<div class="anam-felder">
      ${feld('anamBeDatum', 'Datum', `<input type="date" class="form-input" id="anamBeDatum" max="${esc(heute)}" value="${esc(modus === 'korrektur' ? vor.datum : heute)}" />`)}
      ${feld('anamBe_beschwerde_seit', 'Beschwerde seit', inp('anamBe_beschwerde_seit', vor.beschwerde_seit, 'placeholder="z. B. 3 Wochen"'))}
      ${feld('anamBe_schmerz_skala', 'Schmerz (0–10)', `<select class="form-select" id="anamBe_schmerz_skala"><option value="">nicht erfasst</option>${Array.from({ length: 11 }, (_, i) => option(i, i, vor.schmerz_skala, esc)).join('')}</select>`)}
      ${feld('anamBe_schmerz_art', 'Schmerzart', inp('anamBe_schmerz_art', vor.schmerz_art, 'placeholder="z. B. stechend"'))}
      ${feld('anamBe_beschwerde_verlauf', 'Verlauf', `<select class="form-select" id="anamBe_beschwerde_verlauf"><option value="">nicht erfasst</option>${VERLAEUFE.map((v) => option(v, v, vor.beschwerde_verlauf, esc)).join('')}</select>`)}
    </div>
    ${feld('anamBe_hauptbeschwerde', 'Was beschreibt der Patient?', `<textarea class="form-textarea" id="anamBe_hauptbeschwerde" rows="3">${esc(vor.hauptbeschwerde ?? '')}</textarea>`)}
    <details class="anam-alle"${vor.diagnose || vor.arzt_name ? ' open' : ''}><summary>${fb('Diagnose, Arzt und Rezept')}</summary><div class="anam-felder">
      ${feld('anamBe_diagnose', 'Diagnose (laut Arzt)', inp('anamBe_diagnose', vor.diagnose))}
      ${feld('anamBe_arzt_name', 'Arzt', inp('anamBe_arzt_name', vor.arzt_name, 'autocomplete="off"'))}
      ${feld('anamBe_arzt_nummer', 'Arzt-Telefon / Fax', inp('anamBe_arzt_nummer', vor.arzt_nummer))}
      ${feld('anamBe_rezept_sitzungen', fb('Rezept-Sitzungen'), `<input type="number" class="form-input" id="anamBe_rezept_sitzungen" min="0" max="${MAX_BESCHWERDE_REZEPT_SITZUNGEN}" step="1"
        aria-describedby="anamBe_rezept_sitzungenFehler" value="${esc(vor.rezept_sitzungen ?? '')}" />
        <p class="anam-hinweis is-fehler" id="anamBe_rezept_sitzungenFehler" role="status" hidden></p>`)}
    </div></details>` : '';
  return `<h3 class="anam-stand-titel" id="anamBeTitel" tabindex="-1">${esc(text)}</h3>
    ${modus === 'eintrag' && z.status !== 'aktiv' ? '<p class="anam-hinweis">Diese Beschwerde ist abgeschlossen. Beim Speichern wird sie wieder aufgenommen.</p>' : ''}
    ${zuordnung}${angaben}
    <p class="anam-hinweis is-fehler" id="anamBeFehler" role="alert"></p>
    <div class="anam-aktionen"><button type="button" class="btn-primary" data-anam-be="speichern">Speichern</button>
      <button type="button" class="btn-ghost" data-anam-be="abbrechen">Abbrechen</button></div>`;
}

/** Seite nur bei seitigen Regionen; bei „Sonstige" ist die Bezeichnung Pflicht. */
export function aktualisiereZuordnung(root) {
  const id = root.querySelector('#anamBeRegion')?.value;
  const seite = root.querySelector('[data-anam-be-seite]');
  if (seite) seite.hidden = !REGION_AUSWAHL.find((x) => x.id === id)?.seitig;
  const bez = root.querySelector('[data-anam-be-bez]');
  if (bez) bez.textContent = id === SONSTIGE ? 'Bezeichnung' : 'Zusatz (freiwillig)';
}

export function liesZuordnung(root) {
  const v = (id) => root.querySelector(`#${id}`)?.value.trim() || '';
  const region = v('anamBeRegion');
  return { region, seite: REGION_AUSWAHL.find((r) => r.id === region)?.seitig ? v('anamBeSeite') : '', bezeichnung: v('anamBeBezeichnung') };
}

export function liesAngaben(root) {
  const out = { datum: root.querySelector('#anamBeDatum')?.value || '' };
  for (const f of FELDER) {
    const w = root.querySelector(`#anamBe_${f}`)?.value.trim() ?? '';
    if (w !== '') out[f] = f === 'schmerz_skala' || f === 'rezept_sitzungen' ? Number(w) : w;
  }
  return out;
}
