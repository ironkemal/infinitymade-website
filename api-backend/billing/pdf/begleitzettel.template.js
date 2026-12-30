// Begleitzettel HTML template for Urbeleg-Postversand.
//
// Begleitzettel = Papierbeleg, der den unterschriebenen Original-Verordnungen
// beiliegt. Pflicht nach Anlage 4 zu § 302 SGB V.
//
// EINER JE GESAMTRECHNUNG — nicht je Datei (geändert 07.09.2026, Ops #283).
// Eine DTA-Datei kann mehrere Gesamtrechnungen enthalten: je Karten-IK eine.
// Jede davon ist eine eigene Rechnung mit eigener Rechnungsnummer und eigenen
// Summen, also braucht jede ihren eigenen Begleitzettel. Vorher entstand einer
// je Datei, mit der Kostenträger-IK im Feld „IK Krankenkasse" und der
// Sammelrechnungsnummer statt der Einzelrechnungsnummer — drei Felder, die
// nicht zu der Rechnung passten, der sie beilagen.
//
// Ausgeliefert wird EINE HTML-Datei mit einer Seite je Gesamtrechnung
// (`page-break-before`). Der Ausdruck lässt sich blattweise trennen und in die
// jeweiligen Umschläge legen; die Praxis muss nichts zusammensuchen.
//
// ⚠️ Die Adresse der Datenannahmestelle (Verknuepfungsart 02/03) steht hier
// BEWUSST NICHT — Urbelege gehen zur Papierannahmestelle (Verknuepfungsart 09),
// nicht zur Datenannahmestelle, an die die elektronische Datei geht. Beide
// Empfaenger werden getrennt aufgeloest (annahmestelle.js). Die Papierannahmestelle
// erscheint als optionaler dritter Adressblock, wenn sie aufgeloest werden konnte.

import { positionsnummerFuer } from '../codes/fachbereich.js';

/** @type {Record<string, string>} */
const HTML_ESC = {
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
};
/** @param {unknown} s */
const escapeHtml = (s) => String(s ?? '').replace(/[&<>"']/g, c => HTML_ESC[c] ?? c);

/** @param {unknown} n */
const fmtEur = (n) => (n == null ? '' : Number(n).toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })) + ' €';
/** @param {Date | string | null | undefined} d */
const fmtDate = (d) => {
  if (!d) return '';
  const dt = d instanceof Date ? d : new Date(d);
  if (Number.isNaN(dt.getTime())) return '';
  return dt.toLocaleDateString('de-DE');
};

const STYLE = `
  @page { size: A4; margin: 18mm; }
  * { box-sizing: border-box; }
  body { font: 10pt/1.4 'Inter','Segoe UI',sans-serif; color: #1a1a1a; margin: 0; }
  .doc { max-width: 174mm; margin: 0 auto; }
  .blatt + .blatt { page-break-before: always; margin-top: 16mm; }
  header { border-bottom: 2px solid #0a4a7a; padding-bottom: 4mm; margin-bottom: 6mm; }
  header h1 { color: #0a4a7a; font-size: 18pt; margin: 0; }
  header .sub { color: #555; font-size: 9pt; }
  header .zaehler { float: right; font-size: 9pt; color: #0a4a7a; font-weight: 600; }
  .addresses { display: flex; gap: 30mm; margin: 6mm 0; }
  .addresses .box { flex: 1; padding: 3mm; border: 1px solid #cdd5df; border-radius: 3pt; background: #fafbfc; }
  .addresses .label { font-size: 8pt; color: #666; text-transform: uppercase; letter-spacing: .04em; margin-bottom: 2mm; }
  .meta { display: grid; grid-template-columns: 1fr 1fr 1fr 1fr; gap: 4mm; margin: 6mm 0 4mm; font-size: 9pt; }
  .meta .item { padding: 2mm 3mm; background: #f3f6fa; border-radius: 3pt; }
  .meta .label { font-size: 8pt; color: #666; }
  .meta .value { font-weight: 600; font-size: 10pt; }
  table { width: 100%; border-collapse: collapse; font-size: 9pt; }
  th { background: #f3f6fa; text-align: left; padding: 1.5mm 2mm; border-bottom: 2px solid #cdd5df; font-weight: 600; }
  td { padding: 1.5mm 2mm; border-bottom: 1px solid #e6eaef; }
  td.num { text-align: right; font-variant-numeric: tabular-nums; }
  .totals { display: flex; justify-content: space-between; margin-top: 6mm; padding: 4mm; background: #eaf2fb; border-radius: 3pt; font-size: 11pt; }
  .totals .label { color: #444; font-size: 9pt; }
  .totals .value { font-weight: 700; font-variant-numeric: tabular-nums; font-size: 13pt; color: #0a4a7a; }
  .checklist { margin-top: 10mm; padding: 4mm; border: 1px dashed #999; }
  .checklist h3 { margin: 0 0 3mm; font-size: 10pt; }
  .checklist ul { margin: 0; padding-left: 5mm; font-size: 9pt; line-height: 1.6; }
  .signature { margin-top: 14mm; display: flex; gap: 20mm; }
  .signature .line { flex: 1; border-top: 1px solid #1a1a1a; padding-top: 1.5mm; font-size: 8pt; color: #666; }

  /* Screen-only toolbar (hidden in print/PDF output) */
  .no-print {
    position: sticky; top: 0; z-index: 10;
    background: #0a4a7a; color: #fff;
    padding: 10px 16px; margin: -18mm -18mm 8mm;
    display: flex; align-items: center; justify-content: space-between;
    font-family: 'Inter','Segoe UI',sans-serif; font-size: 11pt;
  }
  .no-print .hint { font-size: 9pt; opacity: .9; }
  .no-print button {
    background: #fff; color: #0a4a7a; border: 0;
    padding: 7px 14px; border-radius: 4px; font-weight: 600; cursor: pointer;
    font-size: 11pt;
  }
  .no-print button:hover { background: #e6eaef; }

  @media print {
    body { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
    .no-print { display: none !important; }
  }
`;

