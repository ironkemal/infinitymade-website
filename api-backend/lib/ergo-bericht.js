// Therapiebericht der Ergotherapie (§ 125 SGB V Anlage 1 Nr. 4, Anlage 2 X9702)
// und Bericht zur Blankoverordnung (§ 125a SGB V, B-41 / D-26).
//
// Warum eigene Datei:
//   - Snapshot v:2 mit art:'ergo' bleibt sauber getrennt von v:1 (Podologie, Physio).
//   - Ziele kommen aus dem aktuellen Ergo-Befund (physio_befunde mit fachbereich 'ergo'
//     über befundBereich); kein Physio-Block, keine messreihen.
//   - Fortsetzung nötig ja/nein: Prognose und Änderungsvorschläge NUR bei ja.
//   - Blanko-Bericht (is_blanko): Pflichtangaben Ziel, Ergebnis, Heilmittel mit Terminzahl,
//     Zeitintervalle, Frequenz — Werte nur aus erledigten Sitzungen dieser Verordnung, nie geraten.
//   - Position 59702 nur serverseitig, wenn bericht_angefordert === true UND versendet_am vorhanden:
//     genau einmal, Zuzahlung 0. 59741 bleibt bis E9c gesperrt.

import crypto from 'node:crypto';
import PDFDocument from 'pdfkit';
import { fachbereichKanon, positionsnummerFuer } from '../billing/codes/fachbereich.js';
import { resolvePreis } from '../billing/preise/resolver.js';
import { altsystemEinheiten } from './altsystem-vermerk.js';
import { berlinHeute } from './berlin-tag.js';
import { befundBereich, filtereBefundeFuerVo } from './physio-befund-bericht.js';

const MAX_TEXT = 4000;

/** Kennungen aus dem Ergo-Befund (module/ergo-befund-katalog.js, ZIEL_STAND) als Wort für den Arztbericht. @type {Record<string, string>} */
export const ZIEL_STAND_TEXT = { offen: 'offen', teilweise: 'teilweise', erreicht: 'erreicht' };

/** @param {unknown} w */
const t = (w) => String(w ?? '').trim();

/** @param {unknown} w */
function datumDE(w) {
  if (!w) return '';
  const s = String(w).slice(0, 10);
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  return m ? `${m[3]}.${m[2]}.${m[1]}` : '';
}

/** @param {number} status @param {string} message @param {string} [code] */
export function berichtFehler(status, message, code) {
  return Object.assign(new Error(message), { status, ...(code ? { code } : {}) });
}

export const keinRecht = () => berichtFehler(
  403,
  'Für diesen Bericht fehlt die Berechtigung „Notizen“. Bitte die Praxisinhaberin oder den Praxisinhaber fragen.',
  'KEINE_BERECHTIGUNG',
);

/** @param {{ therapie_bereich?: unknown } | null | undefined} rx */
export const istErgoBericht = (rx) => fachbereichKanon(rx?.therapie_bereich) === 'ergo';

/**
 * Eingaben der Ergo-Berichtsmaske prüfen.
 * Bei fortsetzung_noetig !== true werden Prognose und Änderungsvorschläge serverseitig verworfen.
 *
 * @param {any} body
 * @param {(body: any) => { fehler?: string, werte?: any }} pruefeEingabe
 * @returns {{ fehler?: string, werte?: any }}
 */
export function pruefeErgoEingabe(body, pruefeEingabe) {
  const vorgaben = body?.aktion === 'vorgaben';
  const { fehler, werte } = pruefeEingabe(vorgaben ? { ...body, aktion: 'vorschau' } : body);
  if (fehler) return { fehler };

  const a = body?.angaben && typeof body.angaben === 'object' ? body.angaben : {};
  const fortsetzung_noetig = a.fortsetzung_noetig === true;
  const angaben = {
    fortsetzung_noetig,
    prognose: fortsetzung_noetig ? t(a.prognose).slice(0, MAX_TEXT) : '',
    aenderungsvorschlaege: fortsetzung_noetig ? t(a.aenderungsvorschlaege).slice(0, MAX_TEXT) : '',
    ziel: t(a.ziel).slice(0, MAX_TEXT),
    ergebnis: t(a.ergebnis).slice(0, MAX_TEXT),
  };

  return {
    werte: {
      ...werte,
      aktion: vorgaben ? 'vorgaben' : werte.aktion,
      vorlage: 'ergo',
      angaben,
      empfehlung: '',
      empfehlung_code: fortsetzung_noetig ? 'fortsetzung' : null,
    },
  };
}

