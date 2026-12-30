/**
 * verordnung-detail.js — die untere Hälfte der Seite „Verordnungen":
 * eine aufgeschlagene Verordnung, links ihre Daten, rechts Verschreibung und
 * Termine.
 *
 * Befund (Kemal, 17.08.2026):
 *   „Eine angelegte Verordnung können wir nicht mehr aufmachen. Wenn man
 *   draufklickt, sollte sie zeigen, was wir vorher eingetragen haben."
 *
 * Vorher gab es genau eine Stelle, die eine Verordnung anzeigte:
 * `openPatRxDetail()` in `dashboard.js`, erreichbar nur über die
 * Qikbee-Tabelle unter „Patienten" — und dort standen zehn Felder. Alles, was
 * die Muster-13-Maske sonst noch speichert (Diagnosegruppe, Leitsymptomatik,
 * Einheiten, Frequenz, LANR/BSNR, Zuzahlung, Therapiebericht, Hinweise), war
 * nach dem Speichern nicht mehr einsehbar.
 *
 * Umbau in zwei Hälften (Kemal, 31.08.2026)
 * ─────────────────────────────────────────
 *   „In [der] unteren Hälfte von [der] Seite: da hat man für [den]
 *    ausgewählten Patienten alle möglichen Daten … rechte Seite sozusagen so
 *    20–30% von der Seite, da[mit] man die Termine sieht. … Darüber eine
 *    Verschreibung"
 *
 * Daraus die Aufteilung unten: links die Felder der Verordnung, rechts eine
 * schmale Spalte mit der Verschreibung (was an dieser Verordnung erbracht und
 * gebucht wurde) und darunter die Termine, getrennt in vergeben und unvergeben.
 * Die Spalte wird nicht über eine Medienabfrage schmal gehalten, sondern über
 * `flex-wrap`: auf dem Telefon rutscht sie unter die Felder, ohne dass es dafür
 * einen eigenen Breakpoint braucht.
 *
 * Beide Zweige
 * ────────────
 * Diese Datei bedient BEIDE Fachbereichs-Zweige:
 *
 *   Physio · Ergo · Logo   | prescriptions (therapie_bereich ≠ 'podo') | prescription_sessions
 *   Podologie              | prescriptions (therapie_bereich = 'podo') | podologie_behandlungen
 *
 * Bis 31.08.2026 war nur der erste dabei; der Kopf dieser Datei sagte
 * ausdrücklich, Podologie werde „hier NICHT mitbedient". Das ist die Zeile, die
 * der Umbau umdreht — für einen Podologen war die Seite sonst leer.
 *
 * Seit 04.09.2026 (Zusammenlegung der Verordnungstöpfe) stehen beide Zweige in
 * DERSELBEN Tabelle — vorher zwei getrennte (`prescriptions` + `verordnungen`).
 * Diese Datei behält trotzdem zwei Lader und zwei Feldlisten: `zeigeVerordnungDetail()`
 * übersetzt eine podologische Zeile über `module/verordnung-topf.js` (`ausTopf()`)
 * zurück in den podologischen Wortschatz, den `_felderPodo()` & Co. schon immer
 * erwarteten (`icd10` als Array statt Spalte, `behandlungseinheiten` statt
 * `anzahl_einheiten`) — die beiden Vokabulare bleiben verschieden, nur die
 * Tabelle darunter ist jetzt eine.
 *
 * Lesen — mit genau EINER Ausnahme
 * ────────────────────────────────
 * Diese Ansicht hat bewusst kein Formular. Ein Teil der Felder ist nach der
 * Abrechnung eingefroren (`belegnummer`, Anlage 1 TP5 V21 Kap. 7.3), und im
 * Physio-Topf hängen die Sitzungszeilen an `anzahl_einheiten` (siehe
 * `module/sitzung-abgleich.js`). Ein allgemeiner Bearbeiten-Pfad muss beides
 * mitdenken und ist ein eigenes Stück Arbeit — nicht ein Nebeneffekt der
 * Ansicht.
 *
 * Die Ausnahme ist die verordnete Menge im PODOLOGIE-Topf (Beta-1, 31.08.2026:
 * nach der Eingangsbefundung steht oft erst fest, wie viele Einheiten nötig
 * sind). Sie ist dort gefahrlos änderbar, weil die Zuzahlung nicht an ihr
 * hängt, sondern an den dokumentierten Positionen. Riegel, Prüfung und
 * Schreibweg stehen in `module/verordnung-einheiten.js`; im Physio-Topf bleibt
 * das Feld unangetastet — dort wäre es zugleich eine Geldänderung und gehört
 * über `module/zuzahlung-korrektur.js`.
 */

import { fb } from './fachbereich-begriffe.js?v=20261229e13';
import { anzeigeStatus } from './extern-betrieb.js?v=20261214c1';
import { istKasse } from './rezeptart.js?v=20261006a';
import { belegnummerText } from './belegnummer.js?v=20260817';
import { statusBadgeGross, bereichBadge, BITTE_PRUEFEN_FARBE, oeffneStatusDialogFuer } from './abrechnungsstatus.js?v=20261229e13';
// Ops-Kart #269 (05.09.2026): dasselbe Urteil wie in den Listen/Karten
// (module/verordnung-uebersicht.js), hier auf die eine geöffnete Zeile
// angewandt — „gleiches Urteil, wo auch immer geklickt wird" (siehe
// verordnung-pruefen-knopf.js). PHYSIO_ABGESCHLOSSEN/PODO_AKTIV von dort
// übernommen statt einer dritten eigenen „ist das noch aktiv"-Liste.
import { pruefeVerordnung, zaehleBefunde, voAusGespeicherterVerordnung } from './verordnung-pruefung.js?v=20261230of5';
import { regelsatzLaden } from './verordnung-regelsatz-cache.js?v=20261230of5';
import { ladeFolgeTermin } from './verordnung-fristen-laden.js?v=20261230of5';
import { PHYSIO_ABGESCHLOSSEN, PODO_AKTIV } from './verordnung-uebersicht.js?v=20261230of5';
import { podoPositionsFinder } from './podologie-positionen.js?v=20261101u';
import { ladeBefreiungen } from './zuzahlung-befreiung.js?v=20261229e13';
import { zuzahlungFuerPodoVerordnung } from './zuzahlung-rechnen.js?v=20261230of5';
import { einheitenAenderungErlaubt, pruefeNeueMenge, speichereEinheiten, physioKorrekturErlaubt, oeffnePhysioEinheitenDialog } from './verordnung-einheiten.js?v=20261230of5';
import { ladePodoTermine, terminZaehler, istVergeben, bindeTermin, loeseTermin } from './verordnung-termine.js?v=20261102a';
import { pruefeTerminVoDatum } from './termin-vo-datum.js?v=20261102a';
import { heilmittelText, positionText } from './heilmittel-anzeige.js?v=20261228m3';
import { renderBlankoHinweis } from './blanko-hinweis.js?v=20261230of5';
import { istErgoBlankoRx, ladeBlankoLeistungen, mountBlankoSteuerung } from './ergo-blanko-behandlung.js?v=20261230of5';
import { mountBlankoPlan } from './ergo-blanko-plan.js?v=20261230of5';
import { blankoGueltigBis } from './ergo-gueltigkeit.js?v=20261230of5';
import { frequenzAenderungHtml, verdrahteFrequenzAenderung } from './ergo-frequenz.js?v=20261230of5';
import { pausengrundHtml, verdrahtePausengrund } from './ergo-pausengrund.js?v=20261230of5';
import { schienenBereichHtml, verdrahteSchienen } from './ergo-schiene.js?v=20261230of5';
import { emit } from './signal.js?v=20260813';
// Seit 04.09.2026 EIN Verordnungstopf (`prescriptions`). `ausTopf()` übersetzt
// eine podologische Zeile in den Wortschatz, den `_felderPodo()` und die
// restlichen Podologie-Funktionen dieser Datei schon immer erwartet haben.
import { ausTopf } from './verordnung-topf.js?v=20260930c';
// Die untere Hälfte zeigt seit dem 06.09.2026 nicht mehr Text, sondern die
// Muster-13-Maske selbst — dasselbe Formular wie „+ Neue Verordnung", nur
// gefüllt und änderbar. Umzug und Riegel: module/verordnung-maske.js.
import { serverHinweise, serverKlaerungen } from './verordnung-speichern-hinweise.js?v=20261230of5';
import { berechneMengeNeu, mengenKnopfHtml, mengeVeraltetHtml, mountKlaerung } from './verordnung-klaerung.js?v=20261230of5';
import { maskeEinbetten, maskeHeimschicken } from './verordnung-maske.js?v=20261230of5';
import { pruefeMaske } from './verordnung-pruefen-knopf.js?v=20261230of5';
import { aktiveSitzungszeilen } from './sitzung-aktiv.js?v=20260914';
import { bereichVon, erbrachteTermine, ergoSperre, istGedeckelt, mengenAngabe, ohneAltsystem, planbareSitzungen, restEinheitSatz, terminZielToplam, verfallenText, zeilenTermine } from './sitzung-abgleich.js?v=20261230of5';
import { kuerzelAusKatalog, formatMultiHeilmittelTitel } from './heilmittel-kuerzel.js?v=20261230of5';
// Therapiebericht erstellen/senden (22.10.2026) — eigener Block unter „Therapiebericht".
import { mountTherapiebericht } from './therapiebericht.js?v=20261230of5';

export { formatMultiHeilmittelTitel as multiHeilmittelTitel };

export function sitzungZielZahl(rx) {
  if (!rx) return 0;
  const ziel = terminZielToplam(rx);
  if (ziel > 0) return ziel;
  const sitzungen = aktiveSitzungszeilen(Array.isArray(rx.prescription_sessions) ? rx.prescription_sessions : []);
  return sitzungen.length;
}

/** Alles, was die Muster-13-Maske schreibt — plus Patient, Arzt und Nummer. */
const SELECT_PHYSIO = `
  *, unterbrechungen:prescription_unterbrechungen(von,bis,grund),
  leads!patient_id ( id, first_name, last_name, title, geburtsdatum,
                     versichertennummer, versichertenstatus, krankenkasse,
                     patientennummer ),
  aerzte!arzt_id ( arzt_name, lanr, bsnr, fachrichtung ),
  prescription_sessions ( id, session_number, status, done_at, booking_id, heilmittel_index,
                          bookings!booking_id ( start_time, status, no_show ) )
`;

/**
 * Podologie-Gegenstück. `podologie_behandlungen` hängt an der Verordnung und
 * trägt kein `lead_id` — deshalb kommt es über den Verbund und nicht über den
 * Patienten.
 */
const SELECT_PODO = `
  *,
  leads!patient_id ( id, first_name, last_name, geburtsdatum,
                  versichertennummer, versichertenstatus, krankenkasse,
                  patientennummer ),
  aerzte!arzt_id ( arzt_name, lanr, bsnr, fachrichtung ),
  podologie_behandlungen ( id, behandlungsdatum, hpnr_codes, herkunft, lokalisation,
                           betrag_gkv, invoice_id, notizen, storniert_am )
`;

/**
 * Stornierte Behandlungen aus einem eingebetteten Ergebnis entfernen.
 *
 * Warum hier und nicht in der Abfrage: PostgREST filtert eingebettete
 * Ressourcen nur mit `!inner` — das würde jede Verordnung OHNE Behandlung
 * ganz aus dem Ergebnis werfen. Also EINE Stelle hinter der Abfrage statt
 * fünf Filter an den fünf Leseorten weiter unten.
 *
 * Fachlich: eine stornierte Zeile bleibt lesbar (§ 630f Abs. 1 S. 2 BGB),
 * zählt aber nirgends mit — weder als verbrauchte Einheit noch als Betrag.
 * Die einzige Ansicht, die sie zeigt, ist die Erfassungsliste in
 * module/podologie-abrechnung.js.
 */
