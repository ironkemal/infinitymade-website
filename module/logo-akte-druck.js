/**
 * logo-akte-druck.js — Ausdruck der Behandlungsdokumentation mit allen Fassungen, nur Logopädie (AK).
 *
 * Warum: Wer Einsicht in die Akte verlangt (§ 630g BGB), muss auch sehen, was früher dort stand und wann es wer geändert
 * hat (§ 630f Abs. 1 BGB). Am Bildschirm geht das, auf Papier fehlte es.
 * Zuerst benutzt: behandlungsdoku.js, Knopf „Dokumentation drucken“ über der Zeitleiste.
 *
 * Grenzen: Vollständig oder gar nicht. Lässt sich ein Teil nicht laden, gibt es keinen Ausdruck, sonst sähe ein halber wie
 * die ganze Akte aus. Gedruckt werden die Quellen, die der Reiter „Dokumentation“ zeigt; Terminnamen und Teilnehmer einer
 * Gruppe kommen nicht vor.
 */
'use strict';

import { KATEGORIEN, heuteBerlin, ladeDoku } from './behandlungsdoku-daten.js?v=20261228zm';
import { alsBerlinDatum } from './berlin-datum.js';
import { brandingAus } from './branding.js?v=20261214c1';
import { personName } from './fahrtenbuch-ansicht.js?v=20261228zm';
import { escapeHtml as esc } from './patient-dokumente.js?v=20261228zm';

/** @typedef {import('./behandlungsdoku-daten.js').Eintrag} Eintrag */
/** @typedef {{ von?: string, bis?: string }} Zeitraum  JJJJ-MM-TT, beide Tage zählen mit, leer = offen */
/** @typedef {{ titel: string, text: string, datum: string, stand: string }} AlteNotiz */
/** @typedef {{ eintraege: Eintrag[], alte: AlteNotiz[], patient: any, praxis: any, namen: Map<string, string> }} Akte */

// Keine Mailadresse: Auf dem Ausdruck stehen nur Namen.
const SPALTEN_TEAM = 'id, role, owner_first_name, owner_last_name, business_name, street, house_number, plz, zip, city, phone';
const NICHT_VOLLSTAENDIG = 'Die Dokumentation konnte nicht vollständig geladen werden.';
/** So viele Zeilen liefert die Datenbank höchstens; ladeDoku blättert bei Dateien nicht. */
const DATEIEN_GRENZE = 1000;

/** Fehler mit Klartext für die Oberfläche. */
class Druckfehler extends Error {}

const tag = (/** @type {string} */ iso) => iso.split('-').reverse().join('.');
const zeitpunkt = (/** @type {string|null|undefined} */ iso) => (iso && !Number.isNaN(Date.parse(iso))
  ? `${tag(alsBerlinDatum(iso))}, ${new Date(iso).toLocaleTimeString('de-DE', { timeZone: 'Europe/Berlin', hour: '2-digit', minute: '2-digit' })} Uhr` : 'Zeitpunkt nicht erfasst');
const mehr = (/** @type {number} */ n, /** @type {string} */ eins, /** @type {string} */ viele) => `${n} ${n === 1 ? eins : viele}`;
const katName = (/** @type {string} */ k) => /** @type {Record<string, string>} */ (KATEGORIEN)[k] || k;

/** Name zur Person; nie eine Kennung. @param {Map<string, string>} namen */
const nameAus = (namen) => (/** @type {string|null|undefined} */ id) => (id ? namen.get(id) || 'Name nicht hinterlegt' : 'Person nicht erfasst');

/**
 * EINZIGE Stelle, an der als Fehlzuordnung gesperrte Einträge aus dem Ausdruck fallen. Bis die Sperre in der Datenbank
 * steht, ist keiner gesperrt. Danach hier prüfen, auch für die Praxisleitung: Sie darf den Text lesen, gedruckt wird er nie.
 * @param {Eintrag[]} eintraege @param {(e: Eintrag) => boolean} [gesperrt]
 */
