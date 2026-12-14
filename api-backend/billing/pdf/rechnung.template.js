// Unified Rechnung HTML template for private/Selbstzahler/Eigenanteil/Sonder/BG invoices.
//
// Produces a print-ready A4 invoice. Browser print-to-PDF or html2pdf.js converts to PDF.
// Heilmittel are KSt-befreit (§ 4 Nr. 14 UStG) → no VAT.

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

// TT.MM.JJJJ mit führenden Nullen (BG-Bezug: der UV-Träger ordnet nach Datum zu).
/** @param {Date | string | null | undefined} d */
const fmtDateLang = (d) => {
  if (!d) return '';
  const dt = d instanceof Date ? d : new Date(d);
  return Number.isNaN(dt.getTime()) ? '' : dt.toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric' });
};

// rechnung_privat trägt den Fachbereich im Titel — der wird übergeben, damit auf
// einer Podologie-Rechnung nicht "Physiotherapeutische Leistungen" steht.
/** @type {Record<string, string>} */
const TYPE_TITLES = {
  rechnung_selbstzahler: 'Rechnung – Selbstzahler',
  rechnung_eigenanteil:  'Rechnung – Eigenanteil',
  rechnung_sonder:       'Rechnung – Sonderkostenträger',
  rechnung_bg:           'Rechnung – Berufsgenossenschaft',
};

const STEUERHINWEIS_STANDARD = 'Gemäß § 4 Nr. 14a UStG sind diese Leistungen von der Umsatzsteuer befreit.';

/**
 * @param {object} opts
 * @param {string} [opts.type]          One of the rechnung_* keys above
 * @param {{ name?: string, strasse?: string, plz_ort?: string, telefon?: string, ik?: string, steuernummer?: string, ust_id?: string, email?: string }} [opts.praxis]
 * @param {{ nachname?: string, vorname?: string, strasse?: string, plz?: string, ort?: string, geburtsdatum?: Date | string | null }} [opts.patient]
 * @param {{ ausstellungsdatum?: Date | string, krankenkasse?: string, arzt?: string }} [opts.verordnung]
 * @param {{ nummer?: string, datum?: Date | string, faelligkeit?: Date | string, kvnr?: string, bg_aktenzeichen?: string, bg?: { traeger_name?: string, traeger_anschrift?: string, unfalltag?: Date | string, aktenzeichen?: string } | null }} [opts.rechnung]
 * @param {Array<{ datum?: Date | string | null, position?: string, bezeichnung?: string, brutto?: number | string | null }>} [opts.sessions]
 * @param {{ brutto?: number | string | null, netto?: number | string | null, mwst?: number | string | null, gesamt?: number | string | null }} [opts.totals]
 * @param {string} [opts.bankverbindung]
 * @param {string} [opts.logoUrl]
 * @param {string} [opts.invoiceFooterText]
 * @param {string | null} [opts.betreff]         Optional, from vorlage content_json.betreff
 * @param {string} [opts.bereichTitel]    Fachbereichs-Bezeichnung für rechnung_privat
 * @param {string | null} [opts.steuerhinweis]  M-32: Einheitlicher Steuerhinweis (Standard § 4 Nr. 14a UStG; leerer String blendet aus)
 */