function ohneStornierte(rx) {
  if (!rx || !Array.isArray(rx.podologie_behandlungen)) return rx;
  return { ...rx, podologie_behandlungen: rx.podologie_behandlungen.filter(b => !b?.storniert_am) };
}

const BERICHT_LABEL = {
  // Werte = CHECK prescriptions_bericht_status_check (offen/in_arbeit/erledigt);
  // die alten Schlüssel erstellt/versendet gab es in der DB nie.
  offen: 'offen', in_arbeit: 'in Arbeit', erledigt: 'erledigt'
};

function _datum(d) {
  if (!d) return '—';
  const dt = new Date(d);
  return isNaN(dt) ? String(d) : dt.toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric' });
}

function _datumZeit(d) {
  if (!d) return '—';
  const dt = new Date(d);
  if (isNaN(dt)) return String(d);
  return dt.toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit', year: '2-digit' })
       + ' · ' + dt.toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });
}

function _euro(v) {
  if (v === null || v === undefined || v === '') return '—';
  return Number(v).toFixed(2).replace('.', ',') + ' €';
}

function _jaNein(v) {
  if (v === true) return 'ja';
  if (v === false) return 'nein';
  return '—';
}

/**
 * Ein Feld im Raster. Leere Werte werden zu `—`, damit die Lücke sichtbar ist:
 * bei einer Kassenverordnung ist ein fehlendes Pflichtfeld eine Information,
 * kein Grund, die Zeile wegzulassen.
 */
function _feld(label, wert, esc, opt = {}) {
  const leer = wert === null || wert === undefined || wert === '' || wert === '—';
  const text = leer ? '—' : String(wert);
  const mono = opt.mono ? 'font-family:ui-monospace,SFMono-Regular,Menlo,monospace;' : '';
  const farbe = leer ? 'var(--text-muted)' : 'var(--text-main)';
  return `<div>
    <div style="font-size:11px;color:var(--text-muted);margin-bottom:2px;">${esc(label)}</div>
    <div style="color:${farbe};${mono}${opt.fett ? 'font-weight:600;' : ''}">${esc(text)}</div>
  </div>`;
}

/**
 * Ein Abschnitt der linken Spalte (Verordnung, Diagnose, Heilmittel, Arzt …)
 * als eigene Karte — derselbe Rahmen/Radius/Hintergrund wie `_spaltenKasten`
 * rechts (Verschreibung, Termine).
 *
 * Kemal, 03.09.2026: „hala frontend olarak zayıf" — vorher stand hier nur
 * eine Überschrift über frei fliessendem Text, ohne Kante zwischen den
 * Abschnitten. Auf einer Verordnung mit vielen Feldern (Podologie: sieben
 * Abschnitte) lief das optisch ineinander. Jetzt trägt jeder Abschnitt seine
 * eigene Karte, wie rechts schon die Verschreibung ihre trägt — eine
 * Formsprache für beide Spalten statt zwei.
 */
function _block(titel, felder, esc) {
  const inhalt = felder.filter(Boolean).join('');
  if (!inhalt) return '';
  return `<div style="border:1px solid var(--border);border-radius:10px;padding:12px 14px;background:var(--bg-card);margin-top:12px;">
    ${_ueberschrift(titel, esc)}
    <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(190px,1fr));gap:12px;">${inhalt}</div>
  </div>`;
}

/** Freitext (Hinweise/Notizen) als dieselbe Karte wie `_block`, statt frei fliessend. */
function _freitextBlock(titel, text, esc, danach = '') {
  if (!text) return '';
  return `<div style="border:1px solid var(--border);border-radius:10px;padding:12px 14px;background:var(--bg-card);margin-top:12px;">
    ${_ueberschrift(titel, esc)}
    <div style="color:var(--text-main);white-space:pre-wrap;">${esc(text)}</div>${danach}
  </div>`;
}

/** Block „Noch zu klären“; alte Entwürfe ohne Einteilung bekommen nur den Weg zur Neuprüfung. */
function _klaerungBlock(rx, esc) {
  const offen = serverKlaerungen(rx.warnings);
  if (offen.length) return _freitextBlock('Noch zu klären', offen.join('\n'), esc, mengenKnopfHtml(rx, esc));
  // `ausTopf()` legt den Bearbeitungsstand in `bearbeitung_status` ab.
  const entwurf = (rx.bearbeitung_status ?? rx.status) === 'parsed';
  if (!entwurf || (rx.warnings || []).some(w => w?.art)) return '';
  return `<div style="color:var(--text-muted);margin-top:12px;">Öffnen und speichern prüft neu.</div>`;
}

function _ueberschrift(titel, esc) {
  return `<div style="font-size:11px;font-weight:700;letter-spacing:.04em;text-transform:uppercase;color:var(--text-muted);margin-bottom:6px;">${esc(titel)}</div>`;
}

/**
 * Die Merkmale, die ein Rezept ausmachen (dringlich, Hausbesuch, Blanko …),
 * als Reihe kleiner Rosetten. Nur gesetzte Merkmale werden gezeigt — eine Liste
 * aus acht „nein" liest niemand.
 */
function _merkmale(rx, esc, quelle, pruefung) {
  const an = [];
  // Ops-Kart #269 — zuerst, damit der auffälligste Befund nicht zwischen
  // Blanko/LHB-Chips untergeht.
  if (pruefung?.bittePruefen) an.push(['Bitte prüfen', BITTE_PRUEFEN_FARBE]);
  const menge = mengenAngabe(rx);
  if (menge) an.push([menge, 'var(--text-muted)']);
  const dringend = quelle === 'podologie' ? rx.dringend : rx.is_dringend;
  if (dringend) an.push(['Dringlicher Behandlungsbedarf', '#ef4444']);
  if (rx.hausbesuch) an.push(['Hausbesuch', '#38bdf8']);
  if (rx.is_blanko) an.push(['Blankoverordnung', '#a855f7']);
  if (rx.is_lhb_bvb) an.push(['LHB/BVB', '#a855f7']);
  if (rx.zuzahlung_befreit) an.push(['Zuzahlungsbefreit', '#22c55e']);
  if (rx.bericht_angefordert || rx.therapiebericht) an.push(['Therapiebericht angefordert', '#f59e0b']);
  if (rx.unterschrift_vorhanden === false && istKasse(rx.rezeptart)) an.push(['Unterschrift fehlt', '#ef4444']);
  if (rx.status === 'parsed' || rx.bearbeitung_status === 'parsed') an.push(['Entwurf · noch zu prüfen', BITTE_PRUEFEN_FARBE]);
  else if (rx.proceed_anyway) an.push(['Trotz Lücken gespeichert', '#f59e0b']);
  if (!an.length) return '';
  return `<div style="display:flex;flex-wrap:wrap;gap:6px;margin-top:12px;">` + an.map(([txt, farbe]) =>
    `<span style="font-size:11px;font-weight:600;padding:2px 8px;border-radius:12px;border:1px solid ${farbe};color:${farbe};">${esc(txt)}</span>`
  ).join('') + '</div>';
}

/* ═══════════════════════════════════════════════════════════════════════════
   Rechte Spalte: Verschreibung und Termine
   ═══════════════════════════════════════════════════════════════════════════ */

function _spaltenKasten(titel, inhalt, esc) {
  return `<div style="border:1px solid var(--border);border-radius:10px;padding:12px 14px;background:var(--bg-card);">
    ${_ueberschrift(titel, esc)}
    ${inhalt}
  </div>`;
}

const _LEER = (text, esc) => `<div style="font-size:12px;color:var(--text-muted);">${esc(text)}</div>`;

/**
 * Der Fuss der Verschreibung: Gesamtbetrag und Anteil des Patienten.
 *
 * Beta-1, 31.08.2026 — „dass er die Summe schon automatisch ausrechnet".
 * Gemeint ist der Kontrollblick VOR der Abrechnung: kommen an einem Tag
 * podologische Behandlung und Befundung zusammen, stand der Gesamtbetrag
 * bisher nirgends und wurde von Hand nachgerechnet.
 *
 * Gerechnet wird in `module/zuzahlung-rechnen.js` — dieselbe Datei, die gegen
 * den Backend-Calculator testverriegelt ist. Hier wird nur gezeigt.
 *
 * `unbekannt` ist wichtig genug für eine eigene Zeile: eine Position ohne
 * Katalogtreffer geht mit 0 € in die Summe ein und sieht dann aus wie eine
 * vollständige Rechnung, die sie nicht ist.
 */
function _summeHtml(summe, esc, ohneZuzahlung = false) {
  if (!summe) return '';
  if (summe.ladefehler) return `<div role="status" style="font-size:12px;color:var(--text-muted);margin-top:6px;">${esc(summe.ladefehler.message)} Gesamtbetrag und Zuzahlung sind derzeit nicht berechenbar.</div>`;
  const zeile = (label, wert, fett) =>
    `<div style="display:flex;justify-content:space-between;gap:8px;${fett ? 'font-weight:700;' : ''}">
       <span style="font-size:${fett ? 12 : 11}px;color:${fett ? 'var(--text-main)' : 'var(--text-muted)'};">${esc(label)}</span>
       <span style="font-size:${fett ? 13 : 11}px;color:var(--text-main);white-space:nowrap;">${esc(wert)}</span>
     </div>`;

  return `<div style="border-top:2px solid var(--border);margin-top:6px;padding-top:6px;display:flex;flex-direction:column;gap:3px;">
    ${zeile('Gesamt', _euro(summe.brutto), true)}
    ${ohneZuzahlung ? '' : summe.befreit
      ? zeile('Zuzahlung', 'befreit')
      : zeile(`Zuzahlung (${_euro(summe.prozent)} + ${_euro(summe.pauschale)} Pauschale)`, _euro(summe.gesamt))}
    ${summe.hinweisBlattgebuehr
      ? `<div role="status" style="font-size:11px;color:var(--warning-text);margin-top:4px;">${esc(summe.hinweisBlattgebuehr)}</div>`
      : ''}
    ${summe.unbekannt?.length
      ? `<div style="font-size:11px;color:var(--warning,#f59e0b);margin-top:4px;">Ohne Preis im Katalog: ${esc(summe.unbekannt.join(', '))} — die Summe ist unvollständig.</div>`
      : ''}
  </div>`;
}

/**
 * „Verschreibung" — was an dieser Verordnung tatsächlich erbracht und gebucht
 * wurde. Kemal nennt so die Liste der gebuchten Leistungen; sie steht über den
 * Terminen, weil sie die Frage „was ist bisher gelaufen" beantwortet, während
 * die Termine die Frage „was steht noch an" beantworten.
 *
 * Podologie: eine Zeile je `podologie_behandlungen` mit ihren HPNR-Positionen.
 * Physio: die erledigten Sitzungen.
 */
// F3 (14.12.2026): Anzeige-Nummer einer Sitzung = Platz nach Termindatum; Sitzungen ohne Termin
// folgen in Anlegereihenfolge. Gilt für „Termine“ und „Verschreibung“ gleich. `session_number`
// bleibt gespeichert und zählt weiter für Überzähligkeit und Abrechnung.
function _nummernNachDatum(sitzungen) {
  const zeit = s => Date.parse(s.bookings?.start_time) || Infinity;
  const geordnet = sitzungen.slice().sort((a, b) => (a.session_number || 0) - (b.session_number || 0));
  const vergeben = geordnet.filter(s => s.booking_id).sort((a, b) => zeit(a) - zeit(b));
  const unvergeben = geordnet.filter(s => !s.booking_id);
  const nr = new Map();
  [...vergeben, ...unvergeben].forEach((s, i) => nr.set(s, i + 1));
  return { vergeben, unvergeben, nr };
}

