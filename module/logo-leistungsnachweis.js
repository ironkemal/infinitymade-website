/**
 * logo-leistungsnachweis.js — Leistungsnachweis zum Unterschreiben, ein Blatt je Logopädie-Verordnung (S10).
 *
 * Warum: Jede erbrachte Einheit muss auf Papier gegengezeichnet werden (Anlage 3a § 125, Spalten wie auf der Verordnung,
 * Vertretung nach HV § 5). Die Praxis braucht dafür ein fertiges Blatt statt Handarbeit.
 * Zuerst benutzt: beleg-druck.js `oeffneBelegDruck()` (Druckmenü) und module/verordnung-detail.js (Knopf).
 *
 * Grenzen: Es steht nur drin, was wirklich erbracht ist. Kein Notiztext, kein anderer Name als der der Person selbst.
 * Lässt sich etwas nicht laden, gibt es kein Blatt — ein leeres sähe aus wie „nichts erbracht“.
 */
import { alsBerlinDatum } from './berlin-datum.js';
import { belegnummerText } from './belegnummer.js?v=20260817';
import { brandingAus } from './branding.js?v=20261214c1';
import { heilmittelText, positionText } from './heilmittel-anzeige.js?v=20261226s3';
import { LOGO_TEXT, logoPosition, logoZeile } from './logo-zeilen-regeln.js?v=20261227s7';

const esc = (/** @type {unknown} */ s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
}[c] || c));

const SPALTEN_RX = 'id, owner_id, therapie_bereich, ausstellungsdatum, anzahl_einheiten, vorrangig_einheiten, doppelbehandlung, '
  + 'heilmittel, heilmittel_position, heilmittel_items, belegnummer, verordnungsnummer, '
  + 'leads!patient_id ( first_name, last_name, geburtsdatum, patientennummer ), '
  + 'prescription_sessions ( id, session_number, status, done_at, booking_id, heilmittel_index, '
  + 'bookings!booking_id ( start_time, status, no_show, hausbesuch, user_id ) )';
// Keine Mailadresse: Kürzel kommen nur aus Namen (E58.2).
const SPALTEN_TEAM = 'id, role, owner_first_name, owner_last_name, business_name, street, house_number, plz, zip, city, phone, ik_number';

/** Ladefehler mit Klartext für die Oberfläche. */
class Ladefehler extends Error {}

const verordneteMenge = (/** @type {any} */ rx) => {
  const items = mehrereZeilen(rx);
  if (items) return items.reduce((s, it) => s + (Number(it?.einheiten) || 0), 0);
  return Number(rx.vorrangig_einheiten) || Number(rx.anzahl_einheiten) || 0;
};

/** Zeilen mit eigener Menge, sonst null — dieselbe Unterscheidung wie die Abrechnung (physio-leistungszeilen.js). */
function mehrereZeilen(/** @type {any} */ rx) {
  const items = Array.isArray(rx.heilmittel_items) ? rx.heilmittel_items : [];
  return items.some((it) => it && typeof it === 'object' && it.einheiten != null) ? items : null;
}

/**
 * @param {any} sb
 * @param {string} rxId
 * @returns {Promise<{ rx: any, team: any[] }>}  wirft, sobald ein Teil fehlt
 */
export async function ladeNachweis(sb, rxId) {
  const { data: rx, error } = await sb.from('prescriptions').select(SPALTEN_RX).eq('id', rxId).maybeSingle();
  if (error || !rx) throw new Ladefehler('Die Verordnung konnte nicht geladen werden.');
  if (rx.therapie_bereich !== 'stimme') throw new Ladefehler('Den Leistungsnachweis gibt es nur für Logopädie-Verordnungen.');
  if (!rx.leads) throw new Ladefehler('Die Patientendaten konnten nicht geladen werden.');
  if (!Array.isArray(rx.prescription_sessions)) throw new Ladefehler('Die Einheiten konnten nicht geladen werden.');
  // Fehlt der Termin zu einer erbrachten Einheit (Rechte, Teilantwort), wären Nichterscheinen und Hausbesuch unbekannt.
  if (rx.prescription_sessions.some((/** @type {any} */ s) => erbrachtStatus(s) && s.booking_id && !s.bookings)) {
    throw new Ladefehler('Die Termine konnten nicht vollständig geladen werden.');
  }
  if (!verordneteMenge(rx)) throw new Ladefehler('Auf der Verordnung fehlt die Anzahl der Behandlungen. Bitte dort ergänzen.');
  const { data: team, error: teamFehler } = await sb.from('profiles').select(SPALTEN_TEAM)
    .or(`id.eq.${rx.owner_id},owner_id.eq.${rx.owner_id}`);
  if (teamFehler || !team?.some((/** @type {any} */ p) => p.id === rx.owner_id)) {
    throw new Ladefehler('Praxis- und Teamdaten konnten nicht geladen werden.');
  }
  return { rx, team };
}

