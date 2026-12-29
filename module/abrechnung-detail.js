/**
 * abrechnung-detail.js — der rechte Bereich zu „Bisherige Abrechnungen" (geteilter Aufbau seit 22.12.2026):
 * welche Patienten stecken in DIESER Datei, was ist daraus geworden, was ist
 * damit noch zu tun.
 *
 * Diese Hälfte gab es noch nie
 * ─────────────────────────────
 * Bis zum 09.09.2026 zeigte der §302-Bildschirm zu einer Datei nur
 * `prescription_count` — eine Zahl, keine Liste. „Zeigen Sie mir die 4. Sitzung
 * zu Beleg X" (Kassenprüfung) war damit nicht beantwortbar. Aus
 * `prescriptions.abrechnung_id` liesse sich eine Liste ableiten, aber sie wäre
 * ab Tag eins falsch: wird ein abgesetztes Rezept korrigiert und neu
 * eingereicht, wandert die id mit und die Zeile verschwindet rückwirkend aus
 * der alten Datei. Deshalb liest diese Ansicht `abrechnung_zeile` über
 * `GET /abrechnung/:id/zeilen` — den eingefrorenen Stand.
 *
 * Gruppiert nach Gesamtrechnung, nicht nach Datei
 * ───────────────────────────────────────────────
 * Seit dem 07.09.2026 enthält EINE Datei mehrere Gesamtrechnungen (je Karten-IK
 * eine, `dta/builder.js`). Das Geld kommt je Gesamtrechnung, und je
 * Gesamtrechnung wird ein eigener Begleitzettel gedruckt (Anlage 4 V2.0,
 * Allgemeines (2)). Wer hier nur nach Datei gruppiert, kann eine Teilzahlung
 * nicht zuordnen.
 *
 * Vier Zahlen, immer
 * ──────────────────
 * `Eingereicht · Abgesetzt · Bezahlt · Offen`. Die Absetzung wird vom Soll
 * NICHT abgezogen, sondern danebengestellt — sonst verschwindet genau das Geld
 * aus dem Bildschirm, das mit einer Korrekturrechnung (VKZ 04) zurückzuholen
 * wäre (gkv-302 zum Plan, Abschnitt 3).
 *
 * `downloadAbrechnungFile()` ist mitgezogen, nicht neu geschrieben — damit
 * bekommt die Podologie ihren Datei-Download zum ersten Mal. Sie lief bis
 * heute über einen eigenen Bildschirm, auf dem es keinen gab.
 *
 * Phase 4 (10.09.2026): Zahlung/Absetzung erfassen
 * ─────────────────────────────────────────────────
 * Zwei neue, bewusst getrennte Eingaben — beide über `ctx.showHtmlModal`
 * (aus `dashboard.js`, kein neues Modal-Gerüst, Plan Abschnitt 6 Phase 4):
 * `_erfasseZahlung()` bucht einen Geldeingang gegen die ganze Datei oder eine
 * einzelne Gesamtrechnung (append-only, `abrechnung_zahlung`); `_erfasseAbsetzung()`
 * trägt den Absetzungsbetrag aus dem Papier-Absetzungsschreiben nach — die
 * ZAA-Datei selbst trägt nie einen Betrag, nur den Fehlergrund.
 */

import { empfaengerVorabPruefen } from './abrechnung-empfaenger.js?v=20261206f2';
import { fmtEur } from './geld.js?v=20260909';
import { aggregierterDateiStatus, dateiAnzeige, istVerworfen, istFreigegeben } from './abrechnung-status.js?v=20261228n2';
import { ladeDateieinheiten, dateieinheitVon } from './podologie-dateieinheit.js?v=20260907';
import { on } from './signal.js?v=20260813';
import { alsISODatum } from './datum.js?v=20261001a';
import { alsBerlinDatum } from './berlin-datum.js';
import { eingangFehler, zahlungFaelligAm, zahlungsfrist, ZAHLUNGSFRIST_TAGE } from './abrechnung-frist.js?v=20261228zm';
import { zeigeDateiversionen } from './abrechnung-artefakte.js?v=20261005c';
import { mehrMenue, paareHtml } from './geteilte-ansicht.js?v=20261223kd1';
import { fehlerHtml } from './liste-werkzeug.js?v=20261225bt2';
import { positionText } from './heilmittel-anzeige.js?v=20261226s3';
import { BEGLEITZETTEL_FEHLT, erzeugeBegleitzettel } from './begleitzettel-neu.js?v=20261225m1';
import { altBelegWarnung, betragRueckfrage } from './absetzung-klaeren.js?v=20261225m1';
import { hoehererPreisHtml, korrekturHinweiseHtml, leseAuswahl, terminWahlHtml, verdrahteAuswahl } from './korrektur-auswahl.js?v=20261228sn';
import { nachforderungHtml, verdrahteNachforderung } from './nachforderung.js?v=20261228n2';

let ctx = null;
let _hoertZu = false;
let _offeneId = null;
/** Für das Menü „Mehr": die gerade gezeigte Datei. @type {{ ab: any, gruppen: any[] }} */
let _gezeigt = { ab: {}, gruppen: [] };
/** @type {ReturnType<typeof mehrMenue> | null} */
let _mehr = null;

/**
 * @param {object} deps supabase · apiBase · escapeHtml · showToast ·
 *   aktionen {signieren, zaaHochladen, zaaFehler, anleitung, verordnungStatus}
 */
export function initAbrechnungDetail(deps) {
  ctx = deps;
  if (_hoertZu) return;
  _hoertZu = true;
  // Gekoppelt über signal.js — dieselbe Bauart wie Verordnungsliste/-detail.
  on('abrechnung:gewaehlt', ({ id } = {}) => {
    if (id) zeigeAbrechnungDetail(id);
    else leere();
  });
}

/** Welche Datei steht gerade unten? */
export function offeneAbrechnung() { return _offeneId; }

// ─── Reine Teile (ohne DOM — hier liegen die Tests) ─────────────────────────

/**
 * Der Zeitraum einer Datei aus den Verordnungsdaten ihrer Zeilen.
 * Leere/fehlende Daten werden ausgelassen, nicht durch „heute" ersetzt.
 * @returns {{von:string|null, bis:string|null}}
 */
export function zeitraumAusZeilen(zeilen) {
  const daten = (zeilen || []).map(z => z.verordnungsdatum).filter(Boolean).sort();
  return { von: daten[0] || null, bis: daten[daten.length - 1] || null };
}

/**
 * Wann ist das Geld fällig? Rechnung und Fundstellen in abrechnung-frist.js.
 * `null`, solange die Datei nicht eingereicht ist — eine Frist auf eine Datei
 * zu setzen, die noch im Haus liegt, wäre eine erfundene Mahnung.
 */
export function faelligkeit(abrechnung, heute = new Date()) {
  if (!abrechnung?.zaa_uploaded_at) return null;
  // Keine Zahlungsfrist bei Testdateien, abgelehnten und verworfenen Dateien — dort wird nichts bezahlt (Live-QA C-6).
  if (istTestDatei(abrechnung) || abrechnung.status === 'rejected' || istVerworfen(abrechnung)) return null;
  return zahlungsfrist(abrechnung.zaa_uploaded_at, heute);
}

/**
 * Was steht da, wenn zu einer Datei keine Zeilen gespeichert sind? Drei
 * verschiedene Gründe, drei verschiedene Sätze — der Satz über „Altdateien"
 * stand bisher auch unter Dateien von heute und war dort schlicht falsch.
 */
export function leerHinweisText(ab, heute = new Date()) {
  if (istVerworfen(ab) && !istFreigegeben(ab)) {
    const grund = ab?.verwerfungsgrund;
    return 'Diese Abrechnung wurde in der Vorprüfung abgelehnt — es wurde keine Datei erzeugt' + (grund ? ': ' + grund : '.');
  }
  const n = ab?.prescription_count || 0;
  const d = ab?.created_at ? new Date(ab.created_at) : null;
  const vorStichtag = Boolean(d && !isNaN(d.getTime()) && d.getTime() < new Date('2026-09-09T00:00:00Z').getTime());
  if (vorStichtag) {
    return `Für diese Datei sind keine Zeilen gespeichert. Das betrifft Dateien, die vor dem 09.09.2026 entstanden sind — damals hielt nur der Kopfsatz fest, wie viele Belege drin waren (${n}).`;
  }
  return `Für diese Datei sind keine Zeilen gespeichert. Laut Kopfsatz enthält sie ${n} Beleg(e).`;
}

/**
 * Ist die Datei nur eine Testdatei? Leer/unbekannt zaehlt als Test — dieselbe
 * Regel wie `betriebsartAus` im Backend (Dateien von vor 0027 tragen NULL).
 */
export function istTestDatei(ab) {
  if (!ab || istVerworfen(ab)) return false;
  const b = String(ab.betriebsart || '').trim();
  return b !== 'erprobung' && b !== 'echt';
}