function _verschreibung(rx, esc, quelle, summe, katalog) {
  if (quelle === 'podologie') {
    const behs = (Array.isArray(rx.podologie_behandlungen) ? rx.podologie_behandlungen : [])
      .slice()
      .sort((a, b) => String(a.behandlungsdatum || '').localeCompare(String(b.behandlungsdatum || '')));
    if (!behs.length) return _spaltenKasten('Verschreibung', _LEER('Noch keine Behandlung dokumentiert.', esc), esc);

    const zeilen = behs.map(b => {
      const codes = Array.isArray(b.hpnr_codes) ? b.hpnr_codes.filter(Boolean) : [];
      // `invoice_id` gesetzt heisst: diese Sitzung steht bereits auf einer
      // Rechnung. Ohne diesen Hinweis liesse sich dieselbe Sitzung zweimal
      // berechnen (deshalb trägt die Spalte es überhaupt).
      const berechnet = b.invoice_id
        ? '<span title="Steht bereits auf einer Rechnung" style="font-size:10px;color:var(--text-muted);">berechnet</span>'
        : '';
      return `<div style="display:flex;justify-content:space-between;gap:8px;padding:5px 0;border-top:1px solid var(--border);">
        <div style="min-width:0;">
          <div style="font-size:12px;color:var(--text-main);">${esc(_datum(b.behandlungsdatum))}</div>
          <div style="font-size:11px;color:var(--text-muted);word-break:break-word;">${esc(codes.join(' · ') || '—')}</div>
          ${b.lokalisation ? `<div style="font-size:11px;color:var(--text-muted);">${esc(b.lokalisation)}</div>` : ''}
        </div>
        <div style="text-align:right;white-space:nowrap;">
          <div style="font-size:12px;color:var(--text-main);">${summe?.ladefehler && b._betrag == null ? '—' : esc(_euro(b._betrag ?? b.betrag_gkv))}</div>
          ${berechnet}
        </div>
      </div>`;
    }).join('');

    // Privat/Selbstzahler/BG: keine Kassenzuzahlung (Live-Nachtest N5-a) — nur der Gesamtbetrag.
    const ohneZuzahlung = ['privat', 'selbstzahler', 'bg'].includes(String(rx?.rezeptart || '').toLowerCase());
    return _spaltenKasten('Verschreibung', zeilen + _summeHtml(summe, esc, ohneZuzahlung), esc);
  }

  const { nr } = _nummernNachDatum(aktiveSitzungszeilen(Array.isArray(rx.prescription_sessions) ? rx.prescription_sessions : []));
  const sitzungen = (Array.isArray(rx.prescription_sessions) ? rx.prescription_sessions : [])
    .filter(s => s.status === 'done' || s.status === 'completed')
    .sort((a, b) => (nr.get(a) ?? a.session_number ?? 0) - (nr.get(b) ?? b.session_number ?? 0));
  if (!sitzungen.length) return _spaltenKasten('Verschreibung', _LEER(fb('Noch keine erbrachte Sitzung.'), esc), esc);

  const zeilen = sitzungen.map(s => {
    const itIdx = s.heilmittel_index ?? 0;
    const it = Array.isArray(rx.heilmittel_items) ? rx.heilmittel_items[itIdx] : null;
    const kuerzel = it ? kuerzelAusKatalog(it, katalog) : (rx.heilmittel_position || rx.heilmittel ? kuerzelAusKatalog(rx.heilmittel_position || rx.heilmittel, katalog) : '');
    const kZusatz = kuerzel ? ` · ${kuerzel}` : '';
    return `<div style="display:flex;justify-content:space-between;gap:8px;padding:5px 0;border-top:1px solid var(--border);">
      <span style="font-size:12px;color:var(--text-main);">${(nr.get(s) ?? s.session_number) ? `${nr.get(s) ?? s.session_number}${fb('. Sitzung')}` : fb('Sitzung')}${kZusatz}</span>
      <span style="font-size:11px;color:var(--text-muted);white-space:nowrap;">${esc(s.bookings?.start_time ? _datum(s.bookings.start_time) : '—')}</span>
    </div>`;
  }).join('');

  return _spaltenKasten('Verschreibung', zeilen, esc);
}

/**
 * Termine der Verordnung, getrennt in vergeben und unvergeben.
 *
 * Beta-1, 31.08.2026: aus der unvergebenen Liste soll sich EIN Termin gezielt
 * vergeben lassen, nicht gleich mehrere. Deshalb steht hier jede offene Einheit
 * als eigene Zeile und nicht als blosse Zahl.
 *
 * Die beiden Töpfe verknüpfen Termin und Verordnung verschieden, und das ist
 * Absicht (Entscheidung vom 03.09.2026, Begründung in `db/REGISTER.md`):
 *
 *   Physio: `prescription_sessions.booking_id` — leer heisst unvergeben. Die
 *     Zeilen legt `saveRezept` in Höhe der verordneten Einheiten an; fehlende
 *     zieht `module/sitzung-abgleich.js` nach. Es gibt also je Einheit eine
 *     Zeile, die man anfassen kann.
 *   Podologie: `bookings.verordnung_id` — dort gibt es kein Einheiten-Hauptbuch,
 *     „unvergeben" ist deshalb eine Restzahl und keine Zeile. Zählregeln und
 *     Schreibweg stehen in `module/verordnung-termine.js`.
 */
/**
 * Podologie: die Termine dieser Verordnung, und daneben die, die man ihr noch
 * zuordnen kann.
 *
 * Beta-1, 31.08.2026, wörtlich: „Dann entscheide dich zwischen beiden, was ich
 * auswähle." Deshalb steht jeder zuordenbare Termin als eigene Zeile mit
 * eigenem Knopf — es gibt bewusst kein „alle zuordnen".
 *
 * Zählregeln (abgesagte Termine, fehlende Einheitenzahl) stehen in
 * `module/verordnung-termine.js` und werden hier nur angezeigt.
 */
function _terminePodo(rx, esc, termine) {
  const vergeben   = termine?.vergeben   || [];
  const kandidaten = termine?.kandidaten || [];
  const { verordnet, belegt, offen } = terminZaehler(rx, vergeben);

  const knopfStil = 'font-size:11px;padding:2px 8px;border-radius:6px;border:1px solid var(--border);'
    + 'background:var(--bg-card-solid,#1f2937);color:var(--text-main);cursor:pointer;white-space:nowrap;';

  const zaehler = verordnet === null
    // `behandlungseinheiten` ist NULLABLE und live gibt es solche Zeilen. Eine
    // Restmenge zu behaupten, die niemand erfasst hat, wäre eine erfundene Zahl.
    ? `<div style="font-size:12px;color:var(--text-muted);">
         <span style="font-size:18px;font-weight:700;color:var(--text-main);">${belegt}</span> vergeben ·
         Einheitenzahl nicht erfasst
       </div>`
    : `<div style="display:flex;gap:10px;margin-bottom:8px;">
         <div><span style="font-size:18px;font-weight:700;color:var(--text-main);">${belegt}</span>
              <span style="font-size:11px;color:var(--text-muted);"> vergeben</span></div>
         <div><span style="font-size:18px;font-weight:700;color:${offen ? 'var(--warning,#f59e0b)' : 'var(--text-main)'};">${offen}</span>
              <span style="font-size:11px;color:var(--text-muted);"> unvergeben</span></div>
       </div>`;

  // Kemal, 04.09.2026: der Stift soll VOR und NACH dem Zuordnen greifen — ein
  // falsch gebuchter Termin (Leistung, Uhrzeit) korrigiert sich sonst nur über
  // den Umweg Kalender/Tagesplan, obwohl er hier schon vor Augen steht.
  const stift = (b) => `<button type="button" data-termin-bearbeiten="${esc(b.id)}" title="Termin bearbeiten (Leistungen, Uhrzeit, verschieben)"
        style="${knopfStil}padding:2px 6px;">✏️</button>`;

  const zeile = (b) => {
    const abgesagt = !istVergeben(b);
    return `<div style="display:flex;justify-content:space-between;align-items:center;gap:6px;padding:4px 0;">
      <span style="font-size:11px;color:${abgesagt ? 'var(--text-muted)' : 'var(--text-main)'};${abgesagt ? 'text-decoration:line-through;' : ''}">
        ${esc(_datumZeit(b.start_time))}${abgesagt ? ' · abgesagt' : ''}
      </span>
      <span style="display:flex;gap:4px;flex-shrink:0;">
        ${stift(b)}
        <button type="button" data-termin-loesen="${esc(b.id)}" title="Zuordnung zu dieser Verordnung aufheben"
          style="${knopfStil}">lösen</button>
      </span>
    </div>`;
  };

  const vorschlag = (b) => {
    const check = pruefeTerminVoDatum(b.start_time, rx.ausstellungsdatum);
    if (!check.ok) {
      return `<div style="display:flex;justify-content:space-between;align-items:center;gap:6px;padding:4px 0;opacity:0.5;" title="${esc(check.fehler)}">
        <span style="font-size:11px;color:var(--text-main);">${esc(_datumZeit(b.start_time))}</span>
        <span style="font-size:10px;color:var(--text-muted);font-style:italic;">vor Ausstellung</span>
      </div>`;
    }
    return `<div style="display:flex;justify-content:space-between;align-items:center;gap:6px;padding:4px 0;">
      <span style="font-size:11px;color:var(--text-main);">${esc(_datumZeit(b.start_time))}</span>
      <span style="display:flex;gap:4px;flex-shrink:0;">
        ${stift(b)}
        <button type="button" data-termin-binden="${esc(b.id)}" data-termin-start="${esc(b.start_time || '')}" title="Diesen einen Termin dieser Verordnung zuordnen"
          style="${knopfStil}">zuordnen</button>
      </span>
    </div>`;
  };

  const inhalt = `
    ${zaehler}
    ${vergeben.length
      ? `<div style="border-top:1px solid var(--border);padding-top:4px;">${vergeben.map(zeile).join('')}</div>`
      : ''}
    ${(offen === null || offen > 0) && kandidaten.length
      ? `<div style="border-top:1px solid var(--border);margin-top:6px;padding-top:6px;">
           <div style="font-size:10px;font-weight:700;letter-spacing:.04em;text-transform:uppercase;color:var(--text-muted);margin-bottom:2px;">Termine ohne Verordnung</div>
           ${kandidaten.map(vorschlag).join('')}
         </div>`
      : ''}
    ${!vergeben.length && !kandidaten.length
      ? `<div style="font-size:11px;color:var(--text-muted);margin-top:6px;line-height:1.5;">${
          rx.lead_id
            ? 'Für diesen Patienten steht kein Termin offen, der sich zuordnen liesse.'
            : 'Diese Verordnung hängt an keiner Patientenakte — Termine lassen sich deshalb nicht zuordnen.'
        }</div>`
      : ''}
    <div data-termin-fehler style="font-size:11px;color:var(--danger,#ef4444);margin-top:6px;"></div>`;

  return _spaltenKasten('Termine', inhalt, esc);
}