const DRUCK_SKRIPT = `
  // Auto-open print dialog once page + fonts are ready.
  // ?autoprint=0 → skip (e.g. when opened from history just to view).
  (function () {
    var params = new URLSearchParams(window.location.search || '');
    if (params.get('autoprint') === '0') return;
    var fire = function () { setTimeout(function () { window.print(); }, 250); };
    if (document.fonts && document.fonts.ready && document.fonts.ready.then) {
      document.fonts.ready.then(fire).catch(fire);
    } else if (document.readyState === 'complete') {
      fire();
    } else {
      window.addEventListener('load', fire, { once: true });
    }
  })();
`;

/**
 * @typedef {{
 *   praxis?: { name?: string, strasse?: string, plz_ort?: string, telefon?: string, ik?: string },
 *   abrechnung?: {
 *     dateiname?: string,
 *     rechnungsnummer?: string,
 *     datum?: Date | string,
 *     abrechnungsmonat?: string,
 *     leistungsbereich?: string,
 *     prescription_count?: number,
 *     total_brutto?: number | string | null,
 *     total_zuzahlung?: number | string | null,
 *     total_netto?: number | string | null,
 *     krankenkasse_name?: string,
 *     krankenkasse_ik?: string,
 *     kostentraeger_name?: string,
 *     kostentraeger_ik?: string,
 *   },
 *   belege?: Array<{
 *     belegnummer?: string,
 *     patient_nachname?: string,
 *     patient_vorname?: string,
 *     patient_name?: string,   // ganzer Name, wenn Vor- und Nachname nicht getrennt vorliegen; geht vor
 *     verordnungsdatum?: Date | string | null,
 *     brutto?: number | string | null,
 *     hat_kva?: boolean,
 *   }>,
 *   blatt?: { nummer: number, von: number } | null,
 *   bereich?: string | null,
 *   papierannahmestelle?: { ik?: string, name?: string, anschrift?: { art?: string, plz?: string, ort?: string, strasse?: string } | null } | null,
 * }} BegleitzettelOpts
 */

/**
 * Ein Blatt = eine Gesamtrechnung.
 *
 * @param {BegleitzettelOpts} opts
 */