/**
 * Eine Stelle, ein Wortschatz: wie die Detailansicht Geldblock, Datum und
 * Zahlungsknoepfe beschriftet. Vorher stand „Eingereicht: noch nicht" neben
 * „Eingereicht 43,29 €" — und eine Testdatei sah wie eine echte Rechnung aus.
 * @returns {{geldLabel:string, datumLabel:string, datumNochNicht:boolean,
 *   testHinweis:string|null, istTest:boolean, zahlungKnoepfe:boolean}}
 */
export function etikettFuer(ab) {
  const verworfen = istVerworfen(ab);
  const istTest = istTestDatei(ab);
  const gesendet = Boolean(ab?.zaa_uploaded_at) || istFreigegeben(ab)
    || ['gesendet', 'accepted', 'rejected', 'paid'].includes(ab?.status);
  const inDatei = !verworfen && !gesendet;
  return {
    geldLabel: istTest ? 'In Datei (Test)' : (inDatei ? 'In Datei' : 'Eingereicht'),
    datumLabel: inDatei ? 'Übermittelt' : 'Eingereicht',
    datumNochNicht: !gesendet,
    testHinweis: istTest ? 'Testdatei – wird nicht an die Kasse übermittelt, löst keine Zahlung aus.' : null,
    istTest,
    zahlungKnoepfe: !verworfen && !istTest,
  };
}

const ZEILEN_STATUS = {
  eingereicht:    { text: 'eingereicht',   farbe: 'var(--text-muted)' },
  akzeptiert:     { text: 'angenommen',    farbe: '#16a34a' },
  abgesetzt:      { text: 'abgesetzt',     farbe: 'var(--ga-absetzung, #be185d)' },
  teilabgesetzt:  { text: 'teilabgesetzt', farbe: 'var(--ga-abgewiesen, #c2410c)' },
  nachgereicht:   { text: 'nachgereicht',  farbe: '#2563eb' },
};

/** @param {string} key */
export function zeilenStatusInfo(key) {
  return ZEILEN_STATUS[key] || { text: key || '—', farbe: 'var(--text-muted)' };
}

// ─── Laden und Zeichnen ─────────────────────────────────────────────────────

const esc = (s) => (ctx?.escapeHtml ? ctx.escapeHtml(s) : String(s));

export function leere() {
  _offeneId = null;
  const titel = document.getElementById('abDetailTitel');
  const inhalt = document.getElementById('abDetailContent');
  if (titel) titel.textContent = 'Abrechnung';
  if (inhalt) { inhalt.innerHTML = '<p class="ga-unter">Wählen Sie eine Abrechnung aus der Liste.</p>'; delete inhalt.dataset.geladen; }
}

export async function zeigeAbrechnungDetail(abrechnungId) {
  const inhalt = document.getElementById('abDetailContent');
  const titel = document.getElementById('abDetailTitel');
  if (!inhalt) return;
  _offeneId = abrechnungId;

  inhalt.style.opacity = '0.45';
  inhalt.inert = true;   // bis die neue Datei da ist, gehören die Knöpfe noch zur alten
  if (!inhalt.dataset.geladen) inhalt.innerHTML = '<p class="ga-unter">Lädt…</p>';

  let json;
  try {
    const { data: { session } } = await ctx.supabase.auth.getSession();
    if (!session?.access_token) throw new Error('Nicht angemeldet');
    const res = await fetch(`${ctx.apiBase}/billing/abrechnung/${abrechnungId}/zeilen`, {
      headers: { 'Authorization': 'Bearer ' + session.access_token },
    });
    json = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(json.error || `HTTP ${res.status}`);
  } catch (e) {
    console.error('[abrechnung-detail]', e);
    if (_offeneId !== abrechnungId) return;
    inhalt.style.opacity = '';
    inhalt.inert = false;
    inhalt.innerHTML = fehlerHtml(`Konnte nicht geladen werden: ${e.message}`);
    inhalt.querySelector?.('[data-hw-aktion="neu-laden"]')?.addEventListener('click', () => zeigeAbrechnungDetail(abrechnungId));
    return;
  }
  if (_offeneId !== abrechnungId) return;   // inzwischen eine andere Datei gewählt

  const ab = json.abrechnung || {};
  const gruppen = json.gruppen || [];
  const zeilen = json.zeilen || [];
  const geld = json.geld || {};

  if (titel) titel.textContent = ctx.kassenName?.(ab.kostentraeger_ik) || ab.kostentraeger_ik || ab.rechnungsnummer || 'Abrechnung';

  // Annahmestelle nachtragen, wenn bekannt — dieselbe Auflösung wie beim
  // Versand (module/podologie-dateieinheit.js), kein zweiter Nachbau.
  if (ab.kostentraeger_ik) ladeDateieinheiten([ab.kostentraeger_ik]).then(neu => {
    if (!neu || _offeneId !== abrechnungId) return;
    const slot = document.getElementById('abDetailAnnahmestelle');
    const info = dateieinheitVon(ab.kostentraeger_ik);
    if (slot && info?.aufloesbar) slot.textContent = `${info.davName || info.davIk}${info.kassenart ? ' · Kassenart ' + info.kassenart : ''}`;
  });

  inhalt.innerHTML = kopfHtml(ab) + belegnummernHtml(json.belegnummernOffen) + geldHtml(geld, ab) + aktionenHtml(ab)
    + (gruppen.length ? gruppen.map(g => gruppeHtml(g, gruppen.length > 1)).join('') : leerHtml(ab))
    + korrekturHtml(zeilen)
    + nachforderungHtml(zeilen, ab)
    + angabenHtml(ab, zeilen);
  inhalt.style.opacity = '';
  inhalt.inert = false;
  inhalt.dataset.geladen = '1';

  _verdrahteAktionen(ab, gruppen);
  verdrahteNachforderung(inhalt, ctx, () => _ladeNeu(ab.id));
}

/** Schlüssel wie `VKZ01_GRUENDE` im Backend (absetzung-sperre.js). */
const VKZ01_GRUENDE = [['urbelege_fehlten', 'Urbelege fehlten (Nr. 21)'], ['datei_abgewiesen', 'Datei abgewiesen (Nr. 22)']];

/** Wieviele Belege dieser Datei sind korrigierbar? */
export function korrigierbareZeilen(zeilen) {
  return (zeilen || []).filter(z =>
    (z.status === 'abgesetzt' || z.status === 'teilabgesetzt')
    // Ohne diese vier gibt es kein URI-Segment (Anlage 1 TP5 V21 Kap. 7.3).
    // Bei rekonstruierten Altzeilen fehlen sie systematisch.
    && z.prescription_id && z.belegnummer && z.einzel_rechnungsnummer);
}

function verwerfungHtml(ab) {
  if (!istVerworfen(ab)) return '';
  if (istFreigegeben(ab)) {
    return `<div style="border:1px solid var(--border);border-radius:8px;padding:10px 12px;margin-bottom:12px;background:var(--bg-card);font-size:12px;color:var(--text-main);">
      <strong>Von der Annahmestelle abgewiesen, nichts bezahlt.</strong>
      <div style="margin-top:4px;">Die Leistungen sind wieder frei: Bitte am ersten Beleg neu nachfordern (VKZ 02). Datei und Nummer bleiben gespeichert.</div>
    </div>`;
  }
  const grundHtml = ab?.verwerfungsgrund
    ? `<div style="margin-top:4px;">Grund: ${esc(ab.verwerfungsgrund)}</div>`
    : '';
  return `<div style="border:1px solid #57534e;border-radius:8px;padding:10px 12px;margin-bottom:12px;background:var(--bg-card);font-size:12px;color:var(--text-main);">
    <strong>Diese Abrechnung wurde in der Vorprüfung abgelehnt — es wurde keine Datei erzeugt.</strong>
    ${grundHtml}
    <div style="margin-top:4px;">Die vergebene Datenaustauschreferenz und Transfernummer sind verbraucht; dieser Eintrag erklärt die Lücke im Nummernkreis (GoBD). Die Verordnungen sind unverändert und können nach Behebung des Fehlers erneut abgerechnet werden.</div>
  </div>`;
}

const dat = (d) => d ? new Date(d).toLocaleDateString('de-DE') : '—';

