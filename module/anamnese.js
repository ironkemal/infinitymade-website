/**
 * anamnese.js — Panel „Anamnese", Akten-Reiter und Kiosk-Anbindung (DOM-Schicht).
 *
 * Herkunft
 * ────────
 * Aus `dashboard.js` herausgelöst (Konsey 2026-08-13, Einkreisungsverfahren):
 * `loadAnamnese`, `fillAnamneseForm`, `saveAnamnese`, `printAnamneseInline`,
 * `loadPatientDetailAnamnese` u. a. Der Umzug ist einseitig.
 *
 * Was sich am 30.09.2026 geändert hat (Kemal: Anamnese je Fachbereich)
 * ─────────────────────────────────────────────────────────────────────
 *  · Podologie / Ergo / Logo zeichnen ihr Formular aus `anamnese-formulare.js`;
 *    Physio nutzt das feste Markup in dashboard.html.
 *  · Gespeichert wird IMMER per INSERT (append-only, § 630f BGB); den UPDATE-Zweig
 *    gibt es nicht mehr. „Anamnese unverändert bestätigen" = Kopie als neue Version.
 *  · Leser filtern `ist_aktuell = true` und den Fachbereich der Praxis.
 *  · Kiosk: `quelle='kiosk'`, `nurPraxis`-Felder (Infektion) fehlen, ungeprüft bis „geprüft".
 *
 * Was sich am 29.11.2026 geändert hat (Melih: nicht sofort alle Häkchen)
 * ──────────────────────────────────────────────────────────────────────
 *  · Ansichten `leer` → `uebersicht` → `formular`. Regeln, Vergleich, HTML: anamnese-verlauf.js.
 *  · Der Bogen wird erst beim Öffnen gefüllt; ungespeicherte Eingaben gehen nur nach Rückfrage verloren.
 *  · Kiosk: nur der Bogen. Verlauf, Übersicht und interne Notizen stehen dort auch nicht im DOM.
 *
 * Seit 30.11.2026 (Physio): Beschwerden stehen in einer eigenen Tabelle (anamnese-beschwerden.js) und
 * werden einzeln gespeichert. Der große Bogen enthält in der Praxis nur noch allgemeine Angaben; am
 * Kiosk füllt der Patient weiter beides aus. Fehlt die Tabelle (Box ohne Migration 0138), bleibt alles wie zuvor.
 *
 * ⚠ Die Datenbankspalten kommen aus der Migration von Sitzung B — ohne sie schlägt jedes
 *   Laden/Speichern hier fehl. Siehe anamnese-daten.js.
 */

import { alsISODatum, datumDe } from './datum.js?v=20261001a';
import {
  formular, fachbereichAusSektor, FACHBEREICH_LABEL, ENTWURF_HINWEIS, istSichtbar, istPflicht,
  validiere, antwortAusForm, baueInsert, vorschlaegeAusRisiken, kioskHinweis, kioskOptionLabel,
  fuerArt, formularartVon, vorschlagFormularart, hebeAn, darfWarnzeichen, hatKrisenhinweis,
} from './anamnese-formulare.js?v=20261228an';
import {
  ladeAktuelle, ladeAlleAktuellen, ladeVersionen, speichereNeu, bestaetige, markiereGeprueft, ladeAltrisiken,
} from './anamnese-daten.js?v=20261228an';
import { akteZugriff } from './akte-aktionen.js?v=20261228zm';
import { setzeWarnmarken, warnmarkenAusAnamnese } from './akte-warnmarken.js?v=20261228an';
import { rozetHtml } from './anamnese-rozet.js?v=20261228an';
import {
  datumsGrenzen, pruefeDatum, tagVon, vorlageFuerNeu, mitPraxisWerten, hatPraxisWerte, herkunftText, leisteHtml, standHtml, alleHtml, vergleichHtml,
  ladeVerlauf, ladeFassung,
} from './anamnese-verlauf.js?v=20261228an';
import {
  FELDER as BESCHWERDE_FELDER, zustand, titel as beschwerdeTitel, sortiere, findeGleiche, pruefeZuordnung, pruefeEintrag, hatAngaben,
  nurFelder, neueId, EINZELN_FORM_VERSION, alleZeilen, ladeBeschwerden, speichereEintraege, markiereEintragGeprueft,
  MAX_BESCHWERDE_REZEPT_SITZUNGEN,
} from './anamnese-beschwerden.js?v=20261228an';
import {
  ALLGEMEIN, auswahlHtml, detailHtml, bogenHtml, findeEintrag, herkunft, aktualisiereZuordnung, liesZuordnung, liesAngaben,
} from './anamnese-beschwerden-ansicht.js?v=20261228an';
import { springeZu, zeichneAbschnitte } from './anamnese-abschnitte.js?v=20261223kd1';
import { verdrahteStart, zeigeStart, zurStartHtml } from './start-ansicht.js?v=20261228zm';
import { istSchmal, verdrahteListe, zeigePerson } from './geteilte-ansicht.js?v=20261223kd1';

export { ladeFuerTerminkarte } from './anamnese-beschwerden.js?v=20261228an';
export { darfWarnzeichen };
import { leadGeburtsdatum } from './lead-felder.js?v=20261213p2b';
import { attachPatientSearch } from '../patient-suche.js?v=20261214g7';
import { verordnungStatusInfo } from './abrechnungsstatus.js?v=20261228zm';
import { ladeWagnerRozet } from './podo-wagner.js?v=20261209f1';

let d = {};   // Abhängigkeiten aus dashboard.js
let vorwahl = null;                 // Patient, den ein anderer Bildschirm vorwählt
let aktuellerPatient = null;        // im Panel gewählt
let aktuelleRow = null;             // gültige Anamnese des Fachbereichs (oder null)
let vorschlaege = {};               // Übergang: Vorschläge aus altem Fußbefund
let ladeNr = 0;                     // verwirft veraltete Antworten beim schnellen Patientenwechsel
let geladeneNr = null;              // Speichern erst nach vollständig geladenem Formularkontext
let ansicht = 'leer';               // 'leer' | 'uebersicht' | 'beschwerde' (Bogen einer Beschwerde) | 'formular' | 'danke' (Kiosk nach dem Speichern)
let kioskGespeichert = false;
let bogen = null;                   // { modus: 'neu'|'korrektur'|'kiosk', basis } — nur bei offenem Bogen
let schmutzig = false;              // ungespeicherte Eingaben im Bogen
let patienten = [];                 // standortgefilterte Auswahlliste
let listeFrisch = false;            // Liste wurde gerade geladen, Suche muss nicht erneut abfragen
let suche = null;                   // API von patient-suche.js
let beschwerden = [];               // Beschwerden des Patienten (Physio)
let beschwerdenOk = false;          // sicher gelesen; sonst weder anzeigen noch speichern
let tabelleDa = false;              // Tabelle vorhanden (fehlt auf Boxen ohne Migration 0138)
let auswahl = ALLGEMEIN;            // ALLGEMEIN oder id der gezeigten Beschwerde
let eintragId = null;               // gezeigter Eintrag dieser Beschwerde
let beBogen = null;                 // offener Beschwerde-Bogen: { modus, id, eintrag, versuch }
let verlauf = []; let verlaufOk = false;   // Kopfdaten aller Fassungen des Patienten
let standRow = null;                // in der Übersicht gezeigte Fassung
let standNr = 0;                    // verwirft veraltete Antworten beim schnellen Datumswechsel
let vergleichNr = 0;
let startwerte = {};                // Podologie ohne Anamnese: Vorschläge + verordnender Arzt
let kioskNotizen = null;            // interne Physio-Notizen, während der Patient das Tablet hält
let formularart = null;             // Ergo/Logo: 'kind' | 'erwachsen' des offenen Bogens, null = noch zu wählen
let praxisWerte = {};               // nurPraxis-Antworten (Infektion), solange der Kiosk-Bogen sie nicht enthält
let speicherLauf = null;            // laufender Schreibvorgang: Panel gesperrt, Patientenwechsel wartet
let panelNr = 0;                    // verwirft überholte Panel-Aufrufe und Patientenwechsel
let listeNr = 0; let listeStand = 0;   // ältere Patientenlisten überschreiben nie eine jüngere
let akteLead = null;                // Patient im geöffneten Akten-Modal

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/**
 * @param {object} injected  supabase, getOwnerId, getUserId, getSector, getProfile, showToast,
 *   displayNameWithBirth, loadAerzte, getAerzte, wireArztFeld, isPraxisSector, printArea, closeModal,
 *   switchPanel, nurLesen (Praxis gekündigt), nachSpeichern, frage (Bestätigungsdialog), patientMatchesQuery
 */
export function initAnamnese(injected = {}) {
  d = { showToast: (m) => console.log(m), ...injected };
  // „ungeprüft"-Etikett am Rozet: ein Tipp bestätigt (kein Inline-Handler — Rozet-HTML wird per innerHTML gebaut).
  document.addEventListener('click', (e) => {
    const b = e.target?.closest?.('[data-anamnese-pruefen]');
    if (b) pruefeKlick(b);
  });
  // Kiosk betreten/verlassen: Formular neu zeichnen (nurPraxis-Felder, Hinweise, „weiß nicht").
  document.addEventListener('praxura:kiosk', (e) => kioskGewechselt(e?.detail?.modus));
}

function kioskGewechselt(modus) {
  if (istKiosk()) {
    // Nur-Einwilligung lässt das Panel hinter dem Overlay stehen (inert): kein Bogen nötig,
    // Verlauf und Übersicht verschwinden trotzdem aus dem DOM.
    if (modus !== 'einwilligung') {
      if (ansicht === 'formular') {
        // Ab jetzt schreibt der Patient: was die Praxis vorher bestätigt hat, gilt nicht mehr.
        bogen.modus = 'kiosk';
        $('anamAufnahme').value = alsISODatum(new Date());
        $('anamAbgleich').checked = false;
        beschrifteBogen();
        zeichneFormular(true);
      } else if (geladeneNr === ladeNr && aktuellerPatient) oeffneBogen('kiosk');
    }
    aktualisiereAnsicht();
    return;
  }
  if (ansicht === 'danke') {
    const id = aktuellerPatient; const gespeichert = kioskGespeichert;
    kioskGespeichert = false;
    waehlePatient(id).then((ok) => { if (ok && gespeichert) d.nachSpeichern?.(); });
    return;
  }
  if (ansicht === 'formular') {
    // Entwurf bleibt stehen. Läuft gerade das Speichern, lädt speichere() danach selbst neu.
    if (schmutzig || speicherLauf) { zeichneFormular(true); aktualisiereAnsicht(); return; }
    if (aktuellerPatient) { aktualisiereAnsicht(); waehlePatient(aktuellerPatient); return; }
  }
  aktualisiereAnsicht();
  if (ansicht === 'uebersicht') zeigeUebersicht();
}

/** Andere Bildschirme (Termin, Akte, Tagesbehandlung, Fußbefund) öffnen das Panel mit diesem Patienten. */
export function setzeAnamneseVorwahl(id) { vorwahl = id || null; }
export function oeffneAnamneseFuer(id) {
  vorwahl = id || null;
  ++panelNr;   // ein noch laufender Panel-Aufruf darf diese Vorwahl nicht verbrauchen
  // switchPanel wartet vor loadAnamnese auf die Seitenleiste (Rechteabfrage): so lange stünde der alte
  // Patient bedienbar da. Einen Entwurf oder laufenden Schreibvorgang behandelt loadAnamnese.
  if (vorwahl && vorwahl !== aktuellerPatient && !schmutzig && !speicherLauf && !istKiosk()) leereAuswahl();
  d.switchPanel?.('anamnese');
}

const istKiosk = () => { const o = $('kioskOverlay'); return !!o && !o.hidden; };
const fachbereich = () => fachbereichAusSektor(d.getSector?.());
/** Beschwerden werden einzeln gespeichert: Physio UND Tabelle vorhanden. */
const einzeln = () => fachbereich() === 'physio' && tabelleDa;
const beschwerdeZiel = (beschwerdeId = null) => ({ patientId: aktuellerPatient, ownerId: d.getOwnerId(), beschwerdeId });

// ─────────────────────────────────────────────────────────────────────────────
// Formular zeichnen (Podologie / Ergo / Logo)
// ─────────────────────────────────────────────────────────────────────────────

function optionenHtml(f, { kiosk }) {
  const name = `anf_${f.id}`;
  if (f.typ === 'wahl') {
    return `<div class="anam-radio-row anf-optionen" id="${name}" role="group" aria-labelledby="${name}_titel">${f.optionen.map((o) =>
      `<label><input type="radio" name="${name}" value="${esc(o.w)}" /> ${esc(kioskOptionLabel(f, o, kiosk))}</label>`).join('')}</div>`;
  }
  const boxen = `<div class="anam-grid anf-optionen" id="${name}" role="group" aria-labelledby="${name}_titel">${f.optionen.map((o) =>
    `<label><input type="checkbox" name="${name}" value="${esc(o.w)}"${f.exklusiv ? ` data-exklusiv="${esc(f.exklusiv)}"` : ''} /> ${esc(o.l)}</label>`).join('')}</div>`;
  return boxen + (f.text ? `<input type="text" class="anam-other" id="${name}_text" placeholder="Weitere / Freitext…" aria-label="${esc(f.label)}: weitere Angaben" />` : '');
}

function eingabeHtml(f, opt) {
  const name = `anf_${f.id}`;
  switch (f.typ) {
    case 'wahl': case 'mehrfach': return optionenHtml(f, opt);
    case 'zahl': return `<div style="display:flex;align-items:center;gap:8px;"><input type="number" class="form-input" id="${name}" inputmode="decimal" min="${f.min}" max="${f.max}" step="${f.schritt || 1}" style="max-width:140px;" />${f.einheit ? `<span>${esc(f.einheit)}</span>` : ''}</div>`;
    case 'jahr': return `<input type="number" class="form-input" id="${name}" inputmode="numeric" min="1900" max="${new Date().getFullYear()}" step="1" placeholder="JJJJ" style="max-width:140px;" />`;
    case 'datum': return `<input type="date" class="form-input" id="${name}" max="${alsISODatum(new Date())}" style="max-width:200px;" />`;
    case 'langtext': return `<textarea class="form-textarea" id="${name}" rows="2"></textarea>`;
    case 'arzt': return `<div class="form-row" style="display:grid;grid-template-columns:1fr 1fr;gap:12px;"><input type="text" class="form-input" id="${name}_name" placeholder="Name der Praxis / Arzt" aria-label="${esc(f.label)}: Name" autocomplete="off" /><input type="text" class="form-input" id="${name}_tel" placeholder="Telefonnummer" aria-label="${esc(f.label)}: Telefonnummer" /></div>`;
    default: return `<input type="text" class="form-input" id="${name}"${f.platzhalter ? ` placeholder="${esc(f.platzhalter)}"` : ''} />`;
  }
}