/**
 * Extrahiert den Stand der Ziele aus dem aktuellsten Ergo-Befund dieser Verordnung.
 * Kein Physio-Block, keine Messreihen.
 *
 * @param {any[]} ergoBefunde
 * @param {string | null} prescriptionId
 * @param {string} bereich
 * @returns {{ befund_datum: string, ziele: Array<{ text: string, stand: string }> } | null}
 */
function extrahiereErgoZiele(ergoBefunde, prescriptionId, bereich) {
  const gefiltert = filtereBefundeFuerVo(ergoBefunde || [], prescriptionId, bereich);
  if (!gefiltert.length) return null;
  const sortiert = [...gefiltert].sort((a, b) => {
    const da = String(a.befund_datum || a.created_at || '').slice(0, 10);
    const db = String(b.befund_datum || b.created_at || '').slice(0, 10);
    if (da !== db) return da.localeCompare(db);
    return String(a.created_at || '').localeCompare(String(b.created_at || ''));
  });
  const aktuell = sortiert[sortiert.length - 1];
  const quelle = aktuell.daten?.bericht?.ziele ?? aktuell.daten?.ziele ?? [];
  const ziele = (Array.isArray(quelle) ? quelle : [])
    .map((z) => {
      if (!z) return null;
      if (typeof z === 'string') return { text: t(z), stand: '' };
      const text = t(z.text || z.ziel);
      if (!text) return null;
      const roh = z.erreicht ?? /** @type {any} */ (z).stand;
      const stand = typeof roh === 'string' ? (ZIEL_STAND_TEXT[t(roh)] ?? t(roh)) : roh === true ? ZIEL_STAND_TEXT.erreicht : '';
      return { text, stand };
    })
    .filter(/** @returns {z is { text: string, stand: string }} */ (z) => Boolean(z && z.text));
  return {
    befund_datum: String(aktuell.befund_datum || aktuell.created_at || '').slice(0, 10),
    ziele,
  };
}

/** ISO-Kalenderwochen-Schlüssel 'YYYY-Www' für ein ISO-Datum 'YYYY-MM-DD'. @param {string} iso */
function isoWochenSchluessel(iso) {
  const d = new Date(`${iso}T12:00:00Z`);
  if (Number.isNaN(d.getTime())) return '';
  const tag = d.getUTCDay() || 7;
  d.setUTCDate(d.getUTCDate() + 4 - tag);
  const jahrStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
  const kw = Math.ceil((((d.getTime() - jahrStart.getTime()) / 86400000) + 1) / 7);
  return `${d.getUTCFullYear()}-W${String(kw).padStart(2, '0')}`;
}

/**
 * Heilmittel-Bezeichnung einer erledigten Sitzung ohne Raten.
 * @param {any} s
 * @param {any} rx
 * @returns {string}
 */
function heilmittelDerSitzung(s, rx) {
  const svc = s?.bookings?.services || s?.bookings?.service || null;
  const vonService = t(svc?.title);
  if (vonService) return vonService;
  const direkt = t(s?.heilmittel);
  if (direkt) return direkt;
  const items = Array.isArray(rx?.heilmittel_items) ? rx.heilmittel_items : [];
  if (items.length) {
    const idx = Number.isInteger(Number(s?.heilmittel_index)) ? Number(s.heilmittel_index) : 0;
    const item = items[idx];
    const vonItem = t(item?.bezeichnung || item?.code || item?.position);
    if (vonItem) return vonItem;
  }
  const rxHm = t(rx?.heilmittel);
  if (rxHm && !/blanko/i.test(rxHm)) return rxHm;
  return '';
}

/**
 * Filtert ausschließlich erledigte Sitzungen dieser Verordnung.
 * @param {any[]} sitzungen
 * @param {string | null | undefined} rxId
 */
function erledigteSitzungenDieserVo(sitzungen, rxId) {
  return (sitzungen || []).filter((s) => {
    if (!s || s.status !== 'done') return false;
    if (rxId && s.prescription_id && s.prescription_id !== rxId) return false;
    return true;
  });
}