function kopfHtml(ab) {
  const status = aggregierterDateiStatus(ab);
  const info = dateiAnzeige(ab);
  const f = istVerworfen(ab) ? null : faelligkeit(ab);
  const et = etikettFuer(ab);
  const tage = f ? Math.abs(f.tageRest) : 0;
  const tageText = `${tage} Tag${tage === 1 ? '' : 'en'}`;
  const rot = ['rejected', 'abgewiesen', 'teilweise_abgesetzt'].includes(status);
  return `
  <p class="ga-unter"><span${rot ? ' class="ga-rot"' : ''} title="${esc(info.hilfe)}">${esc(info.label)}</span>${
    [ab.dateiname, ab.rechnungsnummer].filter(Boolean).map((t) => ` · ${esc(t)}`).join('')}${
    f ? ` · <span${f.ueberfaellig ? ' class="ga-rot"' : ''} title="21 Kalendertage ab Eingang der vollständigen Unterlagen (§ 18 der Verträge), am Wochenende oder Feiertag der nächste Arbeitstag">${
      f.ueberfaellig ? `überfällig seit ${tageText}` : f.tageRest === 0 ? 'heute fällig' : `fällig in ${tageText}`}</span>` : ''}</p>
  ${et.testHinweis ? `<p class="ga-unter">${esc(et.testHinweis)}</p>` : ''}
  ${info.key === 'ungeklaert' ? `<p class="ga-unter">${esc(info.hilfe)}</p>` : ''}
  ${verwerfungHtml(ab)}`;
}

/** Verordnungen ohne gespeicherte Belegnummer: nachtragen, solange die eingereichte Zeile sie kennt, sonst Support.
 * @param {{ nachholbar: number, ohneZeile: number } | null | undefined} offen */
function belegnummernHtml(offen) {
  const { nachholbar = 0, ohneZeile = 0 } = offen || {};
  const bei = (/** @type {number} */ n) => `Bei ${n} Verordnung${n > 1 ? 'en' : ''} wurde die Belegnummer noch nicht gespeichert.`;
  return (nachholbar ? `<p class="ga-unter ga-abstand ga-rot">${bei(nachholbar)} Die Datei ist gültig. Bitte nachtragen, bevor Sie die Verordnung ändern.</p>
  <div class="ga-knoepfe">${knopfHtml('belegnummern-nachtragen', 'Belegnummer nachtragen')}</div>` : '')
    + (ohneZeile ? `<p class="ga-unter ga-abstand ga-rot">${bei(ohneZeile)} Bitte beim Support melden und die Verordnung bis dahin nicht ändern.</p>` : '');
}

function geldHtml(geld, ab) {
  // Immer vierteilig, auch wenn drei davon 0 sind: „10 eingereicht, 1
  // abgesetzt, 9 bezahlt" muss als vier Zahlen ablesbar sein (Plan, Phase 4).
  const et = etikettFuer(ab);
  const rekonstruiert = !istVerworfen(ab) && Number(ab.total_eur) > 0 && !(Number(geld.eingereicht) > 0);
  return paareHtml([
    [et.geldLabel, fmtEur(geld.eingereicht)],
    ['Abgesetzt', fmtEur(geld.abgesetzt), Number(geld.abgesetzt) > 0],
    ['Bezahlt', fmtEur(geld.bezahlt)],
    ['Offen', fmtEur(geld.offen)],
    // Nach der Annahme steht im Feld der Eingangstag, nicht mehr der Versandtag.
    [['accepted', 'paid'].includes(ab.status) ? 'Zahlungsfrist ab' : `${et.datumLabel} am`, et.istTest ? '' : ab.zaa_uploaded_at ? dat(ab.zaa_uploaded_at) : 'noch nicht'],
  ]) + (rekonstruiert ? '<p class="ga-unter ga-abstand">Beträge aus dem Kopfsatz — für diese Altdatei gibt es keine eingefrorenen Zeilenbeträge.</p>' : '');
}

/** Was man selten braucht, zugeklappt am Ende. */
function angabenHtml(ab, zeilen) {
  const z = zeitraumAusZeilen(zeilen);
  return `<details class="ab-angaben"><summary>Alle Angaben</summary>${paareHtml([
    ['Rechnungsnummer', ab.rechnungsnummer || '—'],
    ['Datei', ab.dateiname],
    ['Erstellt', dat(ab.created_at)],
    ['Annahmestelle', { html: `<span id="abDetailAnnahmestelle">${esc(ab.kostentraeger_ik || '—')}</span>` }],
    ['Zeitraum', z.von ? `${dat(z.von)} – ${dat(z.bis)}` : '—'],
    ['Belege', String(zeilen.length || ab.prescription_count || 0)],
    ['Signiert', ab.signed_at ? new Date(ab.signed_at).toLocaleString('de-DE') : ''],
    ['Verschlüsselt', ab.verschluesselt_am ? new Date(ab.verschluesselt_am).toLocaleString('de-DE') : ''],
  ])}</details>`;
}

function gruppeHtml(g, zeigeNummer) {
  return `
  <div style="border:1px solid var(--border);border-radius:8px;margin-bottom:10px;overflow:hidden;">
    <div style="display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap;
         padding:8px 12px;background:var(--bg-card);">
      <div style="font-size:12px;color:var(--text-main);font-weight:600;">
        ${zeigeNummer ? `Gesamtrechnung ${esc(g.einzel_rechnungsnummer)}` : 'Gesamtrechnung'}
        ${g.karten_ik ? `<span style="font-weight:400;color:var(--text-muted);"> · Karten-IK ${esc(g.karten_ik)}</span>` : ''}
        <span style="font-weight:400;color:var(--text-muted);"> · ${g.zeilen.length} Beleg${g.zeilen.length > 1 ? 'e' : ''}</span>
      </div>
      <div style="font-size:12px;color:var(--text-muted);">
        Brutto ${esc(fmtEur(g.brutto_eur))} · Zuzahlung ${esc(fmtEur(g.zuzahlung_eur))} ·
        <strong style="color:var(--text-main);">Kassenanteil ${esc(fmtEur(g.netto_eur))}</strong>
        ${g.absetzung_eur > 0 ? ` · <span style="color:var(--ga-absetzung, #be185d);">Absetzung ${esc(fmtEur(g.absetzung_eur))}</span>` : ''}
      </div>
    </div>
    <div style="overflow-x:auto;">
      <table style="width:100%;border-collapse:collapse;font-size:12px;">
        <thead>
          <tr style="color:var(--text-muted);text-align:left;">
            <th style="padding:4px 8px;font-weight:600;">Beleg</th>
            <th style="padding:4px 8px;font-weight:600;">Patient</th>
            <th style="padding:4px 8px;font-weight:600;">Verordnet</th>
            <th style="padding:4px 8px;font-weight:600;">Leistungen</th>
            <th style="padding:4px 8px;font-weight:600;text-align:right;">Kassenanteil</th>
            <th style="padding:4px 8px;font-weight:600;">Rückmeldung</th>
          </tr>
        </thead>
        <tbody>
          ${g.zeilen.map(zeileHtml).join('')}
        </tbody>
      </table>
    </div>
  </div>`;
}

function zeileHtml(z) {
  const st = zeilenStatusInfo(z.status);
  const dat = z.verordnungsdatum ? new Date(z.verordnungsdatum).toLocaleDateString('de-DE') : '—';
  // Die Sitzungen stehen als jsonb an der Zeile — genau das, was VKZ 04 auf
  // Positionsebene braucht („nicht zuvor vergütete Positionen").
  const leistungen = Array.isArray(z.leistungen) ? z.leistungen : [];
  const leistungText = leistungen.length
    ? leistungen.map(l => `${l.positionsnummer || '?'}${l.anzahl > 1 ? `×${l.anzahl}` : ''}`).join(', ')
    : (positionText(z.heilmittel_position, z.therapie_bereich) || '—');
  const leistungTitel = leistungen.length
    ? leistungen.map(l => `${l.datum || '?'} · ${l.positionsnummer || '?'} · ${l.anzahl || 1}× · ${fmtEur(l.einzelbetrag)}`).join('\n')
    : '';

  return `<tr style="border-top:1px solid var(--border);">
    <td style="padding:4px 8px;color:var(--text-muted);white-space:nowrap;"><code>${esc(z.belegnummer || '—')}</code></td>
    <td style="padding:4px 8px;color:var(--text-main);">${esc(z.patient_name || '—')}
      ${z.herkunft === 'rekonstruiert' ? `<span title="Nicht der eingefrorene Einreichungsstand, sondern nachträglich aus der Verordnung rekonstruiert." style="font-size:10px;color:#b45309;border:1px solid #b45309;border-radius:3px;padding:0 4px;margin-left:4px;">rekonstruiert</span>` : ''}
    </td>
    <td style="padding:4px 8px;color:var(--text-muted);white-space:nowrap;">${dat}${z.anzahl_einheiten ? ` · ${z.anzahl_einheiten} Einh.` : ''}</td>
    <td style="padding:4px 8px;color:var(--text-muted);" title="${esc(leistungTitel)}">${esc(leistungText)}</td>
    <td style="padding:4px 8px;text-align:right;color:var(--text-main);white-space:nowrap;">${esc(fmtEur(z.netto_eur))}</td>
    <td style="padding:4px 8px;white-space:nowrap;">
      <span style="color:${st.farbe};font-weight:600;">${esc(st.text)}</span>
      ${Number(z.absetzung_eur) > 0 ? `<span style="color:var(--ga-absetzung, #be185d);"> −${esc(fmtEur(z.absetzung_eur))}</span>` : ''}
      ${z.absetzung_grund ? `<div style="font-size:11px;color:var(--text-muted);white-space:normal;max-width:280px;">${esc(z.absetzung_grund.split('\n')[0])}</div>` : ''}
      ${z.status === 'abgesetzt' || z.status === 'teilabgesetzt' ? betragKnopfHtml(z) : ''}
    </td>
  </tr>`;
}