/**
 * Berechnet den Ausfüllfortschritt einer dynamischen Anamnese (rein, testbar).
 * Zählt nur im aktuellen Zustand sichtbare Felder.
 */
export function berechneAnamneseFortschritt(def, roh = {}, opt = {}) {
  const gruppen = {};
  let gesamt = 0;
  let beantwortet = 0;
  let pflichtGesamt = 0;
  let pflichtAusgefuellt = 0;

  for (const g of def.gruppen || []) {
    gruppen[g.id] = { beantwortet: 0, gesamt: 0, pflichtOffen: 0 };
  }

  for (const f of def.felder || []) {
    if (!istSichtbar(f, roh, opt)) continue;
    const w = roh[f.id];
    const hatWert = f.typ === 'mehrfach'
      ? Array.isArray(w) && w.length > 0
      : f.typ === 'arzt'
        ? Boolean(w?.name?.trim() || w?.telefon?.trim())
        : w != null && String(w).trim() !== '';

    const pflicht = istPflicht(f, roh);
    gesamt++;
    if (hatWert) beantwortet++;
    if (pflicht) {
      pflichtGesamt++;
      if (hatWert) pflichtAusgefuellt++;
    }
    const gr = gruppen[f.gruppe];
    if (gr) {
      gr.gesamt++;
      if (hatWert) gr.beantwortet++;
      if (pflicht && !hatWert) gr.pflichtOffen++;
    }
  }

  const prozent = gesamt > 0 ? Math.round((beantwortet / gesamt) * 100) : 0;
  return { pflichtGesamt, pflichtAusgefuellt, beantwortet, gesamt, prozent, gruppen };
}

/** Auswahl „Erwachsene / Kind" über dem Bogen. Ohne Geburtsdatum ist nichts vorbelegt. */
function artWahlHtml(def, art, text) {
  return `<div class="card anam-art" data-anf-feld="formularart">
    <div class="form-label" id="anf_formularart_titel">Für wen ist der Bogen?</div>
    <div class="anam-radio-row anf-optionen" id="anf_formularart" role="group" aria-labelledby="anf_formularart_titel">${def.arten.map((a) =>
      `<label><input type="radio" name="anf_formularart" value="${esc(a.w)}"${a.w === art ? ' checked' : ''} /> ${esc(a.l)}</label>`).join('')}</div>
    <div class="anf-hinweis">${esc(art ? text : 'Kein Geburtsdatum in der Akte. Bitte wählen.')}</div>
    <div class="anf-fehler" role="alert" hidden></div>
  </div>`;
}

/**
 * HTML des Formulars. Alle Felder sind im Markup, bedingte per `hidden` (siehe `aktualisiereSichtbarkeit`).
 * Bei Bögen mit Formularart stehen nur die Felder der gewählten Art darin; ohne Art nur die Auswahl.
 */
export function formHtml(formDef, { kiosk = false, art = null, behandler = true, artText = '' } = {}) {
  const def = fuerArt(formDef, art);
  const wahl = def.arten ? artWahlHtml(def, art, artText) : '';
  if (def.arten && !art) return `<div class="anam-dyn" data-fachbereich="${esc(def.fachbereich)}">${wahl}</div>`;
  const sicht = def.felder.filter((f) => !(kiosk && f.nurPraxis) && !(f.nurBehandler && !behandler));
  const artHinweis = !kiosk && def.artHinweis?.[art] ? `<p class="anam-hinweis anam-art-hinweis" role="note">${esc(def.artHinweis[art])}</p>` : '';
  const sichtbareGruppen = def.gruppen.filter((g) => sicht.some((f) => f.gruppe === g.id));
  const gruppen = sichtbareGruppen.map((g, i) => {
    const fs = sicht.filter((f) => f.gruppe === g.id);
    const felder = fs.map((f) => {
      const hinweis = [f.hinweis, kiosk ? kioskHinweis(f) : ''].filter(Boolean).map((h) => `<div class="anf-hinweis">${esc(h)}</div>`).join('');
      return `<div class="anf-feld${f.unter ? ' anf-unter' : ''}" data-anf-feld="${esc(f.id)}">
        ${beschriftung(f)}
        ${eingabeHtml(f, { kiosk })}
        ${hinweis}
        <div class="anf-vorschlag" data-anf-vorschlag="${esc(f.id)}" hidden></div>
        <div class="anf-fehler" role="alert" hidden></div>
      </div>`;
    }).join('');
    return `<details ${!def.arten || i === 0 ? 'open ' : ''}class="card anam-gruppe" data-gruppe="${esc(g.id)}" style="margin-bottom:14px;">
      <summary class="anam-gruppe-kopf">
        <span class="anam-gruppe-titel">${esc(g.titel)}</span>
        <span class="anam-gruppe-badge" data-gruppe-badge="${esc(g.id)}">0 / ${fs.length}</span>
      </summary>
      <div class="anam-gruppe-inhalt">${felder}</div>
    </details>`;
  }).join('');
  const entwurf = def.entwurf ? `<div class="anam-entwurf" role="note">${esc(ENTWURF_HINWEIS)}</div>` : '';
  const navPills = sichtbareGruppen.map((g) =>
    `<button type="button" class="anam-jump-pill" data-anam-jump="${esc(g.id)}">${esc(g.titel)}</button>`
  ).join('');
  const fortschritt = `
    <div class="anam-fortschritt" data-anam-fortschritt>
      <div class="anam-fortschritt-zeile">
        <span class="anam-fortschritt-text" data-anam-fortschritt-text>Ausgefüllt: 0 %</span>
        <span class="anam-fortschritt-pflicht" data-anam-fortschritt-pflicht></span>
        ${!kiosk ? `<button type="button" class="btn-ghost btn-sm" data-anam-toggle-all="${def.arten ? 'auf' : 'zu'}">Alle ${def.arten ? 'aufklappen' : 'einklappen'}</button>` : ''}
      </div>
      <div class="anam-progress-track" aria-hidden="true"><div class="anam-progress-fill" data-anam-progress-fill style="width:0%"></div></div>
      ${sichtbareGruppen.length > 1 ? `<div class="anam-jump-pills" role="navigation" aria-label="Anamnese-Abschnitte">${navPills}</div>` : ''}
    </div>`;
  return `${entwurf}${wahl && `<div class="anam-dyn" data-fachbereich="${esc(def.fachbereich)}">${wahl}${artHinweis}</div>`}${fortschritt}<div class="anam-dyn" data-fachbereich="${esc(def.fachbereich)}">${gruppen}</div>`;
}

/** Auswahlgruppen und das Arztfeld haben mehrere Eingaben: ihr Titel ist über aria-labelledby bzw. aria-label verbunden. */
function beschriftung(f) {
  const stern = '<span class="anf-stern" hidden> *</span>';
  return ['wahl', 'mehrfach', 'arzt'].includes(f.typ)
    ? `<div class="form-label" id="anf_${esc(f.id)}_titel">${esc(f.label)}${stern}</div>`
    : `<label class="form-label" for="anf_${esc(f.id)}">${esc(f.label)}${stern}</label>`;
}

/** Rohantworten aus dem Formular lesen (Strings / String[]); Gegenstück: `schreibeForm`. */
export function liesForm(root, def) {
  const roh = def.arten ? { formularart: root.querySelector('input[name="anf_formularart"]:checked')?.value ?? null } : {};
  for (const f of def.felder) {
    const name = `anf_${f.id}`;
    if (f.typ === 'wahl') { roh[f.id] = root.querySelector(`input[name="${name}"]:checked`)?.value ?? null; }
    else if (f.typ === 'mehrfach') {
      roh[f.id] = Array.from(root.querySelectorAll(`input[name="${name}"]:checked`)).map((c) => c.value);
      if (f.text) roh[`${f.id}_text`] = root.querySelector(`#${name}_text`)?.value ?? '';
    } else if (f.typ === 'arzt') {
      roh[f.id] = { name: root.querySelector(`#${name}_name`)?.value ?? '', telefon: root.querySelector(`#${name}_tel`)?.value ?? '' };
    } else roh[f.id] = root.querySelector(`#${name}`)?.value ?? '';
  }
  return roh;
}

/** Gelesene Antworten über die gemerkten legen. Ein gemeinsames Feld bietet nicht in jeder Formularart dieselben
 *  Antworten an („beide" nur bei Erwachsenen): Was dieser Bogen nicht zeigen konnte, gilt nicht als geleert. */
export function merkeAntworten(def, gelesen, gemerkt = {}) {
  const roh = { ...gemerkt, ...gelesen };
  for (const f of def.felder) {
    const w = gemerkt[f.id];
    if (f.typ === 'wahl' && roh[f.id] == null && w != null && !f.optionen.some((o) => o.w === w)) roh[f.id] = w;
  }
  return roh;
}

/** Roh-Antworten (oder aus einer Zeile abgeleitete) in das Formular schreiben. */
export function schreibeForm(root, def, roh = {}) {
  for (const f of def.felder) {
    const name = `anf_${f.id}`;
    const w = roh[f.id];
    if (f.typ === 'wahl') root.querySelectorAll(`input[name="${name}"]`).forEach((r) => { r.checked = r.value === w; });
    else if (f.typ === 'mehrfach') {
      const arr = Array.isArray(w) ? w : [];
      root.querySelectorAll(`input[name="${name}"]`).forEach((c) => { c.checked = arr.includes(c.value); });
      const t = root.querySelector(`#${name}_text`); if (t) t.value = roh[`${f.id}_text`] || '';
    } else if (f.typ === 'arzt') {
      const n = root.querySelector(`#${name}_name`); const t = root.querySelector(`#${name}_tel`);
      if (n) n.value = w?.name || ''; if (t) t.value = w?.telefon || '';
    } else { const el = root.querySelector(`#${name}`); if (el) el.value = w == null ? '' : String(w); }
  }
}

/** Aus einer gespeicherten Zeile die Rohantworten fürs Formular. */
export function rohAusRow(def, row = {}) {
  const felder = row.felder || {};
  const roh = def.arten ? { formularart: formularartVon(def, felder) } : {};
  for (const f of def.felder) {
    if (f.typ === 'arzt') { roh[f.id] = { name: row[f.spalten[0]] || '', telefon: row[f.spalten[1]] || '' }; continue; }
    roh[f.id] = felder[f.id] ?? (f.typ === 'mehrfach' ? [] : null);
    if (f.text) roh[`${f.id}_text`] = felder[`${f.id}_text`] || '';
  }
  return roh;
}

/** Was dieses Konto an diesem Gerät im Bogen sieht. */
const bogenOpt = (kiosk = istKiosk()) => ({ kiosk, behandler: darfWarnzeichen(d.getProfile?.()) });

/** Das offene Formular: nur die Felder der gewählten Formularart. */
const bogenDef = () => fuerArt(formular(fachbereich()), formularart);

function aktualisiereSichtbarkeit(root, def, kiosk) {
  const opt = bogenOpt(kiosk);
  const roh = liesForm(root, def);
  for (const f of def.felder) {
    const el = root.querySelector(`[data-anf-feld="${f.id}"]`);
    if (!el) continue;
    el.hidden = !istSichtbar(f, roh, opt);
    const stern = el.querySelector('.anf-stern');
    if (stern) stern.hidden = !(istPflicht(f, roh) && !el.hidden);
  }
  const f = berechneAnamneseFortschritt(def, roh, opt);
  const textEl = root.querySelector('[data-anam-fortschritt-text]');
  if (textEl) textEl.textContent = `${f.beantwortet} von ${f.gesamt} Feldern ausgefüllt (${f.prozent} %)`;
  const pflichtEl = root.querySelector('[data-anam-fortschritt-pflicht]');
  if (pflichtEl) {
    const offen = f.pflichtGesamt - f.pflichtAusgefuellt;
    pflichtEl.textContent = f.pflichtGesamt === 0
      ? ''
      : offen === 0
        ? (f.pflichtGesamt === 1 ? '✓ Pflichtfeld ausgefüllt' : `✓ Alle ${f.pflichtGesamt} Pflichtfelder vollständig`)
        : `${offen} Pflichtfeld${offen === 1 ? '' : 'er'} offen`;
    pflichtEl.classList.toggle('is-ok', offen === 0 && f.pflichtGesamt > 0);
  }
  const fillEl = root.querySelector('[data-anam-progress-fill]');
  if (fillEl) fillEl.style.width = `${f.prozent}%`;
  for (const [gid, info] of Object.entries(f.gruppen)) {
    const badge = root.querySelector(`[data-gruppe-badge="${gid}"]`);
    if (badge) {
      badge.textContent = info.pflichtOffen > 0
        ? `${info.beantwortet}/${info.gesamt} · ${info.pflichtOffen} Pflicht`
        : `${info.beantwortet}/${info.gesamt}`;
      badge.classList.toggle('is-warn', info.pflichtOffen > 0);
      badge.classList.toggle('is-done', info.pflichtOffen === 0 && info.beantwortet > 0 && info.beantwortet === info.gesamt);
    }
    const pill = root.querySelector(`[data-anam-jump="${gid}"]`);
    if (pill) pill.classList.toggle('has-pflicht', info.pflichtOffen > 0);
  }
}

