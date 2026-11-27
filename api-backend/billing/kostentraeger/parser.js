// Kostenträgerdatei (KOTR) parser.
//
// Reale Kostenträgerdateien werden von den Spitzenverbänden der Krankenkassen
// veröffentlicht, für "Sonstige Leistungserbringer" (§302 SGB V — unser
// Fachbereich) unter gkv-datenaustausch.de/leistungserbringer/sonstige_leistungserbringer/
// kostentraegerdateien_sle/. Format: EDIFACT, Segmente IDK/VDT/FKT/VKG/NAM/ANS/UEM/DFU.
// Dateiname-Muster: AA05QnJJ.KEv (AA=Kassenart, 05=Teilprojekt Sonstige
// Leistungserbringer, Qn=Quartal, JJ=Jahr, KEv=Nachtragsversion).
//
// Seit 05.09.2026 liegt uns die echte Datei vor (7 Kassenart-Dateien, siehe
// `wissensbank/gemeinsam/kostentraeger/` + wissensbank/REGISTER.md Kart W-01) —
// KEIN ITSG-Portal-Zugang nötig, offener Download. `KOSTENTRAEGER_MOCK` unten
// ist bis zur vollständigen DB-Befüllung (Ops #264, db-ustasi) noch der
// Stand von vor diesem Datum und muss gegen die echte Datei geprüft werden.
//
// Ein echter Import:
//   1. Text einer der 7 Dateien an parseKostentraegerDatei() übergeben
//   2. Ergebnis in die `kostentraeger`-Tabelle upserten (Schema siehe db/SCHEMA.sql)
//   3. routeToDatenannahmestelle(krankenkasseIk) liefert dann echte Daten

import { buildSegment } from '../dta/encoding.js';  // for round-trip helpers

// ---------------------------------------------------------------------------
// Mock dataset — covers the top ~15 Krankenkassen by member count for Heilmittel
// routing. IK numbers are real; DAS-IKs and emails are sourced from public
// ITSG-Infoschreiben + Davaso/Bitmarck documentation (e.g. BAHN-BKK→Davaso 2026).
// Updated 2026-05-18.
// ---------------------------------------------------------------------------
export const KOSTENTRAEGER_MOCK = Object.freeze([
  // AOK group → routed to ARGE Bonn (AOK gemeinsame Datenannahmestelle)
  { ik: '101000016', name: 'AOK Nordost',        payer_type: 'gkv', region: 'BE/BB/MV', das_ik: '660500345', das_kontakt: 'edi@aok.de' },
  { ik: '107436001', name: 'AOK Rheinland/Hamburg', payer_type: 'gkv', region: 'NW/HH',  das_ik: '660500345', das_kontakt: 'edi@aok.de' },
  { ik: '101000026', name: 'AOK PLUS (Sachsen/Thüringen)', payer_type: 'gkv', region: 'SN/TH', das_ik: '660500345', das_kontakt: 'edi@aok.de' },
  // War fälschlich als "AOK Niedersachsen" gelistet UND doppelt (siehe unten) an
  // KKH vergeben — 108310400 gehört laut Websuche + dta/dump.js:8-Kommentar
  // tatsächlich zu AOK Bayern (05.09.2026 korrigiert).
  { ik: '108310400', name: 'AOK Bayern',         payer_type: 'gkv', region: 'BY',       das_ik: '660500345', das_kontakt: 'edi@aok.de' },
  { ik: '109519005', name: 'AOK Baden-Württemberg', payer_type: 'gkv', region: 'BW',    das_ik: '660500345', das_kontakt: 'edi@aok.de' },
  // Ersatzkassen → vdek (Verband der Ersatzkassen)
  { ik: '101575519', name: 'Techniker Krankenkasse (TK)', payer_type: 'gkv', region: 'DE', das_ik: '108036123', das_kontakt: 'edi@vdek.com' },
  { ik: '104940005', name: 'Barmer',             payer_type: 'gkv', region: 'DE', das_ik: '108036123', das_kontakt: 'edi@vdek.com' },
  { ik: '101570104', name: 'DAK-Gesundheit',     payer_type: 'gkv', region: 'DE', das_ik: '108036123', das_kontakt: 'edi@vdek.com' },
  // KKH Kaufmännische Krankenkasse fehlt bewusst: die alte Zeile teilte sich die
  // IK 108310400 mit AOK Bayern (oben) — eine Websuche am 05.09.2026 lieferte
  // keine verlässlich bestätigte KKH-IK (ein Treffer nannte 102171012, das ist
  // aber die IK von hkk direkt darunter — widersprüchlich, also nicht übernommen).
  // Vor Wiederaufnahme: IK gegen eine echte Kostenträgerdatei/ITSG-Quelle prüfen.
  { ik: '102171012', name: 'hkk Krankenkasse',   payer_type: 'gkv', region: 'DE', das_ik: '108036123', das_kontakt: 'edi@vdek.com' },
  // IKK → IKK Bundesverband DAS
  { ik: '107708612', name: 'IKK classic',        payer_type: 'gkv', region: 'DE', das_ik: '660500030', das_kontakt: 'edi@ikk-classic.de' },
  { ik: '107636345', name: 'BIG direkt gesund',  payer_type: 'gkv', region: 'DE', das_ik: '660500030', das_kontakt: 'edi@ikk.de' },
  // BKK → Bitmarck (most BKKs) or Davaso (BAHN-BKK ab 2026-01-01)
  { ik: '107300000', name: 'BKK Mobil Oil',      payer_type: 'gkv', region: 'DE', das_ik: '661500000', das_kontakt: 'edi@bitmarck.de' },
  { ik: '101317994', name: 'BAHN-BKK',           payer_type: 'gkv', region: 'DE', das_ik: '661430035', das_kontakt: 'edi302@davaso.de', notes: 'ab 01.01.2026 Dienstleister Davaso' },
  // Knappschaft / LSV
  { ik: '109905003', name: 'Knappschaft',        payer_type: 'gkv', region: 'DE', das_ik: '109905003', das_kontakt: 'edi@knappschaft.de' },
  { ik: '109006429', name: 'SVLFG Landwirtschaftliche Krankenkasse', payer_type: 'gkv', region: 'DE', das_ik: '109006429', das_kontakt: 'edi@svlfg.de' },
]);