/**
 * Prüft die 5 Pflichtangaben für den Blanko-Bericht (§ 125a SGB V, B-41 / D-26):
 * Ziel, Ergebnis, Heilmittel mit Terminzahl, Zeitintervalle, Frequenz.
 * Werte kommen nur aus erledigten Sitzungen dieser Verordnung und werden nie geraten.
 *
 * @param {{
 *   rx?: any,
 *   sitzungen?: any[],
 *   befundZiele?: { befund_datum: string, ziele: Array<{ text: string, stand: string }> } | null,
 *   angaben?: any,
 * }} p
 */
export function pruefeBlankoPflicht({ rx = {}, sitzungen = [], befundZiele = null, angaben = {} } = {}) {
  const erledigt = erledigteSitzungenDieserVo(sitzungen, rx?.id);
  /** @type {string[]} */
  const fehlend = [];

  // 1. Ziel (aus aktuellem Ergo-Befund oder Eingabe)
  const befundZielText = (befundZiele?.ziele || [])
    .map((z) => (z.stand ? `${z.text} (${z.stand})` : z.text))
    .join('; ');
  const ziel = t(angaben?.ziel) || befundZielText;
  if (!ziel) fehlend.push('Therapieziel fehlt');

  // 2. Ergebnis
  const ergebnis = t(angaben?.ergebnis);
  if (!ergebnis) fehlend.push('Ergebnis der Behandlung fehlt');

  // 3. Heilmittel mit Terminzahl (nur aus erledigten Sitzungen dieser Verordnung)
  /** @type {Map<string, number>} */
  const hmMap = new Map();
  let fehlendesHm = false;
  for (const s of erledigt) {
    const hm = heilmittelDerSitzung(s, rx);
    if (!hm) { fehlendesHm = true; continue; }
    hmMap.set(hm, (hmMap.get(hm) || 0) + 1);
  }
  const heilmittel_termine = [...hmMap.entries()].map(([heilmittel, termine]) => ({ heilmittel, termine }));
  if (!erledigt.length || fehlendesHm || !heilmittel_termine.length) {
    fehlend.push('Heilmittel mit Terminzahl fehlt (nur aus erledigten Sitzungen dieser Verordnung)');
  }

  // 4. Zeitintervalle (nur wenn an allen erledigten Sitzungen explizit erfasst, nie geraten)
  /** @type {number | null} */
  let zeitintervalle = null;
  if (erledigt.length > 0 && erledigt.every((s) => Number.isInteger(s.zeitintervalle) && s.zeitintervalle > 0)) {
    zeitintervalle = erledigt.reduce((sum, s) => sum + Number(s.zeitintervalle), 0);
  } else {
    fehlend.push('Zeitintervalle fehlen (noch nicht an allen erledigten Sitzungen erfasst)');
  }

  // 5. Frequenz (nur aus erledigten Sitzungen an mindestens 2 verschiedenen Tagen, nie geraten)
  let frequenz = '';
  const tage = erledigt
    .map((s) => (s.done_at && !Number.isNaN(new Date(s.done_at).getTime()) ? berlinHeute(new Date(s.done_at)) : ''))
    .filter(Boolean)
    .sort();
  const eindeutigeTage = new Set(tage);
  if (erledigt.length >= 2 && eindeutigeTage.size >= 2) {
    const wochen = new Set(tage.map(isoWochenSchluessel).filter(Boolean)).size;
    if (wochen >= 1) {
      const proWoche = Math.round((erledigt.length / wochen) * 10) / 10;
      const zahl = Number.isInteger(proWoche) ? String(proWoche) : String(proWoche).replace('.', ',');
      frequenz = `${zahl}x wöchentlich (${erledigt.length} Termine in ${wochen} ${wochen === 1 ? 'Woche' : 'Wochen'})`;
    }
  }
  if (!frequenz) {
    fehlend.push('Frequenz fehlt (mindestens 2 erledigte Termine an verschiedenen Tagen nötig)');
  }

  return {
    vollstaendig: fehlend.length === 0,
    status: fehlend.length === 0 ? 'vollstaendig' : 'unvollstaendig',
    fehlend,
    ziel,
    ergebnis,
    heilmittel_termine,
    zeitintervalle,
    frequenz,
  };
}

/**
 * Reine Umformung DB-Zeilen → Snapshot v:2 (art: 'ergo'). Ohne Supabase testbar.
 * Kein Physio-Block, keine Messreihen, keine Preise.
 *
 * @param {{
 *   profil?: any,
 *   rx?: any,
 *   lead?: any,
 *   arzt?: any,
 *   sitzungen?: any[],
 *   ergoBefunde?: any[],
 *   angaben?: any,
 * }} [daten]
 */