function verdrahteForm(root, def, kiosk) {
  root.addEventListener('change', (e) => {
    const cb = e.target;
    if (cb?.name === 'anf_formularart') { wechsleArt(cb.value); return; }
    if (cb?.matches?.('input[type="checkbox"][data-exklusiv]')) {
      const gruppe = root.querySelectorAll(`input[name="${cb.name}"]`);
      waehleExklusiveAnamOption(gruppe, cb, cb.dataset.exklusiv);
    }
    aktualisiereSichtbarkeit(root, def, kiosk);
    const fe = cb?.closest?.('.anf-feld'); const fx = fe?.querySelector('.anf-fehler'); if (fx) fx.hidden = true;
  });
  root.addEventListener('input', () => aktualisiereSichtbarkeit(root, def, kiosk));
  root.addEventListener('click', (e) => {
    const jump = e.target?.closest?.('[data-anam-jump]');
    if (jump) {
      const sec = root.querySelector(`details[data-gruppe="${jump.dataset.anamJump}"]`);
      if (sec) { sec.open = true; sec.scrollIntoView({ behavior: 'smooth', block: 'start' }); }
      return;
    }
    const toggleAll = e.target?.closest?.('[data-anam-toggle-all]');
    if (toggleAll) {
      const sollZu = toggleAll.dataset.anamToggleAll === 'zu';
      root.querySelectorAll('details.anam-gruppe').forEach((el) => { el.open = !sollZu; });
      toggleAll.dataset.anamToggleAll = sollZu ? 'auf' : 'zu';
      toggleAll.textContent = sollZu ? 'Alle aufklappen' : 'Alle einklappen';
      return;
    }
    const b = e.target?.closest?.('[data-anf-uebernehmen]');
    if (!b) return;
    const id = b.dataset.anfUebernehmen; const v = vorschlaege[id];
    if (v?.wert !== undefined) { schreibeForm(root, def, { ...liesForm(root, def), [id]: v.wert }); schmutzig = true; aktualisiereSichtbarkeit(root, def, kiosk); meldeBereitschaft(); }
    b.closest('.anf-vorschlag').hidden = true;
  });
  // Hausarzt: gemeinsamer Arzt-Picker; ohne „+": die Anamnese hält fest, was der Patient erzählt.
  const arzt = def.felder.find((f) => f.typ === 'arzt');
  if (arzt && d.wireArztFeld) d.wireArztFeld({ name: `anf_${arzt.id}_name`, tel: `anf_${arzt.id}_tel`, plus: false });
}

function zeigeVorschlaege(root) {
  const kiosk = istKiosk();
  root.querySelectorAll('[data-anf-vorschlag]').forEach((box) => {
    const v = !kiosk ? vorschlaege[box.dataset.anfVorschlag] : null;
    if (!v) { box.hidden = true; box.innerHTML = ''; return; }
    box.innerHTML = `<span>Vorschlag aus dem Fußbefund: ${esc(v.text)}</span>${v.wert !== undefined
      ? ` <button type="button" class="btn-ghost btn-sm" data-anf-uebernehmen="${esc(box.dataset.anfVorschlag)}">Übernehmen</button>` : ''}`;
    box.hidden = false;
  });
}

/** Andere Formularart: neu zeichnen. Schon Eingetragenes bleibt und kommt beim Zurückwechseln wieder. */
function wechsleArt(art) {
  zeichneFormular(true, art);
  $('anamDynForm')?.querySelector(`input[name="anf_formularart"][value="${art}"]`)?.focus?.();
}

/** Zeichnet das zum Fachbereich passende Formular (oder zeigt das feste Physio-Markup). */
function zeichneFormular(erhalteWerte = false, neueArt = formularart) {
  const phys = $('anamPhysioForm'); const dyn = $('anamDynForm');
  const fb = fachbereich(); const def = formular(fb); const kiosk = istKiosk();
  if (!phys || !dyn) return;
  if (fb === 'physio') { phys.hidden = false; dyn.hidden = true; dyn.innerHTML = ''; return; }
  let alt = erhalteWerte && dyn.dataset.fb === fb && dyn.firstChild ? liesForm(dyn, fuerArt(def, formularart)) : null;
  if (alt && def.arten) {
    // Ohne gewählte Art stand noch kein Feld im Bogen: dann gilt nur, was die Vorlage mitbringt.
    alt = formularart ? merkeAntworten(fuerArt(def, formularart), alt, bogen?.werte || {}) : { ...bogen?.werte };
    if (neueArt !== formularart && bogen) bogen.artText = '';
    formularart = neueArt;
  }
  if (alt) {
    for (const f of def.felder.filter((x) => x.nurPraxis)) {
      if (dyn.querySelector(`[data-anf-feld="${f.id}"]`)) praxisWerte[f.id] = alt[f.id];
      else alt[f.id] = praxisWerte[f.id] ?? null;
    }
    if (def.arten && bogen) bogen.werte = alt;
  }
  phys.hidden = true; dyn.hidden = false;
  const neu = dyn.cloneNode(false);            // frisches Element: alte Listener verfallen mit ihm
  neu.hidden = false; neu.dataset.fb = fb; neu.innerHTML = formHtml(def, { ...bogenOpt(kiosk), art: formularart, artText: bogen?.artText });
  dyn.replaceWith(neu);
  const gezeigt = fuerArt(def, formularart);
  verdrahteForm(neu, gezeigt, kiosk);
  if (alt) schreibeForm(neu, gezeigt, alt);
  aktualisiereSichtbarkeit(neu, gezeigt, kiosk);
  zeigeVorschlaege(neu);
}

// ─────────────────────────────────────────────────────────────────────────────
// Kopfzeile: Version, geprüft, Aktionen
// ─────────────────────────────────────────────────────────────────────────────

function pruefStatusHtml(row) {
  return row.geprueft_am ? `geprüft am ${esc(datumDe(row.geprueft_am))}` : '<strong>ungeprüft</strong>';
}

function aktualisiereKopf() {
  const box = $('anamKopfBox'); if (!box) return;
  if (istKiosk() || !aktuellerPatient || (standRow && standRow.id !== aktuelleRow?.id)) { box.hidden = true; box.innerHTML = ''; return; }
  const fb = fachbereich(); const label = FACHBEREICH_LABEL[fb];
  const row = aktuelleRow;
  const nr = ladeNr; const patientId = aktuellerPatient;
  let html;
  if (!row) {
    html = `<div class="anam-kopf">Noch keine Anamnese ${esc(label)} für diesen Patienten.</div>`;
  } else {
    html = `<div class="anam-kopf">
      <span>Anamnese ${esc(label)} · ${pruefStatusHtml(row)}</span>
      <span class="anam-kopf-aktionen">
        ${row.geprueft_am ? '' : '<button type="button" class="btn-ghost" data-anam-aktion="pruefen">Als geprüft markieren</button>'}
        <button type="button" class="btn-ghost" data-anam-aktion="bestaetigen" title="Legt eine neue Version mit unverändertem Inhalt an — für Folgeverordnungen">Anamnese unverändert bestätigen</button>
      </span></div>`;
  }
  box.innerHTML = html; box.hidden = false;
  box.querySelector('[data-anam-aktion="pruefen"]')?.addEventListener('click', () => pruefeKlick({ dataset: { anamnesePruefen: row.id } }));
  box.querySelector('[data-anam-aktion="bestaetigen"]')?.addEventListener('click', () => { if (nr === ladeNr && !speicherLauf) return mitSperre(() => bestaetigeUnveraendert(row, () => waehlePatient(patientId, { zeige: ALLGEMEIN }), () => nr === ladeNr)); });
}

async function pruefeKlick(b) {
  const id = b.dataset.anamnesePruefen; if (!id) return;
  const r = await markiereGeprueft(d.supabase, id, d.getUserId?.(), d.getOwnerId());
  if (r.error) { d.showToast('Fehler: ' + r.error, 'error'); return; }
  d.showToast('Anamnese als geprüft markiert.');
  b.remove?.();
  if (aktuelleRow?.id === id) { aktuelleRow = { ...aktuelleRow, geprueft_am: new Date().toISOString() };
    verlauf = verlauf.map((v) => (v.id === id ? { ...v, geprueft_am: aktuelleRow.geprueft_am } : v));
    if (ansicht === 'uebersicht') zeigeUebersicht(); else aktualisiereKopf();
  }
  if (akteLead && $('patientDetailModal') && !$('patientDetailModal').hidden) ladePatientenAnamnese(akteLead);
}

async function bestaetigeUnveraendert(row, danach, istAktuell = () => true) {
  const melde = (text) => d.showToast(istAktuell() ? text : 'Die Anamnese des vorherigen Patienten wurde NICHT bestätigt.', 'error');
  // „Unverändert" darf nur den Stand bestätigen, der noch gilt — sonst löst eine Kopie den neueren ab.
  const jetzt = await ladeAktuelle(d.supabase, row.patient_id, row.fachbereich || 'physio', row.owner_id);
  if (jetzt.fehler) { melde('Der aktuelle Stand konnte nicht geprüft werden. Nichts wurde bestätigt.'); return; }
  if (jetzt.row?.id !== row.id) {
    melde('Es gibt inzwischen eine neuere Fassung. Bitte prüfen und erst dann bestätigen.');
    if (istAktuell()) await danach?.();
    return;
  }
  if ((row.fachbereich || 'physio') === 'physio' && (ungueltigeRezeptSitzungen(row.rezept_sitzungen)
      || PHYSIO_CHECKS.some(([, , , spalte, negativ]) => anamKonflikt(row[spalte], negativ)))) {
    melde('Diese Fassung enthält ungültige oder widersprüchliche Angaben. Bitte korrigieren und dann speichern.');
    return;
  }
  const r = await bestaetige(d.supabase, row, { userId: d.getUserId?.(), heute: alsISODatum(new Date()) });
  if (r.error) { melde('Fehler: ' + r.error); return; }
  if (!istAktuell()) return;
  d.showToast('Anamnese unverändert bestätigt — neue Version angelegt.');
  await danach?.();
}

// ─────────────────────────────────────────────────────────────────────────────
// Panel: Patientenliste, Formular füllen, speichern, drucken
// ─────────────────────────────────────────────────────────────────────────────

/** Auswahlliste laden; die Auswahl im Wert-Träger bleibt erhalten. @returns {Promise<boolean>} */
async function ladePatienten() {
  const nr = ++listeNr;
  // V7.01p (Melih 15.11.2026): Patientenliste nach Standort wie die Patientenliste (bizScope 'patients');
  // ohne Standort oder bei geteilten Patienten unverändert.
  let q = d.supabase.from('leads')
    .select('id,first_name,last_name,title,phone,phone_normalized,handy,handy_normalized,email,metadata,geschlecht,geburtsdatum')
    .eq('owner_id', d.getOwnerId())
    .order('first_name', { ascending: true });
  if (typeof d.bizScope === 'function') q = d.bizScope(q, 'patients');
  const { data, error } = await q;
  if (error) { d.showToast('Patientenliste konnte nicht geladen werden.', 'error'); return false; }
  if (nr < listeStand) return true;   // eine jüngere Antwort steht schon da
  listeStand = nr;
  // Der geöffnete Patient behält Namen und Auswahl, auch wenn die neue Liste ihn nicht mehr enthält.
  const offen = patienten.find((l) => l.id === aktuellerPatient);
  patienten = data || [];
  if (offen && !patienten.some((l) => l.id === offen.id)) patienten = [...patienten, offen];
  const sel = $('anamPatientSelect');
  if (sel) {
    const vorher = sel.value;
    sel.innerHTML = '<option value="">-- Patient auswählen --</option>' +
      patienten.map((l) => `<option value="${esc(l.id)}">${esc(d.displayNameWithBirth(l))}</option>`).join('');
    sel.value = patienten.some((l) => l.id === vorher) ? vorher : '';
  }
  return true;
}

const patientName = (id) => { const l = patienten.find((x) => x.id === id); return l ? d.displayNameWithBirth(l) : ''; };

/** Suchfeld zeigt immer den Patienten, dessen Daten darunter stehen — nie einen halb getippten Namen. */
function zeigePatientName() {
  const feld = $('anamPatientSuche');
  if (feld) feld.value = patientName($('anamPatientSelect')?.value);
}

async function darfVerwerfen() {
  if (!schmutzig || !d.frage) return true;
  return await d.frage({
    title: 'Eingaben verwerfen?', message: 'Die Anamnese ist noch nicht gespeichert. Ihre Eingaben gehen verloren.',
    confirmText: 'Verwerfen', cancelText: 'Weiter bearbeiten', variant: 'danger',
  }) === true;
}

function leereAuswahl() {
  const sel = $('anamPatientSelect'); if (sel) sel.value = '';
  resetForm();
  zeigePatientName();
}

export async function loadAnamnese() {
  const sel = $('anamPatientSelect');
  if (!sel || istKiosk()) return;
  const nr = ++panelNr;
  if (speicherLauf) {
    await speicherLauf.catch(() => { });
    if (nr !== panelNr) return;
  }
  // `vorwahl` bleibt stehen, bis sie verarbeitet ist: überholt ein zweiter Aufruf diesen, übernimmt er sie.
  if (schmutzig && vorwahl && vorwahl !== aktuellerPatient) {
    const ok = await darfVerwerfen();
    if (nr !== panelNr) return;
    if (ok) leereAuswahl(); else vorwahl = null;
  }
  // Entwurf überlebt den Wechsel in ein anderes Panel. Sonst verschwindet der alte Patient SOFORT,
  // nicht erst nach dem Laden — er stünde sonst bedienbar da, während ein anderer gemeint ist.
  const entwurf = schmutzig;
  if (!entwurf) leereAuswahl();
  const ok = await ladePatienten();
  if (nr !== panelNr) return;
  if (!ok) { vorwahl = null; return; }
  listeFrisch = true;
  await suche?.refresh?.();
  if (nr !== panelNr) return;
  const ziel = vorwahl; vorwahl = null;
  if (entwurf || !ziel) { zeigePatientName(); return; }
  // Vorwahl nur, wenn der Patient in dieser (standortgefilterten) Liste steht.
  if (!patienten.some((l) => l.id === ziel)) {
    d.showToast?.('Dieser Patient gehört nicht zum gewählten Standort.', 'error');
    return;
  }
  sel.value = ziel;
  zeigePatientName();
  await waehlePatient(ziel, { direkt: true });
}

/** Auswahl durch den Nutzer: erst nach Rückfrage, wenn ein Entwurf offen ist. */
async function patientGewaehlt(id) {
  if (istKiosk()) return;
  const zurueck = () => { $('anamPatientSelect').value = aktuellerPatient || ''; zeigePatientName(); };
  if (speicherLauf) {
    zurueck();
    d.showToast('Es wird gerade gespeichert. Bitte kurz warten.', 'error');
    return;
  }
  const nr = ++panelNr; vorwahl = null;
  // Ohne Entwurf kein await: alte Werte und „Speichern" müssen sofort weg sein, nicht einen Takt später.
  if (schmutzig) {
    const ok = await darfVerwerfen();
    if (nr !== panelNr) return;
    if (!ok) { zurueck(); return; }
  }
  $('anamPatientSelect').value = id || '';
  zeigePatientName();
  await waehlePatient(id);
}

// ── Physio: bisheriges Markup ───────────────────────────────────────────────