function renderBlatt({ praxis = {}, abrechnung = {}, belege = [], blatt = null, bereich = null, papierannahmestelle }) {
  const belegRows = belege.map((b, i) => `
    <tr>
      <td class="num">${i + 1}</td>
      <td>${escapeHtml(b.belegnummer || '')}</td>
      <td>${b.patient_name ? escapeHtml(b.patient_name) : `${escapeHtml(b.patient_nachname || '')}, ${escapeHtml(b.patient_vorname || '')}`}</td>
      <td>${fmtDate(b.verordnungsdatum)}</td>
      <td class="num">${fmtEur(b.brutto)}</td>
    </tr>
  `).join('');

  const zaehler = blatt
    ? `<div class="zaehler">Gesamtrechnung ${blatt.nummer} von ${blatt.von}</div>`
    : '';

  // Dritter Adressblock: nur wenn papierannahmestelle uebergeben wurde.
  // Fehlt die Anschrift, erscheint ein Hinweistext statt einer leeren Box —
  // schweigen waere schlimmer als ein unvollstaendiger Eintrag.
  let papierBlock = '';
  if (papierannahmestelle !== undefined) {
    const pa = papierannahmestelle;
    const ans = pa?.anschrift;
    let anschriftHtml;
    if (ans) {
      anschriftHtml = [
        ans.strasse ? escapeHtml(ans.strasse) + '<br>' : '',
        escapeHtml(ans.plz) + ' ' + escapeHtml(ans.ort),
      ].filter(Boolean).join('');
    } else {
      // Anschrift nicht bekannt — Praxis muss selbst nachfragen.
      anschriftHtml =
        '<em style="color:#b00">Anschrift nicht hinterlegt — bitte bei der Krankenkasse erfragen. ' +
        'Die Urbelege gehen NICHT an die Datenannahmestelle.</em>';
    }
    papierBlock = `
    <div class="box">
      <div class="label">Urbelege senden an (Papierannahmestelle)</div>
      <strong>${escapeHtml(pa?.name || '')}</strong><br>
      IK: ${escapeHtml(pa?.ik || '')}<br>
      ${anschriftHtml}
    </div>`;
  }

  return `
  <section class="blatt">

  <header>
    ${zaehler}
    <h1>Begleitzettel zur Gesamtrechnung</h1>
    <div class="sub">gem. Anlage 4 zur Vereinbarung nach § 302 SGB V — Urbelege zur elektronisch übermittelten Datei</div>
  </header>

  <section class="addresses">
    <div class="box">
      <div class="label">Absender (Leistungserbringer)</div>
      <strong>${escapeHtml(praxis.name || '')}</strong><br>
      ${escapeHtml(praxis.strasse || '')}<br>
      ${escapeHtml(praxis.plz_ort || '')}<br>
      IK: ${escapeHtml(praxis.ik || '')}<br>
      Tel.: ${escapeHtml(praxis.telefon || '')}
    </div>
    <div class="box">
      <div class="label">Rechnungsempfänger (Kostenträger)</div>
      <strong>${escapeHtml(abrechnung.kostentraeger_name || '')}</strong><br>
      IK: ${escapeHtml(abrechnung.kostentraeger_ik || '')}
    </div>${papierBlock}
  </section>

  <div class="meta">
    <div class="item"><div class="label">Dateiname (DTA)</div><div class="value">${escapeHtml(abrechnung.dateiname || '')}</div></div>
    <div class="item"><div class="label">Rechnungsnummer</div><div class="value">${escapeHtml(abrechnung.rechnungsnummer || '')}</div></div>
    <div class="item"><div class="label">Rechnungsdatum</div><div class="value">${fmtDate(abrechnung.datum)}</div></div>
    <div class="item"><div class="label">Abrechnungsmonat</div><div class="value">${escapeHtml(abrechnung.abrechnungsmonat || '')}</div></div>
    <div class="item"><div class="label">Krankenkasse (KV-Karte)</div><div class="value">${escapeHtml(abrechnung.krankenkasse_name || '')}</div></div>
    <div class="item"><div class="label">IK der Krankenkasse (KV-Karte)</div><div class="value">${escapeHtml(abrechnung.krankenkasse_ik || '')}</div></div>
    <div class="item"><div class="label">Leistungsbereich</div><div class="value">${escapeHtml(abrechnung.leistungsbereich || 'B')} (Heilmittel)</div></div>
    <div class="item"><div class="label">Anzahl Belege</div><div class="value">${escapeHtml(String(abrechnung.prescription_count ?? belege.length))}</div></div>
  </div>

  <table>
    <thead>
      <tr>
        <th>#</th>
        <th>Belegnr.</th>
        <th>Versicherter</th>
        <th>Verordnungsdatum</th>
        <th class="num">Brutto</th>
      </tr>
    </thead>
    <tbody>
      ${belegRows}
    </tbody>
  </table>

  <div class="totals">
    <div><div class="label">Brutto gesamt</div><div class="value">${fmtEur(abrechnung.total_brutto)}</div></div>
    <div><div class="label">Zuzahlung gesamt</div><div class="value">${fmtEur(abrechnung.total_zuzahlung)}</div></div>
    <div><div class="label">Rechnungsbetrag (Netto)</div><div class="value">${fmtEur(abrechnung.total_netto)}</div></div>
  </div>

  <div class="checklist">
    <h3>Checkliste — bitte vor dem Versand prüfen</h3>
    <ul>
      <li>Alle ${escapeHtml(String(belege.length))} Original-Verordnungen dieser Gesamtrechnung liegen in der angegebenen Reihenfolge bei.</li>
      <li>Jede Verordnung ist von der/dem Versicherten an jeder Behandlung mit Datum und Unterschrift quittiert.</li>
      <li>Bei Hausbesuch-Pauschalen (${bereich === 'ergo' ? ['X9952', 'X9953'].map((x) => positionsnummerFuer('ergo', x)).join('/') : 'X9922/X9950/X9951'}) ist der Hausbesuchsnachweis beigefügt.</li>
      ${belege.some((b) => b.hat_kva) ? '<li><strong>Kostenvoranschlag / Leistungszusage der Krankenkasse</strong> liegt im Original bei (Schiene nach Kostenvoranschlag).</li>' : ''}
      <li>Verschlüsselte DTA-Datei <strong>${escapeHtml(abrechnung.dateiname || '')}</strong> und Auftragsdatei <strong>${escapeHtml(abrechnung.dateiname ? `${abrechnung.dateiname}.AUF` : '')}</strong> wurden per E-Mail an die Datenannahmestelle übermittelt.</li>
      <li>Belege sind nach Belegnummer aufsteigend sortiert (Rechnungs-/Belegnummern gemäß Tabelle oben).</li>
      <li><strong>Versandhinweis (F11):</strong> Urbelege per <strong>Einwurfeinschreiben</strong> versenden (Nachweis für die 9-Monate-Ausschlussfrist nach Vertrag § 18 Abs. 5 ab Ende des Monats, in dem die Behandlung abgeschlossen wurde).</li>
      ${papierannahmestelle !== undefined
        ? `<li>Diesen Umschlag mit Original-Verordnungen an die <strong>Papierannahmestelle</strong> schicken (s. Adressblock oben) — NICHT an die Datenannahmestelle.</li>`
        : ''}
      ${blatt ? `<li><strong>Dieser Umschlag enthält nur die Belege der Gesamtrechnung ${escapeHtml(abrechnung.rechnungsnummer || '')} (IK ${escapeHtml(abrechnung.krankenkasse_ik || '')}).</strong></li>` : ''}
    </ul>
  </div>

  <div class="signature">
    <div class="line">Datum, Stempel und Unterschrift Leistungserbringer</div>
    <div class="line">Eingang bei der Annahmestelle (intern)</div>
  </div>

  </section>`;
}