function _termine(verordnung, esc, quelle, termine, katalog = null) {
  if (quelle === 'podologie') return _terminePodo(verordnung, esc, termine);
  const rx = ohneAltsystem(verordnung);   // Termine gibt es nur für die Einheiten, die Praxura noch erbringt

  const sitzungen = aktiveSitzungszeilen(Array.isArray(rx.prescription_sessions) ? rx.prescription_sessions : [])
    .slice()
    .sort((a, b) => (a.session_number || 0) - (b.session_number || 0));
  if (!sitzungen.length) {
    const leerText = istErgoBlankoRx(verordnung)
      ? 'Blankoverordnung: Termine werden nach Bedarf ohne feste Anzahl geplant.'
      : (rx.status === 'parsed' ? fb('Entwurf. Erst nach Bestätigung werden die Sitzungen angelegt.') : fb('Keine Sitzungszeilen angelegt.'));
    return _spaltenKasten('Termine', _LEER(leerText, esc), esc);
  }

  const verfallen = ergoSperre(verordnung), gesperrt = new Set(verfallen?.gesperrt);
  const rest = verfallen ? verfallenText(verordnung) : restEinheitSatz(verordnung);

  // F3 (14.12.2026): Liste und Nummer folgen dem Termindatum, nicht der Anlegereihenfolge.
  const { vergeben, unvergeben, nr: nummer } = _nummernNachDatum(sitzungen);

  const multiItems = Array.isArray(rx.heilmittel_items) && rx.heilmittel_items.length > 1 ? rx.heilmittel_items : null;

  const zeile = (s, mitDatum, nr) => {
    const itIdx = s.heilmittel_index ?? 0;
    const it = multiItems ? multiItems[itIdx] : (Array.isArray(rx.heilmittel_items) ? rx.heilmittel_items[itIdx] : null);
    const itName = it ? kuerzelAusKatalog(it, katalog) : (rx.heilmittel_position || rx.heilmittel ? kuerzelAusKatalog(rx.heilmittel_position || rx.heilmittel, katalog) : '');
    const istErledigt = s.status === 'done' || s.status === 'completed';

    // Überzählige Sitzung: hängt an Termin, liegt aber über der verordneten Menge
    let istUeberzaehlig = false;
    if (s.booking_id && !istErledigt) {
      if (verfallen) istUeberzaehlig = true;
      else if (multiItems && it) {
        const itemZiel = zeilenTermine(it, bereichVon(rx));
        const bisherigeItemSitzungen = sitzungen.filter(prev => (prev.heilmittel_index ?? 0) === itIdx && (prev.session_number || 0) <= (s.session_number || 0));
        if (bisherigeItemSitzungen.length > itemZiel) istUeberzaehlig = true;
      } else {
        const gesamtZiel = istGedeckelt(rx) ? terminZielToplam(verordnung) : rx.doppelbehandlung ? Math.ceil((Number(rx.anzahl_einheiten) || 0) / 2) : (Number(rx.anzahl_einheiten) || 0);
        // Vergebene zählen, nicht die Nummer: der Ersatz für eine abgesagte Sitzung trägt die 6 von 5.
        const vergebenBisHier = vergeben.filter(prev => (prev.session_number || 0) <= (s.session_number || 0));
        if (vergebenBisHier.length > gesamtZiel) istUeberzaehlig = true;
      }
    }

    let hmWidget = '';
    if (multiItems) {
      if (istErledigt) {
        hmWidget = `<span style="font-size:11px;padding:1px 6px;border-radius:4px;background:var(--bg-hover,#2d3748);color:var(--text-main);">${esc(itName)}</span>`;
      } else {
        const optionsHtml = multiItems.map((item, idx) =>
          `<option value="${idx}" ${idx === itIdx ? 'selected' : ''}>${esc(kuerzelAusKatalog(item, katalog))}</option>`
        ).join('');
        hmWidget = `<select class="vord-session-hm-swap form-select" data-session-id="${s.id}" data-current-index="${itIdx}" data-rx-id="${rx.id}" style="font-size:11px;padding:1px 4px;max-width:140px;height:24px;border:1px solid var(--border);border-radius:4px;background:var(--bg-card);color:var(--text-main);">${optionsHtml}</select>`;
      }
    } else if (itName) {
      hmWidget = `<span style="font-size:11px;padding:1px 6px;border-radius:4px;background:var(--bg-hover,#2d3748);color:var(--text-main);">${esc(itName)}</span>`;
    }

    const datumOderWarnung = gesperrt.has(s)
      ? `<span data-verfallen style="font-size:11px;color:var(--text-muted);">${mitDatum ? esc(_datumZeit(s.bookings?.start_time)) : 'ohne Termin'} · nicht abrechenbar</span>`
      : istUeberzaehlig
      ? `<span class="badge-ueberzaehlig" style="font-size:11px;padding:2px 6px;border-radius:4px;background:rgba(239,68,68,0.15);color:var(--danger,#ef4444);font-weight:600;" title="Termin absagen oder verschieben">überzählig – Termin absagen oder verschieben</span>`
      : `<span style="font-size:11px;color:var(--text-muted);white-space:nowrap;">${mitDatum ? esc(_datumZeit(s.bookings?.start_time)) : 'ohne Termin'}</span>`;

    return `<div style="display:flex;justify-content:space-between;align-items:center;gap:8px;padding:4px 0;">
      <div style="display:flex;align-items:center;gap:6px;">
        <span style="font-size:12px;color:var(--text-main);font-weight:600;">${nr}.</span>
        ${hmWidget}
      </div>
      ${datumOderWarnung}
    </div>`;
  };

  const inhalt = `
    <div style="display:flex;gap:10px;margin-bottom:8px;">
      <div><span style="font-size:18px;font-weight:700;color:var(--text-main);">${vergeben.length}</span>
           <span style="font-size:11px;color:var(--text-muted);"> vergeben</span></div>
      <div><span style="font-size:18px;font-weight:700;color:${unvergeben.length ? 'var(--warning,#f59e0b)' : 'var(--text-main)'};">${unvergeben.length}</span>
           <span style="font-size:11px;color:var(--text-muted);"> unvergeben</span></div>
    </div>
    ${rest ? `<div data-rest-einheit style="font-size:12px;color:var(--text-muted);margin-bottom:8px;">${esc(rest)}</div>` : ''}
    ${vergeben.length ? `<div style="border-top:1px solid var(--border);padding-top:4px;">${vergeben.map(s => zeile(s, true, nummer.get(s))).join('')}</div>` : ''}
    ${unvergeben.length ? `<div style="border-top:1px solid var(--border);padding-top:4px;margin-top:4px;">${unvergeben.map(s => zeile(s, false, nummer.get(s))).join('')}</div>` : ''}`;

  return _spaltenKasten('Termine', `${inhalt}${pausengrundHtml(verordnung, esc)}${frequenzAenderungHtml(verordnung, esc)}
    <div data-termin-fehler role="alert" style="font-size:11px;color:var(--danger,#ef4444);margin-top:6px;"></div>`, esc);
}

/* ═══════════════════════════════════════════════════════════════════════════
   Linke Spalte: die Felder der Verordnung
   ═══════════════════════════════════════════════════════════════════════════ */

function _felderPhysio(rx, esc, opt = {}) {
  const p = rx.leads || {};
  const arzt = rx.aerzte || {};
  const nummer = belegnummerText(rx, { patientennummer: p.patientennummer });

  const sitzungen = aktiveSitzungszeilen(Array.isArray(rx.prescription_sessions) ? rx.prescription_sessions : []);
  // CHECK status IN (planned, done, cancelled, no_show) — nur `done` zählt, ohne verfallene Termine (Ergotherapie).
  const erledigt = erbrachteTermine(rx, sitzungen);
  const gesamt = sitzungZielZahl(rx);
  const sitzungText = gesamt ? `${erledigt} von ${gesamt} erledigt` : '—';

  const icd = [rx.icd10, rx.icd10_2].filter(Boolean).join(' · ');
  const leit = [rx.leitsymptomatik, rx.pat_leitsymptomatik].filter(Boolean).join(' · ');
  const heilmittel = [heilmittelText(rx.heilmittel), rx.heilmittel_position ? `(${positionText(rx.heilmittel_position, rx.therapie_bereich)})` : '']
    .filter(Boolean).join(' ');
  const ergaenzend = rx.ergaenzendes_heilmittel
    ? `${rx.ergaenzendes_heilmittel}${rx.ergaenzend_einheiten ? ` · ${rx.ergaenzend_einheiten} EH` : ''}`
    : '';

  const istBlanko = rx.is_blanko === true || rx.rezept_typ === 'blanko';
  const gueltigBis = rx.gueltig_bis || (istBlanko && /^ergo/i.test(String(rx.therapie_bereich || '')) ? blankoGueltigBis(rx.ausstellungsdatum) : null);

  return `
    ${_block('Verordnung', [
      _feld('Belegnummer', nummer, esc, { mono: true }),
      _feld('Ausstellungsdatum', _datum(rx.ausstellungsdatum), esc),
      _feld(istBlanko ? 'Gültig bis' : 'Gültig bis (Behandlungsbeginn)', _datum(gueltigBis), esc),
      _feld('Behandlungsbeginn', _datum(rx.behandlungsbeginn), esc),
      _feld(fb('Rezept-Typ'), rx.rezept_typ, esc),
      _feld('Therapiebereich', rx.therapie_bereich, esc)
    ], esc)}

    ${_block('Diagnose', [
      _feld('ICD-10', icd, esc, { mono: true }),
      _feld('Diagnosegruppe', rx.diagnosegruppe, esc, { mono: true }),
      _feld('Leitsymptomatik', leit, esc),
      _feld('Diagnose (Freitext)', rx.diagnose_freitext, esc)
    ], esc)}

    ${_block('Heilmittel', [
      _feld('Heilmittel', heilmittel, esc, { fett: true }),
      _feldEinheiten(rx, esc, erledigt, { quelle: 'physio', rolle: opt.rolle }),
      _feld('Ergänzendes Heilmittel', ergaenzend, esc),
      _feld('Frequenz', rx.frequenz, esc),
      _feld(fb('Sitzungen'), sitzungText, esc)
    ], esc)}

    ${_block('Arzt', [
      _feld('Name', arzt.arzt_name, esc),
      _feld('Fachrichtung', arzt.fachrichtung, esc),
      _feld('LANR', rx.doctor_lanr || arzt.lanr, esc, { mono: true }),
      _feld('BSNR', rx.doctor_bsnr || arzt.bsnr, esc, { mono: true }),
      _feld('Unterschrift vorhanden', _jaNein(rx.unterschrift_vorhanden), esc)
    ], esc)}

    ${_block('Kostenträger und Zuzahlung', [
      _feld('Krankenkasse', p.krankenkasse, esc),
      _feld('IK der Krankenkasse (Karte)', rx.krankenkasse_ik, esc, { mono: true }),
      _feld('IK des Kostenträgers', rx.kostentraeger_ik, esc, { mono: true }),
      _feld('Versichertennummer', p.versichertennummer, esc, { mono: true }),
      _feld('Versichertenstatus', p.versichertenstatus, esc, { mono: true }),
      _feld('Geburtsdatum', _datum(p.geburtsdatum), esc),
      _feld('Zuzahlung', rx.zuzahlung_befreit ? 'befreit' : _euro(rx.zuzahlung_eur), esc),
      _feld('Zuzahlung kassiert am', _datum(rx.zuzahlung_kassiert_am), esc)
    ], esc)}

    ${_block('Therapiebericht', [
      _feld('Angefordert', _jaNein(rx.bericht_angefordert), esc),
      _feld('Status', BERICHT_LABEL[rx.bericht_status] || rx.bericht_status, esc)
    ], esc)}
    <div data-therapiebericht style="margin-top:8px;"></div>

    ${_freitextBlock('Hinweise', rx.hinweise, esc)}

    ${_block('Erfassung', [
      _feld('Quelle', rx.quelle, esc),
      _feld('Angelegt am', _datum(rx.created_at), esc),
      _feld('Abrechnungsstatus', rx.abrechnung_status, esc),
      _feld('Extern abgerechnet am', _datum(rx.extern_abgerechnet_am), esc)
    ], esc)}
  `;
}

/**
 * Die verordnete Menge — als einziges Feld dieser Ansicht änderbar.
 *
 * Beta-1, 31.08.2026: nach der Eingangsbefundung steht oft erst fest, wie viele
 * Einheiten wirklich nötig sind („es sind doch nur zwei oder so"). Bisher war
 * die Zahl beim Anlegen festgeschrieben, und wer sich vertan hatte, legte eine
 * zweite Verordnung an.
 *
 * Regeln und Riegel stehen in `module/verordnung-einheiten.js` — hier wird nur
 * gezeigt und verdrahtet. Ist die Verordnung schon bei der Kasse gewesen,
 * erscheint gar kein Knopf, sondern der Grund.
 */