const PHYSIO_CHECKS = [
  ['anamChkBeschwerden', 'anamBeschwerdenOther', 'anamHauptbeschwerde', 'hauptbeschwerde'],
  ['anamChkVorerkrankungen', 'anamVorerkrankungenOther', 'anamVorerkrankungen', 'vorerkrankungen'],
  ['anamChkOperationen', 'anamOperationenOther', 'anamOperationen', 'operationen', 'keine OP'],
  ['anamChkMedikamente', 'anamMedikamenteOther', 'anamMedikamente', 'medikamente', 'keine Medikamente'],
  ['anamChkAllergien', 'anamAllergienOther', 'anamAllergien', 'allergien', 'keine Allergien'],
  ['anamChkBeruf', 'anamBerufOther', 'anamBeruf', 'beruf'],
  ['anamChkSport', 'anamSportOther', 'anamSport', 'sport', 'kein Sport'],
  ['anamChkDiagnose', 'anamDiagnoseOther', 'anamDiagnose', 'diagnose'],
];
const erzeugteAnamAngaben = new WeakMap();

function waehleExklusiveAnamOption(gruppe, auswahl, negativ) {
  if (!negativ || !auswahl.checked) return;
  gruppe.forEach((option) => {
    if (option !== auswahl && (auswahl.value === negativ || option.value === negativ)) option.checked = false;
  });
}

function getAnamChecks(containerId) {
  const wrap = $(containerId);
  return wrap ? Array.from(wrap.querySelectorAll('input[type="checkbox"]:checked')).map((cb) => cb.value) : [];
}

function setAnamChecks(containerId, text) {
  const items = text.split(',').map((s) => s.trim());
  $(containerId)?.querySelectorAll('input[type="checkbox"]').forEach((cb) => { cb.checked = items.includes(cb.value); });
}

/** Entfernt pro erzeugtem Eintrag genau einen vollständigen Treffer. Der restliche Freitext bleibt erhalten. */
function ohneErzeugteAnamAngaben(text, angaben) {
  const teile = text.split(',');
  for (const angabe of angaben) {
    const suchteile = angabe.split(',').map((teil) => teil.trim());
    const index = teile.findIndex((_, i) => suchteile.every((teil, j) => teile[i + j]?.trim() === teil));
    if (index >= 0) teile.splice(index, suchteile.length);
  }
  return teile.join(',').trim();
}

function syncAnamTextarea(containerId, otherInputId, textareaId) {
  const ta = $(textareaId);
  const freitext = ohneErzeugteAnamAngaben(ta.value, erzeugteAnamAngaben.get(ta) || []);
  const other = $(otherInputId)?.value.trim() || '';
  const vals = getAnamChecks(containerId).filter((wert) => ohneErzeugteAnamAngaben(other, [wert]) === other);
  if (other) vals.push(other);
  const erzeugt = [...new Set(vals)].filter((wert) => ohneErzeugteAnamAngaben(freitext, [wert]) === freitext);
  erzeugteAnamAngaben.set(ta, erzeugt);
  ta.value = [...erzeugt, freitext].filter(Boolean).join(', ');
}

function anamKonflikt(text, negativ) {
  if (!negativ || !text) return false;
  const angaben = text.toLowerCase().split(/[,;\n]/).map((teil) => teil.trim()).filter(Boolean);
  const nein = negativ.toLowerCase();
  return angaben.includes(nein) && angaben.some((teil) => teil !== nein);
}

function setzePhysioFehler(feld, meldung = '') {
  const hinweis = $(`${feld.id}Fehler`);
  if (!hinweis) return;
  if (hinweis.textContent !== meldung) hinweis.textContent = meldung;
  hinweis.hidden = !meldung;
  if (meldung) feld.setAttribute('aria-invalid', 'true');
  else feld.removeAttribute('aria-invalid');
}

function pruefePhysioGruppe(textarea, negativ) {
  const meldung = anamKonflikt(textarea.value, negativ)
    ? `„${negativ}“ und weitere Angaben widersprechen sich. Bitte Auswahl oder Freitext korrigieren.` : '';
  setzePhysioFehler(textarea, meldung);
  return meldung;
}

const MAX_ALTE_REZEPT_SITZUNGEN = 32767;

function ungueltigeRezeptSitzungen(anzahl, max = MAX_ALTE_REZEPT_SITZUNGEN) {
  return anzahl != null && (!Number.isInteger(anzahl) || anzahl < 0 || anzahl > max);
}

function pruefeRezeptSitzungsfeld(feld, max) {
  const roh = feld.value;
  const ungueltig = feld.validity?.badInput || (roh !== '' && (!/^\d+$/.test(roh) || ungueltigeRezeptSitzungen(Number(roh), max)));
  const meldung = ungueltig ? `Bitte eine ganze Zahl von 0 bis ${max} eingeben oder das Feld leer lassen.` : '';
  setzePhysioFehler(feld, meldung);
  return meldung;
}

/**
 * Der Regler steht technisch immer auf einer Zahl. Ohne eigenen Merker wurde aus „nicht gefragt"
 * beim Speichern „0 von 10" (bis 29.11.2026) — deshalb zählt der Wert erst nach einer Bedienung.
 */
function setzeSkala(wert) {
  const s = $('anamSchmerzSkala'); const gesetzt = wert != null && wert !== '';
  s.value = gesetzt ? String(wert) : '0';
  s.dataset.gesetzt = gesetzt ? '1' : '';
  $('anamSkalaVal').textContent = gesetzt ? String(wert) : '–';
  s.ariaValueText = gesetzt ? `${wert} von 10` : 'nicht erfasst';
  if ($('anamSkalaLeer')) $('anamSkalaLeer').hidden = !gesetzt;
}

function leerePhysio() {
  $('anamBeschwerdeSeit').value = '';
  setzeSkala(null);
  $('anamRaucher').checked = false;
  $('anamArztName').value = ''; $('anamArztNummer').value = '';
  const sitzungen = $('anamRezeptSitzungen');
  sitzungen.value = '';
  setzePhysioFehler(sitzungen);
  $('anamHausbesuch').checked = false;
  $('anamWuensche').value = ''; $('anamNotizen').value = '';
  PHYSIO_CHECKS.forEach(([cId, oId, tId]) => {
    $(cId)?.querySelectorAll('input[type="checkbox"]').forEach((cb) => { cb.checked = false; });
    if ($(oId)) $(oId).value = '';
    const feld = $(tId);
    if (feld) {
      feld.value = '';
      erzeugteAnamAngaben.delete(feld);
      setzePhysioFehler(feld);
    }
  });
  document.querySelectorAll('input[name="anamVerlauf"], input[name="anamSchmerzArt"]').forEach((r) => { r.checked = false; });
  $('anamSchmerzArtOther').value = '';
}

function resetForm() {
  ++ladeNr; ++standNr; ++vergleichNr; geladeneNr = null;
  aktuelleRow = null; aktuellerPatient = null; vorschlaege = {}; startwerte = {};
  verlauf = []; verlaufOk = false; standRow = null;
  beschwerden = []; beschwerdenOk = false; tabelleDa = false; auswahl = ALLGEMEIN; eintragId = null; kioskNotizen = null;
  $('anamAufnahme').value = alsISODatum(new Date());
  schliesseBogen();
  if ($('anamRxContext')) $('anamRxContext').style.display = 'none';
  leereDruck();
  ansicht = 'leer';
  aktualisiereAnsicht();
  aktualisiereKopf();
}

/** Der Druckbereich enthält Name und alle Angaben: nie für den nächsten Patienten oder den Kiosk stehen lassen. */
function leereDruck() {
  for (const id of ['anamPrintPatient', 'anamPrintFields', 'anamPrintDate', 'anamPrintNotes']) { const el = $(id); if (el) el.textContent = ''; }
}

/** Was der Schreibvorgang gerade speichert, darf niemand gleichzeitig ändern, verwerfen oder wechseln. */
async function mitSperre(fn) {
  speicherLauf = fn();
  setzeSperre();
  try { return await speicherLauf; } finally { speicherLauf = null; setzeSperre(); }
}

function setzeSperre() {
  const an = !!speicherLauf;
  for (const id of ['anamBogen', 'anamDatumKarte', 'anamUebersicht', 'anamListe', 'anamBeschwerdeKarte']) { const el = $(id); if (el) el.inert = an; }
  for (const id of ['anamPatientSuche', 'anamPatientSelect']) { const el = $(id); if (el) el.disabled = an || istKiosk(); }
  meldeBereitschaft();
}

/** kiosk.js liest das: übergeben wird nur ein vollständig geladener, gerade nicht speichernder Stand. */
function meldeBereitschaft() {
  const panel = $('panel-anamnese'); if (!panel) return;
  panel.dataset.anamBereit = geladeneNr === ladeNr && aktuellerPatient && (!einzeln() || beschwerdenOk) ? '1' : '';
  panel.dataset.anamSpeichert = speicherLauf ? '1' : '';
  panel.dataset.anamIntern = internOffen() ? '1' : '';
}

/**
 * Interne Angaben im Entwurf, die vom gespeicherten Stand abweichen. Am Kiosk gelten nur gespeicherte
 * Praxiswerte; ein Entwurf ginge beim Speichern durch den Patienten still verloren.
 */
function internOffen() {
  if (ansicht === 'beschwerde') return schmutzig && !istKiosk();
  if (ansicht !== 'formular' || istKiosk()) return false;
  const gleich = (a, b) => String(a ?? '').trim() === String(b ?? '').trim();
  const def = bogenDef(); const { behandler } = bogenOpt();
  if (def.fachbereich === 'physio') return !gleich($('anamNotizen').value, aktuelleRow?.notizen);
  const wurzel = $('anamDynForm'); if (!wurzel?.firstChild) return false;
  const roh = liesForm(wurzel, def);
  return def.felder.some((f) => f.nurPraxis && (behandler || !f.nurBehandler) && !gleich(roh[f.id], aktuelleRow?.felder?.[f.id]));
}

/** Bogen schließen und seine Werte aus dem DOM nehmen. */
function schliesseBogen() {
  bogen = null; beBogen = null; schmutzig = false; kioskNotizen = null; praxisWerte = {}; formularart = null;
  $('anamSaveBtn').disabled = true;
  if ($('anamAbgleich')) $('anamAbgleich').checked = false;
  leerePhysio();
  const dyn = $('anamDynForm'); if (dyn) { dyn.innerHTML = ''; dyn.hidden = true; }
}

// ─────────────────────────────────────────────────────────────────────────────
// Ansichten: leer → Übersicht → Bogen
// ─────────────────────────────────────────────────────────────────────────────

function zeige(id, an) { const el = $(id); if (el) el.hidden = !an; }

/** Solange kein Patient gewählt ist: der Ablauf in drei Schritten. Am Tablet des Patienten nie. @param {boolean} an */
function zeichneStart(an) {
  zeigeStart($('anamGeteilt'), an ? {
    titel: 'Anamnese', unter: 'Aufnahmebogen und früherer Stand je Patient',
    schritte: ['Links den Patienten wählen', 'Letzten Stand prüfen oder neu erheben', 'Selbst ausfüllen oder das Tablet an den Patienten übergeben'],
  } : null);
}

function aktualisiereAnsicht() {
  const kiosk = istKiosk();
  zeichneStart(ansicht === 'leer' && !kiosk);
  zeige('anamZurStart', ansicht === 'uebersicht' && !kiosk);
  const gesamt = ansicht === 'uebersicht' && !kiosk; const formularAn = ansicht === 'formular';
  const liste = einzeln();
  const sitzungen = $('anamRezeptSitzungen');
  if (sitzungen) sitzungen.max = String(liste ? MAX_BESCHWERDE_REZEPT_SITZUNGEN : MAX_ALTE_REZEPT_SITZUNGEN);
  const beDetail = gesamt && liste && auswahl !== ALLGEMEIN; const beForm = ansicht === 'beschwerde';
  const uebersicht = gesamt && !beDetail;   // Übersicht der allgemeinen Angaben
  zeige('anamListe', gesamt && liste);
  zeige('anamBeschwerdeKarte', (beDetail || beForm) && !kiosk);
  const panel = $('panel-anamnese'); if (panel) { panel.dataset.anamAnsicht = kiosk ? 'formular' : ansicht; panel.dataset.anamRaster = gesamt && liste ? '1' : ''; }
  zeige('anamLeer', ansicht === 'leer' && !kiosk);
  // Dieselbe Gruppe blendet auch kiosk.js aus; das Ereignis kommt nach dessen Freigabe.
  const rezept = $('anamRezeptBtn')?.closest?.('.form-group'); if (rezept) rezept.hidden = kiosk || ansicht === 'leer';
  const datumLabel = $('anamAufnahmeLabel');
  if (datumLabel) datumLabel.textContent = !uebersicht ? 'Aufnahmedatum' : liste ? 'Datum der neuen allgemeinen Angaben' : 'Datum der neuen Anamnese';
  if ($('anamNeuBtn')) $('anamNeuBtn').textContent = !liste ? 'Neue Anamnese' : aktuelleRow ? 'Neu erheben' : 'Angaben erfassen';
  if ($('anamDatumTitel')) $('anamDatumTitel').textContent = liste ? 'Allgemeine Angaben neu erheben' : 'Neue Anamnese anlegen';
  zeige('anamDatumTitel', uebersicht);
  zeige('anamDatumKarte', (uebersicht || formularAn) && !kiosk);
  zeige('anamVerlaufHost', uebersicht);
  zeige('anamNeuBtn', uebersicht);
  zeige('anamNeuLeerBtn', uebersicht && !!aktuelleRow);
  zeige('anamUebersicht', uebersicht);
  zeige('anamDanke', ansicht === 'danke' && kiosk);
  const rx = $('anamRxContext'); if (rx) rx.hidden = kiosk;   // Verordnung („überfällig") ist nichts für den Patienten
  zeige('anamBogen', formularAn);
  zeige('anamBogenKopf', formularAn && !kiosk);
  zeige('anamAbgleichZeile', formularAn && abgleichNoetig());
  if ($('anamName')) $('anamName').textContent = kiosk || ansicht === 'leer' ? '' : patientName(aktuellerPatient);
  const gueltigGezeigt = uebersicht && !!aktuelleRow && standRow?.id === aktuelleRow.id;
  zeige('anamKorrekturBtn', gueltigGezeigt);
  zeige('anamPrintBtn', gueltigGezeigt);
  // In der Praxis gehören diese Karten zu den einzelnen Beschwerden; ein Kiosk-Entwurf bleibt vollständig sichtbar.
  document.querySelectorAll('[data-anam-teil="beschwerde"]').forEach((el) => { el.hidden = liste && !kiosk && bogen?.modus !== 'kiosk'; });
  if (kiosk) leereDruck();
  if (!gesamt && $('anamListe')) $('anamListe').innerHTML = '';
  if (!beDetail && !beForm && $('anamBeschwerdeKarte')) $('anamBeschwerdeKarte').innerHTML = '';
  if (!uebersicht) {
    // Auch aus dem DOM: der Kiosk darf Verlauf und Übersicht nicht enthalten (legal-de 29.11.2026).
    ++standNr; ++vergleichNr;
    for (const id of ['anamVerlaufHost', 'anamStandHost', 'anamKopfBox']) { const el = $(id); if (el) el.innerHTML = ''; }
  }
  // Interne Notizen sieht der Patient nicht; beim Speichern bleiben sie erhalten.
  const notiz = $('anamNotizen');
  if (kiosk && kioskNotizen === null) { kioskNotizen = notiz.value; notiz.value = ''; }
  else if (!kiosk && kioskNotizen !== null) { notiz.value = kioskNotizen; kioskNotizen = null; }
  const notizGruppe = notiz.closest?.('.form-group'); if (notizGruppe) notizGruppe.hidden = kiosk;
  meldeBereitschaft();   // zuletzt: liest die eben zurückgesetzten Notizen
  zeichneAbschnitte(formularAn && !kiosk);
  if ($('anamZurueckText')) $('anamZurueckText').textContent = gesamt ? (liste ? 'Beschwerden' : 'Patient wählen') : 'Übersicht';
  // Handy: Bogen und Stand stehen allein da. Bei Physio bleibt zuerst die Liste der Beschwerden stehen.
  if (!kiosk && (!gesamt || !liste)) zeigePerson($('anamGeteilt'), ansicht !== 'leer');
}