/** Auch bei schon eingetragenem Betrag: am Betrag hängt, ob der Beleg wieder eingereicht werden darf (SK0). */
function betragKnopfHtml(z) {
  return `<button type="button" class="btn-ghost btn-sm" data-ab-akt="absetzung-erfassen" data-id="${esc(z.id)}"
    data-kassenanteil="${esc(String(z.netto_eur ?? ''))}" data-betrag="${Number(z.absetzung_eur) > 0 ? esc(String(z.absetzung_eur)) : ''}" aria-label="Absetzungsbetrag für Beleg ${esc(z.belegnummer || '')} eintragen"
    style="font-size:11px;padding:2px 8px;margin-top:3px;color:var(--ga-absetzung, #be185d);border-color:var(--ga-absetzung, #be185d);">
    ${Number(z.absetzung_eur) > 0 ? 'Betrag ändern' : 'Betrag erfassen'}</button>`;
}

/**
 * Der eigene, getrennte Lauf für abgesetzte Belege.
 *
 * ⛔ V3 (Anlage 1 TP5 V21 Kap. 7.3): „Innerhalb einer Datei dürfen nicht
 * verschiedene Verarbeitungskennzeichen genutzt werden. Je
 * Verarbeitungskennzeichen ist eine eigene Datei zu übermitteln."
 * Deshalb steht dieser Knopf hier — in der Ansicht „Bisherige", an der
 * abgesetzten Datei — und nicht in der Auswahlliste unter „Neu". Eine
 * Oberfläche, die beides in einem Lauf anbietet, erzeugt eine Datei, die die
 * Annahmestelle als Ganzes zurückweist.
 */
function korrekturHtml(zeilen) {
  const kandidaten = korrigierbareZeilen(zeilen);
  // `korrektur_sperre` kommt vom Server, mit derselben Prüfung wie beim Einreichen (absetzung-sperre.js).
  // `positionsweise: 'auswahl'` = teilabgesetzt: korrigierbar, sobald die gekürzten Termine gewählt sind (SK1).
  const frei = kandidaten.filter(z => !z.korrektur_sperre || z.positionsweise === 'auswahl');
  const gesperrt = kandidaten.filter(z => !frei.includes(z));
  const abgesetztOhneUri = (zeilen || []).filter(z =>
    (z.status === 'abgesetzt' || z.status === 'teilabgesetzt') && !kandidaten.includes(z));
  if (!kandidaten.length && !abgesetztOhneUri.length) return '';

  return `
  <div style="border:1px solid var(--ga-absetzung, #be185d);border-radius:8px;padding:14px;margin-top:14px;background:var(--bg-card);">
    <h4 style="margin:0 0 6px;font-size:14px;color:var(--ga-absetzung, #be185d);">Abgesetzte Belege — Korrekturrechnung (VKZ 04)</h4>
    <p style="margin:0 0 10px;font-size:12px;color:var(--text-muted);">
      Ein abgesetzter Beleg geht mit <strong>VKZ 04 und URI-Segment</strong> in einer <strong>eigenen Datei</strong>
      zurück, nie still in die nächste Erstrechnung — sonst ist es für die Kasse derselbe Beleg zum zweiten Mal
      (Anlage 1 TP5 V21 Kap. 7.4.3, Korrekturverfahren Nr. 3). Korrigieren Sie zuerst die Verordnung, dann hier
      auswählen und erstellen.
    </p>
    ${frei.length ? korrekturHinweiseHtml(frei) : ''}
    ${gesperrt.length ? `
      <div style="display:flex;flex-direction:column;gap:12px;margin-bottom:12px;">
        ${gesperrt.map(z => `
          <div data-ab-gesperrt="${esc(z.id)}" style="font-size:12px;color:var(--text-main);line-height:1.5;max-width:72ch;">
            <code>${esc(z.belegnummer)}</code> · ${esc(z.patient_name || '—')} · Kassenanteil ${esc(fmtEur(z.netto_eur))}${
              Number(z.absetzung_eur) > 0 ? ` · abgesetzt ${esc(fmtEur(z.absetzung_eur))}` : ''}
            <p style="margin:2px 0 4px;"><strong>Korrektur gesperrt.</strong> ${esc(z.korrektur_sperre.hinweis || z.korrektur_sperre.error)}</p>
            ${betragKnopfHtml(z)}
          </div>`).join('')}
      </div>` : ''}
    ${frei.length ? `
      <div style="display:flex;flex-direction:column;gap:6px;margin-bottom:10px;">
        ${frei.map(z => `
          <div>
          <label class="ab-kor-zeile">
            <input type="checkbox" class="ab-kor-check" data-id="${esc(z.id)}">
            <span><code>${esc(z.belegnummer)}</code> · ${esc(z.patient_name || '—')} · Kassenanteil ${esc(fmtEur(z.netto_eur))}${
              Number(z.absetzung_eur) > 0 ? ` · abgesetzt ${esc(fmtEur(z.absetzung_eur))}` : ''}
              ${z.absetzung_grund ? `<span style="color:var(--text-muted);"> — ${esc(z.absetzung_grund.split('\n')[0])}</span>` : ''}
            </span>
          </label>
          ${z.positionsweise === 'auswahl' ? terminWahlHtml(z) : ''}
          </div>`).join('')}
        ${frei.some(z => z.positionsweise === 'auswahl') ? hoehererPreisHtml() : ''}
      </div>
      <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;">
        <input type="text" id="abKorGrund" placeholder="Was wurde korrigiert? (wird protokolliert)"
          style="flex:1;min-width:220px;padding:6px 8px;border-radius:6px;border:1px solid var(--border);background:var(--bg-card-solid,#1f2937);color:var(--text-main);font-size:12px;">
        <button class="btn-primary btn-sm" data-ab-akt="korrektur">Korrekturrechnung erstellen (VKZ 04)</button>
      </div>
      <div id="abKorFehler" style="color:var(--danger);font-size:12px;margin-top:8px;display:none;"></div>
    ` : ''}
    ${abgesetztOhneUri.length ? `
      <div style="margin-top:${kandidaten.length ? '12px' : '0'};padding:8px 10px;border:1px dashed var(--border);border-radius:6px;font-size:12px;color:var(--text-muted);">
        ${abgesetztOhneUri.length} abgesetzte${abgesetztOhneUri.length > 1 ? '' : 'r'} Beleg${abgesetztOhneUri.length > 1 ? 'e' : ''}
        ohne vollständige Ursprungsangaben — für sie lässt sich kein URI-Segment bauen. Das betrifft Dateien von vor
        dem 09.09.2026. Praxura kann diese Korrektur nicht erstellen. Bitte mit der Kasse klären, wie sie eingereicht werden kann.
      </div>` : ''}
    <p style="margin:10px 0 0;font-size:11px;color:var(--text-muted);">
      <strong>Nicht hier</strong>, sondern als neue Erstrechnung (VKZ 01): wenn die ganze Rechnung wegen
      <em>fehlender Urbelege</em> abgesetzt wurde (Nr. 21) oder die <em>Datei abgewiesen</em> wurde, weil sie nicht
      TA-konform war (Nr. 22) — siehe der eigene, getrennte Abschnitt darunter.
    </p>
  </div>${vkz01AusnahmeHtml(zeilen)}`;
}

/**
 * Der zweite, ausdrücklich GETRENNTE Weg (Plan Phase 5, Punkt 5): die beiden
 * VKZ-01-Ausnahmen (Nr. 21 Urbelege fehlten, Nr. 22 Datei abgewiesen). Hier
 * gilt nichts als eingereicht — eine URI wäre falsch, der richtige Weg ist
 * eine ganz normale neue Erstrechnung. Eigene Farbe (orange statt magenta),
 * eigener Knopf je Zeile, damit niemand die beiden Wege verwechselt.
 *
 * Der Knopf „Als VKZ 01 vorbereiten" gilt nur für Physio/Ergo/Logo. Podologie hat
 * diesen Weg im Statusdialog der Verordnung (PATCH /verordnung/:id/abrechnungsstatus,
 * ziel „aktiv"); hier steht dafür der Knopf, der ihn öffnet. Ohne ihn endete
 * „Absetzung klären" für die Podologie in einer Sackgasse (SK0, 24.12.2026).
 */