/**
 * Kürzel je Person: Anfangsbuchstaben aus Vor- und Nachname, bei Gleichheit der Nachname (E58.2).
 * Mitarbeitende pflegen ihren Namen als Anzeigenamen (`business_name`); beim Inhaber ist das der Praxisname.
 * Ohne Vor- und Nachname kein Eintrag — die Spalte bleibt dann zum Ausfüllen frei.
 * @param {any[]} team @param {string} ownerId
 * @returns {Map<string, string>}
 */
export function kuerzelImTeam(team, ownerId) {
  const praxis = String(team.find((p) => p.id === ownerId)?.business_name || '').trim();
  const namen = team.flatMap((p) => {
    let vor = String(p.owner_first_name || '').trim(), nach = String(p.owner_last_name || '').trim();
    if (!(vor && nach) && p.role === 'employee') {
      const name = String(p.business_name || '').trim();
      const teile = name.split(/\s+/);
      if (teile.length > 1 && !name.includes('@') && name !== praxis) { vor = teile[0]; nach = teile[teile.length - 1]; }
    }
    return vor && nach ? [{ id: p.id, vor, nach, kurz: `${vor[0]}${nach[0]}`.toUpperCase() }] : [];
  });
  const anzahl = (/** @type {(n: any) => string} */ schluessel, /** @type {string} */ wert) => namen.filter((n) => schluessel(n) === wert).length;
  return new Map(namen.map((n) => {
    if (anzahl((x) => x.kurz, n.kurz) === 1) return [n.id, n.kurz];
    return [n.id, anzahl((x) => x.nach, n.nach) === 1 ? n.nach : `${n.vor} ${n.nach}`];
  }));
}

const erbrachtStatus = (/** @type {any} */ s) => s.status === 'done';
const datumDe = (/** @type {string} */ tag) => (tag ? tag.split('-').reverse().join('.') : '');

/** Vollendete Lebensjahre an einem Tag (beide JJJJ-MM-TT) oder null. */
function alterAm(/** @type {string} */ geburt, /** @type {string} */ tag) {
  if (!geburt || !tag) return null;
  return Number(tag.slice(0, 4)) - Number(geburt.slice(0, 4)) - (tag.slice(5) < geburt.slice(5) ? 1 : 0);
}

/** Text im Unterschriftsfeld. `leer`: Zeile ohne Behandlungstag, gerechnet mit dem Drucktag. */
function vertretungText(/** @type {number | null} */ alter, leer = false) {
  if (alter === null) return 'Vertretung, Name und Funktion:';
  if (alter < 7) return `Vertretung/Betreuungsperson (${leer ? 'unter 7 Pflicht' : 'Pflicht'}), Name und Funktion:`;
  return alter < 18 ? 'Vertretung (wahlweise), Name und Funktion:' : '';
}

/** Leistung und Regelbehandlungszeit eines Heilmittels. @param {{ code?: unknown, bezeichnung?: unknown }} hm */
function leistungVon(hm) {
  const z = logoZeile(hm);
  const position = logoPosition(hm.code) || logoPosition(z?.position);
  const zeit = z?.minuten ? `${z.minuten} Min` : '';
  if (position === 'X3010') return { leistung: 'ED', zeit };
  if (position === 'X3011') return { leistung: 'BD', zeit };
  if (z) return { leistung: z.gruppe ? 'Gruppentherapie' : 'Einzeltherapie', zeit };
  return { leistung: heilmittelText(hm.bezeichnung) || positionText(hm.code, 'logo'), zeit: '' };
}

/**
 * Die Zeilen des Blatts: je erbrachter Einheit eine (Doppelbehandlung: zwei), danach leere bis zur verordneten Menge.
 * @param {any} rx @param {any[]} team @param {Date} [jetzt]
 */