function abgleichNoetig() {
  if (!bogen || istKiosk()) return false;
  if (bogen.modus === 'kiosk') return true;   // vom Patienten begonnen, jetzt speichert die Praxis
  if (bogen.leer) return true;                // leer über einem vorhandenen Stand: löst ihn vollständig ab
  return !!bogen.basis && (bogen.modus === 'neu' || !bogen.basis.geprueft_am);
}

const grenzen = (modus) => datumsGrenzen({ modus, gueltig: aktuelleRow, verlauf, verlaufOk, heute: alsISODatum(new Date()) });

/** Grenzen am Feld setzen und Hinweis zeigen. @returns {string} Fehlermeldung oder '' */
function pruefeAufnahme(modus) {
  const feld = $('anamAufnahme'); const g = grenzen(modus);
  feld.min = g.min; feld.max = g.max;
  const fehler = pruefeDatum(feld.value, g);
  const hinweis = $('anamDatumHinweis');
  if (hinweis) {
    const belegt = modus === 'neu' && verlauf.some((v) => tagVon(v) === feld.value);
    hinweis.textContent = fehler || (belegt
      ? 'Für dieses Datum gibt es schon eine Anamnese. Es entsteht eine weitere Fassung, die alte bleibt erhalten.' : '');
    hinweis.classList?.toggle('is-fehler', !!fehler);
  }
  return fehler;
}

function zeigeUebersicht(fassung = standRow || aktuelleRow) {
  ansicht = 'uebersicht';
  standRow = fassung && fassung.id === aktuelleRow?.id ? aktuelleRow : fassung;
  if (auswahl !== ALLGEMEIN && !beschwerden.some((b) => b.id === auswahl)) auswahl = ALLGEMEIN;
  aktualisiereAnsicht();
  if (istKiosk()) return;
  if (einzeln() && $('anamListe')) {
    $('anamListe').innerHTML = auswahlHtml({ liste: beschwerden, auswahl, row: aktuelleRow, fehler: !beschwerdenOk, esc });
    if (auswahl !== ALLGEMEIN) { zeichneBeschwerde(); return; }
  }
  pruefeAufnahme('neu');
  const leiste = $('anamVerlaufHost');
  if (leiste) {
    leiste.innerHTML = !verlaufOk
      ? '<p class="anam-hinweis is-fehler">Frühere Daten konnten nicht geladen werden.</p>'
      : verlauf.length ? leisteHtml(verlauf, standRow?.id, esc) : '';
  }
  zeichneStand();
  aktualisiereKopf();
}

async function nameVon(row) {
  if (!row?.created_by) return '';
  // profiles hat keine first_name/last_name (Namen: owner_first_name/owner_last_name) — bis 30.09.2026 400 bei jedem Öffnen (canli-test).
  const { data: c } = await d.supabase.from('profiles').select('owner_first_name,owner_last_name,business_name').eq('id', row.created_by).maybeSingle();
  return c ? [c.owner_first_name, c.owner_last_name].filter(Boolean).join(' ') || c.business_name || '' : '';
}

async function zeichneStand() {
  const host = $('anamStandHost'); if (!host) return;
  const row = standRow; const nr = ++standNr; const def = formular(fachbereich());
  if (!row) { host.hidden = true; host.innerHTML = ''; return; }
  const zeichne = (ersteller) => {
    host.innerHTML = standHtml({ def, row, verlauf, ersteller, einzeln: einzeln(), esc });
    host.hidden = false;
    const alle = $('anamAlle');
    alle?.addEventListener('toggle', () => { alle.querySelector('div').innerHTML = alle.open ? alleHtml(def, row, esc) : ''; });
    $('anamVergleichWahl')?.addEventListener('change', (e) => vergleiche(row, e.target.value));
  };
  zeichne('');
  const ersteller = await nameVon(row).catch(() => '');
  // Nur die Herkunftszeile nachtragen: ein zweites Zeichnen würde Aufgeklapptes wieder schließen.
  if (ersteller && nr === standNr) {
    const zeile = host.querySelector('.anam-herkunft');
    if (zeile) zeile.textContent = herkunftText(row, ersteller, verlauf);
  }
}

// ── Beschwerden (Physio) ────────────────────────────────────────────────────

const gewaehlte = () => beschwerden.find((b) => b.id === auswahl) || null;

async function zeichneBeschwerde() {
  const karte = $('anamBeschwerdeKarte'); const b = gewaehlte(); if (!karte || !b) return;
  const nr = ++standNr; const lade = ladeNr;
  karte.innerHTML = detailHtml({ b, eintragId, esc });
  const e = findeEintrag(b, eintragId);
  const name = e ? await nameVon(e).catch(() => '') : '';
  if (!name || nr !== standNr || lade !== ladeNr || istKiosk()) return;
  const zeile = $('anamBeHerkunft'); if (zeile) zeile.textContent = herkunft(e, name);
}

function waehleAuswahl(id) {
  if (!id || ansicht !== 'uebersicht' || speicherLauf || istKiosk()) return;
  auswahl = id; eintragId = null;
  zeigeUebersicht(aktuelleRow);
  [...($('anamListe')?.querySelectorAll?.('[data-anam-auswahl]') || [])].find((el) => el.dataset.anamAuswahl === id)?.focus?.({ preventScroll: true });
}

const darfBeschwerdeAendern = () => ansicht === 'uebersicht' && einzeln() && beschwerdenOk && !istKiosk() && !speicherLauf
  && geladeneNr === ladeNr && !!aktuellerPatient;

function oeffneBeschwerdeBogen(modus) {
  if (!darfBeschwerdeAendern()) return;
  const b = modus === 'neu' ? null : gewaehlte();
  if (modus !== 'neu' && (!b || b.nurLesen)) return;
  const eintrag = modus === 'korrektur' ? findeEintrag(b, eintragId) : null;
  if (modus === 'korrektur' && !zustand(b).angaben.includes(eintrag)) return;
  schliesseBogen();
  beBogen = { modus, id: b?.id || neueId(), eintrag, versuch: {} };
  ansicht = 'beschwerde';
  aktualisiereAnsicht();
  const karte = $('anamBeschwerdeKarte');
  karte.innerHTML = bogenHtml({ modus, b, eintrag, heute: alsISODatum(new Date()), esc });
  aktualisiereZuordnung(karte);
  const sitzungen = karte.querySelector('#anamBe_rezept_sitzungen');
  if (sitzungen) sitzungen.oninput = () => setzePhysioFehler(sitzungen);
  if (modus !== 'zuordnung') d.wireArztFeld?.({ name: 'anamBe_arzt_name', tel: 'anamBe_arzt_nummer', plus: false });
  $('anamBeTitel')?.focus?.();
}

async function speichereBeschwerde() {
  if (speicherLauf || !beBogen || ansicht !== 'beschwerde' || istKiosk()) return;
  const { modus, id, eintrag, versuch } = beBogen;
  const karte = $('anamBeschwerdeKarte'); const heute = alsISODatum(new Date());
  const melde = (text) => { const el = $('anamBeFehler'); if (el) el.textContent = text; };
  melde('');
  const teile = [];
  if (modus === 'neu' || modus === 'zuordnung') {
    const zuordnung = liesZuordnung(karte);
    const gleiche = findeGleiche(beschwerden, zuordnung, id);
    const fehler = pruefeZuordnung(zuordnung) || (gleiche
      ? `„${beschwerdeTitel(gleiche)}" gibt es schon${zustand(gleiche).status === 'aktiv' ? '' : ' (abgeschlossen)'}. Bitte dort „Neuer Eintrag" wählen.` : '');
    if (fehler) { melde(fehler); return; }
    teile.push({ art: 'zuordnung', datum: heute, daten: zuordnung });
  }
  if (modus !== 'zuordnung') {
    const sitzungen = karte.querySelector('#anamBe_rezept_sitzungen');
    if (pruefeRezeptSitzungsfeld(sitzungen, MAX_BESCHWERDE_REZEPT_SITZUNGEN)) {
      const details = sitzungen.closest('details');
      if (details) details.open = true;
      sitzungen.focus();
      return;
    }
    const { datum, ...daten } = liesAngaben(karte);
    const fehler = pruefeEintrag({ datum, ...daten }, heute);
    if (fehler) { melde(fehler); return; }
    teile.push({ art: 'angaben', datum, daten, ersetzt: eintrag?.id || null });
    // Rückfall: im selben INSERT wieder aktiv, sonst fehlt er auf der Terminkarte. Immer mitschicken —
    // abgeschlossen haben kann sie auch jemand anderes, während der Bogen offen war.
    if (modus === 'eintrag') teile.push({ art: 'status', datum: heute, daten: { status: 'aktiv' } });
  }
  await schreibeBeschwerde(id, () => speichereEintraege(d.supabase, beschwerdeZiel(id), teile, versuch),
    { text: 'Beschwerde gespeichert.', melde, weiter: modus !== 'zuordnung' });
}

async function wechsleStatus() {
  const b = gewaehlte(); if (!b || !darfBeschwerdeAendern()) return;   // auch „Bisherige": sonst bliebe sie für immer auf der Terminkarte
  const status = zustand(b).status === 'aktiv' ? 'abgeschlossen' : 'aktiv';
  await schreibeBeschwerde(b.id, () => speichereEintraege(d.supabase, beschwerdeZiel(b.id), [{ art: 'status', datum: alsISODatum(new Date()), daten: { status } }]),
    { text: status === 'aktiv' ? 'Beschwerde wieder aufgenommen.' : 'Beschwerde abgeschlossen.' });
}

async function pruefeEintragKlick() {
  const b = gewaehlte(); if (!b || b.nurLesen || !darfBeschwerdeAendern()) return;
  const e = findeEintrag(b, eintragId); if (!e) return;
  await schreibeBeschwerde(b.id, () => markiereEintragGeprueft(d.supabase, beschwerdeZiel(), e.id), { text: 'Eintrag als geprüft markiert.' });
}

async function schreibeBeschwerde(id, aktion, { text, melde = (t) => d.showToast(t, 'error'), weiter = false }) {
  const patientId = aktuellerPatient; const nr = ladeNr;
  if (!patientId || geladeneNr !== nr || $('anamPatientSelect').value !== patientId) return;
  const r = await mitSperre(aktion).catch(() => ({ unklar: true, error: 'Speichern nicht bestätigt. Bitte Verbindung prüfen.' }));
  if (r.error) {
    if (nr !== ladeNr) {
      d.showToast(r.unklar ? 'Beim vorherigen Patienten ist nicht bestätigt, ob die Beschwerde gespeichert wurde. Bitte dort prüfen.'
        : 'Die Beschwerde des vorherigen Patienten wurde NICHT gespeichert.', 'error');
      return;
    }
    // Ohne Bogen (Status, Prüfen) hält nichts die Eingabe fest: zeigen, was wirklich gespeichert ist.
    const uebersicht = ansicht === 'uebersicht';
    melde(uebersicht && r.unklar ? 'Speichern nicht bestätigt. Der gespeicherte Stand wird neu geladen.' : r.error);
    if (uebersicht) await waehlePatient(patientId, { zeige: id });
    return;
  }
  d.showToast(text);
  if (nr !== ladeNr) return;
  schmutzig = false;
  if (await waehlePatient(patientId, { zeige: id }) && weiter) d.nachSpeichern?.();   // Hausbesuch-Ablauf
}

/** Klicks in Auswahl und Beschwerde-Karte. */
function beschwerdeKlick(e) {
  const ziel = e.target?.closest?.('[data-anam-eintrag],[data-anam-be]');
  if (!ziel) return;
  const { anamEintrag, anamBe } = ziel.dataset;
  if (anamEintrag) {
    eintragId = anamEintrag;
    zeichneBeschwerde();
    $('anamBeschwerdeKarte')?.querySelector?.('[aria-pressed="true"]')?.focus?.();
  } else if (anamBe === 'speichern') speichereBeschwerde();
  else if (anamBe === 'abbrechen') zurueckZurUebersicht();
  else if (anamBe === 'status') wechsleStatus();
  else if (anamBe === 'pruefen') pruefeEintragKlick();
  else if (anamBe === 'neuladen') { if (ansicht === 'uebersicht' && !speicherLauf) waehlePatient(aktuellerPatient, { zeige: auswahl }).then(() => zeigePerson($('anamGeteilt'), false)); }   // Handy: in der Liste bleiben
  else oeffneBeschwerdeBogen(anamBe);
}