function vkz01AusnahmeHtml(zeilen) {
  const kandidaten = (zeilen || []).filter(z =>
    (z.status === 'abgesetzt' || z.status === 'teilabgesetzt') && z.prescription_id && !z.positionsweise);
  if (!kandidaten.length) return '';

  return `
  <div style="border:1px solid var(--ga-abgewiesen, #c2410c);border-radius:8px;padding:14px;margin-top:14px;background:var(--bg-card);">
    <h4 style="margin:0 0 6px;font-size:14px;color:var(--ga-abgewiesen, #c2410c);">Urbelege fehlten / Datei abgewiesen — als VKZ 01 neu vorbereiten</h4>
    <p style="margin:0 0 10px;font-size:12px;color:var(--text-muted);">
      Nur für die zwei Ausnahmen Nr. 21 und Nr. 22 (Korrekturverfahren): die ganze Datei galt nie als eingereicht,
      eine Korrekturrechnung mit URI wäre hier falsch. Setzt die Verordnung zurück auf „bereit" für eine ganz normale
      neue Erstrechnung. Nur möglich, wenn der volle Kassenanteil als abgesetzt eingetragen ist.
    </p>
    <div style="display:flex;flex-direction:column;gap:8px;">
      ${kandidaten.map(z => `
        <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;" data-vkz01-zeile="${esc(z.id)}">
          <span style="font-size:12px;color:var(--text-main);min-width:160px;">
            <code>${esc(z.belegnummer)}</code> · ${esc(z.patient_name || '—')}
          </span>
          ${z.korrektur_sperre
            ? `<span style="flex:1;min-width:180px;font-size:12px;color:var(--text-muted);">Gesperrt. Zuerst den abgesetzten Betrag prüfen.</span>${betragKnopfHtml(z)}`
            : z.therapie_bereich === 'podo'
            ? `<span style="flex:1;min-width:180px;font-size:12px;color:var(--text-muted);">${z.status === 'teilabgesetzt' ? 'Status zuerst auf „Absetzung" setzen, dann auf „In Behandlung"' : 'Status auf „In Behandlung" setzen'} und den Grund wählen, danach wieder auf „Bereit zur Abrechnung".</span>
          <button class="btn-ghost btn-sm" data-ab-akt="verordnung-status" data-id="${esc(z.prescription_id)}"
            style="color:var(--ga-abgewiesen, #c2410c);border-color:var(--ga-abgewiesen, #c2410c);">Status ändern</button>`
            : `<select class="vkz01-grund" aria-label="Grund für die neue Erstrechnung"
            style="flex:1;min-width:180px;padding:6px 8px;border-radius:6px;border:1px solid var(--border);background:var(--bg-card-solid,#1f2937);color:var(--text-main);font-size:12px;">
            <option value="">Grund wählen …</option>${VKZ01_GRUENDE.map(([wert, text]) => `<option value="${wert}">${esc(text)}</option>`).join('')}</select>
          <button class="btn-ghost btn-sm" data-ab-akt="vkz01-ausnahme" data-id="${esc(z.id)}"
            style="color:var(--ga-abgewiesen, #c2410c);border-color:var(--ga-abgewiesen, #c2410c);">Als VKZ 01 vorbereiten</button>`}
        </div>`).join('')}
    </div>
    <div id="abVkz01Fehler" style="color:var(--danger);font-size:12px;margin-top:8px;display:none;"></div>
  </div>`;
}

function leerHtml(ab) {
  const border = istVerworfen(ab) ? '#57534e' : 'var(--border)';
  return `<div style="padding:14px;border:1px dashed ${border};border-radius:8px;color:var(--text-muted);font-size:13px;">
    ${esc(leerHinweisText(ab))}
  </div>`;
}

/**
 * Welche Schritte gibt es für diese Datei, und welcher ist dran? Ein Hauptknopf, höchstens zwei daneben,
 * der Rest unter „Mehr". Gezeigt wird alles, was die Bedingungen erlauben — hier geht nichts verloren.
 * @param {any} ab
 * @returns {{ haupt: {akt: string, text: string} | null, neben: Array<{akt: string, text: string}>, mehr: Array<{akt: string, text: string}> }}
 */
export function schritteFuer(ab) {
  /** @type {Map<string, string>} */
  const da = new Map();
  // Nur ein Entwurf darf (neu) signiert werden — sonst lehnt der Server mit 409 ab (`pruefeEntwurfsVersion`).
  const entwurf = ab.status === 'erstellt' || ab.status === 'heruntergeladen';
  if (entwurf && !ab.signed_storage_path && ab.storage_path) da.set('signieren', 'Signieren');
  if (ab.status === 'gesendet' || ab.status === 'heruntergeladen') da.set('annahme-bestaetigen', 'Annahme bestätigt');
  if (ab.status === 'rejected' || ab.status === 'accepted') da.set('fehler', 'ZAA-Fehler');
  if (etikettFuer(ab).zahlungKnoepfe) { da.set('zahlung-erfassen', 'Zahlung buchen'); da.set('zaa', 'ZAA hochladen'); }
  da.set('anleitung', 'E-Mail-Versand');
  if (ab.storage_path || ab.signed_storage_path) da.set('versionen', 'Dateiversionen');

  let folge = ['anleitung', 'zaa'];
  if (istVerworfen(ab) || ab.status === 'paid') folge = [];
  else if (da.has('signieren')) folge = ['signieren', 'anleitung'];
  else if (ab.status === 'rejected') folge = ['fehler', 'zaa'];
  else if (ab.status === 'accepted') folge = ['zahlung-erfassen', 'fehler', 'zaa'];
  // Schon gesendet: der Versand ist nicht mehr der nächste Schritt (sonst geht die Datei doppelt raus), sondern die Antwort.
  else if (ab.status === 'gesendet' && da.has('zaa')) folge = ['zaa', 'annahme-bestaetigen'];
  else if (da.has('annahme-bestaetigen')) folge = ['anleitung', 'annahme-bestaetigen', 'zaa'];

  const k = folge.filter((akt) => da.has(akt)).map((akt) => ({ akt, text: da.get(akt) || '' }));
  const vorn = new Set(k.slice(0, 3).map((x) => x.akt));
  return { haupt: k[0] || null, neben: k.slice(1, 3), mehr: [...da].filter(([akt]) => !vorn.has(akt)).map(([akt, text]) => ({ akt, text })) };
}

/** @param {string} akt @param {string} text @param {string} [titel] @param {boolean} [haupt] */
const knopfHtml = (akt, text, titel = '', haupt = false) =>
  `<button type="button" class="ga-btn${haupt ? ' ga-btn-haupt' : ''}" data-ab-akt="${akt}"${titel ? ` title="${esc(titel)}"` : ''}>${esc(text)}</button>`;

const AKT_TITEL = { 'annahme-bestaetigen': 'Fehlerfreie Eingangsquittung der Kasse bestätigen und Eingangsdatum eintragen' };

/** Datei erzeugt, aber der Begleitzettel wurde nicht gespeichert (E6c, B4). @param {any} ab */
export function begleitzettelFehlt(ab) {
  return !!ab.storage_path && !ab.begleitzettel_path && !istVerworfen(ab);
}

export function aktionenHtml(ab) {
  const { haupt, neben } = schritteFuer(ab);
  // Nur verschlüsselte Datei + Auftragsdatei (.AUF) gehören in die E-Mail an die Annahmestelle (F6).
  const versand = [
    ab.encrypted_storage_path ? knopfHtml('enc', '1. Verschlüsselte Datei', `Verschlüsselte Nutzdatei (${ab.dateiname || 'ESOL0nnn'}, ohne Endung) für den E-Mail-Versand`) : '',
    ab.auftragsdatei_path ? knopfHtml('auftrag', '2. Auftragsdatei (.AUF)', `Zweiter Pflicht-Anhang (${ab.dateiname ? ab.dateiname + '.AUF' : 'Auftragsdatei'})`) : '',
    ab.begleitzettel_path ? knopfHtml('begleit', 'Begleitzettel') : '',
    begleitzettelFehlt(ab) ? knopfHtml('begleit-neu', 'Neu erzeugen', 'Begleitzettel zu dieser Datei neu erzeugen') : '',
  ].join('');
  // Unverschlüsselte Dateien zugeklappt halten (Verwechslungsgefahr beim E-Mail-Versand, F6).
  const archiv = [
    ab.storage_path ? knopfHtml('dta', 'DTA-Rohdatei (unverschlüsselt)') : '',
    ab.signed_storage_path ? knopfHtml('p7m', 'Signierte Datei (unverschlüsselt)') : '',
  ].join('');
  return `${!ab.empfaenger_ik && !istVerworfen(ab)
    ? '<p class="ga-unter ga-abstand">Dieser Abrechnung ist keine Datenannahmestelle zugeordnet (empfaenger_ik fehlt). Ohne sie kann die Datei nicht für den Versand verschlüsselt werden.</p>' : ''}
  ${ab.signed_storage_path && !ab.encrypted_storage_path
    ? `<p class="ga-unter ga-abstand ga-rot">Nicht verschlüsselt: ${esc(ab.verschluesselung_hinweis || 'Verschlüsselung noch nicht durchgeführt.')}</p>` : ''}
  <div class="ga-knoepfe">${haupt ? knopfHtml(haupt.akt, haupt.text, AKT_TITEL[haupt.akt], true) : ''}${
    neben.map((n) => knopfHtml(n.akt, n.text, AKT_TITEL[n.akt])).join('')}<span data-ga-mehr></span></div>
  ${versand ? `<h3 class="ga-block-titel ab-block">Dateien für den Versand</h3>${begleitzettelFehlt(ab) ? `<p class="ga-unter ga-abstand"><span class="ga-rot">${esc(BEGLEITZETTEL_FEHLT)}</span></p>` : ''}<div class="ga-knoepfe">${versand}</div>` : ''}
  ${archiv ? `<details class="ab-angaben"><summary>Archiv (unverschlüsselt — nicht an die Kasse senden)</summary><div class="ga-knoepfe">${archiv}</div></details>` : ''}
  <h3 class="ga-block-titel ab-block">Belege</h3>`;
}