export function ohneFehlzuordnung(eintraege, gesperrt = () => false) {
  const frei = eintraege.filter((e) => !gesperrt(e));
  return { frei, ausgenommen: eintraege.length - frei.length };
}

/** Fehlt eine Fassung? Die Datenbank zählt ab 1 lückenlos hoch und genau die letzte gilt. @param {Eintrag[]} eintraege */
const lueckenhaft = (eintraege) => eintraege.some((e) => {
  const nummern = [...e.fassungen.map((f) => f.version), e.version].sort((a, b) => a - b);
  return nummern.some((n, i) => n !== i + 1) || nummern[nummern.length - 1] !== e.version;
});

/** Sammelnotizen der Akte („Allgemeine Notizen“), dieselben drei Felder wie am Bildschirm. @param {any} z @param {(id: string|null) => string} name */
function sammelnotizen(z, name) {
  const stand = z ? `zuletzt gespeichert: ${zeitpunkt(z.updated_at)}, ${name(z.geaendert_von)}. Frühere Stände dieser Notiz sind hier nicht enthalten.` : '';
  return [['Arztnotizen', z?.doctor_notes], ['Therapeutennotizen', z?.therapist_notes], ['KI-Zusammenfassung', z?.ai_summary]]
    .filter(([, text]) => String(text || '').trim())
    .map(([titel, text]) => ({ titel, text: String(text), datum: '', stand }));
}

/** Alte Sitzungsnotizen. Gleicher Text am selben Termin ist dieselbe Notiz (zwei Verordnungen in einem Termin). @param {any[]} sitzungen */
function sitzungsnotizen(sitzungen) {
  const gesehen = new Set();
  return sitzungen.flatMap((s) => {
    const text = String(s.notes || '').trim();
    const schluessel = `${s.booking_id}|${text}`;
    if (!text || (s.booking_id && gesehen.has(schluessel))) return [];
    gesehen.add(schluessel);
    const wann = s.bookings?.start_time || s.done_at;
    return [{ titel: 'Sitzungsnotiz', text, datum: wann ? alsBerlinDatum(wann) : '', stand: 'Verfasser und Zeitpunkt nicht erfasst' }];
  });
}

/** Alles für den Ausdruck; wirft, sobald ein Teil fehlt. @param {any} sb @param {{ ownerId: string, leadId: string }} wer @returns {Promise<Akte>} */
export async function ladeAkte(sb, { ownerId, leadId }) {
  const [doku, patient, team, sammel] = await Promise.all([
    ladeDoku(sb, { ownerId, leadId }),
    sb.from('leads').select('id, first_name, last_name, geburtsdatum').eq('id', leadId).eq('owner_id', ownerId).maybeSingle(),
    sb.from('profiles').select(SPALTEN_TEAM).or(`id.eq.${ownerId},owner_id.eq.${ownerId}`),
    sb.from('patient_notes').select('id, doctor_notes, therapist_notes, ai_summary, updated_at, geaendert_von').eq('lead_id', leadId).eq('owner_id', ownerId).maybeSingle(),
  ]);
  if (!doku.verfuegbar || doku.fehler || doku.anhangFehler || sammel.error) throw new Druckfehler(NICHT_VOLLSTAENDIG);
  if (patient.error || !patient.data) throw new Druckfehler('Die Patientendaten konnten nicht geladen werden.');
  const praxis = team.data?.find((/** @type {any} */ p) => p.id === ownerId);
  if (team.error || !praxis) throw new Druckfehler('Praxis- und Teamdaten konnten nicht geladen werden.');
  const eintraege = doku.gruppen.flatMap((g) => g.eintraege).filter((e) => !e.alt);
  if (lueckenhaft(eintraege) || eintraege.reduce((n, e) => n + e.anhaenge.length, 0) >= DATEIEN_GRENZE) throw new Druckfehler(NICHT_VOLLSTAENDIG);
  // Ohne id: Fehlt der Name, setzt personName sonst einen Teil der Kennung ein.
  /** @type {Map<string, string>} */
  const namen = new Map(team.data.map((/** @type {any} */ p) => [p.id, personName({ ...p, id: '' }).replace(/^Teammitglied $/, '')]));
  return { eintraege, alte: [...sitzungsnotizen(doku.sitzungen), ...sammelnotizen(sammel.data, nameAus(namen))], patient: patient.data, praxis: brandingAus(praxis), namen };
}

