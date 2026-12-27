// RZG-Quittung HTML template — Rezeptgebühren-Quittung.
//
// Confirms receipt of Zuzahlung for a single Rezept.
// Rendered as A4 but content fits upper ~A5 half so it can be cut and handed to patient.

/** @type {Record<string, string>} */
const HTML_ENTITIES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
/** @param {unknown} s */
const escapeHtml = (s) => String(s ?? '').replace(/[&<>"']/g, c => HTML_ENTITIES[c] || c);

/** @param {unknown} n */
const fmtEur = (n) => (n == null ? '' : Number(n).toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })) + ' €';
/** @param {unknown} d */
const fmtDate = (d) => {
  if (!d) return '';
  const dt = d instanceof Date ? d : new Date(String(d));
  if (Number.isNaN(dt.getTime())) return '';
  return dt.toLocaleDateString('de-DE');
};

/**
 * @param {object} opts
 * @param {{ name?: string|null, strasse?: string|null, plz_ort?: string|null, telefon?: string|null, ik?: string|null, steuernummer?: string|null, email?: string|null }} [opts.praxis]
 * @param {{ nachname?: string|null, vorname?: string|null, kvnr?: string|null }} [opts.patient]
 * @param {{ ausstellungsdatum?: string|Date|null, krankenkasse?: string|null }} [opts.verordnung]
 * @param {{ nummer?: string|null, datum?: string|Date|null }} [opts.rechnung]
 * @param {Array<{ datum?: string|Date|null, position?: string|null, bezeichnung?: string|null, zuzahlung?: number|null, geplant?: boolean, altsystem?: boolean }>} [opts.sessions]
 * @param {{ gesZuzahlung?: number|string|null, pauschZuzahlung?: number|string|null, anpassung?: number }} [opts.totals]
 * @param {{ erhalten: number, bereitsGezahlt?: number, teilzahlung?: boolean } | null} [opts.zahlung]
 *   was wirklich eingegangen ist (zuzahlung/quittung-betrag.js); ohne Angabe der fällige Betrag
 * @param {string|null} [opts.logoUrl]
 * @param {string|null} [opts.invoiceFooterText]
 * @param {string|null} [opts.unterschriftLabel]   From vorlage content_json.unterschrift_label
 * @param {string|null} [opts.fusszeile]           From vorlage content_json.fusszeile
 */