export function nachweisDaten(rx, team, jetzt = new Date()) {
  const items = mehrereZeilen(rx);
  const kuerzel = kuerzelImTeam(team, rx.owner_id);
  const geburt = String(rx.leads?.geburtsdatum || '').slice(0, 10);
  const erbracht = (rx.prescription_sessions || []).flatMap((/** @type {any} */ s) => {
    const b = s.bookings;
    if (!erbrachtStatus(s) || b?.no_show || ['cancelled', 'no_show'].includes(b?.status)) return [];
    const wann = s.done_at || null;   // wie die Kassendatei: ohne Abschlusstag kein Datum, nie das des Termins
    if (wann && Date.parse(wann) > jetzt.getTime()) return [];
    return [{ s, wann, ms: wann ? Date.parse(wann) : Infinity }];
  }).sort((/** @type {any} */ a, /** @type {any} */ b) => (a.ms - b.ms) || (a.s.session_number - b.s.session_number));

  const rest = items ? items.map((it) => Number(it?.einheiten) || 0) : [verordneteMenge(rx)];
  const zeilen = [];
  for (const { s, wann } of erbracht) {
    const i = items ? Number(s.heilmittel_index ?? 0) : 0;
    const item = items?.[i];
    const hm = items ? { code: item?.code || item?.position, bezeichnung: item?.bezeichnung }
      : { code: rx.heilmittel_position, bezeichnung: rx.heilmittel };
    const doppelt = items ? !!item?.doppelbehandlung : !!rx.doppelbehandlung;
    const anzahl = Math.max(1, Math.min(doppelt ? 2 : 1, rest[i] ?? 1));
    if (rest[i] > 0) rest[i] -= Math.min(anzahl, rest[i]);
    const tag = wann ? alsBerlinDatum(wann) : '';
    const b = s.bookings;
    const zeile = {
      datum: datumDe(tag), ...leistungVon(hm),
      hausbesuch: b ? (b.hausbesuch ? 'HB' : '–') : '',
      kuerzel: kuerzel.get(b?.user_id) || '',
      vertretung: vertretungText(alterAm(geburt, tag)),
    };
    for (let n = 0; n < anzahl; n++) zeilen.push(zeile);
  }
  const heute = alsBerlinDatum(jetzt);
  const leer = { datum: '', leistung: '', zeit: '', hausbesuch: '', kuerzel: '', vertretung: vertretungText(alterAm(geburt, heute), true) };
  for (let n = rest.reduce((s, r) => s + Math.max(0, r), 0); n > 0; n--) zeilen.push(leer);
  const doppelt = !!rx.doppelbehandlung || !!items?.some((it) => it?.doppelbehandlung);
  return { zeilen, doppelt, geburt, menge: verordneteMenge(rx) };
}

const KOPF = ['Datum', 'Leistung (Therapie, ED, BD)', 'Regel&shy;behandlungs&shy;zeit', 'Haus&shy;besuch', 'Kürzel der Behandelnden', 'TML', 'Unterschrift'];
const VERMERKE = ['Wechsel Einzel/Gruppe (Datum, Grund)', 'Wechsel doppelt/einfach (Datum)', 'Geänderte Frequenz (Datum)', 'Abbruch (Datum, Grund)'];