/** Auswahl nach Zeitraum, älteste zuerst. Notizen ohne Datum passen zu keinem Zeitraum und werden gezählt statt still weggelassen. @param {Akte} akte @param {Zeitraum} [zeitraum] */
export function waehleAus(akte, { von = '', bis = '' } = {}) {
  const passt = (/** @type {{ datum: string }} */ e) => (!von && !bis) || (!!e.datum && (!von || e.datum >= von) && (!bis || e.datum <= bis));
  const { frei, ausgenommen } = ohneFehlzuordnung(akte.eintraege.filter(passt));
  return {
    eintraege: [...frei].sort((a, b) => a.datum.localeCompare(b.datum) || String(a.angelegt).localeCompare(String(b.angelegt))),
    alte: akte.alte.filter(passt).sort((a, b) => (a.datum || '9').localeCompare(b.datum || '9')),
    ohneDatum: von || bis ? akte.alte.filter((n) => !n.datum).length : 0,
    ausgenommen,
  };
}

/** Kurze Einträge nicht über den Seitenrand teilen; lange dürfen, sonst blieben halbe Seiten leer. */
const kurz = (/** @type {string} */ text) => (text.length < 1800 ? ' kurz' : '');

/** @param {Eintrag} e @param {boolean} mitFassungen @param {(id: string|null) => string} name */
function eintragZeile(e, mitFassungen, name) {
  const nachtrag = e.angelegt && alsBerlinDatum(e.angelegt) > e.datum ? ' (Nachtrag)' : '';
  const alle = [...e.fassungen, { version: e.version, text: e.text, kategorie: e.kategorie, von: e.version > 1 ? e.geaendertVon : e.verfasser, am: e.geaendertAm || e.angelegt }]
    .sort((a, b) => a.version - b.version);
  const gueltig = e.storno ? 'letzte Fassung, storniert' : 'gültige Fassung';
  const text = mitFassungen && alle.length > 1
    ? alle.map((f) => `<div class="f${f.version === e.version ? ' gilt' : ''}"><p class="m"><strong>Fassung ${f.version} von ${alle.length}: ${f.version === e.version ? gueltig : 'frühere Fassung'}</strong> · ${esc(katName(f.kategorie))} · ${zeitpunkt(f.am)} · ${esc(name(f.von))}</p><p class="t">${esc(f.text)}</p></div>`).join('')
    : `${e.version > 1 ? `<p class="m">zuletzt geändert am ${zeitpunkt(e.geaendertAm)} von ${esc(name(e.geaendertVon))} · ${mehr(e.fassungen.length, 'frühere Fassung', 'frühere Fassungen')} nicht abgedruckt</p>` : ''}<p class="t">${esc(e.text)}</p>`;
  return `<tr class="e${kurz(text)}"><td>
    <h2>${tag(e.datum)} · ${esc(katName(e.kategorie))}${e.wichtig ? ' · Wichtig' : ''}${e.storno ? ' · STORNIERT' : ''}</h2>
    <p class="m">Verfasst von ${esc(name(e.verfasser))} · erfasst am ${zeitpunkt(e.angelegt)}${nachtrag}</p>
    ${e.storno ? `<p class="s"><strong>Storniert</strong> am ${zeitpunkt(e.storno.am)} von ${esc(name(e.storno.von))} · Grund: ${esc(e.storno.grund || 'nicht erfasst')}</p>` : ''}
    ${text}
    ${e.anhaenge.length ? `<p class="m">Dateien zum Eintrag, nicht abgedruckt: ${e.anhaenge.map((d) => esc(d.dateiname)).join(', ')}</p>` : ''}</td></tr>`;
}