export function baueErgoSnapshot({
  profil = {},
  rx = {},
  lead = null,
  arzt = null,
  sitzungen = [],
  ergoBefunde = [],
  angaben = {},
} = {}) {
  const plz = t(profil.plz) || t(profil.zip);
  const altsystem = altsystemEinheiten(rx).reduce((a, b) => a + b, 0);
  const bereich = befundBereich(rx, profil.sector);
  const erledigt = erledigteSitzungenDieserVo(sitzungen, rx?.id);
  const behandlungen = erledigt
    .map((s) => ({
      datum: s.done_at && !Number.isNaN(new Date(s.done_at).getTime()) ? berlinHeute(new Date(s.done_at)) : '',
      heilmittel: heilmittelDerSitzung(s, rx),
      zeitintervalle: Number.isInteger(s.zeitintervalle) && s.zeitintervalle > 0 ? s.zeitintervalle : null,
    }))
    .filter((z) => z.datum)
    .sort((a, b) => a.datum.localeCompare(b.datum));

  const befund_ziele = extrahiereErgoZiele(ergoBefunde, rx?.id || null, bereich);
  const fortsetzung_noetig = angaben?.fortsetzung_noetig === true;
  const ist_blanko = rx?.is_blanko === true;

  /** @type {Record<string, any>} */
  const bereinigteAngaben = {
    fortsetzung_noetig,
    prognose: fortsetzung_noetig ? t(angaben?.prognose).slice(0, MAX_TEXT) : '',
    aenderungsvorschlaege: fortsetzung_noetig ? t(angaben?.aenderungsvorschlaege).slice(0, MAX_TEXT) : '',
  };

  if (ist_blanko) {
    bereinigteAngaben.ziel = t(angaben?.ziel).slice(0, MAX_TEXT);
    bereinigteAngaben.ergebnis = t(angaben?.ergebnis).slice(0, MAX_TEXT);
    bereinigteAngaben.blanko_pflicht = pruefeBlankoPflicht({
      rx,
      sitzungen: erledigt,
      befundZiele: befund_ziele,
      angaben: bereinigteAngaben,
    });
  }

  return {
    v: 2,
    art: 'ergo',
    ist_blanko,
    praxis: {
      name: t(profil.business_name),
      inhaber: t(profil.praxis_inhaber) || [t(profil.owner_first_name), t(profil.owner_last_name)].filter(Boolean).join(' '),
      strasse: [t(profil.street), t(profil.house_number)].filter(Boolean).join(' '),
      plzOrt: [plz, t(profil.city)].filter(Boolean).join(' '),
      telefon: t(profil.phone),
      email: t(profil.email),
      fax: t(profil.fax),
    },
    patient: lead ? {
      name: [t(lead.first_name), t(lead.last_name)].filter(Boolean).join(' ') || t(lead.title),
      geburtsdatum: lead.geburtsdatum ? String(lead.geburtsdatum).slice(0, 10) : '',
    } : { name: t(rx.patient_name), geburtsdatum: '' },
    arzt: arzt ? {
      name: t(arzt.arzt_name), praxis: t(arzt.praxis_name), adresse: t(arzt.adresse),
      lanr: t(arzt.lanr), fax: t(arzt.fax), email: t(arzt.email), telefon: t(arzt.telefon),
    } : null,
    verordnung: {
      bereich: 'ergo',
      ausstellungsdatum: rx.ausstellungsdatum ? String(rx.ausstellungsdatum).slice(0, 10) : '',
      diagnosegruppe: t(rx.diagnosegruppe),
      icd: [t(rx.icd10), t(rx.icd10_2)].filter(Boolean),
      diagnose: t(rx.diagnose_freitext),
      heilmittel: t(rx.heilmittel),
      einheiten_verordnet: rx.anzahl_einheiten ?? null,
      frequenz: t(rx.frequenz),
      bericht_angefordert: rx.bericht_angefordert === true,
      is_blanko: ist_blanko,
      ...(altsystem ? { einheiten_altsystem: altsystem } : {}),
    },
    behandlungen,
    befund_ziele,
    angaben: bereinigteAngaben,
  };
}