// ---------------------------------------------------------------------------
// Routing — Krankenkasse-IK → Datenannahmestelle-IK
// Faz A2: this only informs UI hints; user manually uploads .dta to the
// matching DAS portal. Later (Faz B): used for direct submission.
// ---------------------------------------------------------------------------

const MOCK_BY_IK = new Map(KOSTENTRAEGER_MOCK.map(k => [k.ik, k]));

/** @param {string} krankenkasseIk */
export function routeToDatenannahmestelle(krankenkasseIk) {
  const k = MOCK_BY_IK.get(krankenkasseIk);
  if (!k) {
    return { ok: false, error: `Krankenkasse-IK ${krankenkasseIk} nicht in Mock-Daten` };
  }
  return {
    ok: true,
    krankenkasse: k.name,
    das_ik: k.das_ik,
    das_kontakt: k.das_kontakt,
    region: k.region,
    notes: k.notes || '',
  };
}

// ---------------------------------------------------------------------------
// Parser for real .kotr files (EDIFACT, Anhang 03 V10).
//
// Segment shapes per Anhang 03 V10:
//   IDK  Identifikation Krankenkasse: IK, Abrechnungsstelle, Bezeichnung
//   VDT  Vertragsdaten: Gültigkeitsbeginn/-ende
//   FKT  Funktionskennzeichen
//   KTO  Kontaktdaten
//   VKG  Verknüpfung: Art-der-Datenlieferung (z.B. '30' vollelektronisch),
//        Datenannahmestelle-IK, Leistungserbringergruppe
//   NAM  Name
//   ANS  Anschrift
//   UEM  Übermittlungsmedien (E-Mail, FTAM, SFTP)
//   DFU  DFÜ-Parameter (URL, Login info)
//
// This parser handles the basic EDIFACT split (UNA-aware) and returns a
// structured list. For Faz A2 we only need IK + Bezeichnung + VKG.das_ik.
// ---------------------------------------------------------------------------
const DEFAULT_DELIM = { component: ':', element: '+', release: '?', terminator: "'" };

/** @typedef {{ component: string, element: string, release: string, terminator: string }} EdifactDelim */

/**
 * @typedef {object} KotrRecord
 * @property {string | string[]} ik
 * @property {string | string[]} name
 * @property {string[][]} contacts
 * @property {Array<{ art: string, plz: string, ort: string, strasse: string }>} anschriften
 * @property {Array<Record<string, unknown>>} datenannahmestellen
 * @property {string | string[]} [valid_from]
 * @property {string | string[] | null} [valid_to]
 * @property {string[]} [namensteile]
 * @property {string | null} [dfu_email]
 */

/** @param {string} input @returns {EdifactDelim} */
function parseUNAHeader(input) {
  if (!input.startsWith('UNA')) return DEFAULT_DELIM;
  return {
    component:  input[3],
    element:    input[4],
    // decimal is input[5] (not used here)
    release:    input[6],
    // whitespace input[7]
    terminator: input[8],
  };
}

