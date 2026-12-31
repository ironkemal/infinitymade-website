// Rechnung an den Patienten als PDF — für den Mailversand (P1, K9, 31.10.2026).
//
// Der Bildschirm druckt die Rechnung aus dem DOM (module/rechnung-ansicht.js +
// module/rechnung-druck.js). Ein Mailanhang braucht ein PDF, das auf dem Server
// entsteht — deshalb hier dieselben Regeln, aus der eingefrorenen Rechnung:
//   - Aussteller/Empfänger aus aussteller_snapshot / empfaenger_snapshot (0075),
//     Akte/Profil nur als Rückfall für Altbelege.
//   - Kassenanteil > 0 → keine Einzelpreise, keine Zwischensumme (rechnung-druck.js).
//   - Steueraufschlüsselung nur aus tax_summary, Steuerhinweis aus steuerhinweis_text.
//   - BG: keine Diagnose auf der Rechnung (legal-de 05.10.2026).
// Mit `passwort` AES-256 (LEGAL_DECISIONS 2026-10-31), sonst offen (Vorschau).

import crypto from 'node:crypto';
import PDFDocument from 'pdfkit';
import { heilmittelText } from '../billing/codes/fachbereich.js';

/**
 * @typedef {{
 *   title?: unknown,
 *   unit_price?: unknown,
 *   netto_einzelpreis?: unknown,
 *   quantity?: unknown,
 *   ust_satz?: unknown,
 *   leistungsdatum?: string | null,
 *   leistungsdaten?: string[] | null,
 * }} RechnungLineItemInput
 *
 * @typedef {{
 *   title: string,
 *   unit_price: number,
 *   netto_einzelpreis?: number,
 *   quantity: number,
 *   ust_satz?: unknown,
 *   leistungsdaten?: string[],
 * }} RechnungLineSummary
 *
 * @typedef {{
 *   art?: string,
 *   empfaenger?: Array<string | null | undefined>,
 *   bezug?: Array<string | null | undefined>,
 *   name?: string | null,
 *   strasse?: string | null,
 *   plzOrt?: string | null,
 *   geburtsdatum?: string | null,
 *   krankenkasse?: string | null,
 *   versichertennummer?: string | null,
 *   leistung?: string | null,
 *   diagnose?: boolean | null,
 *   hinweis?: string | null,
 * }} RechnungEmpfaengerSnapshot
 *
 * @typedef {{
 *   name?: string | null,
 *   inhaber?: string | null,
 *   strasse?: string | null,
 *   plzOrt?: string | null,
 *   telefon?: string | null,
 *   email?: string | null,
 *   ik?: string | null,
 *   bank?: { name?: string | null, iban?: string | null, bic?: string | null } | null,
 * }} RechnungAusstellerSnapshot
 *
 * @typedef {{
 *   satz?: number | string | null,
 *   netto?: number | string | null,
 *   steuer?: number | string | null,
 * }} RechnungTaxSummaryEntry
 *
 * @typedef {{
 *   business_name?: string | null,
 *   owner_first_name?: string | null,
 *   owner_last_name?: string | null,
 *   street?: string | null,
 *   house_number?: string | null,
 *   zip?: string | null,
 *   plz?: string | null,
 *   city?: string | null,
 *   phone?: string | null,
 *   email?: string | null,
 *   ik_number?: string | null,
 *   tax_exempt_note?: string | null,
 *   steuernummer?: string | null,
 *   ust_id?: string | null,
 *   invoice_footer_text?: string | null,
 * }} RechnungProfilInput
 *
 * @typedef {{
 *   first_name?: string | null,
 *   last_name?: string | null,
 *   title?: string | null,
 *   street?: string | null,
 *   plz?: string | null,
 *   city?: string | null,
 *   geburtsdatum?: string | null,
 * }} RechnungPatientInput
 *
 * @typedef {{
 *   heilmittel?: string | null,
 *   icd10?: string | null,
 *   diagnosegruppe?: string | null,
 *   ausstellungsdatum?: string | null,
 * }} RechnungRxInput
 *
 * @typedef {{
 *   invoice_number?: string | null,
 *   storno_von?: string | null,
 *   issued_at?: string | null,
 *   faellig_am?: string | null,
 *   status?: string | null,
 *   payment_status?: string | null,
 *   created_at?: string | null,
 *   leistung_von?: string | null,
 *   leistung_bis?: string | null,
 *   invoice_type?: string | null,
 *   empfaenger_snapshot?: RechnungEmpfaengerSnapshot | null,
 *   aussteller_snapshot?: RechnungAusstellerSnapshot | null,
 *   kassenzuzahlung?: number | string | null,
 *   line_items?: RechnungLineItemInput[] | null,
 *   subtotal?: number | string | null,
 *   eigenanteil_eur?: number | string | null,
 *   eigenanteil_pct?: number | string | null,
 *   tax_summary?: RechnungTaxSummaryEntry[] | null,
 *   steuer_gesamt?: number | string | null,
 *   total_patient?: number | string | null,
 *   notes?: string | null,
 *   steuerhinweis_text?: string | null,
 *   steuernummer_snapshot?: string | null,
 *   ust_id_snapshot?: string | null,
 * }} RechnungPdfInput
 */