/**
 * Lädt alle Daten für den Ergo-Therapiebericht (v:2).
 * Prüft zuerst Mandant (404), Fachbereich (400) und Recht „Notizen“ (403), bevor Patientendaten gelesen werden.
 * Liest NIE `messreihen`.
 *
 * @param {any} supabase
 * @param {string} tenantId
 * @param {{ prescription_id: string, angaben?: any }} werte
 * @param {(rx: any) => Promise<boolean>} darf
 */
export async function ladeErgoSnapshot(supabase, tenantId, { prescription_id, angaben = {} }, darf) {
  const { data: rx, error } = await supabase.from('prescriptions')
    .select('id, owner_id, business_id, patient_id, arzt_id, patient_name, therapie_bereich, ausstellungsdatum, diagnosegruppe, icd10, icd10_2, diagnose_freitext, heilmittel, heilmittel_position, heilmittel_items, anzahl_einheiten, frequenz, bericht_angefordert, is_blanko, hinweise')
    .eq('id', prescription_id).maybeSingle();
  if (error) throw error;
  if (!rx || rx.owner_id !== tenantId) throw berichtFehler(404, 'Verordnung nicht gefunden.');
  if (!istErgoBericht(rx)) throw berichtFehler(400, 'Diese Vorlage gilt nur für Verordnungen der Ergotherapie.');
  if (!(await darf(rx))) throw keinRecht();

  const profilR = await supabase.from('profiles')
    .select('business_name, praxis_inhaber, owner_first_name, owner_last_name, street, house_number, plz, zip, city, phone, email, sector')
    .eq('id', tenantId).maybeSingle();
  if (profilR.error) throw profilR.error;
  const bereich = befundBereich(rx, profilR.data?.sector);

  const [leadR, arztR, sitzR, befR] = await Promise.all([
    rx.patient_id
      ? supabase.from('leads').select('first_name, last_name, title, geburtsdatum').eq('id', rx.patient_id).eq('owner_id', tenantId).maybeSingle()
      : Promise.resolve({ data: null, error: null }),
    rx.arzt_id
      ? supabase.from('aerzte').select('arzt_name, praxis_name, adresse, lanr, fax, email, telefon').eq('id', rx.arzt_id).eq('owner_id', tenantId).maybeSingle()
      : Promise.resolve({ data: null, error: null }),
    supabase.from('prescription_sessions')
      .select('id, prescription_id, status, done_at, heilmittel_index, bookings:booking_id (services:service_id (title, gkv_position_nr))')
      .eq('prescription_id', rx.id)
      .eq('status', 'done'),
    rx.patient_id
      ? supabase.from('physio_befunde')
          .select('id, prescription_id, fachbereich, befundart, befund_datum, ist_aktuell, daten, created_at')
          .eq('lead_id', rx.patient_id)
          .eq('owner_id', tenantId)
          .eq('fachbereich', bereich)
          .eq('ist_aktuell', true)
          .order('befund_datum', { ascending: true })
      : Promise.resolve({ data: [], error: null }),
  ]);

  for (const r of [leadR, arztR, sitzR]) if (r?.error) throw r.error;
  if (befR?.error) {
    throw Object.assign(
      new Error('Der Ergo-Befund konnte nicht geladen werden, der Bericht wurde nicht erstellt.'),
      { status: 503, code: 'BEFUND_LADEFEHLER' },
    );
  }

  return {
    rx,
    snapshot: baueErgoSnapshot({
      profil: profilR.data || {},
      rx,
      lead: leadR.data,
      arzt: arztR.data,
      sitzungen: sitzR.data || [],
      ergoBefunde: befR.data || [],
      angaben,
    }),
  };
}

/**
 * Erzeugt das PDF für einen Ergo-Therapiebericht (v:2, art:'ergo').
 * Keine Preise, kein Physio-Block, keine Messreihen. Prognose & Änderungsvorschläge nur bei fortsetzung_noetig === true.
 *
 * @param {{ snapshot?: any, art?: string, verlauf?: string, datum?: Date | string }} daten
 * @param {{ passwort?: string | null, faxDeckblatt?: boolean }} [opt]
 * @returns {Promise<Buffer>}
 */