function _feldEinheiten(v, esc, erbracht, opt = {}) {
  const istPodo = opt.quelle === 'podologie' || v?.therapie_bereich === 'podo' || (v?.behandlungseinheiten != null && v?.anzahl_einheiten == null) || Array.isArray(v?.podologie_behandlungen);
  const quelle = istPodo ? 'podologie' : (opt.quelle || 'physio');
  const rolle = opt.rolle;

  if (istPodo) {
    const riegel = einheitenAenderungErlaubt(v);
    // String(), nicht nur `?? ''`: `behandlungseinheiten` ist eine Zahl, und
    // `escapeHtml()` (dashboard.js) ruft `str.replace()` ohne Umwandlung auf —
    // eine Zahl liess das mit „str.replace is not a function" durchbrechen.
    // Gefunden 04.09.2026, als genau dieser Wurf hinter dem stummen „Lade…"-
    // Hängenbleiben steckte (siehe zeigeVerordnungDetail() oben).
    const wert = v.behandlungseinheiten != null ? String(v.behandlungseinheiten) : '';
    const knopfStil = 'font-size:11px;padding:2px 8px;border-radius:6px;border:1px solid var(--border);'
      + 'background:var(--bg-card-solid,#1f2937);color:var(--text-main);cursor:pointer;';

    return `<div data-einheiten-feld data-erbracht="${erbracht || 0}">
      <div style="font-size:11px;color:var(--text-muted);margin-bottom:2px;">Behandlungseinheiten</div>
      <div data-einheiten-anzeige style="display:flex;align-items:center;gap:8px;">
        <span style="color:${wert === '' ? 'var(--text-muted)' : 'var(--text-main)'};">${esc(wert === '' ? '—' : wert)}</span>
        ${riegel.erlaubt
          ? `<button type="button" data-einheiten-aendern style="${knopfStil}">ändern</button>`
          : `<span title="${esc(riegel.grund)}" style="font-size:11px;color:var(--text-muted);">festgeschrieben</span>`}
      </div>
      ${riegel.erlaubt ? `<div data-einheiten-form hidden style="display:flex;flex-wrap:wrap;align-items:center;gap:6px;">
        <input type="number" min="1" max="60" value="${esc(wert)}" data-einheiten-eingabe style="width:70px;padding:4px 8px;border-radius:6px;border:1px solid var(--border);background:var(--bg-card-solid,#1f2937);color:var(--text-main);font-size:13px;">
        <button type="button" data-einheiten-speichern style="${knopfStil}">Speichern</button>
        <button type="button" data-einheiten-abbrechen style="${knopfStil}">Abbrechen</button>
        <div data-einheiten-fehler style="flex-basis:100%;font-size:11px;color:var(--danger,#ef4444);"></div>
      </div>` : ''}
    </div>`;
  }

  // Physio / Ergo:
  const riegel = physioKorrekturErlaubt(v, rolle);
  const wert = v?.anzahl_einheiten != null ? String(v.anzahl_einheiten) : (v?.behandlungseinheiten != null ? String(v.behandlungseinheiten) : '');
  const knopfStil = 'font-size:11px;min-height:44px;min-width:44px;display:inline-flex;align-items:center;padding:4px 10px;border-radius:6px;border:1px solid var(--border);'
    + 'background:var(--bg-card-solid,#1f2937);color:var(--text-main);cursor:pointer;';

  return `<div data-einheiten-feld data-erbracht="${erbracht || 0}" data-quelle="${esc(quelle)}">
    <div style="font-size:11px;color:var(--text-muted);margin-bottom:2px;">Behandlungseinheiten</div>
    <div data-einheiten-anzeige style="display:flex;align-items:center;gap:8px;min-height:44px;">
      <span style="color:${wert === '' ? 'var(--text-muted)' : 'var(--text-main)'};font-weight:600;">${esc(wert === '' ? '—' : wert)}</span>
      ${riegel.erlaubt
        ? `<button type="button" data-physio-einheiten-korrigieren style="${knopfStil}">Einheiten korrigieren</button>`
        : (v?.belegnummer ? `<span title="${esc(riegel.grund)}" style="font-size:11px;color:var(--text-muted);">festgeschrieben</span>` : '')}
    </div>
  </div>`;
}

function _felderPodo(v, esc) {
  const p = v.leads || {};
  const arzt = v.aerzte || {};
  const nummer = belegnummerText(v, { patientennummer: p.patientennummer });

  // `icd10` ist im Podologie-Topf ein text[], im Physio-Topf eine Spalte —
  // beim Umschreiben leicht zu verwechseln (db/SCHEMA.sql, Warnung dort).
  const icd = Array.isArray(v.icd10) ? v.icd10.filter(Boolean).join(' · ') : (v.icd10 || '');

  // `heilmittel_items` ist jsonb: [{code, bezeichnung, anzahl, massnahme}]
  const items = Array.isArray(v.heilmittel_items) ? v.heilmittel_items : [];
  const heilmittel = items
    .map(i => [i.code, i.bezeichnung].filter(Boolean).join(' ') + (i.anzahl > 1 ? ` ×${i.anzahl}` : ''))
    .join(' · ');

  const behs = Array.isArray(v.podologie_behandlungen) ? v.podologie_behandlungen : [];

  return `
    ${_block('Verordnung', [
      _feld('Belegnummer', nummer, esc, { mono: true }),
      _feld('Ausstellungsdatum', _datum(v.ausstellungsdatum), esc),
      _feld('Behandlungsbeginn spätestens', _datum(v.beginn_spaetestens), esc),
      _feld('Behandlungsstart', _datum(v.behandlungsstart), esc),
      _feld(fb('Rezeptart'), v.rezeptart, esc),
      _feld('Behandlungsanlass', v.behandlungsanlass, esc)
    ], esc)}

    ${_block('Diagnose', [
      _feld('ICD-10', icd, esc, { mono: true }),
      _feld('Diagnosegruppe', v.diagnosegruppe, esc, { mono: true }),
      _feld('Leitsymptomatik', [v.leitsymptomatik, v.pat_leitsymptomatik].filter(Boolean).join(' · '), esc),
      // Wagner ist klinische Dokumentation (§630f BGB), kein Abrechnungsfeld.
      _feld('Wagner-Klassifikation', v.wagner_grad === null || v.wagner_grad === undefined ? '' : `Grad ${v.wagner_grad}`, esc)
    ], esc)}

    ${_block('Heilmittel', [
      _feld('Verordnete Positionen', heilmittel, esc, { fett: true }),
      _feldEinheiten(v, esc, behs.length, { quelle: 'podologie' }),
      _feld('Frequenz', v.therapiefrequenz, esc),
      _feld('Dokumentierte Behandlungen', behs.length ? `${behs.length} erbracht` : '', esc)
    ], esc)}

    ${_block('Arzt', [
      _feld('Name', arzt.arzt_name, esc),
      _feld('Fachrichtung', arzt.fachrichtung, esc),
      _feld('LANR', arzt.lanr, esc, { mono: true }),
      _feld('BSNR', arzt.bsnr, esc, { mono: true })
    ], esc)}

    ${_block('Kostenträger und Zuzahlung', [
      _feld('Krankenkasse', p.krankenkasse, esc),
      _feld('IK der Krankenkasse (Karte)', v.krankenkasse_ik, esc, { mono: true }),
      _feld('IK des Kostenträgers', v.kostentraeger_ik, esc, { mono: true }),
      _feld('Versichertennummer', v.versichertennummer || p.versichertennummer, esc, { mono: true }),
      _feld('Versichertenstatus', p.versichertenstatus, esc, { mono: true }),
      _feld('Geburtsdatum', _datum(p.geburtsdatum), esc),
      _feld('Zuzahlung', v.zuzahlung_befreit ? 'befreit' : '', esc)
    ], esc)}

    ${(v.absetzung_betrag || v.absetzung_grund) ? _block('Absetzung durch die Kasse', [
      _feld('Betrag', _euro(v.absetzung_betrag), esc),
      _feld('Am', _datum(v.absetzung_am), esc),
      _feld('Grund', v.absetzung_grund, esc)
    ], esc) : ''}

    ${_freitextBlock('Notizen', v.notizen, esc)}

    ${_block('Erfassung', [
      _feld('Angelegt am', _datum(v.created_at), esc),
      _feld('Patient (Freitext)', v.lead_id ? '' : v.patient_name, esc)
    ], esc)}
  `;
}

/**
 * Was die Muster-13-Maske NICHT zeigt.
 *
 * Sobald die untere Hälfte die Maske selbst trägt, wären die Felder aus
 * `_felderPhysio` / `_felderPodo` doppelt — bis auf die, die gar nicht auf dem
 * Papier stehen: Belegnummer, Fristen, Abrechnungsstand, Absetzung. Genau die
 * bleiben hier, und nur die. Ein zweites Mal dieselben Werte anzuzeigen wäre
 * die Einladung, den einen Wert zu ändern und den anderen für aktuell zu
 * halten.
 */
function _nichtAufDemPapier(rx, esc, quelle, opt = {}) {
  const p = rx.leads || {};
  const nummer = belegnummerText(rx, { patientennummer: p.patientennummer });

  if (quelle === 'podologie') {
    const behs = Array.isArray(rx.podologie_behandlungen) ? rx.podologie_behandlungen : [];
    return `
      ${_block('Nicht auf dem Formular', [
        _feld('Belegnummer', nummer, esc, { mono: true }),
        _feld('Behandlungsbeginn spätestens', _datum(rx.beginn_spaetestens), esc),
        _feld('Behandlungsstart', _datum(rx.behandlungsstart), esc),
        _feld(fb('Rezeptart'), rx.rezeptart, esc),
        _feld('Behandlungsanlass', rx.behandlungsanlass, esc),
        // Wagner ist klinische Dokumentation (§630f BGB), kein Abrechnungsfeld.
        _feld('Wagner-Klassifikation', rx.wagner_grad == null ? '' : `Grad ${rx.wagner_grad}`, esc),
        _feld('Dokumentierte Behandlungen', behs.length ? `${behs.length} erbracht` : '', esc),
        _feld('Angelegt am', _datum(rx.created_at), esc),
        // Nach `ausTopf()` heisst `status` hier die Abrechnungsachse.
        _feld('Abrechnungsstatus', rx.status, esc),
      ], esc)}
      ${(rx.absetzung_betrag || rx.absetzung_grund) ? _block('Absetzung durch die Kasse', [
        _feld('Betrag', _euro(rx.absetzung_betrag), esc),
        _feld('Am', _datum(rx.absetzung_am), esc),
        _feld('Grund', rx.absetzung_grund, esc),
      ], esc) : ''}
      ${_freitextBlock('Notizen', rx.notizen, esc)}`;
  }

  const sitzungen = aktiveSitzungszeilen(Array.isArray(rx.prescription_sessions) ? rx.prescription_sessions : []);
  const erledigt = sitzungen.filter(s => s.status === 'done' || s.status === 'completed').length;
  const gesamt = sitzungZielZahl(rx);
  const istBlanko = rx.is_blanko === true || rx.rezept_typ === 'blanko';
  const gueltigBis = rx.gueltig_bis || (istBlanko && /^ergo/i.test(String(rx.therapie_bereich || '')) ? blankoGueltigBis(rx.ausstellungsdatum) : null);
  return `
    ${_block('Nicht auf dem Formular', [
      _feld('Belegnummer', nummer, esc, { mono: true }),
      _feld(istBlanko ? 'Gültig bis' : 'Gültig bis (Behandlungsbeginn)', _datum(gueltigBis), esc),
      _feld('Behandlungsbeginn', _datum(rx.behandlungsbeginn), esc),
      _feld(fb('Rezept-Typ'), rx.rezept_typ, esc),
      _feldEinheiten(rx, esc, erledigt, { quelle: 'physio', rolle: opt.rolle }),
      _feld(fb('Sitzungen'), gesamt ? `${erbrachteTermine(rx, sitzungen)} von ${gesamt} erledigt` : '', esc),
      _feld('Zuzahlung kassiert am', _datum(rx.zuzahlung_kassiert_am), esc),
      _feld('Quelle', rx.quelle, esc),
      _feld('Angelegt am', _datum(rx.created_at), esc),
      _feld('Abrechnungsstatus', rx.abrechnung_status, esc),
      _feld('Extern abgerechnet am', _datum(rx.extern_abgerechnet_am), esc),
    ], esc)}
    ${_block('Therapiebericht', [
      _feld('Angefordert', _jaNein(rx.bericht_angefordert), esc),
      _feld('Status', BERICHT_LABEL[rx.bericht_status] || rx.bericht_status, esc)
    ], esc)}
    <div data-therapiebericht style="margin-top:8px;"></div>`;
}