/** @param {unknown} v */
const t = (v) => (v == null ? '' : String(v).trim());
/** @param {unknown} n */
const eur = (n) => `${(Number(n) || 0).toFixed(2).replace('.', ',')} €`;
/** @param {unknown} iso */
function datumDE(iso) {
  if (!iso) return '';
  const s = String(iso).slice(0, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(s) ? s.split('-').reverse().join('.') : s;
}

/**
 * Zahlungsziel (0194), derselbe Satz wie im Ausdruck (module/rechnung-ansicht.js). Leer, wenn keines gespeichert oder schon bezahlt ist.
 * @param {{ faellig_am?: string | null, status?: string | null, payment_status?: string | null }} inv
 */
export function zahlungszielSatz(inv) {
  if (!inv.faellig_am || inv.status === 'paid' || inv.payment_status === 'paid') return '';
  return `Zahlbar ohne Abzug bis zum ${datumDE(inv.faellig_am)} unter Angabe der Rechnungsnummer.`;
}

/**
 * Wie aggregateInvLines (module/rechnung-editor.js): gleiche Leistung + Preis = eine Zeile.
 * @param {RechnungLineItemInput[] | null | undefined} lines
 * @returns {RechnungLineSummary[]}
 */
export function zeilenZusammenfassen(lines) {
  /** @type {Map<string, RechnungLineSummary>} */
  const groups = new Map();
  for (const l of lines || []) {
    const title = t(l.title);
    const price = parseFloat(String(l.unit_price ?? '')) || 0;
    const netto = l.netto_einzelpreis == null ? undefined : Number(l.netto_einzelpreis);
    const key = JSON.stringify([title, price, netto, l.ust_satz]);
    let entry = groups.get(key);
    if (!entry) {
      entry = { title, unit_price: price, quantity: 0, ust_satz: l.ust_satz, ...(netto == null ? {} : { netto_einzelpreis: netto }) };
      groups.set(key, entry);
    }
    entry.quantity += parseFloat(String(l.quantity ?? '')) || 1;
    // Podologie führt einen Tag je Zeile (`leistungsdatum`), die übrigen Bereiche eine Liste.
    const tage = l.leistungsdaten?.length ? l.leistungsdaten : l.leistungsdatum ? [l.leistungsdatum] : [];
    if (tage.length) entry.leistungsdaten = [...new Set([...(entry.leistungsdaten || []), ...tage])].sort();
  }
  return [...groups.values()];
}

/**
 * Wie summenAnzeige (module/rechnung-summen.js).
 * @param {string | null | undefined} typ
 */
export function summenLabel(typ) {
  if (typ === 'bg') return { eigen: false, kasse: false, label: 'Rechnungsbetrag (zahlbar durch den Unfallversicherungsträger)' };
  if (typ === 'privat' || typ === 'selbstzahler') return { eigen: false, kasse: false, label: 'Rechnungsbetrag' };
  return { eigen: true, kasse: true, label: 'Zu zahlen (Patient)' };
}

/**
 * Rückfall für Altbelege ohne aussteller_snapshot.
 * @param {RechnungProfilInput} [p]
 * @returns {RechnungAusstellerSnapshot}
 */
function ausstellerAusProfil(p = {}) {
  return {
    name: p.business_name || '',
    inhaber: [p.owner_first_name, p.owner_last_name].filter(Boolean).join(' '),
    strasse: [p.street, p.house_number].filter(Boolean).join(' '),
    plzOrt: [p.zip || p.plz, p.city].filter(Boolean).join(' '),
    telefon: p.phone || '', email: p.email || '', ik: p.ik_number || '',
  };
}

/**
 * „März 2027“ oder „März 2027 – April 2027“. Spiegel: module/rechnungsempfaenger.js.
 * @param {string | null | undefined} von @param {string | null | undefined} bis
 */
export function monate(von, bis) {
  const m = (/** @type {unknown} */ iso) => {
    const s = t(iso), d = s.length > 10 ? new Date(s) : new Date(`${s}T12:00:00Z`);
    return s && !Number.isNaN(d.getTime()) ? d.toLocaleDateString('de-DE', { month: 'long', year: 'numeric', timeZone: 'Europe/Berlin' }) : '';
  };
  const a = m(von), b = m(bis);
  return !b || a === b ? a : `${a} – ${b}`;
}

/**
 * Rechnung, wie der Empfänger sie sehen darf: Firma nur allgemeine Leistung, Anzahl, Betrag; kein Freitext (0211).
 * Spiegel: module/rechnungsempfaenger.js.
 * @param {RechnungPdfInput} inv
 * @returns {RechnungPdfInput}
 */
export function druckfassung(inv) {
  const emp = inv.empfaenger_snapshot, leistung = emp?.art === 'dritter' ? emp.leistung : null;
  return leistung ? { ...inv, notes: null, line_items: (inv.line_items || []).map((z) => ({
    title: leistung, unit_price: z.unit_price, quantity: z.quantity, ust_satz: z.ust_satz,
    ...(z.netto_einzelpreis == null ? {} : { netto_einzelpreis: z.netto_einzelpreis }),
  })) } : inv;
}

/**
 * Empfängerzeilen — Snapshot vor Akte (§ 147 Abs. 2 Nr. 1 AO).
 * @param {RechnungPdfInput} inv
 * @param {RechnungPatientInput | null | undefined} [patient]
 * @returns {string[]}
 */
export function empfaengerZeilen(inv, patient) {
  const emp = inv.empfaenger_snapshot;
  if (emp?.art === 'dritter') return [emp.name, emp.strasse, emp.plzOrt, '', ...(emp.bezug || [])].map((z) => z ?? '');
  // Unbekannte Art: nie still auf den Patienten ausweichen.
  if (emp?.art && !['bg', 'patient'].includes(emp.art)) throw new Error(`Unbekannte Empfängerart ${emp.art}`);
  if (emp?.art === 'bg') return [...(emp.empfaenger || []), '', ...(emp.bezug || [])].map((z) => z ?? '');
  if (emp?.art === 'patient' && emp.name) {
    return /** @type {string[]} */ ([emp.name, emp.strasse, emp.plzOrt, emp.geburtsdatum && `Geboren: ${datumDE(emp.geburtsdatum)}`,
      emp.krankenkasse && `Krankenkasse: ${emp.krankenkasse}`, emp.versichertennummer && `Versichertennr.: ${emp.versichertennummer}`].filter(Boolean));
  }
  if (!patient) return [];
  const name = [patient.first_name, patient.last_name].filter(Boolean).join(' ') || patient.title || '';
  return /** @type {string[]} */ ([name, patient.street, [patient.plz, patient.city].filter(Boolean).join(' '),
    patient.geburtsdatum && `Geboren: ${datumDE(patient.geburtsdatum)}`].filter(Boolean));
}

/**
 * @param {{inv: RechnungPdfInput, original?: { invoice_number?: string | null, issued_at?: string | null } | null, patient?: RechnungPatientInput | null, rx?: RechnungRxInput | null, profil?: RechnungProfilInput}} daten
 * @param {{passwort?:string|null}} [opt]
 * @returns {Promise<Buffer>}
 */
export function erzeugeRechnungPdf({ inv: roh, original = null, patient = null, rx = null, profil = {} }, { passwort = null } = {}) {
  const inv = druckfassung(roh);
  const dritter = inv.empfaenger_snapshot?.art === 'dritter' ? inv.empfaenger_snapshot : null;
  const opts = { size: 'A4', margins: { top: 56, bottom: 56, left: 62, right: 62 }, info: { Title: 'Rechnung' } };
  if (passwort) {
    Object.assign(opts, {
      userPassword: passwort,
      ownerPassword: crypto.randomBytes(24).toString('hex'),
      pdfVersion: '1.7ext3',
      permissions: { printing: 'highResolution', copying: true },
    });
  }
  const doc = new PDFDocument(opts);
  const emitter = /** @type {NodeJS.EventEmitter} */ (/** @type {unknown} */ (doc));
  /** @type {Buffer[]} */
  const teile = [];
  emitter.on('data', (b) => teile.push(b));
  const fertig = new Promise((res, rej) => { emitter.on('end', () => res(Buffer.concat(teile))); emitter.on('error', rej); });
  const links = 62;
  const breite = doc.page.width - 124;

  const aus = inv.aussteller_snapshot || ausstellerAusProfil(profil);
  doc.font('Helvetica-Bold').fontSize(12).text(aus.name || '', { width: breite });
  doc.font('Helvetica').fontSize(9).fillColor('#333');
  for (const z of [aus.inhaber && aus.inhaber !== aus.name && `Inhaber/in: ${aus.inhaber}`, aus.strasse, aus.plzOrt,
    aus.telefon && `Tel: ${aus.telefon}`, aus.email, aus.ik && `IK: ${aus.ik}`]) if (z) doc.text(z);
  doc.fillColor('#000').moveDown(1.2);

  doc.fontSize(10);
  for (const z of empfaengerZeilen(inv, patient)) doc.text(z || ' ');
  doc.moveDown(1);

  doc.font('Helvetica-Bold').fontSize(15).text(inv.storno_von ? 'Stornorechnung' : 'Rechnung');
  doc.font('Helvetica').fontSize(10).moveDown(0.3);
  /** @param {string} k @param {unknown} v */
  const kv = (k, v) => { if (t(v)) doc.font('Helvetica-Bold').text(`${k}: `, { continued: true }).font('Helvetica').text(String(v)); };
  // Aus der Originalrechnung, nicht aus dem Freitext: der entfällt bei Firmen (§ 31 Abs. 5 UStDV).
  if (inv.storno_von && original?.invoice_number) kv('Storno zu Rechnung Nr.', `${original.invoice_number}${original.issued_at ? ` vom ${datumDE(original.issued_at)}` : ''}`);
  kv('Rechnungsnummer', inv.invoice_number);
  kv('Rechnungsdatum', datumDE(inv.issued_at || inv.created_at));
  const von = inv.leistung_von, bis = inv.leistung_bis;
  if (von) kv('Leistungszeitraum', dritter?.leistung ? monate(von, bis) : !bis || von === bis ? datumDE(von) : `${datumDE(von)} – ${datumDE(bis)}`);

  const istBg = inv.invoice_type === 'bg' || inv.empfaenger_snapshot?.art === 'bg';
  if (rx && !dritter?.leistung) {
    doc.moveDown(0.6);
    kv('Heilmittel', heilmittelText(rx.heilmittel));
    if (rx.icd10 && !istBg && (!dritter || dritter.diagnose === true)) kv('ICD-10', `${rx.icd10}${rx.diagnosegruppe ? ' · Diagnosegruppe ' + rx.diagnosegruppe : ''}`);
    if (rx.ausstellungsdatum && !dritter) kv('Verordnung vom', datumDE(rx.ausstellungsdatum));
  }

  // Positionen
  const zeigePreise = !(Number(inv.kassenzuzahlung || 0) > 0);
  const zeilen = zeilenZusammenfassen(inv.line_items);
  const mehrereTage = new Set(zeilen.flatMap((z) => z.leistungsdaten || [])).size > 1;
  doc.moveDown(1);
  const sp = zeigePreise ? [links, links + 24, links + breite - 190, links + breite - 120, links + breite - 60]
    : [links, links + 24, links + breite - 60];
  const kopfY = doc.y;
  doc.font('Helvetica-Bold').fontSize(9);
  doc.text('Pos.', sp[0], kopfY).text('Leistung', sp[1], kopfY);
  if (zeigePreise) {
    doc.text('Menge', sp[2], kopfY, { width: 60, align: 'right' }).text('Einzel', sp[3], kopfY, { width: 60, align: 'right' })
      .text('Gesamt', sp[4], kopfY, { width: 60, align: 'right' });
  } else doc.text('Menge', sp[2], kopfY, { width: 60, align: 'right' });
  doc.moveTo(links, doc.y + 2).lineTo(links + breite, doc.y + 2).strokeColor('#999').stroke();
  doc.font('Helvetica').fontSize(9).moveDown(0.4);
  zeilen.forEach((l, i) => {
    const y = doc.y;
    const titel = `${heilmittelText(l.title)}${Number(l.ust_satz) > 0 ? ` (${l.ust_satz} % USt)` : ''}`;
    const textBreite = (zeigePreise ? sp[2] : sp[2]) - sp[1] - 8;
    doc.text(String(i + 1), sp[0], y).text(titel, sp[1], y, { width: textBreite });
    if (l.leistungsdaten?.length && mehrereTage) {
      doc.fontSize(8).text(`am ${l.leistungsdaten?.map(datumDE).join(', ')}`, sp[1], doc.y, { width: textBreite }).fontSize(9);
    }
    const yEnde = doc.y;
    doc.text(`${l.quantity}×`, sp[2], y, { width: 60, align: 'right' });
    if (zeigePreise) {
      const preis = l.netto_einzelpreis ?? l.unit_price;
      const basis = l.netto_einzelpreis == null ? '' : ' netto';
      doc.text(eur(preis) + basis, sp[3], y, { width: 60, align: 'right' })
        .text(eur(l.quantity * preis) + basis, sp[4], y, { width: 60, align: 'right' });
    }
    doc.y = Math.max(yEnde, doc.y) + 2;
  });
  doc.moveTo(links, doc.y + 2).lineTo(links + breite, doc.y + 2).strokeColor('#999').stroke();
  doc.moveDown(0.6);

  // Summen
  const s = summenLabel(inv.invoice_type);
  /** @param {string} k @param {string} v @param {boolean} [fett] */
  const summe = (k, v, fett = false) => {
    const y = doc.y;
    doc.font(fett ? 'Helvetica-Bold' : 'Helvetica').fontSize(fett ? 11 : 10)
      .text(k, links, y, { width: breite - 90, align: 'right' }).text(v, links + breite - 80, y, { width: 80, align: 'right' });
    doc.moveDown(0.2);
  };
  if (zeigePreise) {
    summe('Zwischensumme', eur(inv.subtotal));
    if (s.eigen && Number(inv.eigenanteil_eur || 0) > 0) summe(`Eigenanteil (${inv.eigenanteil_pct || 0} %)`, eur(inv.eigenanteil_eur));
  }
  const steuer = Array.isArray(inv.tax_summary) ? inv.tax_summary : [];
  if (steuer.length && Number(inv.steuer_gesamt || 0) > 0) {
    for (const g of steuer) summe(Number(g.satz) > 0 ? `${g.satz} % USt auf ${eur(g.netto)}` : `steuerfrei ${eur(g.netto)}`, eur(g.steuer));
  }
  summe(s.label, eur(inv.total_patient), true);

  const ziel = zahlungszielSatz(inv);
  if (ziel) doc.moveDown(0.8).font('Helvetica').fontSize(9).text(ziel, links, doc.y, { width: breite });

  if (t(inv.notes)) { doc.moveDown(0.8).font('Helvetica').fontSize(9).text(t(inv.notes), links, doc.y, { width: breite }); }
  if (t(dritter?.hinweis)) doc.moveDown(0.8).font('Helvetica').fontSize(8).text(t(dritter?.hinweis), links, doc.y, { width: breite }).fontSize(9);
  const hinweis = inv.steuerhinweis_text ?? profil.tax_exempt_note;
  if (t(hinweis)) doc.moveDown(0.6).fontSize(9).text(t(hinweis), links, doc.y, { width: breite });

  // Fuss: Bank + Steuer
  const bank = [aus.bank?.name, aus.bank?.iban && `IBAN: ${aus.bank.iban}`, aus.bank?.bic && `BIC: ${aus.bank.bic}`].filter(Boolean);
  const stNr = inv.steuernummer_snapshot ?? profil.steuernummer;
  const ustId = inv.ust_id_snapshot ?? profil.ust_id;
  const fuss = [...bank, stNr && `Steuernr.: ${stNr}`, ustId && `USt-IdNr.: ${ustId}`].filter(Boolean);
  if (fuss.length) doc.moveDown(1.2).fontSize(8).fillColor('#444').text(fuss.join('  ·  '), links, doc.y, { width: breite });
  if (t(profil.invoice_footer_text)) doc.moveDown(0.4).fontSize(8).text(t(profil.invoice_footer_text), links, doc.y, { width: breite });

  doc.end();
  return fertig;
}

/**
 * Dateiname ohne Patientennamen — er wandert durch Postfächer.
 * @param {{ invoice_number?: string | null, storno_von?: string | null }} inv
 */
export function rechnungDateiname(inv) {
  const nr = t(inv.invoice_number).replace(/[^A-Za-z0-9._-]+/g, '-').slice(0, 40);
  return `${inv.storno_von ? 'Stornorechnung' : 'Rechnung'}${nr ? '_' + nr : ''}.pdf`;
}