function _verdrahteAktionen(ab, gruppen = []) {
  const inhalt = document.getElementById('abDetailContent');
  if (!inhalt) return;
  _gezeigt = { ab, gruppen };
  if (!inhalt.dataset.korAuswahl) {
    inhalt.dataset.korAuswahl = '1';   // der Behälter bleibt, nur sein Inhalt wechselt
    verdrahteAuswahl(inhalt, _holePositionen);
  }
  for (const btn of inhalt.querySelectorAll('[data-ab-akt]')) {
    btn.addEventListener('click', () => _tue(btn.dataset.abAkt, btn, ab, gruppen));
  }
  if (!inhalt.querySelector?.('[data-ga-mehr]')) return;
  _mehr ||= mehrMenue('abMehr', () => schritteFuer(_gezeigt.ab).mehr
    .map(({ akt, text }) => ({ text, tun: () => _tue(akt, null, _gezeigt.ab, _gezeigt.gruppen) })));
  _mehr.einsetzen(inhalt);
}

/** `btn` fehlt nur beim Aufruf aus „Mehr"; dort darf keine Aktion ihren Knopf voraussetzen. */
function _tue(akt, btn, ab, gruppen) {
  switch (akt) {
    case 'dta':        return downloadAbrechnungFile(ab.storage_path, ab.id, 'dta');
    case 'p7m':        return downloadAbrechnungFile(ab.signed_storage_path, ab.id, 'dta');
    case 'enc':        return downloadAbrechnungFile(ab.encrypted_storage_path, ab.id, 'dta', ab.dateiname);
    // Kein Statuswechsel: „heruntergeladen" meint die Nutzdatei. Wer nur
    // den Umschlag holt, hat noch nichts eingereicht.
    case 'auftrag':    return downloadAbrechnungFile(ab.auftragsdatei_path, null, 'begleit', ab.dateiname ? `${ab.dateiname}.AUF` : undefined);
    // Als Datei: storage-api liefert HTML als text/plain aus, im Tab stünde Quelltext mit zerschossenen Umlauten (E6c).
    case 'begleit':    return downloadAbrechnungFile(ab.begleitzettel_path, null, 'begleit', `Begleitzettel_${ab.rechnungsnummer || ab.dateiname || 'Abrechnung'}.html`);
    case 'begleit-neu': return _begleitzettelNeu(btn, ab);
    // Dateinamen sind je Datenannahmestelle nicht eindeutig (mehrere TSOL0003): Rechnungsnummer im Titel (Live-QA 05.10.2026).
    case 'signieren':  return ctx.aktionen?.signieren?.(ab.id, [ab.dateiname, ab.rechnungsnummer].filter(Boolean).join(' \u00b7 '));
    case 'zaa':        return ctx.aktionen?.zaaHochladen?.(ab.id, ab.dateiname);
    case 'fehler':     return ctx.aktionen?.zaaFehler?.(ab.id);
    case 'anleitung':  return ctx.aktionen?.anleitung?.(ab.id);
    case 'versionen':  return zeigeDateiversionen(ctx, ab);
    case 'korrektur':  return _erstelleKorrektur(btn, ab);
    case 'vkz01-ausnahme':    return _vkz01Ausnahme(btn, ab);
    case 'verordnung-status': return ctx.aktionen?.verordnungStatus?.(btn.dataset.id, () => _ladeNeu(ab.id));
    case 'belegnummern-nachtragen': return _trageBelegnummernNach(btn, ab);
    case 'zahlung-erfassen':  return _erfasseZahlung(ab, gruppen);
    case 'absetzung-erfassen': return _erfasseAbsetzung(btn, ab);
    case 'annahme-bestaetigen': return _bestaetigeAnnahme(ab);
  }
}

/** Nach einem Schreibvorgang: Liste und Datei neu. Wer inzwischen eine andere Datei liest, behält sie. */
async function _ladeNeu(id) {
  await ctx.nachDownload?.();
  if (_offeneId === id) await zeigeAbrechnungDetail(id);
}

/** @param {HTMLButtonElement} btn @param {any} ab */
async function _trageBelegnummernNach(btn, ab) {
  if (btn.disabled) return;
  btn.disabled = true;
  try {
    const { data: { session } } = await ctx.supabase.auth.getSession();
    if (!session?.access_token) throw new Error('Nicht angemeldet');
    const res = await fetch(`${ctx.apiBase}/billing/abrechnung/${ab.id}/belegnummern-nachtragen`, {
      method: 'POST', headers: { 'Authorization': 'Bearer ' + session.access_token },
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(json.error || `HTTP ${res.status}`);
    if (json.offen) throw new Error('Die Belegnummer konnte noch nicht gespeichert werden. Bitte später noch einmal versuchen.');
    ctx.showToast?.('Belegnummer nachgetragen ✓');
    await _ladeNeu(ab.id);
  } catch (e) {
    console.error('[abrechnung/belegnummern-nachtragen]', e);
    ctx.showToast?.(e.message || 'Nachtragen fehlgeschlagen.', 'error');
    btn.disabled = false;
  }
}

/** Die Termine eines teilabgesetzten Belegs, wie sie eingereicht wurden. @param {string} zeilenId */
async function _holePositionen(zeilenId) {
  const { data: { session } } = await ctx.supabase.auth.getSession();
  if (!session?.access_token) throw new Error('Nicht angemeldet');
  const res = await fetch(`${ctx.apiBase}/billing/abrechnung/zeile/${zeilenId}/positionen`, { headers: { 'Authorization': 'Bearer ' + session.access_token } });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(json.error || `HTTP ${res.status}`);
  return json;
}

/**
 * Eine eigene Datei mit VKZ 04 für die angehakten abgesetzten Belege.
 * Der Knopf wird VOR dem ersten `await` gesperrt — ein Doppelklick erzeugte
 * sonst zwei Korrekturdateien mit derselben laufenden Datennummer.
 */
async function _begleitzettelNeu(btn, ab) {
  if (btn.disabled) return;
  btn.disabled = true; btn.textContent = 'Wird erzeugt…';
  try {
    await erzeugeBegleitzettel({ supabase: ctx.supabase, apiBase: ctx.apiBase, abrechnungId: ab.id });
    ctx.showToast?.('Begleitzettel gespeichert ✓');
    await _ladeNeu(ab.id);
  } catch (e) {
    ctx.showToast?.(e.message || 'Der Begleitzettel konnte nicht erzeugt werden.', 'error');
    btn.disabled = false; btn.textContent = 'Neu erzeugen';
  }
}

async function _erstelleKorrektur(btn, ab, bestaetigt = {}) {
  if (btn.disabled) return;
  const fehlerEl = document.getElementById('abKorFehler');
  const zeigeFehler = (t) => { if (fehlerEl) { fehlerEl.textContent = t; fehlerEl.style.display = t ? 'block' : 'none'; } };
  zeigeFehler('');

  const zeilenIds = [...document.querySelectorAll('#abDetailContent .ab-kor-check:checked')]
    .map(cb => cb.dataset.id);
  if (!zeilenIds.length) { zeigeFehler('Bitte mindestens einen Beleg auswählen.'); return; }

  const grund = document.getElementById('abKorGrund')?.value.trim() || '';
  const { auswahl, hoehererPreis, fehlt } = leseAuswahl(document.getElementById('abDetailContent'), zeilenIds);
  if (fehlt) { zeigeFehler(fehlt); return; }
  const altText = btn.textContent;
  const ruhe = () => { btn.disabled = false; btn.textContent = altText; };
  btn.disabled = true;
  btn.textContent = 'Wird erstellt…';
  try {
    const { data: { session } } = await ctx.supabase.auth.getSession();
    if (!session?.access_token) throw new Error('Nicht angemeldet');
    const res = await fetch(`${ctx.apiBase}/billing/abrechnung/korrektur`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + session.access_token },
      body: JSON.stringify({ zeilenIds, grund, auswahl, hoehererPreis, ...bestaetigt }),
    });
    const json = await res.json().catch(() => ({}));
    if (json.code === 'ABSETZUNG_BETRAG_BESTAETIGEN') {
      // Alter, nie bestätigter Betrag (Podologie). Eine Rückfrage ist kein Fehler: kein roter Text daneben.
      ctx.showHtmlModal({
        ...betragRueckfrage(json.error),
        html: `<p style="margin:0;font-size:14px;line-height:1.5;">${esc(json.error)}</p>`,
        onConfirm: () => { _erstelleKorrektur(btn, ab, { ...bestaetigt, betragBestaetigt: true }); },
      });
      return ruhe();
    }
    if (json.code === 'AUSWAHL_UNTER_ABSETZUNG') {
      ctx.showHtmlModal({
        title: 'Rest nicht fordern?', confirmText: 'Trotzdem erstellen',
        html: `<p style="margin:0;font-size:14px;line-height:1.5;">${esc(json.error)}</p>`,
        onConfirm: () => { _erstelleKorrektur(btn, ab, { ...bestaetigt, restBestaetigt: true }); },
      });
      return ruhe();
    }
    if (!res.ok) throw new Error(json.error || `HTTP ${res.status}`);

    ctx.showToast?.(altBelegWarnung(json) || `Korrekturrechnung erstellt: ${json.sammelRechnungsnummer} · VKZ 04 ✓`);
    if (json.begleitzettelFehler) ctx.showToast?.(`${BEGLEITZETTEL_FEHLT} In der neuen Datei „Neu erzeugen“ wählen.`, 'error');
    // Die neue Datei steht jetzt oben in der Liste; die alte zeigt ihre Zeilen
    // als „nachgereicht". Beide Hälften neu laden.
    await _ladeNeu(ab.id);
  } catch (e) {
    console.error('[abrechnung/korrektur]', e);
    zeigeFehler(e.message || 'Korrekturrechnung fehlgeschlagen.');
    ruhe();
  }
}

