/**
 * ergo-beiblatt.js — Beiblatt zur Verordnungsrückseite, ein Blatt je Ergotherapie-Verordnung (E13).
 *
 * Warum: Jeder Termin wird am selben Tag auf der Rückseite der Verordnung mit Datum und Maßnahme eingetragen und vom
 * Patienten unterschrieben (Vertrag § 125, § 5 Abs. 1). Reicht das Feld nicht, nehmen die Kassen ein Beiblatt an, wenn es
 * dieselben Angaben enthält (Fragen-Antworten-Katalog Nr. 31). Die Wortwahl folgt Nr. 30, die Doppelbehandlung Nr. 32.
 * Zuerst benutzt: beleg-druck.js `oeffneBelegDruck()`, Eintrag „Beiblatt“ im Druckmenü der Verordnung.
 *
 * Grenzen: Nur wirklich Erbrachtes bekommt ein Datum. Kein Notiztext, keine Diagnose. Analyse und Bericht stehen nicht
 * darauf (Nr. 30). Lässt sich etwas nicht laden, gibt es kein Blatt: Ein leeres sähe aus wie „nichts erbracht“.
 */
import { alsBerlinDatum } from './berlin-datum.js';
import { belegnummerText } from './belegnummer.js?v=20260817';
import { brandingAus } from './branding.js?v=20261214c1';
import { ergoPosition } from './ergo-logo-gkv-katalog.js?v=20261228m3';
import { altsystemEinheiten, altsystemSumme, istMehrfachItems, pausenLage, terminZielToplam } from './sitzung-abgleich.js?v=20261230of5';
import { istKasse } from './rezeptart.js?v=20261006a';
import { esc } from './start-aufgaben.js?v=20261225bt2';

const SPALTEN_RX = 'id, owner_id, therapie_bereich, rezeptart, is_blanko, ausstellungsdatum, anzahl_einheiten, vorrangig_einheiten, '
  + 'doppelbehandlung, heilmittel, heilmittel_position, heilmittel_items, belegnummer, verordnungsnummer, hinweise, '
  + 'ergaenzendes_heilmittel, ergaenzend_position, entlassmanagement, entlassungsdatum, unterbrechungen:prescription_unterbrechungen(von,bis,grund), behandlungsbeginn, '
  + 'leads!patient_id ( first_name, last_name, geburtsdatum, metadata, patientennummer ), '
  + 'prescription_sessions ( id, session_number, status, done_at, booking_id, heilmittel_index, ergaenzend_erbracht, '
  + 'bookings!booking_id ( start_time, status, no_show, hausbesuch ) )';

/** Fehler mit Klartext für die Oberfläche. */
class Ladefehler extends Error {}

/**
 * Nur Kassenverordnungen der Ergotherapie: Die Regeln stehen im Vertrag nach § 125. Blankoverordnungen nicht, dort
 * gehören Minuten je Heilmittel dazu (§ 125a, § 2 Abs. 10), und die werden noch nicht erfasst.
 * @param {{ therapie_bereich?: unknown, rezeptart?: any, is_blanko?: unknown } | null | undefined} rx
 */
export const hatBeiblatt = (rx) => rx?.therapie_bereich === 'ergo' && istKasse(rx.rezeptart) && !rx.is_blanko;

/** Zweite Stelle der Position: Behandlungsart. @type {Record<string, { wort: string, kurz: string }>} */
const MASSNAHME = {
  motorisch: { wort: 'Motorisch-funktionelle Behandlung', kurz: 'MFB' },
  sensomotorisch: { wort: 'Sensomotorisch-perzeptive Behandlung', kurz: 'SPB' },
  hirnleistung: { wort: 'Hirnleistungstraining', kurz: 'HLT' },
  neuropsychologisch: { wort: 'Neuropsychologisch orientierte Behandlung', kurz: 'NOB' },
  psychisch: { wort: 'Psychisch-funktionelle Behandlung', kurz: 'PFB' },
};
/** @type {Record<string, keyof typeof MASSNAHME>} */
const NACH_POSITION = {
  X4102: 'motorisch', X4107: 'motorisch', X4205: 'motorisch', X4209: 'motorisch',
  X4103: 'sensomotorisch', X4108: 'sensomotorisch', X4206: 'sensomotorisch', X4210: 'sensomotorisch',
  X4104: 'hirnleistung', X4112: 'hirnleistung', X4207: 'hirnleistung', X4211: 'hirnleistung',
  X4105: 'psychisch', X4109: 'psychisch', X4208: 'psychisch', X4212: 'psychisch',
};
const UMFELD = new Set(['X4107', 'X4108', 'X4109', 'X4112']);
const GRUPPE = new Set(['X4209', 'X4210', 'X4211', 'X4212']);
const PARALLEL = new Set(['X4205', 'X4206', 'X4207', 'X4208']);