export function renderRzgQuittung(opts) {
  const {
    praxis = {}, patient = {}, verordnung = {}, rechnung = {},
    sessions = [], totals = {},
    logoUrl = '', invoiceFooterText = '',
    unterschriftLabel = null, fusszeile = null, zahlung = null,
  } = opts;

  const signLabel = unterschriftLabel || 'Unterschrift Praxisinhaber/in';
  const footerText = fusszeile || invoiceFooterText || '';

  // Auf diesem Beleg darf ausschliesslich der Anteil des Patienten stehen —
  // niemals der Gesamtbetrag der Behandlung und niemals der Kassenanteil.
  // Der frühere Rückfall `totals.gesZuzahlung ?? totals.gesamt ?? 0` tat genau
  // das Gegenteil: fehlte gesZuzahlung, druckte die Quittung den vollen
  // Behandlungsbetrag als "erhaltenen Betrag". Der Patient las daraus, es sei
  // ihm mehr abgenommen worden als vereinbart (Beta-2, 12.08.2026).
  // Lieber laut scheitern als dem Patienten ein falsches Papier mitgeben.
  const faellig = Number(totals.gesZuzahlung);
  if (!Number.isFinite(faellig)) {
    throw new Error('RZG-Quittung: totals.gesZuzahlung fehlt oder ist keine Zahl — Quittung wird nicht erzeugt.');
  }

  const erhaltenerBetrag = zahlung ? Number(zahlung.erhalten) : faellig;

  // Die Zeilen ergeben zusammen den erhaltenen Betrag. Bis 24.12.2026 fehlte die Pauschale: die Zeilen
  // ergaben 59,30 €, darunter standen 74,30 €. Gerechnet in Cent, damit kein Rundungsrest als Zeile erscheint.
  const cent = (/** @type {unknown} */ n) => Math.round((Number(n) || 0) * 100);
  const zusatz = /** @type {Array<[string, number]>} */ ([
    ['Je Verordnungsblatt (§ 61 SGB V)', cent(totals.pauschZuzahlung)],
    ['Korrektur der Zuzahlung', cent(totals.anpassung)],
    ['Bereits früher gezahlt oder verrechnet', -cent(zahlung?.bereitsGezahlt)],
  ]).filter(([, betrag]) => betrag);
  const summe = sessions.reduce((a, s) => a + cent(s.zuzahlung), 0) + zusatz.reduce((a, [, betrag]) => a + betrag, 0);
  const rest = cent(erhaltenerBetrag) - summe;
  if (rest) zusatz.push([rest < 0 ? 'Noch nicht gezahlt' : 'Mehr gezahlt als fällig', rest]);
  const zusatzRows = zusatz.map(([text, betrag]) => `
    <tr>
      <td></td>
      <td></td>
      <td>${escapeHtml(text)}</td>
      <td class="num">${fmtEur(betrag / 100)}</td>
    </tr>
  `).join('');

  const sessionRows = sessions.map(s => `
    <tr>
      <td>${s.geplant ? 'verordnet' : s.altsystem ? 'früher erbracht' : fmtDate(s.datum)}</td>
      <td>${escapeHtml(s.position || '')}</td>
      <td>${escapeHtml(s.bezeichnung || '')}</td>
      <td class="num">${fmtEur(s.zuzahlung)}</td>
    </tr>
  `).join('');

  return `<!DOCTYPE html>
<html lang="de">
<head>
<meta charset="utf-8">
<title>RZG-Quittung — ${escapeHtml(rechnung.nummer || '')}</title>
<style>
  @page { size: A4; margin: 20mm 18mm; }
  * { box-sizing: border-box; }
  body { font: 11pt/1.4 'Inter','Segoe UI',sans-serif; color: #1a1a1a; margin: 0; }
  .doc { max-width: 174mm; margin: 0 auto; }
  /* Upper A5-like card with dashed cut line below */
  .card { border: 1px solid #cdd5df; border-radius: 4pt; padding: 8mm; margin-bottom: 6mm; }
  .cut-line { border-top: 1px dashed #aaa; margin: 6mm 0; text-align: center; font-size: 7pt; color: #999; }
  header { display: flex; justify-content: space-between; align-items: flex-start; border-bottom: 2px solid #0a4a7a; padding-bottom: 4mm; margin-bottom: 5mm; }
  header .praxis { font-size: 9pt; }
  header h1 { color: #0a4a7a; font-size: 14pt; margin: 0; text-align: right; }
  .confirm-banner { background: #eef4fb; border: 1px solid #b3cde8; border-radius: 3pt; padding: 3mm 4mm; margin-bottom: 5mm; font-size: 10pt; color: #0a4a7a; font-weight: 600; }
  .meta-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 2mm 8mm; font-size: 9pt; margin-bottom: 5mm; }
  .meta-grid dt { color: #666; }
  .meta-grid dd { margin: 0; font-weight: 500; }
  table.sessions { width: 100%; border-collapse: collapse; margin: 4mm 0; font-size: 9.5pt; }
  table.sessions th { background: #f3f6fa; text-align: left; padding: 1.5mm 2.5mm; border-bottom: 2px solid #cdd5df; font-weight: 600; font-size: 8.5pt; }
  table.sessions td { padding: 1.5mm 2.5mm; border-bottom: 1px solid #e6eaef; }
  table.sessions td.num { text-align: right; font-variant-numeric: tabular-nums; }
  .total-row { display: flex; justify-content: flex-end; gap: 12mm; font-size: 11pt; font-weight: 700; margin-top: 3mm; }
  .total-row .label { color: #444; }
  .sign-area { display: flex; gap: 20mm; margin-top: 8mm; }
  .sign-box { flex: 1; }
  .sign-line { border-bottom: 1px solid #333; margin-bottom: 2mm; height: 10mm; }
  .sign-label { font-size: 8pt; color: #666; }
  footer { margin-top: 6mm; padding-top: 3mm; border-top: 1px solid #cdd5df; font-size: 7.5pt; color: #666; }
  @media print { body { -webkit-print-color-adjust: exact; print-color-adjust: exact; } }
</style>
</head>
<body>
<div class="doc">
<div class="card">

  <header>
    <div class="praxis">
      ${logoUrl ? `<img src="${logoUrl}" alt="Logo" style="max-height:40px;max-width:130px;display:block;margin-bottom:4px;" />` : ''}
      <strong>${escapeHtml(praxis.name || '')}</strong><br>
      ${escapeHtml(praxis.strasse || '')}<br>
      ${escapeHtml(praxis.plz_ort || '')}<br>
      IK: ${escapeHtml(praxis.ik || '')}
    </div>
    <div style="text-align:right">
      <h1>Quittung</h1>
      <div style="font-size:8pt;color:#666;">Zuzahlung nach § 32 Abs. 2 und § 61 SGB V</div>
    </div>
  </header>

  <div class="confirm-banner">${zahlung?.teilzahlung ? 'Empfang einer Teilzahlung bestätigt' : 'Empfang der Zuzahlung bestätigt'}</div>

  <dl class="meta-grid">
    <dt>Patient</dt><dd>${escapeHtml(patient.vorname || '')} ${escapeHtml(patient.nachname || '')}</dd>
    <dt>KVNR</dt><dd>${escapeHtml(patient.kvnr || '—')}</dd>
    <dt>Krankenkasse</dt><dd>${escapeHtml(verordnung.krankenkasse || '—')}</dd>
    <dt>Verordnung vom</dt><dd>${fmtDate(verordnung.ausstellungsdatum)}</dd>
    <dt>Quittungsnummer</dt><dd>${escapeHtml(rechnung.nummer || '')}</dd>
    <dt>Datum</dt><dd>${fmtDate(rechnung.datum)}</dd>
  </dl>

  <table class="sessions">
    <thead>
      <tr>
        <th>Datum</th>
        <th>Pos.-Nr.</th>
        <th>Leistung</th>
        <th class="num">Zuzahlung</th>
      </tr>
    </thead>
    <tbody>
      ${sessionRows}
      ${zusatzRows}
    </tbody>
  </table>

  <div class="total-row">
    <span class="label">Erhaltener Betrag:</span>
    <span>${fmtEur(erhaltenerBetrag)}</span>
  </div>

  <div class="sign-area">
    <div class="sign-box">
      <div class="sign-line"></div>
      <div class="sign-label">Datum, ${escapeHtml(signLabel)}</div>
    </div>
    <div class="sign-box">
      <div class="sign-line"></div>
      <div class="sign-label">Datum, Unterschrift Patient/in</div>
    </div>
  </div>

  ${footerText ? `<footer>${escapeHtml(footerText).replace(/\n/g, '<br>')}</footer>` : ''}

</div>
<div class="cut-line">✂ &nbsp; Hier trennen &nbsp; ✂</div>
</div>
</body>
</html>`;
}