/**
 * Eine einzelne Zeile zurück auf „bereit" (Nr. 21/22) — je Zeile ein eigener
 * Knopf, kein Sammellauf wie bei der Korrekturrechnung.
 */
async function _vkz01Ausnahme(btn, ab) {
  if (btn.disabled) return;
  const fehlerEl = document.getElementById('abVkz01Fehler');
  const zeigeFehler = (t) => { if (fehlerEl) { fehlerEl.textContent = t; fehlerEl.style.display = t ? 'block' : 'none'; } };
  zeigeFehler('');

  const zeilenId = btn.dataset.id;
  const zeile = document.querySelector(`[data-vkz01-zeile="${CSS.escape(zeilenId)}"]`);
  const grund = zeile?.querySelector('.vkz01-grund')?.value || '';
  if (!grund) { zeigeFehler('Bitte den Grund wählen: Urbelege fehlten (Nr. 21) oder Datei abgewiesen (Nr. 22).'); return; }

  const altText = btn.textContent;
  btn.disabled = true;
  btn.textContent = 'Wird gesetzt…';
  try {
    const { data: { session } } = await ctx.supabase.auth.getSession();
    if (!session?.access_token) throw new Error('Nicht angemeldet');
    const res = await fetch(`${ctx.apiBase}/billing/abrechnung/zeile/${zeilenId}/vkz01-ausnahme`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + session.access_token },
      body: JSON.stringify({ grund }),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(json.error || `HTTP ${res.status}`);

    ctx.showToast?.('Verordnung ist wieder „bereit" — für eine neue Erstrechnung (VKZ 01).');
    await _ladeNeu(ab.id);
  } catch (e) {
    console.error('[abrechnung/zeile/vkz01-ausnahme]', e);
    zeigeFehler(e.message || 'Zurücksetzen fehlgeschlagen.');
    btn.disabled = false;
    btn.textContent = altText;
  }
}

/**
 * „Zahlung buchen" (Plan Phase 4, Punkt 1) — Betrag + Datum (Wertstellung)
 * + optional Gesamtrechnung + Notiz, über das bestehende `showHtmlModal`
 * (kein neues Modal-Gerüst). POST /abrechnung/:id/zahlung ist append-only —
 * eine zweite Zahlung überschreibt die erste nicht, sie addiert sich dazu
 * (Trigger `fn_abrechnung_zahlung_status()` summiert serverseitig).
 */
function _erfasseZahlung(ab, gruppen) {
  const heute = alsISODatum(new Date());
  // Der Wert ist die Stelle in der Liste, nicht die Nummer: In alten Dateien heißen mehrere Rechnungen „0".
  const rechnungsOptionen = gruppen.length > 1
    ? `<option value="">Ganze Datei</option>` + gruppen.map((g, i) =>
        `<option value="${i}">Gesamtrechnung ${esc(g.einzel_rechnungsnummer)}${g.karten_ik ? ' · ' + esc(g.karten_ik) : ''}</option>`).join('')
    : '';

  ctx.showHtmlModal({
    title: 'Zahlung buchen',
    confirmText: 'Erfassen',
    html: `
      <div style="display:flex;flex-direction:column;gap:10px;">
        <label style="font-size:12px;color:var(--text-muted);">Betrag (€)
          <input type="number" id="abZahlBetrag" step="0.01" min="0.01" class="form-input" style="width:100%;margin-top:4px;">
        </label>
        <label style="font-size:12px;color:var(--text-muted);">Datum (Wertstellung laut Kontoauszug)
          <input type="date" id="abZahlDatum" class="form-input" value="${heute}" style="width:100%;margin-top:4px;">
        </label>
        ${rechnungsOptionen ? `<label style="font-size:12px;color:var(--text-muted);">Gesamtrechnung (optional)
          <select id="abZahlRechnung" class="form-input" style="width:100%;margin-top:4px;">${rechnungsOptionen}</select>
        </label>` : ''}
        <label style="font-size:12px;color:var(--text-muted);">Notiz (optional)
          <input type="text" id="abZahlNotiz" class="form-input" maxlength="500" style="width:100%;margin-top:4px;">
        </label>
      </div>`,
    afterRender: () => document.getElementById('abZahlBetrag')?.focus(),
    onConfirm: async () => {
      const betragEur = Number(document.getElementById('abZahlBetrag')?.value);
      const datum = document.getElementById('abZahlDatum')?.value || '';
      const wahl = document.getElementById('abZahlRechnung')?.value;
      const rechnung = wahl ? gruppen[Number(wahl)] : null;
      const notiz = document.getElementById('abZahlNotiz')?.value.trim() || null;
      if (!betragEur || betragEur <= 0) { ctx.showToast('Betrag fehlt oder ist 0.', 'error'); return false; }
      if (!datum) { ctx.showToast('Datum fehlt.', 'error'); return false; }
      try {
        const { data: { session } } = await ctx.supabase.auth.getSession();
        if (!session?.access_token) throw new Error('Nicht angemeldet');
        const res = await fetch(`${ctx.apiBase}/billing/abrechnung/${ab.id}/zahlung`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + session.access_token },
          body: JSON.stringify({ betragEur, datum, einzelRechnungsnummer: rechnung?.einzel_rechnungsnummer ?? null, kartenIk: rechnung?.karten_ik, notiz }),
        });
        const json = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(json.error || `HTTP ${res.status}`);
        ctx.showToast(`Zahlung erfasst${json.status === 'paid' ? ' — Datei ist jetzt vollständig bezahlt ✓' : ''}.`);
        await _ladeNeu(ab.id);
      } catch (e) {
        console.error('[abrechnung/zahlung]', e);
        ctx.showToast(e.message || 'Zahlung konnte nicht erfasst werden.', 'error');
        return false;
      }
    },
  });
}

/**
 * Absetzungsbetrag von Hand — aus dem Absetzungsschreiben, Pflichtbegründung
 * (Plan Phase 4, Punkt 2). Ein eigenes Modal statt Inline-Feldern in der
 * Zeile: der Betrag ist eine bewusste, einmalige Eingabe, keine Live-Tabelle.
 */