export function erzeugeErgoBerichtPdf({ snapshot, art = 'zwischenbericht', verlauf = '', datum = new Date() }, { passwort = null, faxDeckblatt = false } = {}) {
  const opts = { size: 'A4', margins: { top: 56, bottom: 56, left: 62, right: 62 }, info: { Title: 'Therapiebericht Ergotherapie' } };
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

  const s = snapshot || {};
  const p = s.praxis || {};
  const breite = doc.page.width - 124;

  if (faxDeckblatt) {
    doc.font('Helvetica-Bold').fontSize(22).text('TELEFAX');
    doc.moveDown(0.8);
    doc.font('Helvetica-Bold').fontSize(10).text('Absender (Praxis):');
    doc.font('Helvetica').fontSize(10).fillColor('#000');
    if (p.name) doc.text(p.name);
    const anschrift = [p.strasse, p.plzOrt].filter(Boolean).join(', ');
    if (anschrift) doc.text(anschrift);
    if (p.telefon) doc.text(`Tel.: ${p.telefon}`);
    if (p.fax) doc.text(`Fax: ${p.fax}`);
    doc.moveDown(0.8);
    doc.font('Helvetica-Bold').fontSize(10).text('Empfänger:');
    doc.font('Helvetica').fontSize(10);
    if (s.arzt) {
      if (s.arzt.name) doc.text(s.arzt.name);
      if (s.arzt.praxis) doc.text(s.arzt.praxis);
      if (s.arzt.fax) doc.text(`Fax: ${s.arzt.fax}`);
      if (s.arzt.telefon) doc.text(`Tel.: ${s.arzt.telefon}`);
    } else {
      doc.text('—');
    }
    doc.moveDown(0.8);
    const dStr = datumDE(datum instanceof Date ? datum.toISOString() : datum);
    if (dStr) doc.text(`Datum: ${dStr}`);
    doc.font('Helvetica-Bold').fontSize(10).text('Betreff: ', { continued: true })
      .font('Helvetica').text('Therapiebericht Ergotherapie');
    doc.moveDown(1.2);
    doc.font('Helvetica-Bold').fontSize(9).text('Bei Fehlzustellung bitte telefonisch benachrichtigen.');
    doc.moveDown(0.4);
    doc.font('Helvetica').fontSize(8).fillColor('#333')
      .text('Vertraulich – dieses Fax kann Gesundheitsdaten enthalten, die der ärztlichen Schweigepflicht (§ 203 StGB) unterliegen. Es ist ausschließlich für den oben genannten Empfänger bestimmt.', { width: breite });
    doc.fillColor('#000');
    doc.addPage();
  }

  // Kopf: Praxis
  doc.font('Helvetica-Bold').fontSize(12).text(p.name || '', { width: breite });
  doc.font('Helvetica').fontSize(9).fillColor('#333')
    .text([p.strasse, p.plzOrt].filter(Boolean).join(' · '))
    .text([p.telefon && `Tel. ${p.telefon}`, p.email].filter(Boolean).join(' · '));
  doc.fillColor('#000').moveDown(1.4);

  if (s.arzt) {
    doc.fontSize(10).text(s.arzt.name || '');
    if (s.arzt.praxis) doc.text(s.arzt.praxis);
    if (s.arzt.adresse) doc.text(s.arzt.adresse);
  }
  doc.moveDown(0.8).fontSize(10).text(datumDE(datum instanceof Date ? datum.toISOString() : datum), { align: 'right' });
  doc.moveDown(0.8);

  const artLabel = art === 'abschlussbericht' ? 'Abschlussbericht' : 'Zwischenbericht';
  const titel = s.ist_blanko
    ? `Therapiebericht Ergotherapie (Blankoverordnung) – ${artLabel}`
    : `Therapiebericht Ergotherapie – ${artLabel}`;
  doc.font('Helvetica-Bold').fontSize(13).text(titel, { width: breite });
  doc.moveDown(0.6);

  /** @param {string} label @param {unknown} wert */
  const zeile = (label, wert) => {
    if (!t(wert)) return;
    doc.font('Helvetica-Bold').fontSize(10).text(`${label}: `, { continued: true })
      .font('Helvetica').text(String(wert));
  };
  /** @param {string} ueberschrift */
  const abschnitt = (ueberschrift) => {
    doc.moveDown(0.8).font('Helvetica-Bold').fontSize(11).text(ueberschrift);
    doc.moveDown(0.2).font('Helvetica').fontSize(10);
  };

  const pat = s.patient || {};
  zeile('Patient/in', [pat.name, pat.geburtsdatum && `geb. ${datumDE(pat.geburtsdatum)}`].filter(Boolean).join(', '));
  const v = s.verordnung || {};
  zeile('Verordnung vom', datumDE(v.ausstellungsdatum));
  zeile('Diagnose', [v.icd?.join(', '), v.diagnosegruppe && `Diagnosegruppe ${v.diagnosegruppe}`, v.diagnose].filter(Boolean).join(' · '));
  if (!s.ist_blanko) zeile('Heilmittel', v.heilmittel);

  const beh = Array.isArray(s.behandlungen) ? s.behandlungen : [];
  if (beh.length) {
    const zeitraum = beh.length > 1 ? `${datumDE(beh[0].datum)} – ${datumDE(beh[beh.length - 1].datum)}` : datumDE(beh[0].datum);
    const menge = v.einheiten_altsystem && v.einheiten_verordnet
      ? `${beh.length} von ${v.einheiten_verordnet} verordneten Einheiten, davor ${v.einheiten_altsystem} erbracht`
      : v.einheiten_verordnet ? `${beh.length} von ${v.einheiten_verordnet} verordneten Einheiten` : `${beh.length} erledigte ${beh.length === 1 ? 'Sitzung' : 'Sitzungen'}`;
    zeile('Behandlungszeitraum', `${zeitraum} (${menge})`);
  }

  // Stand der Ziele aus aktuellem Ergo-Befund
  const bz = s.befund_ziele;
  if (bz && Array.isArray(bz.ziele) && bz.ziele.length) {
    abschnitt(`Stand der Therapieziele${bz.befund_datum ? ` (Befund vom ${datumDE(bz.befund_datum)})` : ''}`);
    for (const z of bz.ziele) {
      doc.text(`• ${z.text}${z.stand ? ` — Stand: ${z.stand}` : ''}`, { width: breite });
    }
  }

  // Therapieverlauf
  if (t(verlauf)) {
    abschnitt('Therapieverlauf');
    doc.text(t(verlauf), { width: breite });
  }

  // Blanko-Pflichtangaben (§ 125a)
  const bp = s.angaben?.blanko_pflicht;
  if (s.ist_blanko && bp) {
    abschnitt('Angaben zur Blankoverordnung');
    if (!bp.vollstaendig && Array.isArray(bp.fehlend) && bp.fehlend.length) {
      doc.font('Helvetica-Bold').fontSize(9.5)
        .text(`Status: unvollständig — ${bp.fehlend.join('; ')}`, { width: breite });
      doc.font('Helvetica').fontSize(10).moveDown(0.3);
    }
    zeile('Therapieziel', bp.ziel || '—');
    zeile('Ergebnis', bp.ergebnis || '—');
    const hmText = Array.isArray(bp.heilmittel_termine) && bp.heilmittel_termine.length
      ? bp.heilmittel_termine.map((/** @type {any} */ h) => `${h.heilmittel} (${h.termine} ${h.termine === 1 ? 'Termin' : 'Termine'})`).join(', ')
      : '—';
    zeile('Heilmittel und Terminzahl', hmText);
    zeile('Zeitintervalle (ZI)', bp.zeitintervalle != null ? `${bp.zeitintervalle} ZI` : '—');
    zeile('Frequenz', bp.frequenz || '—');
  }

  // Fortsetzung nötig ja/nein — Prognose und Änderungsvorschläge NUR bei ja!
  const ang = s.angaben || {};
  const fortsetzung = ang.fortsetzung_noetig === true;
  abschnitt('Fortsetzung der Therapie');
  doc.text(`Fortsetzung erforderlich: ${fortsetzung ? 'Ja' : 'Nein'}`, { width: breite });
  if (fortsetzung) {
    if (t(ang.prognose)) {
      doc.moveDown(0.3).font('Helvetica-Bold').fontSize(10).text('Prognose: ', { continued: true })
        .font('Helvetica').text(t(ang.prognose), { width: breite });
    }
    if (t(ang.aenderungsvorschlaege)) {
      doc.moveDown(0.3).font('Helvetica-Bold').fontSize(10).text('Änderungsvorschläge: ', { continued: true })
        .font('Helvetica').text(t(ang.aenderungsvorschlaege), { width: breite });
    }
  }

  doc.moveDown(1.8).font('Helvetica').fontSize(10).text('Mit freundlichen kollegialen Grüßen');
  doc.moveDown(2).text(p.inhaber || p.name || '');

  doc.moveDown(1.6).fontSize(8).fillColor('#444')
    .text('Vertraulich – enthält Gesundheitsdaten, die der Schweigepflicht (§ 203 StGB) unterliegen. Nur für den genannten Empfänger bestimmt.', { width: breite });

  doc.end();
  return fertig;
}