/** Datum oder Version in der Leiste gewählt (schreibgeschützte Ansicht). */
async function zeigeFassung(id) {
  if (!id || ansicht !== 'uebersicht' || istKiosk() || !aktuellerPatient) return;
  if (id === aktuelleRow?.id) { zeigeUebersicht(aktuelleRow); return; }
  const nr = ++standNr; const lade = ladeNr;
  const { row, fehler } = await ladeFassung(d.supabase, id, aktuellerPatient, fachbereich(), d.getOwnerId());
  if (nr !== standNr || lade !== ladeNr || ansicht !== 'uebersicht' || istKiosk()) return;
  if (fehler) { d.showToast('Diese Fassung konnte nicht geladen werden.', 'error'); return; }
  zeigeUebersicht(row);
  $('anamVerlaufHost')?.querySelector('[aria-pressed="true"]')?.focus?.();
}

async function vergleiche(row, id) {
  const nr = ++vergleichNr; const lade = ladeNr; const stand = standNr;
  const ziel = $('anamVergleichErgebnis'); if (!ziel) return;
  ziel.innerHTML = '';
  if (!id) return;
  const { row: andere, fehler } = id === aktuelleRow?.id ? { row: aktuelleRow, fehler: false }
    : await ladeFassung(d.supabase, id, aktuellerPatient, fachbereich(), d.getOwnerId());
  if (nr !== vergleichNr || lade !== ladeNr || stand !== standNr || istKiosk()) return;
  ziel.innerHTML = fehler ? '<p class="anam-hinweis is-fehler">Diese Fassung konnte nicht geladen werden.</p>'
    : vergleichHtml(formular(fachbereich()), row, andere, esc, einzeln());
}

/** Ohne Antwort ist offen, ob es die Tabelle gibt: Eine Korrektur könnte auf älteren Boxen Beschwerden leeren. */
const BESCHWERDEN_UNKLAR = 'Die Beschwerden konnten nicht geladen werden. Bitte zuerst „Erneut laden" wählen.';

/**
 * Bogen öffnen — erst hier kommen Werte in das Formular.
 *  · neu:       Vorlage aus dem gültigen Stand (Beschwerden leer) oder mit `leer` ohne Vorlage
 *  · korrektur: gültiger Stand vollständig, Datum darf zurück
 *  · kiosk:     wie bisher der gültige Stand, Datum = heute
 */
function oeffneBogen(modus, { leer = false } = {}) {
  if (geladeneNr !== ladeNr || !aktuellerPatient) return;
  if (!beschwerdenOk && modus !== 'kiosk') { d.showToast(BESCHWERDEN_UNKLAR, 'error'); return; }
  const fb = fachbereich(); const def = formular(fb);
  if (modus === 'korrektur' && !aktuelleRow) return;
  if (modus === 'kiosk') $('anamAufnahme').value = alsISODatum(new Date());
  if (modus === 'korrektur') $('anamAufnahme').value = tagVon(aktuelleRow);
  if (modus !== 'kiosk' && pruefeAufnahme(modus) && modus === 'neu') { $('anamAufnahme').focus?.(); return; }

  schliesseBogen();
  // Einzeln gespeicherte Beschwerden stehen in keinem Bogen — der Kiosk würde sie sonst als neue Angabe speichern.
  const basis = leer ? null : modus === 'neu' || einzeln() ? vorlageFuerNeu(def, aktuelleRow, einzeln()) : hebeAn(def, aktuelleRow);
  // Eine Korrektur behält die Art des Bogens. Ein neuer Bogen richtet sich nach dem Geburtsdatum; ohne Datum wird gefragt.
  const gespeichert = modus === 'korrektur' ? formularartVon(def, aktuelleRow.felder) : null;
  if (def.arten) formularart = gespeichert || vorschlagFormularart(leadGeburtsdatum(patienten.find((l) => l.id === aktuellerPatient)), alsISODatum(new Date()));
  bogen = { modus, basis, leer: leer && !!aktuelleRow, beschwerdeId: neueId(), versuch: {},
    artText: gespeichert ? 'Wie im gespeicherten Bogen.' : 'Vorschlag nach Geburtsdatum.', werte: {} };
  ansicht = 'formular';
  vorschlaege = {};
  zeichneFormular();
  if (fb === 'physio') {
    if (basis) fuellePhysio(basis);
  } else {
    const wurzel = $('anamDynForm');
    if (basis) {
      const roh = rohAusRow(def, basis);
      for (const f of def.felder) if (f.nurPraxis) praxisWerte[f.id] = roh[f.id];
      bogen.werte = roh;
      schreibeForm(wurzel, def, roh);
    }
    else if (!aktuelleRow) {
      // Übergang: noch keine Podo-Anamnese → alte Fußbefund-Risiken nur VORSCHLAGEN (nie still übernehmen).
      vorschlaege = startwerte.vorschlaege || {};
      if (startwerte.arzt) schreibeForm(wurzel, def, { ...liesForm(wurzel, def), hausarzt: startwerte.arzt });
    }
    aktualisiereSichtbarkeit(wurzel, bogenDef(), istKiosk());
    zeigeVorschlaege(wurzel);
  }
  beschrifteBogen();
  $('anamSaveBtn').disabled = false;
  aktualisiereAnsicht();
  if (istKiosk()) return;
  // Handy: der Bogen beginnt oben mit dem Zurück-Knopf, auch wenn der Stand davor gescrollt war.
  const schmal = istSchmal();
  if (schmal) $('mainArea')?.scrollTo?.(0, 0);
  $('anamBogenTitel')?.focus?.({ preventScroll: schmal });
}

function beschrifteBogen() {
  const { modus, basis, leer } = bogen;
  const was = einzeln() ? 'allgemeinen Angaben' : 'Anamnese';
  const von = aktuelleRow ? datumDe(tagVon(aktuelleRow), '—') : '';
  const titel = $('anamBogenTitel');
  if (titel) {
    titel.textContent = modus === 'kiosk' ? 'Vom Patienten am Tablet begonnen, noch nicht gespeichert. Bitte gemeinsam prüfen.'
      : modus === 'korrektur' ? `Korrektur der ${was} vom ${von}. Die bisherige Fassung bleibt erhalten.`
        : basis ? `Neue Anamnese, vorausgefüllt aus der Fassung vom ${von}. Bitte Punkt für Punkt prüfen, vor allem Medikamente und Allergien.${einzeln() ? ' Beschwerden speichern Sie einzeln.' : ' Angaben zu den aktuellen Beschwerden sind leer.'}`
          : leer ? `Neue Anamnese ohne Übernahme. Sie ersetzt den gültigen Stand vom ${von}.` : 'Neue Anamnese';
  }
  const abgleich = $('anamAbgleichText');
  if (abgleich) {
    abgleich.textContent = leer
      ? 'Angaben mit dem Patienten abgeglichen. Leere Felder gelten danach als nicht erfasst.'
      : 'Angaben mit dem Patienten abgeglichen';
  }
  $('anamSaveBtn').textContent = modus === 'korrektur' ? 'Korrektur speichern' : 'Anamnese speichern';
}

/** Leer beginnen löst alle bisherigen Angaben ab — auch Allergien, Wünsche und Notizen. */
async function leerBeginnen() {
  const nr = ladeNr;
  if (aktuelleRow && d.frage && await d.frage({
    title: 'Ohne bisherige Angaben beginnen?',
    message: 'Nach dem Speichern gilt nur noch, was Sie neu eintragen. Bisherige Medikamente, Allergien, Wünsche und Notizen stehen dann nur noch in der früheren Fassung. Einzeln gespeicherte Beschwerden bleiben unverändert.',
    confirmText: 'Leer beginnen', cancelText: 'Abbrechen', variant: 'danger',
  }) !== true) return;
  if (nr === ladeNr && ansicht === 'uebersicht' && !istKiosk()) oeffneBogen('neu', { leer: true });
}

async function zurueckZurUebersicht() {
  const nr = ladeNr;
  if (speicherLauf || !(await darfVerwerfen()) || nr !== ladeNr || speicherLauf) return;
  // Nach einem unklaren Versuch kann die Beschwerde schon gespeichert sein: neu laden statt doppelt anlegen.
  const versucht = beBogen?.versuch.offen ? beBogen.id : bogen?.versuch.offen ? bogen.beschwerdeId : null;
  if (versucht) { await waehlePatient(aktuellerPatient, { zeige: versucht }); return; }
  schliesseBogen();
  $('anamAufnahme').value = alsISODatum(new Date());
  zeigeUebersicht(aktuelleRow);
  $('anamNeuBtn')?.focus?.();
}

function fuellePhysio(data) {
  $('anamBeschwerdeSeit').value = data.beschwerde_seit || '';
  setzeSkala(data.schmerz_skala);
  $('anamRaucher').checked = data.raucher === true;
  $('anamArztName').value = data.arzt_name || ''; $('anamArztNummer').value = data.arzt_nummer || '';
  $('anamRezeptSitzungen').value = data.rezept_sitzungen != null ? String(data.rezept_sitzungen) : '';
  $('anamHausbesuch').checked = data.hausbesuch === true;
  $('anamWuensche').value = data.besondere_wuensche || ''; $('anamNotizen').value = data.notizen || '';
  PHYSIO_CHECKS.forEach(([cId, oId, tId, col, negativ]) => {
    const feld = $(tId);
    feld.value = data[col] || '';
    setAnamChecks(cId, feld.value);
    const auswahl = getAnamChecks(cId);
    const andere = $(oId);
    const zusatz = ohneErzeugteAnamAngaben(feld.value, auswahl);
    // Einzeilige Altwerte bleiben über „Andere …“ bearbeitbar. Mehrzeiliger Text bleibt im Textfeld.
    if (andere && zusatz && !/[\r\n]/.test(zusatz)) {
      andere.value = zusatz;
      auswahl.push(zusatz);
    }
    erzeugteAnamAngaben.set(feld, auswahl);
    pruefePhysioGruppe(feld, negativ);
  });
  document.querySelectorAll('input[name="anamVerlauf"]').forEach((r) => { r.checked = r.value === (data.beschwerde_verlauf || ''); });
  document.querySelectorAll('input[name="anamSchmerzArt"]').forEach((r) => { r.checked = r.value === (data.schmerz_art || ''); });
  const andere = document.querySelector('input[name="anamSchmerzArt"][value="andere"]');
  if (andere && !andere.checked) {
    const bekannt = ['stechend', 'dumpf', 'brennend', 'ziehend', 'krampfartig', 'pulsierend'];
    if (data.schmerz_art && !bekannt.includes(data.schmerz_art)) { $('anamSchmerzArtOther').value = data.schmerz_art; andere.checked = true; }
  }
}

function physioSpalten() {
  const getRadio = (n) => document.querySelector(`input[name="${n}"]:checked`)?.value ?? null;
  let schmerzArt = getRadio('anamSchmerzArt');
  if (schmerzArt === 'andere') schmerzArt = $('anamSchmerzArtOther').value.trim() || null;
  const t = (id) => $(id).value.trim() || null;
  const n = (id) => ($(id).value !== '' ? Number($(id).value) : null);
  return {
    hauptbeschwerde: t('anamHauptbeschwerde'), beschwerde_seit: t('anamBeschwerdeSeit'), beschwerde_verlauf: getRadio('anamVerlauf'),
    schmerz_skala: $('anamSchmerzSkala').dataset.gesetzt ? n('anamSchmerzSkala') : null, schmerz_art: schmerzArt, vorerkrankungen: t('anamVorerkrankungen'),
    operationen: t('anamOperationen'), medikamente: t('anamMedikamente'), allergien: t('anamAllergien'), beruf: t('anamBeruf'),
    sport: t('anamSport'), raucher: $('anamRaucher').checked, diagnose: t('anamDiagnose'), arzt_name: t('anamArztName'),
    arzt_nummer: t('anamArztNummer'), rezept_sitzungen: n('anamRezeptSitzungen'), hausbesuch: $('anamHausbesuch').checked,
    besondere_wuensche: t('anamWuensche'),
    notizen: kioskNotizen !== null ? (kioskNotizen.trim() || null) : t('anamNotizen'),
  };
}

// ── Kontext der aktiven Verordnung (unverändert aus dashboard.js) ───────────

async function ladeRxKontext(patientId, nr) {
  const box = $('anamRxContext'); if (!box) return;
  if (!patientId || !d.isPraxisSector(d.getSector())) { box.style.display = 'none'; return; }
  const { data: rx } = await d.supabase.from('prescriptions')
    .select('id, rezept_typ, status, heilmittel, icd10, diagnosegruppe, anzahl_einheiten, frequenz, ausstellungsdatum, gueltig_bis, hausbesuch, is_dringend, prescription_sessions(status)')
    .eq('patient_id', patientId).in('status', ['confirmed', 'in_therapy'])
    .order('created_at', { ascending: false }).limit(1).maybeSingle();
  if (nr !== ladeNr) return;
  if (!rx) { box.style.display = 'none'; return; }

  const typLabel = { standard: 'Standard', blanko: 'Blanko', lhb_bvb: 'LHB/BVB' }[rx.rezept_typ] || rx.rezept_typ;
  const statusLabel = verordnungStatusInfo('physio', rx.status)?.label || rx.status;   // zentral statt Kopie „Erfasst/In Therapie" (17.11.2026)
  // Bei Standard/LHB ist `gueltig_bis` der späteste Behandlungsbeginn (HeilM-RL § 15): nach der ersten Sitzung läuft nichts mehr ab.
  const total = rx.anzahl_einheiten || (rx.prescription_sessions || []).length || 0;
  const done = (rx.prescription_sessions || []).filter((s) => s.status === 'done').length;
  const begonnen = done > 0 && rx.rezept_typ !== 'blanko';
  let farbe = '#15803d', notiz = '';
  if (rx.gueltig_bis && !begonnen) {
    const heute0 = new Date(); heute0.setHours(0, 0, 0, 0);
    const tage = Math.round((new Date(rx.gueltig_bis) - heute0) / 86400000);
    if (tage < 0) { farbe = '#ef4444'; notiz = ' · überfällig'; }
    else if (tage <= 3) { farbe = '#ef4444'; notiz = ` · in ${tage}T`; }
    else if (tage <= 10) { farbe = '#f59e0b'; notiz = ` · in ${tage}T`; }
  }
  const gueltig = begonnen ? 'Behandlung begonnen' : rx.gueltig_bis
    ? `<span style="color:${farbe};font-weight:600;">Gültig bis ${esc(datumDe(rx.gueltig_bis))}${notiz}</span>` : 'Gültig bis —';
  const flags = [rx.is_dringend ? '<span class="badge badge-red">Dringend</span>' : '', rx.hausbesuch ? '<span class="badge badge-blue">Hausbesuch</span>' : ''].filter(Boolean).join(' ');
  $('anamRxBadges').innerHTML = `<span class="badge badge-blue">${esc(typLabel)}</span> <span class="badge badge-gray">${esc(statusLabel)}</span> ${flags}`;
  $('anamRxHeading').textContent = `${rx.heilmittel || '—'}${rx.icd10 ? ' · ' + rx.icd10 : ''}${rx.diagnosegruppe ? ' · ' + rx.diagnosegruppe : ''}`;
  $('anamRxMeta').innerHTML = `${gueltig} · Frequenz: ${esc(rx.frequenz || '—')}`;
  $('anamRxProgressBar').style.width = (total ? Math.round((done / total) * 100) : 0) + '%';
  $('anamRxProgressLabel').textContent = `${done}/${total}`;
  box.style.display = '';
}