/**
 * Maßnahme eines verordneten Heilmittels, ausgeschrieben und abgekürzt.
 * @param {unknown} code @param {unknown} bezeichnung
 * @returns {{ wort: string, kurz: string } | null}  null = Analyse oder Bericht, gehört nicht auf die Rückseite
 */
export function massnahme(code, bezeichnung) {
  const text = String(bezeichnung ?? '').trim(), klein = text.toLowerCase();
  const roh = ergoPosition(code) || ergoPosition(/^[5X]4\d{3}/i.exec(text)?.[0]);
  if (roh === 'X4002' || /^analyse\b/.test(klein)) return null;
  // Telemedizinische Fassung: Endziffern + 20 (X4122 zu X4102).
  const tele = !!roh && /^X4[12][23]\d$/.test(roh);
  const pos = tele && roh ? `X${Number(roh.slice(1)) - 20}` : roh;
  const art = /neuropsych/.test(klein) ? 'neuropsychologisch' : (pos && NACH_POSITION[pos])
    || (/motorisch-funktion/.test(klein) ? 'motorisch' : /sensomot/.test(klein) ? 'sensomotorisch' : /hirnleist/.test(klein) ? 'hirnleistung' : /psychisch-funktion/.test(klein) ? 'psychisch' : '');
  const zusatz = [pos && UMFELD.has(pos) ? ' (Beratung im Umfeld)' : '', pos && GRUPPE.has(pos) ? ' (Gruppe)' : '', pos && PARALLEL.has(pos) ? ' (Parallel)' : '', tele ? ' + TM' : ''].join('');
  const m = art ? MASSNAHME[art] : { wort: text, kurz: text };
  return { wort: m.wort + zusatz, kurz: m.kurz + zusatz };
}

/** Ergänzendes Heilmittel am selben Termin: „TA“ (Fragen-Antworten-Katalog Nr. 30), sonst wie verordnet. @param {any} rx */
const ergaenzung = (rx) => (ergoPosition(rx.ergaenzend_position) === 'X4301' || /therm|w[äa]rme|k[äa]lte/i.test(rx.ergaenzendes_heilmittel || '') ? 'TA' : String(rx.ergaenzendes_heilmittel || '').trim());

const datumDe = (/** @type {string} */ tag) => (tag ? tag.split('-').reverse().join('.') : '');

/** Vollendete Lebensjahre an einem Tag (beide JJJJ-MM-TT) oder null. @param {string} geburt @param {string} tag */
function alterAm(geburt, tag) {
  if (!geburt || !tag) return null;
  return Number(tag.slice(0, 4)) - Number(geburt.slice(0, 4)) - (tag.slice(5) < geburt.slice(5) ? 1 : 0);
}

/**
 * Zeilen des Blatts: je erbrachtem Termin eine, danach leere bis zur planbaren Menge.
 * @param {any} rx @param {Date} [jetzt]
 */