/** Das ganze Blatt als HTML-Dokument. @param {{ rx: any, team: any[], jetzt?: Date }} daten */
export function nachweisHtml({ rx, team, jetzt = new Date() }) {
  const { zeilen, doppelt, geburt, menge } = nachweisDaten(rx, team, jetzt);
  const praxis = brandingAus(team.find((p) => p.id === rx.owner_id));
  const p = rx.leads || {};
  const nummer = belegnummerText(rx, { patientennummer: p.patientennummer });
  const alterHeute = alterAm(geburt, alsBerlinDatum(jetzt));
  // Auch wer im Lauf der Verordnung 18 wird, braucht die Handzeile.
  const inEinemJahr = new Date(jetzt.getTime() + 365 * 86400000);
  const handzeile = alterHeute === null || Number(alterAm(geburt, alsBerlinDatum(inEinemJahr))) >= 18;
  const tr = zeilen.map((z) => `<tr class="z">
    <td>${esc(z.datum)}</td><td>${esc(z.leistung)}</td><td>${esc(z.zeit)}</td><td>${esc(z.hausbesuch)}</td><td>${esc(z.kuerzel)}</td><td></td>
    <td>${z.vertretung ? `<span class="v">${esc(z.vertretung)}</span>` : ''}</td></tr>`).join('');

  return `<!DOCTYPE html>
<html lang="de"><head><meta charset="utf-8"><meta name="viewport" content="width=800"><title>Leistungsnachweis</title>
<style>
  @page { size: A4; margin: 9mm 10mm; }
  * { box-sizing: border-box; }
  body { font-family: -apple-system, "Segoe UI", Helvetica, Arial, sans-serif; color: #000; background: #fff; margin: 0; font-size: 9.5pt; line-height: 1.25; }
  table { width: 100%; border-collapse: collapse; table-layout: fixed; }
  thead { display: table-header-group; }
  tr { break-inside: avoid; }
  th, td { border: .5pt solid #000; padding: .6mm 1mm; text-align: left; vertical-align: top; overflow-wrap: anywhere; }
  th { font-size: 7.5pt; vertical-align: bottom; }
  .z td { height: 9.4mm; }
  .kopf th { border: 0; padding: 0 0 2mm; font-weight: 400; font-size: 9pt; vertical-align: top; }
  .kopfzeile { display: flex; justify-content: space-between; gap: 6mm; }
  .kopf h1 { font-size: 13pt; margin: 0 0 1mm; }
  .v { display: block; font-size: 6.5pt; line-height: 1.15; }
  .unten td { border: 0; padding: 2.5mm 0 0; font-size: 8.5pt; }
  .unten p { margin: 0 0 1mm; }
  .linie { border-bottom: .5pt solid #000; height: 6.2mm; display: flex; align-items: flex-end; }
  @media screen { body { padding: 10mm; max-width: 210mm; margin: 0 auto; } }
</style></head><body>
<table>
  <colgroup><col style="width:12%"><col style="width:16%"><col style="width:12.5%"><col style="width:8%"><col style="width:13%"><col style="width:6%"><col style="width:32.5%"></colgroup>
  <thead>
    <tr class="kopf"><th colspan="7"><div class="kopfzeile">
      <div><h1>Leistungsnachweis Logopädie</h1>
        <div><strong>${esc([p.first_name, p.last_name].filter(Boolean).join(' '))}</strong>${geburt ? `, geb. ${esc(datumDe(geburt))}` : ''}</div>
        <div>Verordnung vom ${esc(datumDe(String(rx.ausstellungsdatum || '').slice(0, 10)) || '—')}${nummer ? ` · Beleg-Nr. ${esc(nummer)}` : ''} · ${esc(menge)} ${Number(menge) === 1 ? 'Behandlung' : 'Behandlungen'}</div>
      </div>
      <div style="text-align:right"><strong>${esc(praxis.name)}</strong><div>${esc(praxis.strasse)}</div><div>${esc(praxis.plzOrt)}</div>${praxis.ik ? `<div>IK ${esc(praxis.ik)}</div>` : ''}</div>
    </div></th></tr>
    <tr>${KOPF.map((k) => `<th scope="col">${k}</th>`).join('')}</tr>
  </thead>
  <tbody>${tr}
<tr class="unten"><td colspan="7">
  ${doppelt ? `<p><strong>${esc(LOGO_TEXT.empfang)}</strong></p>` : ''}
  ${geburt ? '' : '<p><strong>Geburtsdatum fehlt: Bitte selbst prüfen, wer unterschreiben darf.</strong></p>'}
  <p>Unterschrift am Behandlungstag: unter 7 Jahren die Vertretung oder Betreuungsperson (Name und Funktion), von 7 bis 17 wahlweise. Ab 18 nur, wenn die Person nicht selbst unterschreiben kann. <strong>Die Praxis unterschreibt nie selbst.</strong></p>
  ${handzeile ? '<div class="linie">Ab 18, falls nicht selbst unterschrieben, Name und Funktion:</div>' : ''}
  ${VERMERKE.map((v) => `<div class="linie">${esc(v)}:</div>`).join('')}
</td></tr></tbody>
</table>
<script>window.addEventListener('load', function () { window.print(); });<\/script>
</body></html>`;
}

const offeneDrucke = new Set();

/**
 * Laden und drucken. Das Fenster wird vor dem Laden geöffnet, sonst sperrt es der Popup-Blocker.
 * @param {{ supabase: any, rxId: string, toast?: (text: string, art?: string) => void, fenster?: any, jetzt?: Date }} deps
 * @returns {Promise<boolean>}
 */
export async function druckeLeistungsnachweis({ supabase, rxId, toast, fenster = globalThis.window, jetzt }) {
  const melde = (/** @type {string} */ text) => (toast ? toast(text, 'error') : fenster.alert?.(text));
  if (offeneDrucke.has(rxId)) return false;
  const w = fenster.open('', '_blank');
  if (!w) { melde('Popup wurde blockiert — bitte Popups für diese Seite erlauben.'); return false; }
  offeneDrucke.add(rxId);
  try {
    w.document.write('<!DOCTYPE html><meta charset="utf-8"><p>Leistungsnachweis wird geladen …</p>');
    const { rx, team } = await ladeNachweis(supabase, rxId);
    const html = nachweisHtml({ rx, team, jetzt });
    w.document.open();
    w.document.write(html);
    w.document.close();
    return true;
  } catch (e) {
    w.close();
    console.error('[leistungsnachweis]', e);
    melde(`Leistungsnachweis konnte nicht geladen werden. ${e instanceof Ladefehler ? e.message : 'Bitte erneut versuchen.'}`);
    return false;
  } finally {
    offeneDrucke.delete(rxId);
  }
}