/* ═══════════════════════════════════════════════════════════════════════════
   Zusammenbau
   ═══════════════════════════════════════════════════════════════════════════ */

/**
 * Die vollständige Ansicht einer Verordnung als HTML.
 *
 * @param {object} rx   Zeile aus `prescriptions` — beim podologischen Zweig
 *                      bereits durch `ausTopf()` übersetzt — inkl. der
 *                      Verbunde aus SELECT_PHYSIO / SELECT_PODO.
 * @param {object} opt
 * @param {(s:string)=>string} opt.escapeHtml  Pflicht.
 * @param {'physio'|'podologie'} [opt.quelle='physio']
 * @param {string} [opt.leadId]  Ist er gesetzt, erscheint „Patient öffnen →".
 * @param {boolean} [opt.bearbeitbar]  Statt der Textfelder ein leerer Bereich
 *   `#vordMaskeHost`, in den `maskeEinbetten()` danach die Muster-13-Maske
 *   hängt. Nur die Seite „Verordnungen" setzt das — die Patientenakte
 *   (`openPatRxDetail`) zeigt weiter die Leseansicht, sonst zöge dieselbe,
 *   einzige Maske zwischen zwei Bildschirmen hin und her.
 * @returns {string}
 */
export function verordnungDetailHtml(rx, opt = {}) {
  const esc = opt.escapeHtml || (s => String(s));
  const quelle = opt.quelle === 'podologie' ? 'podologie' : 'physio';
  const p = rx.leads || {};
  const name = [p.first_name, p.last_name].filter(Boolean).join(' ')
    || (quelle === 'podologie' ? (rx.patient_name || '') : '')
    || '—';

  const nummer = belegnummerText(rx, { patientennummer: p.patientennummer });
  const nummerHerkunft = rx.belegnummer
    ? 'eingefroren bei der Abrechnung'
    : 'vorläufig — wird bei der Abrechnung festgeschrieben';

  const multiItems = Array.isArray(rx.heilmittel_items) && rx.heilmittel_items.length > 1 ? rx.heilmittel_items : null;
  let kalemSayaclariHtml = '';
  if (multiItems) {
    const alle = Array.isArray(rx.prescription_sessions) ? rx.prescription_sessions : [];
    const sitzungen = ergoSperre(rx, alle)?.abrechenbar ?? alle;   // verfallene Termine zählen nicht
    const texte = multiItems.map((item, idx) => {
      const erledigt = sitzungen.filter(s => (s.heilmittel_index ?? 0) === idx && (s.status === 'done' || s.status === 'completed')).length;
      const kuerzel = kuerzelAusKatalog(item, opt.katalog);
      return `${esc(kuerzel)} ${erledigt}/${item.einheiten || '?'}`;
    });
    kalemSayaclariHtml = `<span title="${fb('Erledigte Sitzungen je Heilmittel')}" style="font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:12px;font-weight:700;padding:2px 9px;border-radius:10px;border:1px solid var(--border);background:var(--bg-card-solid,#1f2937);color:var(--text-main);">${texte.join(' · ')}</span>`;
  }

  return `
    <div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap;">
      <span style="font-size:15px;font-weight:700;color:var(--text-main);">${esc(name)}</span>
      ${nummer ? `<span title="${esc(nummerHerkunft)}" style="font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:13px;font-weight:700;padding:2px 9px;border-radius:10px;border:1px solid var(--border);background:var(--bg-card-solid,#1f2937);color:var(--text-main);">${esc(nummer)}</span>` : ''}
      ${bereichBadge(quelle, { gross: true })}
      ${rx.status === 'parsed' || rx.bearbeitung_status === 'parsed' ? statusBadgeGross('physio', 'parsed') : quelle === 'podologie' && !rx.extern_abgerechnet_am
        ? `<button type="button" data-status-btn data-vord-id="${esc(rx.id)}" title="Abrechnungsstatus ändern"
             style="background:none;border:0;padding:0;cursor:pointer;">${statusBadgeGross(quelle, rx.status)}</button>`
        : statusBadgeGross(quelle, anzeigeStatus(rx, rx.status))}
      ${kalemSayaclariHtml}
      ${_manuellHinweis(rx, esc)}
    </div>
    ${_merkmale(rx, esc, quelle, opt.pruefung)}
    ${renderBlankoHinweis(rx, aktiveSitzungszeilen(Array.isArray(rx.prescription_sessions) ? rx.prescription_sessions : []).filter(s => s.status === 'done' || s.status === 'completed').length)}
    <div data-blanko-steuerung></div>
    <div data-blanko-plan></div>
    ${mengeVeraltetHtml(rx)}${_klaerungBlock(rx, esc)}
    ${_freitextBlock('Zur Information', serverHinweise(rx.warnings).join('\n'), esc)}
    <div data-klaerung-hinweise></div>

    <!-- Untere Hälfte: links die Felder, rechts Verschreibung und Termine.
         flex-wrap statt Medienabfrage — auf schmalen Bildschirmen rutscht
         die rechte Spalte unter die Felder. -->
    <div style="display:flex;flex-wrap:wrap;gap:18px;align-items:flex-start;margin-top:6px;">
      <div style="flex:1 1 ${opt.bearbeitbar ? '560' : '380'}px;min-width:0;">
        ${opt.bearbeitbar
          ? `<div id="vordMaskeHost"></div>${_nichtAufDemPapier(rx, esc, quelle, opt)}`
          : (quelle === 'podologie' ? _felderPodo(rx, esc) : _felderPhysio(rx, esc, opt))}
        ${quelle !== 'podologie' ? `<div style="margin-top:12px;">${schienenBereichHtml(rx, { prefix: 'vo' })}</div>` : ''}
      </div>
      <div style="flex:0 1 260px;min-width:230px;display:flex;flex-direction:column;gap:12px;margin-top:14px;">
        ${_verschreibung(rx, esc, quelle, opt.summe, opt.katalog)}
        ${_termine(rx, esc, quelle, opt.termine, opt.katalog)}
      </div>
    </div>

    ${opt.leadId ? `<div style="margin-top:14px;display:flex;gap:8px;flex-wrap:wrap;">
      <button class="btn-primary btn-sm" onclick="switchPanel('kunden');openPatientDetail('${esc(opt.leadId)}')">Patient öffnen →</button>
    </div>` : ''}
  `;
}

/**
 * Das Einheitenfeld zum Leben erwecken.
 *
 * Nach dem Speichern wird die Ansicht neu geladen (statt den Wert im DOM zu
 * ersetzen): an der Zahl hängen der Zähler, die Restmenge und die Frage, ob die
 * Verordnung ausgeschöpft ist. Eine halb nachgezogene Anzeige wäre genau der
 * Fehler, gegen den `module/signal.js` angetreten ist.
 */
function _verdrahteEinheiten(wurzel, { supabase, vord, ctx, quelle }) {
  const feld = wurzel.querySelector('[data-einheiten-feld]');
  if (!feld) return;

  const physioBtn = feld.querySelector('[data-physio-einheiten-korrigieren]');
  if (physioBtn) {
    physioBtn.addEventListener('click', () => {
      oeffnePhysioEinheitenDialog({
        supabase,
        rx: vord,
        rolle: ctx.rolle,
        apiBase: ctx.apiBase,
        mengeNeu: (/** @type {(text: string) => void} */ beiHinweis) => berechneMengeNeu({ supabase, apiBase: ctx.apiBase, rx: vord, beiHinweis }),
        onFertig: async () => {
          await zeigeVerordnungDetail(ctx);
        },
      });
    });
    return;
  }

  const anzeige  = feld.querySelector('[data-einheiten-anzeige]');
  const form     = feld.querySelector('[data-einheiten-form]');
  const eingabe  = feld.querySelector('[data-einheiten-eingabe]');
  const fehlerEl = feld.querySelector('[data-einheiten-fehler]');
  if (!form || !eingabe) return;   // gesperrt — dann gibt es kein Formular

  const erbracht = Number(feld.dataset.erbracht) || 0;
  const umschalten = (bearbeiten) => {
    form.hidden = !bearbeiten;
    if (anzeige) anzeige.hidden = bearbeiten;
    if (bearbeiten) { eingabe.focus(); eingabe.select(); }
  };

  feld.querySelector('[data-einheiten-aendern]')?.addEventListener('click', () => umschalten(true));
  feld.querySelector('[data-einheiten-abbrechen]')?.addEventListener('click', () => {
    eingabe.value = vord.behandlungseinheiten ?? '';
    if (fehlerEl) fehlerEl.textContent = '';
    umschalten(false);
  });

  const speichern = async () => {
    const neu = parseInt(eingabe.value, 10);
    const fehler = pruefeNeueMenge(neu, erbracht);
    if (fehler) { if (fehlerEl) fehlerEl.textContent = fehler; return; }
    if (fehlerEl) fehlerEl.textContent = '';

    const knopf = feld.querySelector('[data-einheiten-speichern]');
    if (knopf) { knopf.disabled = true; knopf.textContent = 'Speichert…'; }

    const res = await speichereEinheiten(supabase, { vordId: vord.id, neu });
    if (!res.ok) {
      if (fehlerEl) fehlerEl.textContent = res.fehler || 'Speichern fehlgeschlagen.';
      if (knopf) { knopf.disabled = false; knopf.textContent = 'Speichern'; }
      return;
    }
    // Wer schreibt, meldet — die Liste oben und die Akte ziehen selbst nach.
    emit('verordnungen:changed', { id: vord.id, behandlungseinheiten: neu });
    await zeigeVerordnungDetail(ctx);
  };

  feld.querySelector('[data-einheiten-speichern]')?.addEventListener('click', speichern);
  eingabe.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') { e.preventDefault(); speichern(); }
    if (e.key === 'Escape') { e.preventDefault(); umschalten(false); }
  });
}

/**
 * Ops #310: sichtbar machen, DASS und WANN von Hand eingegriffen wurde —
 * ohne dieses Etikett merkt eine Praxis nicht, warum die Automatik hier
 * schweigt. WER, in Textform, fehlt bewusst: das bräuchte die Mitarbeiter-
 * liste (`teamMembers`, nur `dashboard.js` bekannt) hier im Modul, nur für
 * einen Tooltip — die Zeitangabe allein beantwortet die Ops-Karte schon.
 */