export function renderRechnung(opts) {
  const {
    type = 'rechnung_privat',
    praxis = {}, patient = {}, verordnung = {}, rechnung = {},
    sessions = [], totals = {}, bankverbindung = '',
    logoUrl = '', invoiceFooterText = '', betreff = null,
    bereichTitel = 'Heilmittelleistungen',
    steuerhinweis = STEUERHINWEIS_STANDARD,
  } = opts;

  const title = TYPE_TITLES[type] || `Rechnung – ${bereichTitel}`;
  const isBg = type === 'rechnung_bg';
  // KHS M2.2 (PE-006 B): bei BG ist der UV-Träger der Rechnungsempfänger; der Patient
  // steht als „Versicherte Person" im Bezug. Keine Diagnose/Kasse/KVNR (legal-de).
  // Ohne Trägerangaben (Altfall) bleibt das alte Verhalten.
  const bg = isBg && rechnung.bg?.traeger_name ? rechnung.bg : null;
  const bgAnschrift = bg ? String(bg.traeger_anschrift || '').split(/\r?\n/).map(z => z.trim()).filter(Boolean) : [];

  // Steuernummer ODER USt-IdNr. genügt (§ 14 Abs. 4 Nr. 2 UStG).
  const steuerLabel = praxis.steuernummer ? 'Steuer-Nr.' : 'USt-IdNr.';
  const steuerWert = praxis.steuernummer || praxis.ust_id || '';

  const sessionRows = sessions.map(s => `
    <tr>
      <td>${fmtDate(s.datum)}</td>
      <td>${escapeHtml(s.position || '')}</td>
      <td>${escapeHtml(s.bezeichnung || '')}</td>
      <td class="num">${fmtEur(s.brutto)}</td>
    </tr>
  `).join('');

  return `<!DOCTYPE html>
<html lang="de">
<head>
<meta charset="utf-8">
<title>${escapeHtml(title)} — ${escapeHtml(rechnung.nummer || '')}</title>
<style>
  @page { size: A4; margin: 20mm 18mm; }
  * { box-sizing: border-box; }
  body { font: 11pt/1.4 'Inter','Segoe UI',sans-serif; color: #1a1a1a; margin: 0; }
  .doc { max-width: 174mm; margin: 0 auto; }
  header { display: flex; justify-content: space-between; border-bottom: 2px solid #0a4a7a; padding-bottom: 6mm; }
  header .praxis { font-size: 9pt; }
  header h1 { color: #0a4a7a; font-size: 15pt; margin: 0 0 2mm 0; text-align: right; }
  .addresses { display: flex; gap: 30mm; margin: 12mm 0 8mm; }
  .addresses .box { flex: 1; }
  .addresses .label { font-size: 8pt; color: #666; text-transform: uppercase; letter-spacing: .04em; margin-bottom: 2mm; }
  .invoice-meta { display: grid; grid-template-columns: 1fr 1fr; gap: 4mm 10mm; font-size: 9pt; margin-bottom: 6mm; }
  .invoice-meta dt { color: #666; }
  .invoice-meta dd { margin: 0; font-weight: 500; }
  table.sessions { width: 100%; border-collapse: collapse; margin: 6mm 0; font-size: 10pt; }
  table.sessions th { background: #f3f6fa; text-align: left; padding: 2mm 3mm; border-bottom: 2px solid #cdd5df; font-weight: 600; font-size: 9pt; }
  table.sessions td { padding: 2mm 3mm; border-bottom: 1px solid #e6eaef; }
  table.sessions td.num { text-align: right; font-variant-numeric: tabular-nums; }
  .totals { margin-left: auto; width: 80mm; font-size: 10pt; }
  .totals .row { display: flex; justify-content: space-between; padding: 1.5mm 0; }
  .totals .row.sum { border-top: 2px solid #0a4a7a; margin-top: 2mm; padding-top: 3mm; font-weight: 700; font-size: 12pt; }
  .totals .label { color: #444; }
  .totals .num { font-variant-numeric: tabular-nums; }
  .betreff-box { background: #f3f6fa; border-left: 3px solid #0a4a7a; padding: 3mm 4mm; margin: 8mm 0; font-size: 9pt; }
  .mwst-hinweis { font-size: 8pt; color: #666; margin-top: 4mm; }
  footer { margin-top: 14mm; padding-top: 4mm; border-top: 1px solid #cdd5df; font-size: 8pt; color: #666; display: grid; grid-template-columns: 1fr 1fr 1fr; gap: 6mm; }
  @media print { body { -webkit-print-color-adjust: exact; print-color-adjust: exact; } }
</style>
</head>
<body>
<div class="doc">

  <header>
    <div class="praxis">
      ${logoUrl ? `<img src="${logoUrl}" alt="Logo" style="max-height:50px;max-width:160px;display:block;margin-bottom:6px;" />` : ''}
      <strong>${escapeHtml(praxis.name || '')}</strong><br>
      ${escapeHtml(praxis.strasse || '')}<br>
      ${escapeHtml(praxis.plz_ort || '')}<br>
      Tel.: ${escapeHtml(praxis.telefon || '')}<br>
      IK: ${escapeHtml(praxis.ik || '')}
    </div>
    <div style="text-align:right">
      <h1>${escapeHtml(title)}</h1>
    </div>
  </header>

  <section class="addresses">
    <div class="box">
      <div class="label">Rechnungsempfänger</div>
      ${bg
        ? `<strong>${escapeHtml(bg.traeger_name)}</strong>${bgAnschrift.map(z => `<br>${escapeHtml(z)}`).join('')}`
        : `<strong>${escapeHtml(patient.vorname || '')} ${escapeHtml(patient.nachname || '')}</strong><br>
      ${escapeHtml(patient.strasse || '')}<br>
      ${escapeHtml(patient.plz || '')} ${escapeHtml(patient.ort || '')}`}
    </div>
    <div class="box">
      <dl class="invoice-meta">
        <dt>Rechnungsnummer</dt><dd>${escapeHtml(rechnung.nummer || '')}</dd>
        <dt>Rechnungsdatum</dt><dd>${fmtDate(rechnung.datum)}</dd>
        <dt>Fällig am</dt><dd>${fmtDate(rechnung.faelligkeit)}</dd>
        ${bg
          ? `<dt>Versicherte Person</dt><dd>${escapeHtml([patient.vorname, patient.nachname].filter(Boolean).join(' '))}${patient.geburtsdatum ? ` (geb. ${fmtDateLang(patient.geburtsdatum)})` : ''}</dd>
        ${bg.unfalltag ? `<dt>Unfalltag</dt><dd>${fmtDateLang(bg.unfalltag)}</dd>` : ''}
        ${bg.aktenzeichen ? `<dt>Aktenzeichen</dt><dd>${escapeHtml(bg.aktenzeichen)}</dd>` : ''}
        <dt>Verordnung vom</dt><dd>${fmtDate(verordnung.ausstellungsdatum)}</dd>`
          : `${isBg
            ? `<dt>BG-Aktenzeichen</dt><dd>${escapeHtml(rechnung.bg_aktenzeichen || '—')}</dd>`
            : `<dt>Patient KVNR</dt><dd>${escapeHtml(rechnung.kvnr || rechnung.kvnr || '—')}</dd>`
          }
        <dt>Krankenkasse</dt><dd>${escapeHtml(verordnung.krankenkasse || '—')}</dd>
        <dt>Verordnung vom</dt><dd>${fmtDate(verordnung.ausstellungsdatum)}</dd>`}
      </dl>
    </div>
  </section>

  <table class="sessions">
    <thead>
      <tr>
        <th>Datum</th>
        <th>Pos.-Nr.</th>
        <th>Leistung</th>
        <th class="num">Betrag</th>
      </tr>
    </thead>
    <tbody>
      ${sessionRows}
    </tbody>
  </table>

  <div class="totals">
    <div class="row"><span class="label">Nettobetrag</span><span class="num">${fmtEur(totals.netto ?? totals.brutto)}</span></div>
    <div class="row sum"><span>Gesamtbetrag</span><span class="num">${fmtEur(totals.gesamt ?? totals.brutto)}</span></div>
  </div>
  ${steuerhinweis ? `<p class="mwst-hinweis">${escapeHtml(steuerhinweis)}</p>` : ''}

  ${betreff ? `<div class="betreff-box"><strong>Betreff:</strong> ${escapeHtml(betreff)}</div>` : ''}

  <footer>
    ${invoiceFooterText
      ? `<div style="grid-column:1/-1;font-size:8pt;color:#555;">${escapeHtml(invoiceFooterText).replace(/\n/g, '<br>')}</div>`
      : `<div>
      <strong>${escapeHtml(praxis.name || '')}</strong><br>
      ${steuerWert ? `${steuerLabel}: ${escapeHtml(steuerWert)}<br>` : ''}
      E-Mail: ${escapeHtml(praxis.email || '')}
    </div>
    ${bankverbindung ? `<div>
      <strong>Bankverbindung</strong><br>
      ${escapeHtml(bankverbindung).replace(/\n/g, '<br>')}
    </div>` : ''}
    <div>
      <strong>Zahlungsweise</strong><br>
      Bitte überweisen Sie den Betrag bis zum
      <strong>${fmtDate(rechnung.faelligkeit)}</strong> unter Angabe der
      Rechnungsnummer <strong>${escapeHtml(rechnung.nummer || '')}</strong>.
    </div>`}
  </footer>

</div>
</body>
</html>`;
}