/** Hausarzt-Vorbelegung: der verordnende Arzt der jüngsten Verordnung (PRODUKT-ENTSCHEIDUNGEN F). */
async function verordnenderArzt(patientId) {
  try {
    const { data } = await d.supabase.from('prescriptions').select('arzt_id')
      .eq('patient_id', patientId).not('arzt_id', 'is', null).order('created_at', { ascending: false }).limit(1).maybeSingle();
    const a = data?.arzt_id ? (d.getAerzte?.() || []).find((x) => x.id === data.arzt_id) : null;
    return a ? { name: a.arzt_name || '', telefon: a.telefon || a.fax || a.lanr || '' } : null;
  } catch { return null; }
}

/**
 * Patient laden und Übersicht zeigen. `direkt`: Sprung aus Termin oder Akte — ohne vorhandene
 * Anamnese gleich der Bogen. @returns {Promise<boolean>} false, wenn überholt oder fehlgeschlagen
 */
async function waehlePatient(patientId, { direkt = false, zeige: gewuenscht = null } = {}) {
  resetForm();
  const nr = ladeNr;
  ladeRxKontext(patientId, nr).catch(() => { });
  if (!patientId) return false;
  const fb = fachbereich(); const ownerId = d.getOwnerId();
  try {
    if (!(d.getAerzte?.() || []).length) await d.loadAerzte?.();
    if (nr !== ladeNr) return false;
    const [{ row, fehler }, v, be] = await Promise.all([
      ladeAktuelle(d.supabase, patientId, fb, ownerId), ladeVerlauf(d.supabase, patientId, fb, ownerId),
      fb === 'physio' ? ladeBeschwerden(d.supabase, { patientId, ownerId }) : { liste: [], verfuegbar: false, fehler: false },
    ]);
    if (nr !== ladeNr) return false;
    if (fehler) { d.showToast('Anamnese konnte nicht geladen werden.', 'error'); return false; }
    if (!row && fb === 'podo') {
      const [alt, arzt] = await Promise.all([ladeAltrisiken(d.supabase, patientId, ownerId), verordnenderArzt(patientId)]);
      if (nr !== ladeNr) return false;
      startwerte = { vorschlaege: alt ? vorschlaegeAusRisiken(alt.risiken) : {}, arzt };
    }
    aktuelleRow = row; verlauf = v.rows; verlaufOk = !v.fehler;
    beschwerden = be.liste; tabelleDa = be.verfuegbar; beschwerdenOk = !be.fehler;
    auswahl = gewuenscht || sortiere(beschwerden).find((b) => zustand(b).status === 'aktiv')?.id || ALLGEMEIN;
    aktuellerPatient = patientId; geladeneNr = nr;
    if (istKiosk()) oeffneBogen('kiosk');
    else if (direkt && !row && !einzeln()) { oeffneBogen('neu'); } else zeigeUebersicht(row);
    if (gewuenscht && !istKiosk()) zeigePerson($('anamGeteilt'), true);   // eben gespeichert: dieser Stand, nicht die Liste
    return true;
  } catch {
    if (nr === ladeNr) {
      resetForm();
      d.showToast('Anamnese konnte nicht geladen werden.', 'error');
    }
    return false;
  }
}

/**
 * Hat jemand anderes gespeichert, seit der Bogen offen ist? In der Praxis entscheidet der Mensch —
 * außer sein Datum liegt vor der neuen Fassung. Am Kiosk entscheidet nie der Patient.
 */
async function pruefeNeuereFassung(payload, basisId, kiosk) {
  const { row, fehler } = await ladeAktuelle(d.supabase, payload.patient_id, payload.fachbereich, payload.owner_id);
  if (fehler) return 'Nicht gespeichert: Der aktuelle Stand konnte nicht geprüft werden. Bitte erneut speichern.';
  if ((row?.id || null) === basisId) return '';
  if (kiosk) return 'Noch nicht gespeichert. Bitte geben Sie das Tablet an das Praxisteam.';
  if (!row) return 'Nicht gespeichert: Der bisherige Stand ist nicht mehr vorhanden. Bitte den Patienten neu auswählen.';
  const tag = tagVon(row);
  if (payload.aufnahmedatum < tag) {
    return `Nicht gespeichert: Inzwischen gibt es eine Anamnese vom ${datumDe(tag)}. Bitte ein Datum ab diesem Tag wählen. Ihre Eingaben sind noch da.`;
  }
  const trotzdem = await d.frage?.({
    title: 'Neuere Anamnese vorhanden',
    message: `Seit dem Öffnen wurde eine andere Fassung gespeichert (Aufnahme am ${datumDe(tag)}). Wenn Sie speichern, gilt Ihre Fassung vom ${datumDe(payload.aufnahmedatum)}. Angaben, die nur in der anderen stehen, gelten dann nicht mehr. Sie bleibt im Verlauf.`,
    confirmText: 'Trotzdem speichern', cancelText: 'Abbrechen', variant: 'danger',
  });
  return trotzdem === true ? '' : 'Nicht gespeichert. Ihre Eingaben sind noch da.';
}

async function speichere() {
  if (speicherLauf) return;
  const patientId = $('anamPatientSelect').value;
  if (!patientId) { d.showToast('Bitte wählen Sie einen Patienten aus.', 'error'); return; }
  const nr = ladeNr;
  if (geladeneNr !== nr || aktuellerPatient !== patientId || $('anamSaveBtn').disabled || !bogen) return;
  const fb = fachbereich(); const def = bogenDef(); const kiosk = istKiosk(); const opt = bogenOpt(kiosk);
  if (!beschwerdenOk) {
    d.showToast(kiosk ? 'Noch nicht gespeichert. Bitte geben Sie das Tablet an das Praxisteam.' : BESCHWERDEN_UNKLAR, 'error');
    return;
  }
  // Der Patient am Kiosk wählt kein Datum: seine Angaben gelten von heute.
  const aufnahmedatum = kiosk ? alsISODatum(new Date()) : $('anamAufnahme').value;
  if (!kiosk) {
    const datumFehler = pruefeAufnahme(bogen.modus === 'korrektur' ? 'korrektur' : 'neu');
    if (datumFehler) { d.showToast(datumFehler, 'error'); $('anamAufnahme').focus?.(); return; }
    if (abgleichNoetig() && !$('anamAbgleich')?.checked) {
      d.showToast('Bitte bestätigen, dass die Angaben mit dem Patienten abgeglichen sind.', 'error');
      $('anamAbgleich')?.focus?.();
      return;
    }
  }
  let felder = {}; let spalten;
  if (fb === 'physio') {
    spalten = physioSpalten();
    const sitzungen = $('anamRezeptSitzungen');
    const einzel = einzeln();
    const sitzungsfehler = (!einzel || kiosk || bogen.modus === 'kiosk')
      && pruefeRezeptSitzungsfeld(sitzungen, einzel ? MAX_BESCHWERDE_REZEPT_SITZUNGEN : MAX_ALTE_REZEPT_SITZUNGEN);
    const konflikt = PHYSIO_CHECKS.find(([, , tId, , negativ]) => pruefePhysioGruppe($(tId), negativ));
    if (konflikt || sitzungsfehler) {
      d.showToast(konflikt ? 'Bitte die markierten Angaben korrigieren.' : sitzungsfehler, 'error');
      (konflikt ? $(konflikt[2]) : sitzungen).focus?.();
      return;
    }
  } else {
    const wurzel = $('anamDynForm');
    const roh = liesForm(wurzel, def);
    const fehler = validiere(def, antwortAusForm(def, roh, opt).felder, opt);
    wurzel.querySelectorAll('.anf-fehler').forEach((x) => { x.hidden = true; });
    if (fehler.length) {
      fehler.forEach((f) => {
        const box = wurzel.querySelector(`[data-anf-feld="${f.id}"] .anf-fehler`);
        if (box) { box.textContent = f.meldung; box.hidden = false; }
      });
      const erstes = wurzel.querySelector(`[data-anf-feld="${fehler[0].id}"]`);
      const gruppe = erstes?.closest?.('details'); if (gruppe) gruppe.open = true;
      erstes?.querySelector?.('input, textarea')?.focus?.({ preventScroll: true });
      erstes?.scrollIntoView?.({ behavior: 'smooth', block: 'center' });
      d.showToast('Bitte die markierten Pflichtfelder beantworten.', 'error');
      return;
    }
    ({ felder, spalten } = antwortAusForm(def, roh, opt));
  }
  // Physio: Beschwerden gehen in ihre eigene Tabelle; in `anamnese` bleiben die Altspalten leer.
  let vomPatienten = null;
  if (einzeln()) {
    if (bogen.modus === 'kiosk' && hatAngaben(spalten)) {
      const daten = nurFelder(spalten);
      const fehler = pruefeEintrag({ datum: aufnahmedatum, ...daten }, alsISODatum(new Date()));
      if (fehler) { d.showToast(fehler, 'error'); return; }
      vomPatienten = [{ art: 'angaben', datum: aufnahmedatum, daten, quelle: kiosk ? 'kiosk' : 'praxis' }];
    } else if (bogen.versuch.offen) {
      // Geleert, obwohl sie vielleicht schon gespeichert ist: Sie bliebe sonst still gültig.
      d.showToast(kiosk ? 'Noch nicht gespeichert. Bitte geben Sie das Tablet an das Praxisteam.'
        : 'Nicht gespeichert: Die Beschwerde des Patienten ist vielleicht schon gespeichert. Bitte wieder eintragen, speichern und den Eintrag danach berichtigen.', 'error');
      return;
    }
    for (const f of BESCHWERDE_FELDER) spalten[f] = null;
  }
  const payload = baueInsert({
    def, ownerId: d.getOwnerId(), patientId, aufnahmedatum,
    felder, spalten, quelle: kiosk ? 'kiosk' : 'praxis', userId: d.getUserId?.(),
  });
  if (einzeln()) payload.form_version = EINZELN_FORM_VERSION;
  if (kiosk) {
    payload.felder = mitPraxisWerten(def, payload.felder, aktuelleRow);
    if (fb === 'physio') payload.notizen = aktuelleRow?.notizen || null;
    // Herkunft der nie gezeigten Angaben: quelle='kiosk' + uebernommen_von (siehe db/REGISTER.md).
    if (hatPraxisWerte(def, payload)) payload.uebernommen_von = aktuelleRow.id;
  }
  // Dieses Konto hat das Feld nicht gesehen: der gespeicherte Wert bleibt, statt still zu verschwinden.
  if (!opt.behandler) payload.felder = mitPraxisWerten(def, payload.felder, aktuelleRow, (f) => f.nurBehandler);
  const basisId = aktuelleRow?.id || null; const { beschwerdeId, versuch } = bogen;
  const btn = $('anamSaveBtn'); btn.disabled = true;
  let fehler;
  try {
    fehler = await mitSperre(async () => {
      const konflikt = await pruefeNeuereFassung(payload, basisId, kiosk);
      if (konflikt) return konflikt;
      // Zuerst die Beschwerde: scheitert danach die Anamnese, ist nichts verloren, und das erneute
      // Speichern legt sie nicht doppelt an (feste ids im offenen Bogen).
      if (vomPatienten) {
        const b = await speichereEintraege(d.supabase, beschwerdeZiel(beschwerdeId), vomPatienten, versuch);
        if (b.error) return kiosk ? 'Noch nicht gespeichert. Bitte erneut versuchen oder das Praxisteam fragen.' : b.error;
      }
      const r = await speichereNeu(d.supabase, payload);
      if (r.error && vomPatienten) return kiosk ? 'Noch nicht alles gespeichert. Bitte erneut versuchen oder das Praxisteam fragen.' : `Die Beschwerde ist gespeichert, die allgemeinen Angaben noch nicht: ${r.error}`;
      return r.error ? 'Fehler: ' + r.error : '';
    });
  } catch { fehler = 'Nicht gespeichert. Bitte erneut versuchen.'; }
  if (fehler) {
    d.showToast(fehler, 'error');
    if (nr === ladeNr) { btn.disabled = false; btn.focus?.(); }
    return;
  }
  d.showToast(kiosk ? 'Vielen Dank — die Angaben wurden gespeichert.' : einzeln() ? 'Allgemeine Angaben gespeichert.' : 'Anamnese gespeichert.');
  if (nr !== ladeNr) return;
  schmutzig = false;
  if (kiosk && istKiosk()) { kioskFertig(); return; }
  if (await waehlePatient(patientId, { zeige: vomPatienten ? beschwerdeId : ALLGEMEIN })) d.nachSpeichern?.();   // Hausbesuch-Ablauf: Fahrt beenden (dashboard.js)
}

/** Nach dem Speichern bleibt nichts vom Patienten auf dem Tablet stehen — auch nicht im Speicher. */
function kioskFertig() {
  const id = aktuellerPatient;
  resetForm();
  aktuellerPatient = id; kioskGespeichert = true; ansicht = 'danke';
  aktualisiereAnsicht();
}