const alteZeile = (/** @type {AlteNotiz} */ n) => `<tr class="e${kurz(n.text)}"><td>
    <h2>${n.datum ? tag(n.datum) : 'Ohne Datum'} · Ältere Notiz: ${esc(n.titel)}</h2>
    <p class="m">${esc(n.stand)}</p><p class="t">${esc(n.text)}</p></td></tr>`;

/**
 * Der Ausdruck als HTML-Dokument. Kopf in `thead`: Er steht auf jeder Seite, auch in Browsern ohne Seitenzahl.
 * @param {Akte} akte @param {Zeitraum & { mitFassungen?: boolean, jetzt?: Date }} [o]
 */
export function druckHtml(akte, { von = '', bis = '', mitFassungen = true, jetzt = new Date() } = {}) {
  const { eintraege, alte, ohneDatum, ausgenommen } = waehleAus(akte, { von, bis });
  const { patient, praxis } = akte;
  const name = nameAus(akte.namen);
  const anzahl = eintraege.length + alte.length;
  const storniert = eintraege.filter((e) => e.storno).length;
  const geaendert = eintraege.filter((e) => e.fassungen.length);
  const fruehere = geaendert.reduce((n, e) => n + e.fassungen.length, 0);
  const summe = [mehr(anzahl, 'Eintrag', 'Einträge'), storniert ? `davon ${storniert} storniert` : '', alte.length ? `davon ${mehr(alte.length, 'ältere Notiz', 'ältere Notizen')}` : ''].filter(Boolean).join(', ');
  const zeitraum = von && bis ? `${tag(von)} bis ${tag(bis)}` : von ? `ab ${tag(von)}` : bis ? `bis ${tag(bis)}` : 'gesamte Dokumentation';
  const hinweise = [
    fruehere && !mitFassungen ? `<strong>Es gibt ${mehr(fruehere, 'frühere Fassung', 'frühere Fassungen')} zu ${mehr(geaendert.length, 'Eintrag', 'Einträgen')}. Sie ${fruehere === 1 ? 'ist' : 'sind'} hier nicht abgedruckt.</strong>` : '',
    fruehere && mitFassungen ? `Mit ${mehr(fruehere, 'früheren Fassung', 'früheren Fassungen')}.` : '',
    ohneDatum ? `<strong>${mehr(ohneDatum, 'ältere Notiz', 'ältere Notizen')} ohne Datum ${ohneDatum === 1 ? 'ist' : 'sind'} wegen des Zeitraums nicht enthalten.</strong>` : '',
    ausgenommen ? `<strong>${mehr(ausgenommen, 'Eintrag ist', 'Einträge sind')} als Fehlzuordnung gesperrt und nicht enthalten.</strong>` : '',
    'Enthalten ist die Behandlungsdokumentation. Anamnese, Verordnungen, Therapieberichte und Dateien sind eigene Teile der Akte.',
  ].filter(Boolean);
  const person = [patient.first_name, patient.last_name].filter(Boolean).join(' ');
  const geburt = String(patient.geburtsdatum || '').slice(0, 10);
  return `<!DOCTYPE html>
<html lang="de"><head><meta charset="utf-8"><meta name="viewport" content="width=800"><title>Behandlungsdokumentation</title>
<style>
  @page { size: A4; margin: 12mm 14mm 16mm; @bottom-right { content: "Seite " counter(page) " von " counter(pages); font: 8.5pt Helvetica, Arial, sans-serif; } }
  * { box-sizing: border-box; }
  body { font-family: -apple-system, "Segoe UI", Helvetica, Arial, sans-serif; color: #000; background: #fff; margin: 0; font-size: 10pt; line-height: 1.4; }
  table { width: 100%; border-collapse: separate; border-spacing: 0; table-layout: fixed; }
  thead { display: table-header-group; }
  th { text-align: left; font-weight: 400; padding: 0 0 3mm; }
  td { padding: 0; vertical-align: top; }
  .kopf { display: flex; justify-content: space-between; gap: 8mm; font-size: 9pt; border-bottom: .75pt solid #000; padding-bottom: 2mm; overflow-wrap: anywhere; }
  .kopf > :last-child { text-align: right; }
  h1 { font-size: 13pt; margin: 0 0 1mm; }
  h2 { font-size: 10.5pt; margin: 0; break-after: avoid; }
  p { margin: 0; }
  .hinweise td { font-size: 9pt; padding-bottom: 2.5mm; border-bottom: .5pt solid #888; }
  .e td { padding: 2.5mm 0; border-bottom: .5pt solid #888; }
  .m { font-size: 8.5pt; break-after: avoid; overflow-wrap: anywhere; }
  .t { white-space: pre-wrap; overflow-wrap: anywhere; margin-top: 1mm; orphans: 3; widows: 3; }
  .s { font-size: 9pt; margin-top: 1mm; padding: 1mm 2mm; border: .75pt solid #000; overflow-wrap: anywhere; }
  .f { margin: 2mm 0 0 3mm; padding-left: 3mm; border-left: 1pt dotted #000; }
  .f.gilt { border-left: 2.5pt solid #000; }
  .kurz { break-inside: avoid; }
  .ende td { padding-top: 2.5mm; font-size: 9pt; }
  @media screen { body { padding: 10mm; max-width: 210mm; margin: 0 auto; } }
</style></head><body>
<table>
  <thead><tr><th scope="col"><div class="kopf">
    <div><h1>Behandlungsdokumentation</h1><div><strong>${esc(person)}</strong>, ${geburt ? `geb. ${tag(geburt)}` : 'Geburtsdatum nicht erfasst'}</div>
      <div>Zeitraum: ${zeitraum} · ${summe}</div><div>Gedruckt am ${zeitpunkt(jetzt.toISOString())}</div></div>
    <div><strong>${esc(praxis.name)}</strong><div>${esc(praxis.strasse)}</div><div>${esc(praxis.plzOrt)}</div>${praxis.telefon ? `<div>Tel. ${esc(praxis.telefon)}</div>` : ''}</div>
  </div></th></tr></thead>
  <tbody><tr class="hinweise"><td>${hinweise.map((h) => `<p>${h}</p>`).join('')}</td></tr>
${eintraege.map((e) => eintragZeile(e, mitFassungen, name)).join('\n')}
${alte.map(alteZeile).join('\n')}
<tr class="ende"><td><strong>Ende der Behandlungsdokumentation: ${summe}.</strong></td></tr></tbody>
</table>
<script>window.addEventListener('load', function () { window.print(); });<\/script>
</body></html>`;
}