export function beiblattDaten(rx, jetzt = new Date()) {
  const items = istMehrfachItems(rx.heilmittel_items) ? rx.heilmittel_items : null;
  const geburt = String(rx.leads?.geburtsdatum || rx.leads?.metadata?.geburtsdatum || '').slice(0, 10);
  const heute = alsBerlinDatum(jetzt);
  const erbracht = (rx.prescription_sessions || []).filter((/** @type {any} */ s) => {
    const b = s.bookings;
    // Wie die Kassendatei zählt nur der Tag des Abschlusses, nie das Datum des Termins.
    return s.status === 'done' && s.done_at && Date.parse(s.done_at) <= jetzt.getTime() && !b?.no_show && !['cancelled', 'no_show'].includes(b?.status);
  }).sort((/** @type {any} */ a, /** @type {any} */ b) => (Date.parse(a.done_at) - Date.parse(b.done_at)) || (a.session_number - b.session_number));

  // Doppelbehandlung verbraucht zwei Einheiten; bleibt nur eine übrig, ist der letzte Termin einfach.
  const alt = altsystemEinheiten(rx);
  const rest = (items ? items.map((/** @type {any} */ it) => Number(it?.einheiten) || 0) : [Number(rx.vorrangig_einheiten) || Number(rx.anzahl_einheiten) || 0])
    .map((/** @type {number} */ n, /** @type {number} */ i) => n - (alt[i] || 0));
  const gesehen = new Set();
  const zeilen = erbracht.flatMap((/** @type {any} */ s) => {
    const i = items ? Number(s.heilmittel_index ?? 0) : 0, it = items?.[i];
    const m = massnahme(items ? it?.code : rx.heilmittel_position, items ? it?.bezeichnung : rx.heilmittel);
    if (!m) return [];
    const text = gesehen.has(m.wort) ? m.kurz : m.wort;   // erste Zeile im Wortlaut, danach abgekürzt (Anlage 3 o)
    gesehen.add(m.wort);
    const doppelt = (items ? !!it?.doppelbehandlung : !!rx.doppelbehandlung) && rest[i] > 1;
    rest[i] -= doppelt ? 2 : 1;
    const tag = alsBerlinDatum(s.done_at);
    return [{
      datum: datumDe(tag),
      text: [text + (doppelt ? ', Doppelbehandlung' : ''), s.ergaenzend_erbracht ? ergaenzung(rx) : '', s.bookings?.hausbesuch ? 'HB' : ''].filter(Boolean).join(' + '),
      unter10: (alterAm(geburt, tag) ?? 99) < 10,
    }];
  });
  const offen = Math.max(0, (Number(terminZielToplam(rx)) || 0) - zeilen.length);
  const kind = (alterAm(geburt, heute) ?? 99) < 10;
  return { zeilen: [...zeilen, ...Array.from({ length: offen }, () => ({ datum: '', text: '', unter10: kind }))], geburt, kind: kind || zeilen.some((/** @type {any} */ z) => z.unter10), altsystem: altsystemSumme(rx),
    // Begründung der Pause mit dem Buchstaben, wie auf dem Verordnungsblatt (Vertrag § 7 Abs. 3a).
    pausen: (pausenLage(rx)?.pausen || []).flatMap((/** @type {{ von: string, bis: string, tage: number, grund: string | null }} */ p) => (p.grund ? [`${datumDe(p.von)} bis ${datumDe(p.bis)}: ${p.grund}`] : [])) };
}

/** @param {{ rx: any, praxis: any, jetzt?: Date }} daten */
export function beiblattHtml({ rx, praxis: roh, jetzt = new Date() }) {
  const { zeilen, geburt, kind, altsystem, pausen } = beiblattDaten(rx, jetzt);
  const praxis = brandingAus(roh), p = rx.leads || {};
  const nummer = belegnummerText(rx, { patientennummer: p.patientennummer });
  const tr = zeilen.map((/** @type {any} */ z) => `<tr class="z"><td>${esc(z.datum)}</td><td>${esc(z.text)}</td><td></td><td>${z.unter10 ? '<span class="v">Vertretung oder Betreuungsperson:</span>' : ''}</td></tr>`).join('');
  return `<!DOCTYPE html>
<html lang="de"><head><meta charset="utf-8"><meta name="viewport" content="width=800"><title>Beiblatt zur Verordnung</title>
<style>
  @page { size: A4; margin: 10mm; }
  * { box-sizing: border-box; }
  body { font-family: -apple-system, "Segoe UI", Helvetica, Arial, sans-serif; color: #000; background: #fff; margin: 0; font-size: 10pt; line-height: 1.3; }
  table { width: 100%; border-collapse: collapse; table-layout: fixed; }
  thead { display: table-header-group; }
  tr { break-inside: avoid; }
  th, td { border: .5pt solid #000; padding: .8mm 1.2mm; text-align: left; vertical-align: top; overflow-wrap: anywhere; }
  th { font-size: 8pt; vertical-align: bottom; }
  .z td { height: 9.4mm; }
  .kopf th { border: 0; padding: 0 0 2mm; font-weight: 400; font-size: 9.5pt; vertical-align: top; }
  .kopfzeile { display: flex; justify-content: space-between; gap: 6mm; }
  .kopf h1 { font-size: 13pt; margin: 0 0 1mm; }
  .v { display: block; font-size: 7pt; line-height: 1.2; }
  .unten { font-size: 8.5pt; break-inside: avoid; }
  .unten p { margin: 1.5mm 0 0; }
  .linie { border-bottom: .5pt solid #000; height: 7.5mm; display: flex; align-items: flex-end; }
  @media screen { body { padding: 10mm; max-width: 210mm; margin: 0 auto; } }
</style></head><body>
<table>
  <colgroup><col style="width:13%"><col style="width:36%"><col style="width:27%"><col style="width:24%"></colgroup>
  <thead>
    <tr class="kopf"><th colspan="4"><div class="kopfzeile">
      <div><h1>Beiblatt zur Verordnungsrückseite</h1>
        <div><strong>${esc([p.first_name, p.last_name].filter(Boolean).join(' '))}</strong>${geburt ? `, geb. ${esc(datumDe(geburt))}` : ''}</div>
        <div>Ergotherapie-Verordnung vom ${esc(datumDe(String(rx.ausstellungsdatum || '').slice(0, 10)) || '—')}${nummer ? ` · Beleg-Nr. ${esc(nummer)}` : ''}</div>
      </div>
      <div style="text-align:right"><strong>${esc(praxis.name)}</strong><div>${esc(praxis.strasse)}</div><div>${esc(praxis.plzOrt)}</div>${praxis.ik ? `<div>IK ${esc(praxis.ik)}</div>` : ''}</div>
    </div></th></tr>
    <tr><th scope="col">Datum</th><th scope="col">Maßnahme</th><th scope="col">Unterschrift</th><th scope="col">Falls nicht der Patient unterschreibt: Name und Funktion</th></tr>
  </thead>
  <tbody>${tr}</tbody>
</table>
<div class="unten">
  ${altsystem ? `<p>${esc(altsystem)} Einheit(en) wurden vor der Übernahme erbracht. Datum und Unterschrift dazu stehen auf der Verordnung.</p>` : ''}
  ${pausen.length ? `<p>Grund der Pause über 14 Tage: ${esc(pausen.join(', '))}. T = Therapie, K = Krankheit, F = Ferien, U = Urlaub.</p>` : ''}
  <p>Nach jeder Behandlung am selben Tag unterschreiben, nie im Voraus und nie gesammelt. Änderungen mit Datum und neuer Unterschrift bestätigen, keine Korrekturmittel. Praxisinhaber und Mitarbeitende unterschreiben nie für den Patienten.</p>
  ${geburt ? '' : '<p><strong>Geburtsdatum fehlt. Bitte prüfen: Unter 10 Jahren unterschreibt eine Vertretung oder Betreuungsperson.</strong></p>'}
  ${kind ? '<p>Unter 10 Jahren unterschreibt eine Vertretung oder Betreuungsperson. Hat das Kind selbst unterschrieben, bestätigt eine erwachsene Person am Ende der Serie einmal den Erhalt:</p><div class="linie">Datum, Name, Funktion, Unterschrift:</div>' : ''}
  <div class="linie">Vorzeitig beendet am (bitte auch auf der Verordnung eintragen):</div>
</div>
<script>window.addEventListener('load', function () { window.print(); });<\/script>
</body></html>`;
}