/* ── Abrechnung Position 59702 (Punkt 3, rein serverseitig) ──────────────── */

/**
 * Erstes gültiges `versendet_am` aus einer Liste von `therapieberichte`-Zeilen. Der erste Versand, nicht der letzte:
 * Sonst trüge eine Korrektur nach erneutem Versand ein anderes Leistungsdatum als die ursprüngliche Datei.
 * @param {Array<{ versendet_am?: string | null }>} berichte
 * @returns {string | null}
 */
export function erstesBerichtDatum(berichte) {
  let best = null;
  let bestMs = Infinity;
  for (const b of berichte || []) {
    if (!b?.versendet_am) continue;
    const ms = new Date(b.versendet_am).getTime();
    if (Number.isNaN(ms)) continue;
    if (ms < bestMs) { bestMs = ms; best = String(b.versendet_am); }
  }
  return best;
}

/**
 * Entscheidet serverseitig, ob die Übermittlungsgebühr X9702 (59702/69702/89702)
 * zur Ergo-Verordnung in die § 302-Kassendatei aufgenommen wird:
 *   - nur Ergotherapie; bei der Blankoverordnung ist es Position 59741 (§ 125a Anlage 2)
 *   - nur wenn `rx.bericht_angefordert === true`
 *   - nur wenn serverseitig ein `therapieberichte.versendet_am` vorliegt
 *   - genau einmal, Zuzahlung 0 (`position_frei: true`, `zuzahlungProPos: 0`).
 *
 * @param {{ rx: any, bereich: string, berichtVersendetAm: string | null, abrechnungscode?: string }} p
 */