function _manuellHinweis(rx, esc) {
  if (!rx.abrechnung_status_manuell_am) return '';
  const wann = new Date(rx.abrechnung_status_manuell_am)
    .toLocaleString('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
  return `<span style="font-size:11px;color:var(--text-muted);" title="Die automatische „Bereit zur Abrechnung"-Markierung greift ab hier nicht mehr ein.">von Hand geändert am ${esc(wann)}</span>`;
}

/**
 * Ops #310: der grosse Status-Rosette im Kopf war reines Etikett — Beta-1
 * suchte hier den Weg, den Status von Hand zu ändern, und fand ihn nur in
 * der Patientenliste (`module/patientenliste.js`). Derselbe Dialog, nur von
 * hier aus angestossen; nach dem Speichern lädt die ganze Ansicht neu wie
 * bei `_verdrahteEinheiten()`.
 */
function _verdrahteStatus(wurzel, { supabase, vord, ctx }) {
  wurzel.querySelector('[data-status-btn]')?.addEventListener('click', () => {
    oeffneStatusDialogFuer(vord.id, { supabase, onFertig: () => zeigeVerordnungDetail(ctx) })
      .catch(e => console.error('[verordnung-detail] Status:', e.message));
  });
}

/**
 * Den Termin unter dem Stift im bestehenden Terminbearbeiten-Dialog öffnen —
 * demselben, den Kalender und Tagesplan schon verwenden (Leistungen
 * hinzufügen/entfernen, Uhrzeit, „Verschieben"). Kein neuer Dialog: dieser hier
 * ruft nur `window.openBookingModal()` an, ANGESTOSSEN statt neu gebaut.
 *
 * `window.openBookingModal` statt eines Imports, weil `dashboard.js` als
 * `<script type="module">` läuft — Top-Level-Funktionen werden dort nicht von
 * selbst global (CLAUDE.md „Inline onclick ES-module içinden çalışmaz").
 * `select('*')`, weil der Dialog mehr Felder erwartet (Notizen, Telefon,
 * Zahlart, Hausbesuch …) als `ladePodoTermine()` für die Spalte lädt — die
 * lädt bewusst schlank, weil sie nur die Liste zeichnet, nicht den Dialog.
 */
async function _terminBearbeiten(sb, bookingId) {
  const { data, error } = await sb.from('bookings').select('*').eq('id', bookingId).maybeSingle();
  if (error || !data) {
    console.error('[verordnung-detail] Termin laden:', error);
    return;
  }
  if (typeof window.openBookingModal === 'function') window.openBookingModal(data);
}

/**
 * Zuordnen und Lösen einzelner Termine.
 *
 * Ein Klick betrifft genau EINEN Termin — das ist der Punkt der Karte
 * (Beta-1: „kann ich halt nur eins nehmen statt beide"). Nach dem Schreiben
 * wird neu geladen, weil sich Zähler, Restmenge und Kandidatenliste zugleich
 * ändern — aber NICHT von hier aus direkt: `emit('bookings:changed', …)`
 * reicht, `module/verordnung-liste.js` hört genau darauf und baut das Panel
 * neu auf. Ein zusätzlicher direkter Aufruf hier hätte das Panel zweimal
 * neu gezeichnet (einmal hier, einmal über das Signal) — sichtbar als
 * doppeltes Aufblitzen. Gefunden 04.09.2026, als der Stift (unten) denselben
 * Signalweg bekam und das Zuordnen/Lösen plötzlich doppelt blinkte.
 */
function _verdrahteTermine(wurzel, { supabase, vord }) {
  const fehlerEl = wurzel.querySelector('[data-termin-fehler]');

  const lauf = async (knopf, arbeit) => {
    if (fehlerEl) fehlerEl.textContent = '';
    knopf.disabled = true;
    const alt = knopf.textContent;
    knopf.textContent = '…';
    const res = await arbeit();
    if (!res.ok) {
      // Der Owner-Riegel der Datenbank (42501) bringt einen fertigen deutschen
      // Satz mit — er wird gezeigt, nicht durch einen eigenen ersetzt.
      if (fehlerEl) fehlerEl.textContent = res.fehler;
      knopf.disabled = false;
      knopf.textContent = alt;
      return;
    }
    emit('verordnungen:changed', { id: vord.id });
    emit('bookings:changed', { verordnungId: vord.id });
  };

  wurzel.querySelectorAll('[data-termin-binden]').forEach(b => {
    b.addEventListener('click', () => lauf(b, () =>
      bindeTermin(supabase, {
        bookingId: b.dataset.terminBinden,
        vordId: vord.id,
        terminZeit: b.dataset.terminStart,
        ausstellungsdatum: vord.ausstellungsdatum,
      })));
  });

  wurzel.querySelectorAll('[data-termin-loesen]').forEach(b => {
    b.addEventListener('click', () => lauf(b, () =>
      loeseTermin(supabase, { bookingId: b.dataset.terminLoesen })));
  });

  verdrahtePausengrund(wurzel, { supabase, vord, lauf });
  verdrahteFrequenzAenderung(wurzel, { supabase, vord, lauf });

  // Stift: öffnet nur den Dialog, schreibt hier nichts — kein `lauf()`. Das
  // Panel selbst zieht nach, sobald der Dialog speichert: `bookings:changed`
  // kommt schon aus der Realtime-Verbindung auf `bookings` (kein eigenes
  // `emit()` hier nötig), und `module/verordnung-liste.js` hört genau darauf.
  wurzel.querySelectorAll('[data-termin-bearbeiten]').forEach(b => {
    b.addEventListener('click', () => _terminBearbeiten(supabase, b.dataset.terminBearbeiten));
  });
}

/**
 * Verordnung laden und in einen bestehenden Bereich zeichnen.
 *
 * Der Bereich wird nicht von diesem Modul erzeugt — beide Aufrufer haben schon
 * einen (die Qikbee-Tabelle unter „Patienten" und die Verordnungsliste).
 *
 * @param {object} ctx
 * @param {object} ctx.supabase
 * @param {string} [ctx.verordnungId]  Zeile im gewählten Topf.
 * @param {string} [ctx.rxId]          Altform für den Physio-Topf; `openPatRxDetail`
 *                                     ruft weiterhin so auf.
 * @param {'physio'|'podologie'} [ctx.quelle='physio']
 * @param {HTMLElement|null} [ctx.panel]    Wird sichtbar gemacht und gescrollt.
 * @param {HTMLElement|null} [ctx.titel]    textContent = Patientenname.
 * @param {HTMLElement} ctx.inhalt          Ziel für das HTML.
 * @param {(s:string)=>string} ctx.escapeHtml
 * @param {(text:string, art?:string)=>void} [ctx.toast]
 * @returns {Promise<object|null>} die geladene Zeile (oder null bei Fehler)
 */
function _verdrahteSitzungsHeilmittelTausch(inhalt, { supabase, rx, ctx }) {
  if (!inhalt || !supabase || !rx) return;
  const selects = inhalt.querySelectorAll('.vord-session-hm-swap');
  if (!selects.length) return;

  selects.forEach(sel => {
    sel.addEventListener('change', async (e) => {
      const selectEl = e.target;
      const sessId = selectEl.dataset.sessionId;
      const currentIdx = parseInt(selectEl.dataset.currentIndex, 10);
      const targetIdx = parseInt(selectEl.value, 10);

      if (targetIdx === currentIdx) return;

      const sitzungen = Array.isArray(rx.prescription_sessions) ? rx.prescription_sessions : [];
      const sessionA = sitzungen.find(s => s.id === sessId);
      if (!sessionA || sessionA.status !== 'planned') {
        window.showToast?.(fb('Erledigte Sitzungen können nicht geändert werden.'), 'warning');
        selectEl.value = String(currentIdx);
        return;
      }

      // Finde eine offene Sitzung mit dem Ziel-Index. Hat nur eine der beiden einen Termin, muss die freie planbar sein:
      // Sonst wanderte der Termin auf eine Einheit über der zulässigen Menge.
      const planbar = new Set(planbareSitzungen(rx, aktiveSitzungszeilen(sitzungen)));
      const sessionB = sitzungen.find(s =>
        s.id !== sessId &&
        (!s.booking_id === !sessionA.booking_id || planbar.has(s.booking_id ? sessionA : s)) &&
        (s.heilmittel_index ?? 0) === targetIdx &&
        s.status === 'planned' &&
        // Zwei Einheiten desselben Termins: der Tausch verletzte
        // uniq_prescription_sessions_booking_hm (prescription, booking, index).
        !(sessionA.booking_id && s.booking_id === sessionA.booking_id)
      );

      if (!sessionB) {
        window.showToast?.(fb('Keine offene Sitzung dieses Heilmittels zum Tauschen verfügbar. Bereits erbrachte Sitzungen können nicht geändert werden.'), 'warning', 7000);
        selectEl.value = String(currentIdx);
        return;
      }

      selectEl.disabled = true;
      try {
        const { error: errA } = await supabase
          .from('prescription_sessions')
          .update({ heilmittel_index: targetIdx })
          .eq('id', sessionA.id);
        if (errA) throw errA;

        const { error: errB } = await supabase
          .from('prescription_sessions')
          .update({ heilmittel_index: currentIdx })
          .eq('id', sessionB.id);
        if (errB) {
          // Halber Tausch verschöbe die Zähler je Heilmittel — erste Zeile zurück.
          await supabase.from('prescription_sessions').update({ heilmittel_index: currentIdx }).eq('id', sessionA.id);
          throw errB;
        }

        sessionA.heilmittel_index = targetIdx;
        sessionB.heilmittel_index = currentIdx;

        if (typeof zeigeVerordnungDetail === 'function' && ctx) {
          await zeigeVerordnungDetail(ctx);
        }
      } catch (err) {
        console.error('[hm-swap]', err);
        window.showToast?.('Tausch fehlgeschlagen: ' + (err?.message || 'Bitte noch einmal versuchen.'), 'error');
        selectEl.value = String(currentIdx);
        selectEl.disabled = false;
      }
    });
  });
}

const _detailLauf = new WeakMap();

/** Laufende Detail-Ladevorgänge für diesen Container als veraltet markieren (F5). */
export function verwerfeVerordnungDetailLauf(inhalt) {
  if (!inhalt || typeof inhalt !== 'object') return;
  _detailLauf.set(inhalt, (_detailLauf.get(inhalt) || 0) + 1);
}

/** Rettet die eingebettete Muster-13-Maske, bevor `innerHTML` den Container leert. */
function retteMaske(inhalt) {
  if (inhalt && typeof inhalt.querySelector === 'function' && inhalt.querySelector('#rzMaskeWrap')) {
    maskeHeimschicken();
  }
}

export async function zeigeVerordnungDetail(ctx) {
  const { supabase, panel, titel, inhalt, escapeHtml } = ctx;
  const quelle = ctx.quelle === 'podologie' ? 'podologie' : 'physio';
  const id = ctx.verordnungId || ctx.rxId;
  if (!inhalt || !id) return null;

  const lauf = (_detailLauf.get(inhalt) || 0) + 1;
  _detailLauf.set(inhalt, lauf);
  const istVeraltet = () => _detailLauf.get(inhalt) !== lauf;

  // ⚠️ ZUERST, vor jedem Schreiben an `inhalt.innerHTML`: steht die
  // Muster-13-Maske gerade in diesem Bereich, würde `innerHTML` sie samt
  // Verdrahtung LÖSCHEN — und es gibt nur dieses eine Exemplar. Sie geht
  // deshalb erst nach Hause und wird unten neu eingehängt.
  retteMaske(inhalt);

  if (panel) panel.hidden = false;
  // Erstes Öffnen: "Lade…", weil noch nichts dasteht. Ein Refresh derselben
  // Ansicht (Zuordnen/Lösen, Stift-Dialog gespeichert) dimmt stattdessen den
  // ALTEN Inhalt, statt ihn zu Weiss zu leeren — Kemal, 04.09.2026: „bir beyaz
  // sayfa oluyor sonra geri geliyor". `inhalt.dataset.geladen` merkt sich,
  // ob hier schon einmal echter Inhalt stand (CSS-Übergang: dashboard.html
  // `#vordDetailContent`/`#patRxDetailContent`).
  if (inhalt.dataset.geladen === '1') {
    inhalt.style.opacity = '0.45';
  } else {
    retteMaske(inhalt);
    inhalt.innerHTML = '<span style="color:var(--text-muted);">Lade…</span>';
  }

  // Alles ab hier in EINEM try/catch: ohne ihn blieb ein Wurf oder ein nie
  // settelndes Promise irgendwo zwischen hier und dem finalen innerHTML() die
  // Seite für immer bei „Lade…" stehen — ohne Fehlermeldung, ohne Konsolen-
  // hinweis, der Anwender sah nur ein Rad, das nie aufhört. Gefunden 04.09.2026
  // bei Beta-1: eine podologische Verordnung liess sich nicht mehr öffnen, und
  // es gab keine Spur, WARUM — dieser Rahmen ist genau dafür da, dass es beim
  // nächsten Mal eine gibt.
  try {
    // Seit 04.09.2026 EIN Verordnungstopf: beide Zweige lesen `prescriptions`.
    // `.eq('therapie_bereich','podo')` ist Pflicht beim Podologie-Zweig — sonst
    // könnte eine physiotherapeutische id hier durchlaufen und mit den
    // podologischen Feldnamen (`ausTopf()`) falsch angezeigt werden.
    let q = supabase.from('prescriptions')
      .select(quelle === 'podologie' ? SELECT_PODO : SELECT_PHYSIO)
      .eq('id', id);
    if (quelle === 'podologie') q = q.eq('therapie_bereich', 'podo');
    const { data: rxRoh, error } = await q.maybeSingle();
    if (istVeraltet()) return null;
    // Stornierte Behandlungen hier EINMAL herausfiltern — danach sehen alle
    // Leseorte weiter unten (Positionsliste, Summen, Einheitenzähler,
    // Nachweis) schon den bereinigten Stand.
    const rx = (quelle === 'podologie' && rxRoh) ? ohneStornierte(ausTopf(rxRoh)) : rxRoh;

    if (error || !rx) {
      if (istVeraltet()) return null;
      console.error('[zeigeVerordnungDetail]', error);
      retteMaske(inhalt);
      inhalt.innerHTML = '<span style="color:var(--danger,#ef4444);">Verordnung konnte nicht geladen werden.</span>';
      inhalt.style.opacity = '';
      delete inhalt.dataset.geladen;
      if (titel) titel.textContent = '—';
      return null;
    }

    // Ops-Kart #269 — nur für laufende Verordnungen, aus demselben Grund wie
    // in verordnung-uebersicht.js: bei einer abgerechneten/stornierten wäre
    // z. B. „Frist abgelaufen" eine Dauerwarnung über einen erledigten Vorgang.
    const istAktiv = quelle === 'podologie'
      ? PODO_AKTIV.includes(rx.status)
      : !PHYSIO_ABGESCHLOSSEN.includes(rx.status);
    let pruefung = null;
    if (istAktiv) {
      const [regelsatz, folge] = await Promise.all([
        regelsatzLaden(supabase, quelle === 'podologie' ? 'podologie' : rx.therapie_bereich), ladeFolgeTermin(supabase, rx)]);
      if (istVeraltet()) return null;
      if (regelsatz) {
        const ergebnis = pruefeVerordnung(voAusGespeicherterVerordnung({ ...rx, folge_letzter_termin: folge }), regelsatz);
        pruefung = { bittePruefen: !ergebnis.sauber, anzahl: zaehleBefunde(ergebnis) };
      }
    }

    const p = rx.leads || {};
    const name = [p.first_name, p.last_name].filter(Boolean).join(' ')
      || (quelle === 'podologie' ? (rx.patient_name || '') : '')
      || '—';

    // Summe und Zuzahlung — nur im Podologie-Topf, und zwar aus DEM Katalog, aus
    // dem auch die Kassendatei ihre Beträge nimmt (module/podologie-positionen.js
    // erklärt, warum nicht aus `GKV_LEISTUNGSKATALOG`).
    //
    // Für den Physio-Topf gibt es diesen Weg im Browser nicht: dort kommen die
    // Preise heute aus `services.price` (Terminpreis), den GKV-Preis kennt nur
    // das Backend beim Erzeugen der DTA. Eine Summe daraus wäre eine zweite,
    // abweichende Zahl neben der Abrechnung — deshalb steht dort weiter die
    // Sitzungsliste ohne Betrag.
    let summe = null;
    let termine = null;
    if (quelle === 'podologie') {
      const behs = Array.isArray(rx.podologie_behandlungen) ? rx.podologie_behandlungen : [];
      try {
        termine = await ladePodoTermine(supabase, {
          ownerId: rx.owner_id, vordId: rx.id, leadId: rx.lead_id,
        });
      } catch (e) {
        console.warn('[zeigeVerordnungDetail] Termine:', e.message);
      }
      if (istVeraltet()) return null;
      try {
        const finde = await podoPositionsFinder(supabase, behs);
        await ladeBefreiungen(supabase, rx.owner_id, [rx]);   // Befreiung je Leistungstag (H1)
        if (istVeraltet()) return null;
        summe = zuzahlungFuerPodoVerordnung(rx, behs, finde);
        summe.ladefehler = finde.ladefehler;
        for (const b of behs) {
          const codes = Array.isArray(b.hpnr_codes) ? b.hpnr_codes.filter(Boolean) : [];
          if (!codes.length) continue;
          b._betrag = finde.ladefehler && codes.some(c => !finde(c, b.behandlungsdatum)) ? null
            : codes.reduce((s, c) => s + (Number(finde(c, b.behandlungsdatum)?.preis) || 0), 0);
        }
      } catch (e) {
        // Ohne Preise bleibt die Ansicht stehen — sie ist in erster Linie die
        // Verordnung, nicht die Rechnung.
        console.warn('[zeigeVerordnungDetail] Summe:', e.message);
      }
    }

    let rolle = ctx.rolle || ctx.role;
    if (!rolle && supabase) {
      try {
        const { data: authData } = await supabase.auth.getUser();
        if (istVeraltet()) return null;
        if (authData?.user) {
          const { data: prof } = await supabase.from('profiles').select('role').eq('id', authData.user.id).maybeSingle();
          if (istVeraltet()) return null;
          rolle = prof?.role;
        }
      } catch (_) {}
    }
    if (istVeraltet()) return null;
    ctx.rolle = rolle;
    if (titel) titel.textContent = name;

    const bearbeitbar = ctx.bearbeitbar === true;
    retteMaske(inhalt);
    inhalt.innerHTML = verordnungDetailHtml(rx, {
      escapeHtml, quelle, summe, termine, pruefung, bearbeitbar,
      leadId: p.id || ctx.leadId || '',
      rolle,
      katalog: ctx.katalog || (typeof window !== 'undefined' ? window.GKV_LEISTUNGSKATALOG : null),
    });
    inhalt.style.opacity = '';
    inhalt.dataset.geladen = '1';

    if (quelle !== 'podologie') {
      mountKlaerung(inhalt, {
        supabase, apiBase: ctx.apiBase, rx, veraltet: istVeraltet, neuLaden: () => zeigeVerordnungDetail(ctx),
        toast: (text, art) => ctx.toast?.(text, art), zeichne: (t, text) => _freitextBlock(t, text, escapeHtml),
      }).catch(e => console.warn('[zeigeVerordnungDetail] Klärung:', e?.message));
      if (istErgoBlankoRx(rx)) {
        ladeBlankoLeistungen(supabase, rx.id).then(({ sitzungen, spalteFehlt }) => {
          if (istVeraltet()) return;
          const hostBlanko = inhalt.querySelector('[data-blanko-steuerung]');
          if (hostBlanko) {
            mountBlankoSteuerung(hostBlanko, {
              supabase, apiBase: ctx.apiBase || '', rx, sitzungen, spalteFehlt,
              frage: ctx.frage || null, toast: (text, art) => ctx.toast?.(text, art),
              neuLaden: () => zeigeVerordnungDetail(ctx),
            });
          }
        }).catch(e => console.warn('[zeigeVerordnungDetail] Blanko:', e?.message));
        mountBlankoPlan(inhalt.querySelector('[data-blanko-plan]'), {
          supabase, apiBase: ctx.apiBase || '', rx, veraltet: istVeraltet,
          toast: (text, art) => ctx.toast?.(text, art), neuLaden: () => zeigeVerordnungDetail(ctx),
        }).catch(e => console.warn('[zeigeVerordnungDetail] Therapieplan:', e?.message));
      }
    }

    // Nicht abwarten: die Berichtsliste ist ein Zusatz, die Verordnung steht schon.
    mountTherapiebericht(inhalt.querySelector('[data-therapiebericht]'), {
      supabase, rxId: rx.id, arztId: rx.arzt_id || rxRoh?.arzt_id || null, frage: ctx.frage || null, mitNotizen: !!ctx.mitNotizen, podologie: rx.therapie_bereich === 'podo', therapieBereich: rx.therapie_bereich || null,
    }).catch(e => console.warn('[zeigeVerordnungDetail] Therapiebericht:', e?.message));

    // Die Maske einhängen und gleich prüfen. Das Prüfen ist hier NICHT
    // ungefragt: die Zeile in der Liste hat das Ausrufezeichen gesetzt, das
    // Aufschlagen ist die Frage danach. Ohne dieses eine Urteil müsste man
    // erst „Verordnung prüfen" drücken, um zu erfahren, was die Liste schon
    // behauptet hat — genau der Weg, der bis heute ins Leere lief.
    if (bearbeitbar) {
      // `rxRoh` und nicht `rx`: die Maske arbeitet mit den Spaltennamen der
      // Tabelle, `ausTopf()` hätte ihr die podologischen Aliase untergeschoben.
      const eingehaengt = await maskeEinbetten({
        host: inhalt.querySelector('#vordMaskeHost'),
        rx: { ...(rxRoh || rx), podologie_behandlungen: rx.podologie_behandlungen,
              prescription_sessions: rx.prescription_sessions },
      });
      if (istVeraltet()) return null;
      if (eingehaengt) {
        try { await pruefeMaske(supabase, 'muster13'); }
        catch (e) { console.warn('[zeigeVerordnungDetail] Prüfung:', e?.message); }
        if (istVeraltet()) return null;
      }
    }

    if (quelle === 'podologie') {
      _verdrahteEinheiten(inhalt, { supabase, vord: rx, ctx, quelle });
      _verdrahteTermine(inhalt, { supabase, vord: rx, ctx });
      _verdrahteStatus(inhalt, { supabase, vord: rx, ctx });
    } else {
      _verdrahteEinheiten(inhalt, { supabase, vord: rx, ctx, quelle });
      _verdrahteSitzungsHeilmittelTausch(inhalt, { supabase, rx, ctx });
      _verdrahteTermine(inhalt, { supabase, vord: rx, ctx });   // hier nur Pausengründe und Frequenz (Ergotherapie)
      verdrahteSchienen(inhalt, {
        supabase, rx, prefix: 'vo',
        onGespeichert: () => emit('verordnungen:changed', { id: rx.id }),
      });
    }
    if (panel && typeof panel.scrollIntoView === 'function') {
      panel.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
    return rx;
  } catch (e) {
    if (istVeraltet()) return null;
    console.error('[zeigeVerordnungDetail]', e);
    const esc = escapeHtml || (s => String(s));
    retteMaske(inhalt);
    inhalt.innerHTML = '<span style="color:var(--danger,#ef4444);">Verordnung konnte nicht geladen werden — '
      + esc(e?.message || 'unbekannter Fehler') + '</span>';
    inhalt.style.opacity = '';
    delete inhalt.dataset.geladen;
    if (titel) titel.textContent = '—';
    return null;
  }
}