/** Verordnung und Praxis laden; wirft, sobald ein Teil fehlt. @param {any} sb @param {string} rxId */
export async function ladeBeiblatt(sb, rxId) {
  const { data: rx, error } = await sb.from('prescriptions').select(SPALTEN_RX).eq('id', rxId).maybeSingle();
  if (error || !rx) throw new Ladefehler('Die Verordnung konnte nicht geladen werden.');
  if (!hatBeiblatt(rx)) throw new Ladefehler('Das Beiblatt gibt es nur für Kassenverordnungen der Ergotherapie, nicht für Blankoverordnungen.');
  if (!rx.leads || !Array.isArray(rx.prescription_sessions)) throw new Ladefehler('Patient oder Termine konnten nicht geladen werden.');
  // Fehlt der Termin zu einer erbrachten Einheit, wären Nichterscheinen und Hausbesuch unbekannt.
  if (rx.prescription_sessions.some((/** @type {any} */ s) => s.status === 'done' && s.booking_id && !s.bookings)) throw new Ladefehler('Die Termine konnten nicht vollständig geladen werden.');
  const { data: praxis, error: praxisFehler } = await sb.from('profiles')
    .select('id, business_name, owner_first_name, owner_last_name, street, house_number, plz, zip, city, phone, ik_number').eq('id', rx.owner_id).maybeSingle();
  if (praxisFehler || !praxis) throw new Ladefehler('Die Praxisdaten konnten nicht geladen werden.');
  return { rx, praxis };
}

/**
 * Laden und drucken. Das Fenster öffnet vor dem Laden, sonst sperrt es der Browser.
 * @param {{ supabase: any, rxId: string, toast: (text: string, art?: string) => void, fenster?: any }} d
 * @returns {Promise<boolean>}
 */
export async function druckeBeiblatt({ supabase, rxId, toast, fenster = globalThis.window }) {
  const w = fenster.open('', '_blank');
  if (!w) { toast('Das Fenster wurde blockiert. Bitte Fenster für diese Seite erlauben.', 'error'); return false; }
  try {
    w.document.write('<!DOCTYPE html><meta charset="utf-8"><p>Beiblatt wird geladen …</p>');
    const html = beiblattHtml(await ladeBeiblatt(supabase, rxId));
    w.document.open(); w.document.write(html); w.document.close();
    return true;
  } catch (e) {
    w.close();
    console.error('[ergo-beiblatt]', e);
    toast(e instanceof Ladefehler ? e.message : 'Das Beiblatt konnte nicht geladen werden. Bitte erneut versuchen.', 'error');
    return false;
  }
}