export function ergoBerichtLeistungszeile({ rx, bereich, berichtVersendetAm, abrechnungscode = '26' }) {
  if (fachbereichKanon(bereich) !== 'ergo') return null;
  if (!rx || rx.bericht_angefordert !== true) return null;
  if (!berichtVersendetAm) return null;
  const d = new Date(berichtVersendetAm);
  if (Number.isNaN(d.getTime())) return null;

  const datumLeistung = berlinHeute(d);
  const blanko = rx.is_blanko === true, code = blanko ? 'X9741' : 'X9702';
  const { preis_eur: einzelbetrag } = resolvePreis({
    bereich: 'ergo',
    code,
    datum: datumLeistung,
    verordnungsdatum: rx.ausstellungsdatum || null,
    abrechnungscode,
    abrechnung: true,
    blanko,
  });

  return {
    positionsnummer: positionsnummerFuer('ergo', code, abrechnungscode),
    datumLeistung,
    anzahl: 1,
    einzelbetrag,
    zuzahlungProPos: 0,
    position_frei: true,
    therapistId: null,
    requiredCert: null,
    hasCert: true,
  };
}

/**
 * Lädt für alle angeforderten Ergo-Verordnungen das serverseitige `versendet_am`
 * aus `therapieberichte`. Browser-Angaben spielen keine Rolle.
 *
 * @param {any} supabase
 * @param {string} tenantId
 * @param {any[]} rxRows
 * @returns {Promise<Map<string, string>>}
 */
export async function haengeBerichtVersandAn(supabase, tenantId, rxRows) {
  /** @type {Map<string, string>} */
  const map = new Map();
  const ids = (rxRows || [])
    .filter((r) => r?.id && istErgoBericht(r) && r.bericht_angefordert === true)
    .map((r) => r.id);
  if (!ids.length) return map;

  const { data, error } = await supabase
    .from('therapieberichte')
    .select('prescription_id, versendet_am')
    .eq('owner_id', tenantId)
    .in('prescription_id', ids)
    .not('versendet_am', 'is', null);
  if (error) throw error;

  /** @type {Map<string, Array<{ versendet_am?: string | null }>>} */
  const gruppen = new Map();
  for (const row of data || []) {
    if (!row?.prescription_id || !row?.versendet_am) continue;
    const arr = gruppen.get(row.prescription_id) || [];
    arr.push(row);
    gruppen.set(row.prescription_id, arr);
  }
  for (const [rxId, liste] of gruppen) {
    const neu = erstesBerichtDatum(liste);
    if (neu) map.set(rxId, neu);
  }
  return map;
}