/** @param {{ titel: string, blaetter: string[], hinweis: string }} opts */
function huelle({ titel, blaetter, hinweis }) {
  return `<!DOCTYPE html>
<html lang="de">
<head>
<meta charset="utf-8">
<title>${escapeHtml(titel)}</title>
<style>${STYLE}</style>
</head>
<body>
<div class="doc">

  <div class="no-print">
    <div>
      <strong>Begleitzettel</strong>
      <div class="hint">${hinweis}</div>
    </div>
    <button type="button" onclick="window.print()">🖨️ Drucken / PDF speichern</button>
  </div>
${blaetter.join('\n')}

</div>
<script>${DRUCK_SKRIPT}</script>
</body>
</html>`;
}

/**
 * Ein einzelner Begleitzettel (eine Gesamtrechnung).
 * @param {BegleitzettelOpts} opts
 */
export function renderBegleitzettel(opts) {
  return huelle({
    titel:   `Begleitzettel — ${opts?.abrechnung?.dateiname || ''}`,
    blaetter: [renderBlatt(opts)],
    hinweis: 'Im Druckdialog &bdquo;Ziel &rarr; Als PDF speichern&ldquo; wählen und den Urbelegen beilegen.',
  });
}

/**
 * F11: Druckbare Umschlag-Übersichtsliste über alle Gesamtrechnungen einer DTA-Datei
 * („welche Verordnung bekommt welche Rechnungs-/Belegnummer, in welchen Umschlag“).
 *
 * @param {BegleitzettelOpts[]} blaetter
 * @param {string} dateiname
 * @returns {string}
 */