/**
 * Laden und drucken. Das Fenster wird vor dem Laden geöffnet, sonst sperrt es der Popup-Blocker.
 * @param {Zeitraum & { supabase: any, ownerId: string, leadId: string, darf: () => boolean, mitFassungen?: boolean, aktiv?: () => boolean, fenster?: any, jetzt?: Date }} o
 *   aktiv: false, wenn die Auswahl inzwischen geschlossen wurde
 * @returns {Promise<string>}  leer = gedruckt oder abgebrochen, sonst die Meldung
 */
export async function druckeAkte({ supabase, ownerId, leadId, darf, von = '', bis = '', mitFassungen = true, aktiv = () => true, fenster = globalThis.window, jetzt }) {
  if (!darf()) return 'Für die Dokumentation fehlt Ihnen das Recht „Notizen“.';
  if (von && bis && von > bis) return 'Das Datum „Von“ liegt nach „Bis“.';
  const w = fenster.open('', '_blank');
  if (!w) return 'Popup wurde blockiert — bitte Popups für diese Seite erlauben.';
  try {
    w.document.write('<!DOCTYPE html><meta charset="utf-8"><p>Dokumentation wird geladen …</p>');
    const akte = await ladeAkte(supabase, { ownerId, leadId });
    if (w.closed || !aktiv()) { w.close(); return ''; }
    const { eintraege, alte, ausgenommen, ohneDatum } = waehleAus(akte, { von, bis });
    if (!eintraege.length && !alte.length && !ausgenommen) {
      w.close();
      return von || bis ? `Im gewählten Zeitraum ist nichts dokumentiert.${ohneDatum ? ` ${mehr(ohneDatum, 'ältere Notiz hat', 'ältere Notizen haben')} kein Datum.` : ''}` : 'Es ist noch nichts dokumentiert.';
    }
    const html = druckHtml(akte, { von, bis, mitFassungen, jetzt });
    w.document.open();
    w.document.write(html);
    w.document.close();
    return '';
  } catch (e) {
    w.close();
    console.error('[akte-druck]', e instanceof Error ? e.message : e);
    return `Es wurde nichts gedruckt. ${e instanceof Druckfehler ? e.message : NICHT_VOLLSTAENDIG} Bitte erneut versuchen.`;
  }
}