function _erfasseAbsetzung(btn, ab) {
  const zeilenId = btn.dataset.id;
  ctx.showHtmlModal({
    title: 'Absetzungsbetrag erfassen',
    confirmText: 'Erfassen',
    html: `
      <div style="display:flex;flex-direction:column;gap:10px;">
        <label style="font-size:12px;color:var(--text-muted);">Absetzungsbetrag (€) — aus dem Absetzungsschreiben
          <input type="number" id="abAbsBetrag" step="0.01" min="0.01" value="${esc(btn.dataset.betrag || '')}" aria-describedby="abAbsHilfe" class="form-input" style="width:100%;margin-top:4px;">
        </label>
        ${btn.dataset.kassenanteil ? `<p id="abAbsHilfe" style="margin:0;font-size:12px;color:var(--text-muted);">Kassenanteil dieses Belegs: ${esc(fmtEur(btn.dataset.kassenanteil))}.
          Hat die Kasse nichts bezahlt, ist das der Betrag.</p>` : ''}
        <label style="font-size:12px;color:var(--text-muted);">Begründung (Pflicht)
          <input type="text" id="abAbsGrund" class="form-input" maxlength="500" style="width:100%;margin-top:4px;">
        </label>
      </div>`,
    afterRender: () => document.getElementById('abAbsBetrag')?.focus(),
    onConfirm: async () => {
      const betragEur = Number(document.getElementById('abAbsBetrag')?.value);
      const grund = document.getElementById('abAbsGrund')?.value.trim() || '';
      if (!betragEur || betragEur <= 0) { ctx.showToast('Betrag fehlt oder ist 0.', 'error'); return false; }
      if (grund.length < 3) { ctx.showToast('Begründung erforderlich (mind. 3 Zeichen).', 'error'); return false; }
      try {
        const { data: { session } } = await ctx.supabase.auth.getSession();
        if (!session?.access_token) throw new Error('Nicht angemeldet');
        const res = await fetch(`${ctx.apiBase}/billing/abrechnung/zeile/${zeilenId}/absetzung`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + session.access_token },
          body: JSON.stringify({ betragEur, grund }),
        });
        const json = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(json.error || `HTTP ${res.status}`);
        ctx.showToast('Absetzungsbetrag erfasst.');
        await _ladeNeu(ab.id);
      } catch (e) {
        console.error('[abrechnung/zeile/absetzung]', e);
        ctx.showToast(e.message || 'Absetzungsbetrag konnte nicht erfasst werden.', 'error');
        return false;
      }
    },
  });
}

/**
 * Signierte URL holen und die Datei öffnen.
 *
 * Aus `dashboard.js` mitgezogen (09.09.2026), unverändert bis auf die
 * Abhängigkeiten, die jetzt über `ctx` kommen. Der Statuswechsel
 * `erstellt → heruntergeladen` ist bedingt (`.eq('status','erstellt')`):
 * ein zweiter Download darf eine schon eingereichte Datei nicht zurücksetzen.
 *
 * @param {string} path  Pfad im Bucket `abrechnungen`
 * @param {string|null} abrechnungId  nur für den Statuswechsel
 * @param {'dta'|'begleit'} kind
 * @param {string} [downloadName]  Erzwingt per Content-Disposition einen vom
 *   Storage-Pfad abweichenden lokalen Dateinamen. Für die verschlüsselte
 *   CMS-EnvelopedData-Datei bindend (gkv-302, 22.09.2026): SECON § 3.2.3.1
 *   schreibt für die verschlüsselte Nutzdatei KEINE Dateiendung vor — der zu
 *   übermittelnde Name ist der physikalische Dateiname selbst (`ab.dateiname`,
 *   z. B. "ESOL0001"), kanalunabhängig (Portal/E-Mail/FTP). Der interne
 *   Storage-Pfad bleibt bewusst `*.dta.enc.p7m` (O-131-Kollisionsschutz,
 *   filename.js) — nur der lokale Download-Name muss normgerecht sein.
 */
async function _bestaetigeAnnahme(ab) {
  if (!ab?.id) return;
  // Leer statt „heute“: die Frist läuft ab Eingang, nicht ab dem Klick.
  ctx.showHtmlModal({
    title: 'Annahme bestätigen',
    confirmText: 'Bestätigen',
    html: `
      <label style="font-size:12px;color:var(--text-muted);">Eingang bei der Kasse
        <input type="date" id="abEingangAm" class="form-input" min="${alsBerlinDatum(ab.created_at)}" max="${alsBerlinDatum(new Date())}" aria-describedby="abEingangHinweis" style="width:100%;margin-top:4px;">
      </label>
      <p id="abEingangHinweis" style="font-size:12px;color:var(--text-muted);margin:8px 0 0;">Tag, an dem Daten und Papierunterlagen vollständig bei den Annahmestellen der Kasse vorlagen. Ab dann läuft die Zahlungsfrist von ${ZAHLUNGSFRIST_TAGE} Kalendertagen. Das Datum lässt sich danach nicht mehr ändern.</p>`,
    afterRender: () => document.getElementById('abEingangAm')?.focus(),
    onConfirm: async () => {
      const eingangAm = /** @type {HTMLInputElement | null} */ (document.getElementById('abEingangAm'))?.value || '';
      const fehler = eingangFehler(eingangAm, ab.created_at);
      if (fehler) { ctx.showToast(fehler, 'error'); return false; }
      try {
        const { data: { session } } = await ctx.supabase.auth.getSession();
        if (!session?.access_token) throw new Error('Nicht angemeldet');
        const res = await fetch(`${ctx.apiBase}/billing/abrechnung/${ab.id}/annahme-bestaetigen`, {
          method: 'POST',
          headers: { 'Authorization': 'Bearer ' + session.access_token, 'Content-Type': 'application/json' },
          body: JSON.stringify({ eingangAm }),
        });
        const j = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(j.error || `HTTP ${res.status}`);
        ctx.showToast(`Annahme bestätigt. Zahlung fällig am ${dat(zahlungFaelligAm(eingangAm))}.`, 'success');
        await _ladeNeu(ab.id);
      } catch (e) {
        ctx.showToast(e instanceof Error ? e.message : 'Annahme konnte nicht bestätigt werden.', 'error');
        return false;
      }
    },
  });
}

export async function downloadAbrechnungFile(path, abrechnungId, kind, downloadName) {
  if (!path) return;
  try {
    const { data, error } = await ctx.supabase.storage.from('abrechnungen')
      .createSignedUrl(path, 300, downloadName ? { download: downloadName } : undefined);
    if (error) throw error;
    window.open(data.signedUrl, '_blank');
    if (abrechnungId && kind === 'dta') {
      const { error: stErr } = await ctx.supabase.from('abrechnung')
        .update({ status: 'heruntergeladen' })
        .eq('id', abrechnungId)
        .eq('status', 'erstellt');
      // Der Statuswechsel ist Komfort, kein Muss: schlaegt er fehl (z. B. Zuzahlungsforderung VKZ 03 ist nur ueber das
      // Backend aenderbar), bleibt der Download gueltig — aber nicht mehr still.
      if (stErr) console.warn('[abrechnung/download] Statuswechsel nicht gespeichert:', stErr.message);
      await ctx.nachDownload?.();
      // Offenes Detail neu laden, sonst steht dort weiter „noch nicht heruntergeladen" (Live-QA 05.10.2026).
      if (!stErr && _offeneId === abrechnungId) await zeigeAbrechnungDetail(abrechnungId);
    }
  } catch (e) {
    console.error('[abrechnung/download]', e);
    ctx.showToast?.('Download fehlgeschlagen: ' + e.message, 'error');
  }
}

/**
 * Klick-Handler für den DAS-Guide-Downloadbutton (dashboard.js `dgDownloadBtn`).
 * Aus dashboard.js hierher verlegt (22.09.2026, O-131) — Platzgrund
 * (`tools/check-dashboard-size.sh`), nicht Zuständigkeitsgrund.
 *
 * Für den Versand an die Kasse ist ausschließlich die verschlüsselte Datei
 * zulässig (GGT Anlage 16 SECON, CMS EnvelopedData) — die signierte, aber
 * unverschlüsselte .p7m darf hier nicht als Ersatz durchgehen, sonst schickt
 * der Praxisinhaber unbemerkt die falsche Datei. Lokaler Dateiname MUSS
 * ab.dateiname sein (physikalischer Dateiname ohne Endung, SECON §3.2.3.1,
 * gkv-302 22.09.2026) — nicht der interne Storage-Pfad-Name.
 *
 * @param {object|null} ab  `_dasGuideState.abrechnung`
 */
export async function dasGuideVersandKlick(ab) {
  if (!ab) return;
  if (ab.encrypted_storage_path) {
    // Empfänger am Übermittlungstag prüfen (37b8f51): Block → kein Download, Warnung → Hinweis.
    try {
      const { data: { session } } = await ctx.supabase.auth.getSession();
      if (session?.access_token) await empfaengerVorabPruefen({ apiBase: ctx.apiBase, token: session.access_token, abrechnungId: ab.id, showToast: ctx.showToast });
    } catch (e) {
      return ctx.showToast?.(e.message, 'error');
    }
    return downloadAbrechnungFile(ab.encrypted_storage_path, ab.id, 'dta', ab.dateiname);
  }
  if (ab.signed_storage_path) {
    return ctx.showToast?.(ab.verschluesselung_hinweis
      || 'Verschlüsselung noch nicht abgeschlossen — die Datei ist signiert, aber noch nicht für den Versand verschlüsselt.', 'error');
  }
  ctx.showToast?.('Datei nicht verfügbar — bitte erst signieren.', 'error');
}