export function renderUmschlagListe(blaetter, dateiname = '') {
  const zeilen = blaetter.map((b, i) => {
    const ab = b.abrechnung || {};
    const papier = b.papierannahmestelle;
    const empfaenger = papier
      ? `${escapeHtml(papier.name || '')} (IK ${escapeHtml(papier.ik || '')})`
      : `${escapeHtml(ab.krankenkasse_name || ab.krankenkasse_ik || '—')}`;
    const belege = Array.isArray(b.belege) ? b.belege : [];
    const belegListe = belege
      .map(el => {
        const patName = el.patient_name || [el.patient_nachname, el.patient_vorname].filter(Boolean).join(', ') || '—';
        return `${escapeHtml(el.belegnummer || '—')} (${escapeHtml(patName)})`;
      })
      .join(', ');
    return `
      <tr>
        <td class="num"><strong>Umschlag ${i + 1} / ${blaetter.length}</strong></td>
        <td class="num">${escapeHtml(ab.rechnungsnummer || '—')}</td>
        <td>${empfaenger}</td>
        <td>${belegListe || '—'}</td>
        <td class="num">${belege.length}</td>
      </tr>`;
  }).join('');

  return `
  <section class="blatt umschlag-uebersicht">
    <header>
      <div>
        <h1>Umschlag- &amp; Belegübersicht (Urbelege)</h1>
        <div class="sub">DTA-Datei ${escapeHtml(dateiname || '—')} · ${blaetter.length} Umschläge (je Gesamtrechnung 1 Umschlag)</div>
      </div>
    </header>
    <div class="meta">
      <div class="item"><div class="label">DTA-Datei</div><div class="value">${escapeHtml(dateiname || '—')}</div></div>
      <div class="item"><div class="label">Umschläge</div><div class="value">${blaetter.length}</div></div>
      <div class="item"><div class="label">Versandart</div><div class="value">Einwurfeinschreiben</div></div>
      <div class="item"><div class="label">Ausschlussfrist</div><div class="value">9 Kalendermonate (§ 18 Abs. 5)</div></div>
    </div>
    <table>
      <thead>
        <tr>
          <th>Umschlag</th>
          <th>Gesamtrechnung</th>
          <th>Papierannahmestelle / Kasse</th>
          <th>Belegnummern &amp; Patienten</th>
          <th class="num">Verordnungen</th>
        </tr>
      </thead>
      <tbody>${zeilen}</tbody>
    </table>
    <div class="checklist">
      <h3>Packhinweis</h3>
      <ul>
        <li>Jede Zeile entspricht genau <strong>einem eigenen Postumschlag</strong> (Begleitzettel + zugehörige Original-Verordnungen nach Belegnummer sortiert).</li>
        <li>Versand per <strong>Einwurfeinschreiben</strong> an die jeweilige Papierannahmestelle dokumentiert den fristgerechten Eingang.</li>
      </ul>
    </div>
  </section>`;
}

/**
 * Mehrere Gesamtrechnungen einer Datei — Umschlag-Übersichtsliste + ein Blatt je Gesamtrechnung.
 * @param {object} opts
 * @param {BegleitzettelOpts[]} [opts.blaetter]  je Eintrag ein renderBlatt()-opts (ohne `blatt`)
 * @param {string} [opts.dateiname]
 */
export function renderBegleitzettelBundle({ blaetter = [], dateiname = '' }) {
  if (blaetter.length === 1) return renderBegleitzettel(blaetter[0]);
  return huelle({
    titel:   `Begleitzettel — ${dateiname} (${blaetter.length} Gesamtrechnungen)`,
    blaetter: [
      ...(blaetter.length > 1 ? [renderUmschlagListe(blaetter, dateiname)] : []),
      ...blaetter.map((b, i) =>
        renderBlatt({ ...b, blatt: { nummer: i + 1, von: blaetter.length } })),
    ],
    hinweis: `${blaetter.length} Gesamtrechnungen — Seite 1 ist die Umschlag-Übersicht; jedes Folgeblatt geh&ouml;rt in einen eigenen Umschlag. ` +
             'Im Druckdialog &bdquo;Ziel &rarr; Als PDF speichern&ldquo; w&auml;hlen.',
  });
}