/**
 * @param {string} input
 * @param {EdifactDelim} delim
 * @returns {string[]}
 */
function splitSegments(input, delim) {
  // Split on terminator, honoring release escapes.
  const out = [];
  let buf = '';
  for (let i = 0; i < input.length; i++) {
    if (input[i] === delim.release && i + 1 < input.length) {
      buf += input[i] + input[i + 1]; i++;
    } else if (input[i] === delim.terminator) {
      if (buf) out.push(buf);
      buf = '';
    } else {
      buf += input[i];
    }
  }
  return out;
}

/**
 * @param {string} line
 * @param {EdifactDelim} delim
 * @returns {{ tag: string, fields: Array<string | string[]> }}
 */
function parseSegment(line, delim) {
  const parts = line.split(delim.element);
  const tag = parts.shift() || '';
  const fields = parts.map(p => p.includes(delim.component) ? p.split(delim.component) : p);
  return { tag, fields };
}

/**
 * @param {string} text
 * @returns {Array<KotrRecord>}
 */
export function parseKostentraegerDatei(text) {
  const delim = parseUNAHeader(text);
  const rohkoerper = text.startsWith('UNA') ? text.slice(9) : text;
  // Reale Dateien haben (anders als das Inline-Beispiel im Test) einen Zeilenumbruch
  // nach jedem Terminator — reine Formatierung, kein EDIFACT-Inhalt. Ohne diesen
  // Schritt landet er im Tag des nächsten Segments ("\nIDK" statt "IDK"), der
  // switch unten trifft nie und alles wird still verworfen (05.09.2026, an der
  // echten Kostenträgerdatei gefunden — mit dem Test-Inline-String unsichtbar).
  const body = rohkoerper.replace(/\r\n|\r|\n/g, '');
  const segments = splitSegments(body, delim).map(s => parseSegment(s, delim));

  /** @type {Array<KotrRecord>} */
  const records = [];
  /** @type {KotrRecord | null} */
  let current = null;
  for (const seg of segments) {
    switch (seg.tag) {
      case 'IDK':
        if (current) records.push(current);
        current = {
          ik:          seg.fields[0],
          name:        seg.fields[2],
          contacts:    [],
          anschriften: [],          // ANS-Segmente dieses Eintrags (Anhang 03 V10 §7)
          datenannahmestellen: [],
          dfu_email:   null,        // DFU Protokoll 070 (Internet E-Mail, F6)
        };
        break;
      case 'VDT':
        if (current) {
          current.valid_from = seg.fields[0];
          current.valid_to   = seg.fields[1] || null;
        }
        break;
      case 'NAM':
        // Bestehende Logik unveraendert: name wird nur gesetzt, wenn das IDK-Feld
        // leer war (IDK hat Vorrang). Zusaetzlich sammeln wir alle Namensteile in
        // namensteile[], damit der vollstaendige Firmenname auf dem Begleitzettel
        // angezeigt werden kann — "IQVIA Health System Services GmbH" ist laenger
        // als das IDK-Bezeichnungsfeld erlaubt (Anhang 03 V10 §7.1 max. 70 Zeichen).
        // NAM-Feldstruktur: fields[0]='01' (Art), fields[1..] = Namenszeilen.
        // seg.fields-Elemente koennen String oder Array sein (Bauteil-Trenner ':'),
        // deshalb flat() — waehle postanschrift() kann beides verarbeiten.
        if (current && !current.name) current.name = seg.fields[0];
        if (current) {
          current.namensteile = seg.fields.slice(1).flat().filter(Boolean);
        }
        break;
      case 'VKG':
        // Feldreihenfolge gegen Anhang 03 V10 §7.2 geprüft (Seite 18): Art der
        // Verknüpfung, IK des Verknüpfungspartners, Leistungserbringergruppe,
        // IK der Abrechnungsstelle, Art der Datenlieferung, Übermittlungsmedium,
        // Bundesland, KV-Bezirk, Abrechnungscode, Tarifkennzeichen. Die alte
        // 3-Feld-Version hier bildete auf falsche Positionen ab (fields[0] war
        // nie "art_datenlieferung", sondern "verknuepfungsart") — nie an echten
        // Daten geprüft, bis 05.09.2026 gab es keine. Gegen eine reale Zeile
        // verifiziert (db-ustasi): VKG+02+100295017+5++07++01++00 →
        // verknuepfungsart=02, partner_ik=100295017, leg=5, art_datenlieferung=07,
        // bundesland=01, abrechnungscode=00 — stimmt mit `kostentraeger_annahmestellen`
        // überein, das genau diese Zeile bereits so gespeichert hat.
        if (current) {
          current.datenannahmestellen.push({
            verknuepfungsart:          seg.fields[0],
            partner_ik:                seg.fields[1],
            leistungserbringergruppe:  seg.fields[2] || null,
            abrechnungsstelle_ik:      seg.fields[3] || null,
            art_datenlieferung:        seg.fields[4] || null,
            uebermittlungsmedium:      seg.fields[5] || null,
            bundesland:                seg.fields[6] || null,
            kv_bezirk:                 seg.fields[7] || null,
            abrechnungscode:           seg.fields[8] || null,
            tarifkennzeichen:          seg.fields[9] || null,
          });
        }
        break;
      case 'ANS':
        // Anschrift-Segment (Anhang 03 V10 §7): Art + PLZ + Ort [+ Strasse].
        // Art: '1' = Hausanschrift, '2' = Postfach, '3' = Grosskundeanschrift.
        // Grosskunden (3) und Postfach (2) tragen haeufig kein Strassenfeld;
        // strasse ist dann '' statt null — einheitlich mit den anderen Feldern.
        // art bleibt als roher String — keine Interpretation hier.
        if (current) {
          current.anschriften.push({
            art:     String(seg.fields[0] ?? ''),
            plz:     String(seg.fields[1] ?? ''),
            ort:     String(seg.fields[2] ?? ''),
            strasse: String(seg.fields[3] ?? ''),
          });
        }
        break;
      case 'KTO':
        if (current) current.contacts.push(seg.fields.flat().filter(Boolean));
        break;
      case 'DFU':
        // DFU+<lfdNr>+<protokoll>+<benutzerkennung>+<von>+<bis>+<uebertragungstage>+<adresse>
        // Protokoll 070 = Internet E-Mail (Anhang 03 Anlage 1 TP5 §8.3, F6)
        if (current && String(seg.fields[1] ?? '').trim() === '070') {
          const rawMail = Array.isArray(seg.fields[6]) ? seg.fields[6].join(':') : String(seg.fields[6] ?? '');
          const cleanMail = rawMail.trim().toLowerCase();
          if (cleanMail.includes('@') && !current.dfu_email) {
            current.dfu_email = cleanMail;
          }
        }
        break;
      // UEM, FKT — ignored for Faz A2
    }
  }
  if (current) records.push(current);
  return records;
}