async function druckeInline() {
  const patientId = aktuellerPatient;
  if (!patientId) { d.showToast('Bitte wählen Sie einen Patienten aus.', 'error'); return; }
  const nr = ladeNr;
  if (geladeneNr !== nr || $('anamPatientSelect').value !== patientId) return;
  const fb = fachbereich();
  const { row: a } = await ladeAktuelle(d.supabase, patientId, fb, d.getOwnerId());
  const be = einzeln() ? await ladeBeschwerden(d.supabase, { patientId, ownerId: d.getOwnerId() }) : null;
  if (nr !== ladeNr || istKiosk()) return;
  if (be?.fehler) { d.showToast('Beschwerden konnten nicht geladen werden. Der Ausdruck wäre unvollständig.', 'error'); return; }
  if (!a) { d.showToast('Keine Anamnese für diesen Patienten gefunden.', 'error'); return; }
  const def = formular(fb);
  const name = document.querySelector('#anamPatientSelect option:checked')?.textContent || 'Unbekannt';
  const p = d.getProfile?.() || {};
  $('anamPrintBizName').textContent = p.business_name || '—';
  const bm = []; if (p.city) bm.push(p.city); if (p.phone) bm.push('Tel: ' + p.phone);
  $('anamPrintBizMeta').textContent = bm.join(' · ');
  $('anamPrintDate').textContent = datumDe(a.aufnahmedatum || a.created_at, '—');
  $('anamPrintPatient').innerHTML = `<strong>${esc(name)}</strong> · ${esc(FACHBEREICH_LABEL[fb])} · Version ${esc(a.version ?? 1)}`;
  const zeilen = [{ label: 'Aufnahmedatum', text: datumDe(a.aufnahmedatum, '—') }, ...alleZeilen(def, a, be?.verfuegbar ? be.liste : null)];
  $('anamPrintFields').innerHTML = zeilen.map((z) =>
    `<div class="anamnese-print-row"><div class="anamnese-print-label">${esc(z.label)}</div><div class="anamnese-print-value" style="white-space:pre-line;">${esc(z.text)}</div></div>`).join('');
  $('anamPrintNotesWrap').hidden = true;   // Notizen stehen als Zeile in den Feldern
  d.printArea();
}

export function bindAnamneseEvents() {
  $('anamDetail')?.insertAdjacentHTML?.('afterbegin', zurStartHtml().replace('<button', '<button id="anamZurStart" hidden'));
  verdrahteStart($('anamGeteilt'), { zurStart: async () => {
    if (istKiosk() || speicherLauf || !(await darfVerwerfen())) return false;
    ++panelNr;
    leereAuswahl();
    return true;
  } });
  const sel = $('anamPatientSelect'); if (sel) sel.onchange = (e) => patientGewaehlt(e.target.value);
  const feld = $('anamPatientSuche');
  if (feld) {
    suche = attachPatientSearch(feld, {
      loadLeads: async () => { if (!listeFrisch) await ladePatienten(); listeFrisch = false; return patienten; },
      matches: d.patientMatchesQuery, labelOf: d.displayNameWithBirth, emptyLimit: 20,
      onSelect: (lead) => patientGewaehlt(lead.id),
    });
    feld.addEventListener('blur', zeigePatientName);
  }
  const klick = (id, fn) => { const el = $(id); if (el) el.onclick = fn; };
  klick('anamNeuBtn', () => oeffneBogen('neu'));
  klick('anamNeuLeerBtn', leerBeginnen);
  klick('anamKorrekturBtn', () => oeffneBogen('korrektur'));
  klick('anamZurueckBtn', zurueckZurUebersicht);
  verdrahteListe($('anamGeteilt'), {
    waehle: async ({ dataset: { anamAuswahl, anamFassung, anamAbschnitt } }) => {
      if (anamAbschnitt) springeZu(anamAbschnitt);
      else if (anamAuswahl) waehleAuswahl(anamAuswahl);
      else await zeigeFassung(anamFassung);
    },
    zurueck: () => { if (ansicht === 'uebersicht') zeigePerson($('anamGeteilt'), false); else zurueckZurUebersicht(); },
  });
  for (const id of ['anamListe', 'anamBeschwerdeKarte']) $(id)?.addEventListener('click', beschwerdeKlick);
  for (const art of ['input', 'change']) {
    $('anamBeschwerdeKarte')?.addEventListener(art, (e) => {
      if (ansicht !== 'beschwerde') return;
      if (e.target?.id === 'anamBeRegion') aktualisiereZuordnung($('anamBeschwerdeKarte'));
      schmutzig = true; meldeBereitschaft();
    });
  }
  for (const art of ['input', 'change']) $('anamBogen')?.addEventListener(art, () => { schmutzig = true; meldeBereitschaft(); });
  const datum = $('anamAufnahme');
  if (datum) {
    datum.onchange = () => {
      if (ansicht === 'formular') schmutzig = true;
      pruefeAufnahme(bogen?.modus === 'korrektur' ? 'korrektur' : 'neu');
    };
  }
  const save = $('anamSaveBtn'); if (save) save.onclick = speichere;
  const print = $('anamPrintBtn'); if (print) print.onclick = druckeInline;

  // anamArztNummer trägt „Telefon / Fax": bevorzugt Telefon aus dem Register, LANR nur als Rückfall.
  // Ohne „+": ein hier angelegter Arzt hätte weder LANR noch BSNR (Halbdatensätze im Register).
  d.wireArztFeld?.({ name: 'anamArztName', tel: 'anamArztNummer', plus: false });

  const slider = $('anamSchmerzSkala'); const skala = $('anamSkalaVal');
  if (slider && skala) {
    const bedient = () => { schmutzig = true; setzeSkala(slider.value); };
    slider.oninput = bedient;
    slider.onpointerup = bedient;   // Tipp auf die 0 löst kein input aus
    slider.onkeyup = (e) => { if (/^(Arrow|Home|End|Page)/.test(e.key)) bedient(); };
    klick('anamSkalaLeer', () => { schmutzig = true; setzeSkala(null); slider.focus?.(); });
  }
  PHYSIO_CHECKS.forEach(([cId, oId, tId, , negativ]) => {
    const gruppe = $(cId)?.querySelectorAll('input[type="checkbox"]') || [];
    const textarea = $(tId);
    const other = $(oId);
    const aktualisiere = () => {
      syncAnamTextarea(cId, oId, tId);
      pruefePhysioGruppe(textarea, negativ);
    };
    gruppe.forEach((cb) => { cb.onchange = () => {
      waehleExklusiveAnamOption(gruppe, cb, negativ);
      aktualisiere();
    }; });
    if (other) other.oninput = aktualisiere;
    if (textarea) textarea.oninput = () => {
      const text = textarea.value.trim();
      const vorhanden = (wert) => ohneErzeugteAnamAngaben(text, [wert]) !== text;
      const erzeugt = erzeugteAnamAngaben.get(textarea) || [];
      gruppe.forEach((cb) => { if (cb.checked && erzeugt.includes(cb.value) && !vorhanden(cb.value)) cb.checked = false; });
      if (other?.value.trim() && erzeugt.includes(other.value.trim()) && !vorhanden(other.value.trim())) other.value = '';
      erzeugteAnamAngaben.set(textarea, erzeugt.filter(vorhanden));
      pruefePhysioGruppe(textarea, negativ);
    };
  });
  const sitzungen = $('anamRezeptSitzungen');
  if (sitzungen) sitzungen.oninput = () => setzePhysioFehler(sitzungen);
}

// ─────────────────────────────────────────────────────────────────────────────
// Patientenakte: Reiter „Anamnese" + Rozet-Kopf
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Füllt den Akten-Reiter und den Aktenkopf: Rozets (Podologie) bzw. Warnmarken (Logopädie).
 * Ersetzt `loadPatientDetailAnamnese` aus dashboard.js.
 */
export async function ladePatientenAnamnese(leadId) {
  akteLead = leadId;
  const content = $('pdAnamContent'); const loading = $('pdAnamLoading'); const host = $('pdRozetHost');
  const fb = fachbereich(); const def = formular(fb);
  if (fb === 'logo') setzeWarnmarken(host, leadId, 'anamnese', null);
  else if (host) host.innerHTML = '';
  if (!content) return;
  // Wagner-Rozet (Konsey S0 2a): unabhängig davon, ob schon eine Anamnese existiert; eigener Platz im Host.
  if (fb === 'podo' && host) {
    ladeWagnerRozet(d.supabase, d.getOwnerId(), leadId, esc).then((html) => {
      if (akteLead !== leadId || !html) return;
      let w = host.querySelector('[data-wagner-host]');
      if (!w) { w = document.createElement('span'); w.dataset.wagnerHost = '1'; host.prepend(w); }
      w.innerHTML = html;
    });
  }
  const { rows, fehler } = await ladeAlleAktuellen(d.supabase, leadId, d.getOwnerId());
  const be = fb === 'physio' ? await ladeBeschwerden(d.supabase, { patientId: leadId, ownerId: d.getOwnerId() }) : null;
  const liste = be?.verfuegbar ? be.liste : null;
  if (akteLead !== leadId) return;          // Modal wurde inzwischen für jemand anderen geöffnet
  if (loading) loading.hidden = true;
  const row = rows.find((r) => (r.fachbereich || 'physio') === fb);
  const zugriff = akteZugriff('anamnese', leadId);
  // Gesundheitsdaten: ohne Recht auf die Anamnese weder Marke noch Ladehinweis.
  if (fb === 'logo' && zugriff) setzeWarnmarken(host, leadId, 'anamnese', { fehler, marken: warnmarkenAusAnamnese(row), ungeprueft: row?.geprueft_am ? null : row?.id });
  if (fehler) { content.innerHTML = '<div class="pd-empty">Anamnese konnte nicht geladen werden.</div>'; return; }
  const beFehler = be?.fehler ? '<div class="pd-empty">Beschwerden konnten nicht geladen werden.</div>' : '';
  // Krisengefahr: hier steht nur „Hinweis beachten". Den Klartext holt erst ein Tipp, nur für Behandelnde.
  const krise = row && hatKrisenhinweis(row) && darfWarnzeichen(d.getProfile?.());
  const knopf = (z) => (krise && z.id === 'krise'
    ? ' <button type="button" class="btn-ghost btn-sm" data-anam-krise aria-expanded="false" style="min-height:44px;margin-left:10px;">Klartext anzeigen</button>' : '');
  const abschnitte = (zeilen) => zeilen.map((z) =>
    `<div class="pd-section"><div class="pd-section-title">${esc(z.label)}</div><div class="pd-text" style="white-space:pre-line;"><span>${esc(z.text)}</span>${knopf(z)}</div></div>`).join('');
  // Leerer Zustand im alten Design: gleicher Weg und gleiche Rechte wie „+ Hinzufügen". Gesperrte Praxis: kein Knopf.
  const anlegen = !row && zugriff && !d.nurLesen?.() && document.documentElement.dataset.design !== 'neu'
    ? '<div class="pd-anam-anlegen"><button type="button" class="btn-primary" data-anam-anlegen>Anamnese anlegen</button></div>' : '';
  const verdrahte = () => { if (anlegen) content.querySelector('[data-anam-anlegen]')?.addEventListener('click', () => { if (!d.nurLesen?.()) return zugriff(); }); };
  if (!row && (beFehler || liste?.length)) {
    content.innerHTML = `${beFehler}${abschnitte(alleZeilen(def, null, liste))}<div class="pd-empty">Allgemeine Angaben sind noch nicht erfasst.</div>${anlegen}`;
    verdrahte();
    return;
  }
  if (!row) {
    const andere = rows.map((r) => FACHBEREICH_LABEL[r.fachbereich]).filter(Boolean);
    content.innerHTML = `<div class="pd-empty">Keine Anamnese ${esc(FACHBEREICH_LABEL[fb])} vorhanden.${andere.length ? ` Vorhanden ist eine Anamnese aus dem Fachbereich ${esc(andere.join(', '))}.` : ''}</div>${anlegen}`;
    verdrahte();
    return;
  }
  if (fb === 'podo' && host) host.insertAdjacentHTML('beforeend', rozetHtml(row, esc));

  const ersteller = await nameVon(row);
  const versionen = await ladeVersionen(d.supabase, leadId, fb, d.getOwnerId());
  if (akteLead !== leadId) return;

  let html = `<div class="anam-kopf" style="margin:12px 20px;">
    <span>Anamnese ${esc(FACHBEREICH_LABEL[fb])} · Version ${esc(row.version ?? 1)} vom ${esc(datumDe(row.created_at, '—'))} · ${row.quelle === 'kiosk' ? 'vom Patienten (Kiosk)' : 'Praxis'} · ${pruefStatusHtml(row)}</span>
    <span class="anam-kopf-aktionen">
      <button class="btn-primary btn-sm" id="pdAnamViewBtn">Dokument anzeigen</button>
      ${row.geprueft_am ? '' : `<button class="btn-ghost btn-sm" data-anamnese-pruefen="${esc(row.id)}">Als geprüft markieren</button>`}
      <button class="btn-ghost btn-sm" id="pdAnamBestaetigenBtn" title="Neue Version mit unverändertem Inhalt — für Folgeverordnungen">Anamnese unverändert bestätigen</button>
    </span></div>`;
  if (def.entwurf) html += `<div class="anam-entwurf" style="margin:0 20px 8px;" role="note">${esc(ENTWURF_HINWEIS)}</div>`;
  html += beFehler + abschnitte(alleZeilen(def, row, liste));
  html += `<div class="pd-section"><div class="pd-section-title">Erstellt</div><div class="pd-text">${esc(datumDe(row.created_at, '—'))}${ersteller ? ' · ' + esc(ersteller) : ''}</div></div>`;
  if (versionen.length > 1) {
    html += `<details class="pd-section"><summary class="pd-section-title" style="cursor:pointer;">Frühere Versionen (${versionen.length - 1})</summary>${versionen.map((v) =>
      `<div class="pd-text" style="font-size:12px;">Version ${esc(v.version)} · ${esc(datumDe(v.created_at, '—'))} · ${v.quelle === 'kiosk' ? 'Kiosk' : 'Praxis'}${v.geprueft_am ? '' : ' · ungeprüft'}${v.ist_aktuell ? ' · gültig' : ''}</div>`).join('')}</details>`;
  }
  content.innerHTML = html;

  if (krise) content.querySelector('[data-anam-krise]')?.addEventListener('click', ({ currentTarget: b }) => {
    const auf = b.getAttribute('aria-expanded') !== 'true';
    b.setAttribute('aria-expanded', String(auf));
    b.textContent = auf ? 'Klartext ausblenden' : 'Klartext anzeigen';
    b.previousElementSibling.textContent = auf ? 'Krisengefahr: ja' : 'Hinweis beachten';
  });
  $('pdAnamViewBtn')?.addEventListener('click', () => { d.closeModal('patientDetailModal'); oeffneAnamneseFuer(leadId); });
  $('pdAnamBestaetigenBtn')?.addEventListener('click', () =>
    bestaetigeUnveraendert(row, () => ladePatientenAnamnese(leadId), () => akteLead === leadId));
}