/**
 * Auswahl vor dem Druck: Zeitraum und frühere Fassungen.
 * @param {{ supabase: any, getOwnerId: () => string, darf: () => boolean, frage: any }} ctx
 * @param {{ leadId: string, baueFenster: (o: any) => any }} o  baueFenster: Fensterrahmen aus behandlungsdoku.js
 */
export function oeffneDruckauswahl(ctx, { leadId, baueFenster }) {
  if (document.getElementById('dokuFenster')) return;
  const heute = heuteBerlin();
  const { ov, schliesse, fehler } = baueFenster({
    titel: 'Dokumentation drucken', was: 'Die Auswahl', frage: ctx.frage, geaendert: () => false,
    inhalt: `<div class="doku-felder"><label>Von<input type="date" class="form-input" data-von max="${heute}"></label><label>Bis<input type="date" class="form-input" data-bis max="${heute}"></label></div>
      <p class="doku-meta doku-druck-hinweis">Ohne Datum wird die ganze Dokumentation gedruckt.</p>
      <label class="doku-haken"><input type="checkbox" data-fassungen checked> Auch frühere Fassungen</label>
      <p class="doku-meta doku-druck-hinweis">Für eine Einsicht in die Akte gehören die früheren Fassungen dazu.</p>
      <p class="doku-druck-hinweis">Bitte vor der Herausgabe auf Angaben zu Dritten prüfen (§ 630g Abs. 2 BGB, Art. 15 Abs. 4 DSGVO).</p>`,
    fuss: '<button type="button" class="btn-primary" data-drucken>Drucken</button>',
  });
  const feld = (/** @type {string} */ s) => /** @type {any} */ (ov.querySelector(s));
  const knopf = feld('[data-drucken]');
  knopf.addEventListener('click', async () => {
    if (knopf.disabled) return;
    knopf.disabled = true; knopf.textContent = 'Wird geladen …'; fehler('');
    // Nur der Knopf ist gesperrt: Hängt das Netz, kommt man über „Abbrechen“ heraus.
    const meldung = await druckeAkte({ supabase: ctx.supabase, ownerId: ctx.getOwnerId(), leadId, darf: ctx.darf, aktiv: () => ov.isConnected,
      von: feld('[data-von]').value, bis: feld('[data-bis]').value, mitFassungen: feld('[data-fassungen]').checked });
    if (!ov.isConnected) return;
    if (!meldung) return schliesse();
    knopf.disabled = false; knopf.textContent = 'Drucken'; fehler(meldung);
  });
}