/**
 * Waehlt die fuer einen Postversand geeignetste Anschrift aus der ANS-Liste.
 *
 * Vorzugsreihenfolge: Hausanschrift (1) > Postfach (2) > Grosskundeanschrift (3).
 * Begruendung: Grosskundeanschrift (Art 3) ist eine institutseigene PLZ ohne
 * Strassenfeld — postalisch gueltig, aber weniger vollstaendig als Hausanschrift
 * oder Postfach. Wir bevorzugen die informationsreichste Variante. Quelle fuer
 * die Art-Schluessel: Anhang 03 V10 §7 (Anschrift-Segment ANS).
 *
 * @param {Array<{art:string,plz:string,ort:string,strasse:string}>} anschriften
 * @returns {{art:string,plz:string,ort:string,strasse:string}|null}
 */
export function waehlePostanschrift(anschriften) {
  if (!anschriften || !anschriften.length) return null;
  for (const art of ['1', '2', '3']) {
    const treffer = anschriften.find(a => String(a.art) === art);
    if (treffer) return treffer;
  }
  return null;
}

// ---------------------------------------------------------------------------
// Sync helper: write mock dataset into Supabase `kostentraeger` table.
// Real .kotr files will use the same shape via upsert.
// ---------------------------------------------------------------------------
/**
 * @param {ReadonlyArray<{ ik: unknown, name: unknown, das_ik?: unknown, datenannahmestellen?: Array<{ das_ik?: unknown }>, payer_type?: string, region?: string | null, active?: boolean, valid_from?: unknown, valid_to?: unknown }>} [records]
 */
export function toUpsertRows(records = KOSTENTRAEGER_MOCK) {
  return records.map(r => ({
    ik: r.ik,
    name: r.name,
    das_ik: r.das_ik || r.datenannahmestellen?.[0]?.das_ik || null,
    payer_type: r.payer_type || 'gkv',
    region: r.region || null,
    active: r.active !== false,
    valid_from: r.valid_from || null,
    valid_to: r.valid_to || null,
  }));
}
