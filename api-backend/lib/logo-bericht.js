// Berichte der Logopädie nach Vertrag § 125 Abs. 1 SGB V, Anlage 1 (gültig ab 01.07.2026):
//   anhang_a  Verordnungs-Bericht: nur wenn auf der Verordnung angekreuzt, zum Abschluss der Verordnung (Ziffer 7, 7.1)
//   anhang_c  ausführlicher Bericht: nur auf schriftliche Anforderung mit Anhang B (Ziffer 7.2)
//
// Warum eine eigene Datei: Für die Logopädie schreibt der Vertrag beide Formulare vor. Physio, Ergo und Podologie und alle
// gespeicherten Berichte (snapshot.v = 1) bleiben in therapiebericht.js unberührt.
// Was Praxura nicht weiß, bleibt eine leere Zeile zum Ausfüllen von Hand. Befunde und Messreihen der Physiotherapie werden
// hier gar nicht erst gelesen.
// Zuerst benutzt: routes/dokument-mail.js; gezeichnet wird aus erzeugeBerichtPdf(), wenn snapshot.v = 2 ist.

import { logoZeile } from '../ai/validators/logoZeilenRegeln.js';
import { fachbereichKanon, findeBereichPosition } from '../billing/codes/fachbereich.js';
import { mitAusstehendenSitzungen } from '../billing/zuzahlung/verordnung-soll.js';
import { berlinHeute } from './berlin-tag.js';

export const LOGO_VORLAGEN = Object.freeze({
  anhang_a: 'Verordnungsbericht (Anhang A)',
  anhang_c: 'Ausführlicher Bericht auf Anforderung (Anhang C)',
});

/** Empfehlungen in der Reihenfolge der Formulare. „Beginn" steht nur in Anhang C. */
const EMPFEHLUNGEN = Object.freeze({
  beginn: 'Beginn einer Therapie',
  fortfuehrung: 'Fortführung der Therapie',
  pause: 'Therapiepause',
  beendigung: 'Beendigung der Therapie',
  wiedervorstellung: 'Wiedervorstellung',
  andere_therapie: 'andere Therapie',
});

/** Wer den ausführlichen Bericht anfordern darf (Anhang B). */
const ANFORDERER = Object.freeze({ arzt: 'Ärztin oder Arzt', md: 'Medizinischer Dienst', andere: 'andere Stelle' });

const MAX_TEXT = 4000;
const MAX_ZEILE = 200;
/** Felder mit festem Platz in Anhang A. Dieselben Grenzen hat die Maske: Auf dem Ausdruck darf nichts abgeschnitten sein. */
const MAX_DIAGNOSE = 500;
const MAX_KURZ = 40;

/** Freitextfelder von Anhang C in Formularreihenfolge. `verlauf` liegt wie bei jedem Bericht in der Spalte. */
const TEXTE_C = ['diagnostik', 'status', 'ziele', 'inhalt', 'stand', 'compliance', 'prognose', 'begruendung'];

const t = (/** @type {unknown} */ w) => String(w ?? '').trim();
const kurz = (/** @type {unknown} */ w, max = MAX_KURZ) => t(w).replace(/\s+/g, ' ').slice(0, max);
const datumDE = (/** @type {unknown} */ w) => t(w).slice(0, 10).split('-').reverse().join('.');

/** Fehler mit Status und Meldung für die Praxis. @param {number} status @param {string} message @param {string} [code] */
export function berichtFehler(status, message, code) {
  return Object.assign(new Error(message), { status, fuerPraxis: true, ...(code ? { code } : {}) });
}

/** @param {any} rx */
export const istLogoBericht = (rx) => fachbereichKanon(rx?.therapie_bereich) === 'logo';

/**
 * Eingaben der Logo-Maske prüfen. Nur die Felder der gewählten Vorlage kommen durch: Was die Maske beim Wechsel der Vorlage
 * verdeckt, darf nicht ungesehen gespeichert werden.
 * Warum: art und empfehlung_code haben in der Datenbank eine feste Werteliste. Zuerst benutzt: POST /dokument/therapiebericht.
 * @param {any} body
 * @param {(body: any) => { fehler?: string, werte?: any }} pruefeEingabe  gemeinsame Prüfung (Aktion, Verordnung, E-Mail)
 * @returns {{ fehler?: string, werte?: any }}
 */
export function pruefeLogoEingabe(body, pruefeEingabe) {
  const vorlage = body?.vorlage;
  if (typeof vorlage !== 'string' || !Object.hasOwn(LOGO_VORLAGEN, vorlage)) return { fehler: 'Unbekannte Berichtsvorlage.' };
  const vorgaben = body.aktion === 'vorgaben';
  const { fehler, werte } = pruefeEingabe(vorgaben ? { ...body, aktion: 'vorschau' } : body);
  if (fehler) return { fehler };
  const speichert = !vorgaben && werte.aktion !== 'vorschau';
  const bericht_id = String(body.bericht_id || '').toLowerCase();
  if (speichert && !/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(bericht_id)) return { fehler: 'Der Bericht hat keine Kennung. Bitte die Seite neu laden.' };

  const a = body.angaben && typeof body.angaben === 'object' ? body.angaben : {};
  const istC = vorlage === 'anhang_c';
  const gewaehlt = Array.isArray(a.empfehlungen) ? a.empfehlungen : [];
  const empfehlungen = Object.keys(EMPFEHLUNGEN).filter((k) => gewaehlt.includes(k) && (istC || k !== 'beginn'));
  /** @type {Record<string, any>} */
  const angaben = {
    therapeutische_diagnose: kurz(a.therapeutische_diagnose, MAX_DIAGNOSE),
    empfehlungen,
    wiedervorstellung: empfehlungen.includes('wiedervorstellung') ? kurz(a.wiedervorstellung) : '',
    andere_therapie: empfehlungen.includes('andere_therapie') ? kurz(a.andere_therapie) : '',
  };
  if (istC) {
    angaben.anforderer = typeof a.anforderer === 'string' && Object.hasOwn(ANFORDERER, a.anforderer) ? a.anforderer : null;
    angaben.anforderer_name = kurz(a.anforderer_name, MAX_ZEILE);
    angaben.in_behandlung = ['ja', 'nein'].includes(a.in_behandlung) ? a.in_behandlung : null;
    for (const k of TEXTE_C) angaben[k] = t(a[k]).slice(0, MAX_TEXT);
    // Gesundheitsdaten nur an die Stelle, die den Bericht angefordert hat.
    if ((werte.aktion === 'mail' || werte.aktion === 'fax') && !angaben.anforderer) return { fehler: 'Bitte auswählen, wer den Bericht angefordert hat.' };
    if (werte.aktion === 'mail' && angaben.anforderer !== 'arzt' && !werte.an_email) return { fehler: 'Bitte die E-Mail-Adresse der Stelle eintragen, die den Bericht angefordert hat.' };
    if (werte.aktion === 'fax' && angaben.anforderer !== 'arzt') return { fehler: 'Fax geht hier nur an die Arztpraxis der Verordnung. Bitte den Bericht drucken und selbst faxen.' };
  } else {
    // Rechte Spalte unter „Empfehlungen": Es gilt nur, was in der Maske stand. Die Verordnung füllt sie dort sichtbar vor.
    for (const k of ['einzel_minuten', 'gruppe_minuten', 'frequenz']) angaben[k] = kurz(a[k]);
    for (const k of ['doppelbehandlung', 'hausbesuch']) angaben[k] = a[k] === true;
  }
  return {
    werte: {
      ...werte, aktion: vorgaben ? 'vorgaben' : werte.aktion, vorlage, angaben, bericht_id,
      // Anhang A wird zum Abschluss der Verordnung geschrieben. Anhang C ist kein Abschluss und zählt für 33302 nie.
      art: istC ? 'zwischenbericht' : 'abschlussbericht',
      empfehlung: '',
      // Nur „Fortführung" allein deckt sich mit einem erlaubten Kode. Beendigung heißt nicht, dass das Ziel erreicht ist.
      empfehlung_code: empfehlungen.length === 1 && empfehlungen[0] === 'fortfuehrung' ? 'fortsetzung' : null,
    },
  };
}

/**
 * Heilmittelzeilen der Verordnung mit Zeit, Gruppe und Menge.
 * @param {any} rx
 * @returns {Array<{ minuten: number | null, gruppe: boolean, bekannt: boolean, angenommen: boolean, groesse: string, einheiten: number | null, doppelt: boolean }>}
 */
function heilmittelZeilen(rx) {
  const mehrere = Array.isArray(rx.heilmittel_items) ? rx.heilmittel_items.filter((/** @type {any} */ i) => i && typeof i === 'object') : [];
  const roh = mehrere.length ? mehrere : [{ code: rx.heilmittel_position, bezeichnung: rx.heilmittel, einheiten: rx.anzahl_einheiten, doppelbehandlung: rx.doppelbehandlung }];
  return roh.map((/** @type {any} */ i) => {
    const z = logoZeile({ code: i.code ?? i.position, bezeichnung: i.bezeichnung, minuten_angenommen: i.minuten_angenommen });
    const groesse = z?.gruppe && z.position ? /\((\d(?:-\d)?) Patienten\)/.exec(String(/** @type {any} */ (findeBereichPosition('logo', z.position))?.label || ''))?.[1] || '' : '';
    return { minuten: z?.minuten ?? null, gruppe: !!z?.gruppe, bekannt: !!z, angenommen: !!z?.angenommen, groesse, einheiten: Number(i.einheiten) || null, doppelt: !!i.doppelbehandlung };
  });
}

/**
 * Datenbankzeilen → Snapshot v:2. Ohne Datenbank testbar.
 * Warum: Der Bericht muss Jahre später gleich aussehen, auch wenn Patient oder Verordnung geändert wurden.
 * Zuerst benutzt: ladeLogoSnapshot().
 * @param {{ vorlage: string, angaben?: any, profil?: any, rx?: any, lead?: any, arzt?: any, sitzungen?: any[] }} daten
 */
export function baueLogoSnapshot({ vorlage, angaben = {}, profil = {}, rx = {}, lead = null, arzt = null, sitzungen = [] }) {
  const zeilen = heilmittelZeilen(rx);
  // Ohne Zeitangabe auf der Verordnung plant Praxura mit 30 Minuten. Das ist eine Annahme und gehört nicht auf den Bericht.
  const minuten = (/** @type {boolean} */ gruppe) => [...new Set(zeilen.filter((z) => z.bekannt && !z.angenommen && z.gruppe === gruppe && z.minuten).map((z) => z.minuten))].join(' / ');
  // Mengen aus derselben Quelle wie die Abrechnung: Bei Doppelbehandlung ist ein Termin zwei Einheiten.
  const { erbrachteEinheiten, verordneteEinheiten } = mitAusstehendenSitzungen({ ...rx, prescription_sessions: sitzungen }, berlinHeute(), 'logo');
  // done_at steht in UTC: Eine Behandlung kurz nach Mitternacht gehörte sonst zum Vortag.
  const tage = sitzungen.filter((s) => s.status === 'done').map((s) => (s.done_at ? berlinHeute(new Date(s.done_at)) : '')).filter(Boolean).sort();
  const anArzt = arzt && (vorlage === 'anhang_a' || angaben.anforderer === 'arzt');
  return {
    v: 2,
    vorlage,
    praxis: {
      name: t(profil.business_name),
      inhaber: t(profil.praxis_inhaber) || [t(profil.owner_first_name), t(profil.owner_last_name)].filter(Boolean).join(' '),
      strasse: [t(profil.street), t(profil.house_number)].filter(Boolean).join(' '),
      plzOrt: [t(profil.plz) || t(profil.zip), t(profil.city)].filter(Boolean).join(' '),
      telefon: t(profil.phone), email: t(profil.email), fax: '',
    },
    patient: {
      nachname: t(lead?.last_name) || (t(lead?.first_name) ? '' : t(lead?.title) || t(rx.patient_name)),
      vorname: t(lead?.first_name),
      geburtsdatum: t(lead?.geburtsdatum).slice(0, 10),
      krankenkasse: vorlage === 'anhang_c' ? t(lead?.krankenkasse) : '',
    },
    arzt: anArzt ? {
      name: t(arzt.arzt_name), praxis: t(arzt.praxis_name), adresse: t(arzt.adresse),
      fax: t(arzt.fax), email: t(arzt.email), telefon: t(arzt.telefon),
    } : null,
    verordnung: {
      bereich: t(rx.therapie_bereich),
      ausstellungsdatum: t(rx.ausstellungsdatum).slice(0, 10),
      diagnosegruppe: t(rx.diagnosegruppe),
      // Der Verordnungs-Bericht hat kein Feld für die ärztliche Diagnose, also kommt sie dort nicht mit.
      ...(vorlage === 'anhang_c' ? { icd: [t(rx.icd10), t(rx.icd10_2)].filter(Boolean), diagnose: t(rx.diagnose_freitext) } : {}),
      einheiten_verordnet: verordneteEinheiten || null,
      zeilen: zeilen.length > 1 ? zeilen.filter((z) => z.bekannt && z.einheiten).map(({ einheiten, gruppe, minuten: m, angenommen }) => ({ einheiten, gruppe, minuten: angenommen ? null : m })) : [],
      einzel: zeilen.some((z) => z.bekannt && !z.gruppe),
      gruppe: zeilen.some((z) => z.gruppe),
      einzel_minuten: minuten(false),
      gruppe_minuten: minuten(true),
      gruppe_groesse: [...new Set(zeilen.map((z) => z.groesse).filter(Boolean))].join(' / '),
      zeit_angenommen: zeilen.some((z) => z.angenommen),
      doppelbehandlung: !!rx.doppelbehandlung || zeilen.some((z) => z.doppelt),
      frequenz: t(rx.frequenz),
      hausbesuch: rx.hausbesuch === true,
      bericht_angefordert: rx.bericht_angefordert === true,
    },
    // Ohne abgeschlossene Behandlung bleibt die Menge leer: Eine 0 wäre eine Aussage, die niemand geprüft hat.
    erbracht: { anzahl: erbrachteEinheiten || null, von: tage[0] || '', bis: tage[tage.length - 1] || '' },
    angaben,
  };
}

/**
 * Verordnung lesen, Recht prüfen, dann erst Patientendaten laden. Jeder Ladefehler bricht ab.
 * Warum: Das Backend liest an den Zeilenrechten der Datenbank vorbei. Zuerst benutzt: POST /dokument/therapiebericht.
 * @param {any} supabase
 * @param {string} tenantId
 * @param {{ prescription_id: string, vorlage: string, angaben: any, aktion?: string }} werte
 * @param {(zeile: any) => Promise<boolean>} darf  Recht auf die Dokumentation für die Praxis dieser Zeile
 */
export async function ladeLogoSnapshot(supabase, tenantId, { prescription_id, vorlage, angaben, aktion }, darf) {
  const { data: rx, error } = await supabase.from('prescriptions')
    .select('id, owner_id, business_id, patient_id, arzt_id, patient_name, therapie_bereich, ausstellungsdatum, diagnosegruppe, icd10, icd10_2, diagnose_freitext, heilmittel, heilmittel_position, heilmittel_items, anzahl_einheiten, vorrangig_einheiten, doppelbehandlung, frequenz, hausbesuch, bericht_angefordert')
    .eq('id', prescription_id).maybeSingle();
  if (error) throw error;
  if (!rx || rx.owner_id !== tenantId) throw berichtFehler(404, 'Verordnung nicht gefunden.');
  if (!istLogoBericht(rx)) throw berichtFehler(400, 'Diese Vorlage gibt es nur für die Logopädie.');
  if (!(await darf(rx))) throw keinRecht();

  const [profilR, leadR, arztR, sitzR] = await Promise.all([
    supabase.from('profiles')
      .select('business_name, praxis_inhaber, owner_first_name, owner_last_name, street, house_number, plz, zip, city, phone, email')
      .eq('id', tenantId).maybeSingle(),
    rx.patient_id
      ? supabase.from('leads').select('first_name, last_name, title, geburtsdatum, krankenkasse').eq('id', rx.patient_id).eq('owner_id', tenantId).maybeSingle()
      : { data: null, error: null },
    rx.arzt_id
      ? supabase.from('aerzte').select('arzt_name, praxis_name, adresse, fax, email, telefon').eq('id', rx.arzt_id).eq('owner_id', tenantId).maybeSingle()
      : { data: null, error: null },
    supabase.from('prescription_sessions').select('status, done_at, heilmittel_index').eq('prescription_id', rx.id).eq('status', 'done'),
  ]);
  for (const r of [profilR, leadR, arztR, sitzR]) if (r.error) throw r.error;
  // Zum Vorbelegen braucht die Maske die Adresse der Arztpraxis, bevor jemand den Anforderer gewählt hat.
  const fuer = aktion === 'vorgaben' ? { ...angaben, anforderer: 'arzt' } : angaben;
  return { rx, snapshot: baueLogoSnapshot({ vorlage, angaben: fuer, profil: profilR.data || {}, rx, lead: leadR.data, arzt: arztR.data, sitzungen: sitzR.data || [] }) };
}

export const keinRecht = () => berichtFehler(403, 'Für diesen Bericht fehlt die Berechtigung „Notizen“. Bitte die Praxisinhaberin oder den Praxisinhaber fragen.', 'KEINE_BERECHTIGUNG');

/* ── Zeichnen ─────────────────────────────────────────────────────────────── */

const WINANSI_EXTRA = '€‚ƒ„…†‡ˆ‰Š‹ŒŽ‘’“”•–—˜™š›œžŸ';
const ERSATZ = /** @type {Record<string, string>} */ ({ 'ı': 'i', 'ł': 'l', 'Ł': 'L', 'đ': 'd', 'Đ': 'D', '≥': '>=', '≤': '<=', '→': '->', '−': '-', '☐': '', '\t': ' ', '\r': '' });
/**
 * Die Standardschrift im PDF kennt nur westeuropäische Zeichen. Ein „ş" verschob sonst den ganzen Rest der Zeile zu Zeichensalat.
 * Fremde Buchstaben verlieren ihr Zeichen (ş → s), alles andere wird „?".
 * @param {unknown} wert
 */
export function druckbar(wert) {
  return [...String(wert ?? '').normalize('NFC')].map((z) => {
    if (z === '\n' || (z >= ' ' && z <= '~') || (z >= '\u00a0' && z <= 'ÿ') || WINANSI_EXTRA.includes(z)) return z;
    if (z in ERSATZ) return ERSATZ[z];
    const ohne = z.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    return /^[ -~]+$/.test(ohne) ? ohne : ohne ? '?' : '';
  }).join('');
}

const RAND = 62;
const FETT = 'Helvetica-Bold';
const NORMAL = 'Helvetica';

/** @param {any} doc @param {number} x @param {number} y @param {boolean} an @param {string} label */
function kaestchen(doc, x, y, an, label) {
  doc.lineWidth(0.8).rect(x, y, 8, 8).stroke();
  if (an) doc.moveTo(x + 1.5, y + 1.5).lineTo(x + 6.5, y + 6.5).moveTo(x + 6.5, y + 1.5).lineTo(x + 1.5, y + 6.5).stroke();
  doc.font(NORMAL).fontSize(9).text(label, x + 13, y, { lineBreak: false });
  return x + 13 + doc.widthOfString(label) + 5;
}
/** Leere Zeile zum Ausfüllen von Hand. @param {any} doc @param {number} x @param {number} y @param {number} bis */
function linie(doc, x, y, bis) { doc.lineWidth(0.5).moveTo(x, y).lineTo(bis, y).stroke(); }
/** Wert oder leere Zeile, eine Zeile hoch. @param {any} doc @param {unknown} wert @param {number} x @param {number} y @param {number} bis */
function wertOderLinie(doc, wert, x, y, bis) {
  const s = druckbar(wert);
  if (!s) { linie(doc, x, y + 9, bis); return; }
  let groesse = 9;
  doc.font(NORMAL).fontSize(groesse);
  while (groesse > 6 && doc.widthOfString(s) > bis - x) doc.fontSize(groesse -= 0.5);
  doc.text(s, x, y, { width: bis - x, height: 11, ellipsis: true });
}

/**
 * Jedes weitere Blatt trägt Name, Verordnung und Datum: Ein loses Blatt muss zuzuordnen sein.
 * Der Text darunter läuft immer in Helvetica 10 weiter. @param {any} doc @param {any} s @param {string} tag
 */
function folgeblaetterBeschriften(doc, s, tag) {
  const { patient: pat = {}, verordnung: v = {} } = s;
  const zeile = druckbar([[pat.vorname, pat.nachname].filter(Boolean).join(' '), pat.geburtsdatum && `geb. ${datumDE(pat.geburtsdatum)}`,
    v.ausstellungsdatum && `Verordnung vom ${datumDE(v.ausstellungsdatum)}`, `Bericht vom ${tag}`].filter(Boolean).join(' · '));
  let blatt = 1;
  doc.on('pageAdded', () => {
    const { x, y } = doc;
    blatt += 1;
    doc.font(NORMAL).fontSize(8).text(`${zeile} · Blatt ${blatt}`, RAND, 28, { lineBreak: false }).fontSize(10);
    doc.x = x; doc.y = y;
  });
}

/** Fußzeile des Vordrucks, Zeile für Zeile. */
const FUSS_C = [
  'Anhang C zu Anlage 1 zum Vertrag nach § 125 Absatz 1 SGB V: Bericht',
  'Für die Versicherte oder den Versicherten von Ärztinnen oder Ärzten, Medizinischem Dienst und anderen vergleichbaren',
  'Institutionen angeforderter Bericht',
  '(kein Bericht i. S. § 13 Absatz 2 lit. d, § 16 Absatz 7 HeilM-RL oder § 11 Absatz 2 lit. c, § 15 Absatz 5 HeilM-RL ZÄ)',
];
/** Unterer Rand in Anhang C: Platz für die Fußzeile. */
const RAND_UNTEN_C = 92;

/**
 * Fußzeile und „Seite x von y" auf jede Seite des Berichts. Ein Fax-Deckblatt davor zählt nicht mit.
 * Warum erst am Ende: Vorher steht die Seitenzahl nicht fest. Zuerst benutzt: zeichneLogoBericht().
 * @param {any} doc  mit bufferPages @param {number} erste  Index der ersten Berichtsseite
 */
function fusszeilenAnhangC(doc, erste) {
  const { count } = doc.bufferedPageRange();
  for (let i = erste; i < count; i++) {
    doc.switchToPage(i);
    const oben = doc.page.height - RAND_UNTEN_C + 14;
    doc.fillColor('#000').font(NORMAL).fontSize(7);
    [...FUSS_C, `Seite ${i - erste + 1} von ${count - erste}`].forEach((z, n) => doc.text(z, RAND, oben + n * 10, { lineBreak: false }));
  }
}

/** Praxis und Empfänger. @param {any} doc @param {any} s @param {string} [empfaenger] */
function briefkopf(doc, s, empfaenger) {
  const p = s.praxis || {};
  const breite = doc.page.width - 2 * RAND;
  doc.fillColor('#000').font(FETT).fontSize(12).text(druckbar(p.name), RAND, doc.y, { width: breite });
  doc.font(NORMAL).fontSize(9).text(druckbar([p.strasse, p.plzOrt].filter(Boolean).join(' · ')))
    .text(druckbar([p.telefon && `Tel. ${p.telefon}`, p.email].filter(Boolean).join(' · ')));
  doc.moveDown(1.2).fontSize(10);
  const a = s.arzt;
  if (a) {
    for (const z of [a.name, a.praxis, a.adresse]) if (z) doc.text(druckbar(z));
    const wege = [a.fax && `Fax ${a.fax}`, a.email].filter(Boolean).join(' · ');
    if (wege) doc.fontSize(9).text(druckbar(wege));
  } else if (empfaenger) doc.text(druckbar(empfaenger));
  doc.moveDown(1);
}

/** Anhang A: ein Blatt im Aufbau des Formulars. @param {any} doc @param {any} s @param {string} verlauf @param {string} tag */
function zeichneAnhangA(doc, s, verlauf, tag) {
  const { patient: pat = {}, verordnung: v = {}, angaben: a = {} } = s;
  briefkopf(doc, s);
  const L = RAND, B = doc.page.width - 2 * RAND, M = L + B / 2, R = L + B, P = 7;
  const oben = Math.max(doc.y, 190);
  const titel = (/** @type {string} */ w, /** @type {number} */ x, /** @type {number} */ y) => doc.font(FETT).fontSize(9).text(w, x, y, { width: B / 2 - 2 * P });

  doc.font(FETT).fontSize(13).text('Verordnungs-Bericht', L, oben + 6, { width: B, align: 'center' });
  // Personalien | Verordnung
  const y1 = oben + 26;
  titel('Personalien der oder des Versicherten', L + P, y1 + 6);
  [['Name', pat.nachname], ['Vorname', pat.vorname], ['geb. am', datumDE(pat.geburtsdatum)]].forEach(([label, wert], i) => {
    doc.font(NORMAL).fontSize(9).text(label, L + P, y1 + 26 + i * 20, { lineBreak: false });
    wertOderLinie(doc, wert, L + P + 48, y1 + 26 + i * 20, M - P);
  });
  titel('Verordnungsdatum', M + P, y1 + 6); wertOderLinie(doc, datumDE(v.ausstellungsdatum), M + P + 95, y1 + 6, R - P);
  titel('Diagnosegruppe', M + P, y1 + 22); wertOderLinie(doc, v.diagnosegruppe, M + P + 95, y1 + 22, R - P);
  titel('Therapeutische Diagnose', M + P, y1 + 38);
  const td = druckbar(a.therapeutische_diagnose);
  let y2 = y1 + 92;
  if (td) {
    doc.font(NORMAL).fontSize(9);
    const h = doc.heightOfString(td, { width: B / 2 - 2 * P });
    y2 = Math.max(y2, y1 + 52 + Math.min(h, 170) + 6);
    doc.text(td, M + P, y1 + 52, { width: B / 2 - 2 * P, height: 170, ellipsis: true });
  } else for (const d of [62, 74, 86]) linie(doc, M + P, y1 + d, R - P);

  // Empfehlungen
  doc.font(FETT).fontSize(9).text('Empfehlungen der Therapeutin oder des Therapeuten', L + P, y2 + 6, { lineBreak: false });
  const hat = (/** @type {string} */ k) => (a.empfehlungen || []).includes(k);
  Object.entries(EMPFEHLUNGEN).filter(([k]) => k !== 'beginn').forEach(([k, label], i) => {
    const y = y2 + 24 + i * 15;
    const x = kaestchen(doc, L + P, y, hat(k), label);
    if (k === 'wiedervorstellung' || k === 'andere_therapie') wertOderLinie(doc, a[k], x, y, M - P);
  });
  /** @type {Array<[string, boolean, string | null]>} */
  const rechts = [
    ['Einzeltherapie Minuten', !!a.einzel_minuten, a.einzel_minuten || ''], ['Gruppentherapie Minuten', !!a.gruppe_minuten, a.gruppe_minuten || ''],
    ['Doppelbehandlung', !!a.doppelbehandlung, null], ['Frequenz Anzahl/Woche', !!a.frequenz, a.frequenz || ''], ['Hausbesuch', !!a.hausbesuch, null],
  ];
  rechts.forEach(([label, an, wert], i) => {
    const y = y2 + 24 + i * 15;
    const x = kaestchen(doc, M + P, y, an, label);
    if (wert !== null) wertOderLinie(doc, wert, x, y, R - P);
  });

  // Verlauf | Datum, Stempel, Unterschrift
  const y3 = y2 + 104, unten = doc.page.height - 100, breite = B / 2 - 2 * P;
  titel('Zusammenfassung Therapieverlauf,\nggf. Begründung zur Empfehlung', L + P, y3 + 6);
  const text = druckbar(verlauf);
  doc.font(NORMAL).fontSize(9);
  const passt = doc.heightOfString(text, { width: breite }) <= unten - y3 - 40;
  if (!text) for (let y = y3 + 48; y < unten - 6; y += 16) linie(doc, L + P, y, M - P);
  else doc.text(passt ? text : 'Siehe Fortsetzung auf der nächsten Seite.', L + P, y3 + 32, { width: breite });
  titel('Datum', M + P, y3 + 6); wertOderLinie(doc, tag, M + P + 95, y3 + 6, R - P);
  titel('Praxisstempel oder Adressdaten,', M + P, y3 + 26);
  doc.font(NORMAL).fontSize(7.5).text('wenn nicht im Briefkopf', M + P, y3 + 37, { lineBreak: false });
  linie(doc, M + P, unten - 34, R - P);
  titel('Unterschrift Therapeutin / Therapeut,', M + P, unten - 28);
  doc.font(NORMAL).fontSize(7.5).text('wenn nicht digital versendet', M + P, unten - 16, { lineBreak: false });

  doc.lineWidth(0.8).rect(L, oben, B, unten - oben).stroke();
  for (const y of [y1, y2, y3]) linie(doc, L, y, R);
  doc.moveTo(M, y1).lineTo(M, y2).moveTo(M, y3).lineTo(M, unten).stroke();
  doc.fontSize(7.5).text('Anhang A zu Anlage 1 zum Vertrag nach § 125 Absatz 1 SGB V: Verordnungs-Bericht', L, unten + 5, { lineBreak: false });
  doc.text('Bericht gemäß § 13 Absatz 2 lit. d, § 16 Absatz 7 HeilM-RL / § 11 Absatz 2 lit. c, § 15 Absatz 5 HeilM-RL ZÄ', L, unten + 15, { lineBreak: false });

  if (text && !passt) {
    doc.addPage();
    doc.font(FETT).fontSize(11).text('Fortsetzung: Zusammenfassung Therapieverlauf, ggf. Begründung zur Empfehlung', L, 56, { width: B });
    doc.moveDown(0.8).font(NORMAL).fontSize(10).text(text, { width: B });
  }
}

/** Anhang C: fließt über mehrere Seiten. @param {any} doc @param {any} s @param {string} verlauf @param {string} tag */
function zeichneAnhangC(doc, s, verlauf, tag) {
  const { patient: pat = {}, verordnung: v = {}, erbracht: e = {}, angaben: a = {} } = s;
  const L = RAND, B = doc.page.width - 2 * RAND, R = L + B, X = L + 185;
  const platz = (/** @type {number} */ h) => { if (doc.y + h > doc.page.height - RAND_UNTEN_C) doc.addPage(); };
  const wer = [a.anforderer && /** @type {Record<string, string>} */ (ANFORDERER)[a.anforderer], a.anforderer_name].filter(Boolean).join(': ');
  briefkopf(doc, s, a.anforderer_name);

  const kopf = (/** @type {string} */ w) => { platz(46); doc.moveDown(0.7).font(FETT).fontSize(11).text(w, L, doc.y, { width: B }); doc.moveDown(0.3); };
  /** Label links, Wert rechts, sonst leere Zeile. @param {string} label @param {unknown} wert */
  const zeile = (label, wert) => {
    const w = druckbar(wert);
    doc.font(NORMAL).fontSize(10);
    const h = Math.max(15, doc.heightOfString(label, { width: 175 }) + 3, w ? doc.heightOfString(w, { width: R - X }) + 3 : 0);
    platz(h);
    const y = doc.y;
    doc.text(label, L, y, { width: 175 });
    if (w) doc.text(w, X, y, { width: R - X }); else linie(doc, X, y + 10, R);
    doc.x = L; doc.y = y + h;
  };
  /** Überschrift und Text, sonst zwei leere Zeilen. @param {string} label @param {unknown} wert */
  const block = (label, wert) => {
    const w = druckbar(wert);
    platz(48);
    doc.font(FETT).fontSize(10).text(label, L, doc.y, { width: B });
    if (w) { doc.font(NORMAL).text(w, L, doc.y + 1, { width: B }); doc.y += 6; }
    else { const y = doc.y; linie(doc, L, y + 13, R); linie(doc, L, y + 29, R); doc.y = y + 36; }
  };
  /** @param {Array<[boolean, string, string?]>} felder  Kästchen untereinander, rechts davon ein Wert oder eine leere Zeile */
  const auswahl = (felder) => {
    for (const [an, label, wert] of felder) {
      platz(15);
      const y = doc.y;
      const x = kaestchen(doc, X, y, an, label);
      if (wert !== undefined) wertOderLinie(doc, wert, x, y, R);
      doc.x = L; doc.y = y + 14;
    }
  };

  doc.font(NORMAL).fontSize(10).text(`Datum ${tag}`, L, doc.y);
  doc.moveDown(0.8).font(FETT).fontSize(14).text('Bericht', L, doc.y);
  doc.moveDown(0.3);
  zeile('auf Anforderung von', wer);
  kopf('Versichertendaten');
  zeile('Name', [pat.vorname, pat.nachname].filter(Boolean).join(' '));
  zeile('Geburtsdatum', datumDE(pat.geburtsdatum));
  zeile('Krankenkasse', pat.krankenkasse);

  kopf('Behandlung');
  doc.font(FETT).fontSize(10).text('Heilmittel Stimm-, Sprech-, Sprach- und Schlucktherapie', L, doc.y); doc.y += 4;
  platz(30);
  const y0 = doc.y;
  doc.font(NORMAL).fontSize(10).text('Die oder der Versicherte ist bei mir in Behandlung', L, y0, { width: 175 });
  doc.y = y0;
  auswahl([[a.in_behandlung === 'ja', 'ja'], [a.in_behandlung === 'nein', 'nein']]);
  const jeZeile = (v.zeilen || []).map((/** @type {any} */ z) => `${z.einheiten} × ${z.gruppe ? 'Gruppe' : 'Einzel'}${z.minuten ? ` ${z.minuten} Min` : ''}`).join(', ');
  // Menge und Zeitraum gelten nur für diese Verordnung. Das muss dabeistehen, sonst wirkt eine lange Behandlung wie neu.
  const DIESE = ' (diese Verordnung)', LEER = '_'.repeat(12);
  zeile('Bisher verordnete Behandlungsmenge', `${v.einheiten_verordnet || LEER}${v.einheiten_verordnet && jeZeile ? ` (${jeZeile})` : ''}, Verordnung vom ${datumDE(v.ausstellungsdatum) || LEER}`);
  platz(62);
  const y4 = doc.y;
  doc.font(NORMAL).fontSize(10).text('Art der Therapie', L, y4, { width: 175 });
  doc.y = y4;
  auswahl([
    [!!v.einzel, 'Einzeltherapie, Minuten', v.einzel_minuten || ''],
    [!!v.gruppe, 'Gruppentherapie, Minuten', v.gruppe_minuten || ''],
  ]);
  const y5 = doc.y;
  doc.font(NORMAL).fontSize(9).text('Gruppengröße, Personen', X + 13, y5, { lineBreak: false });
  wertOderLinie(doc, v.gruppe_groesse, X + 13 + 108, y5, R);
  doc.x = L; doc.y = y5 + 14;
  auswahl([[!!v.doppelbehandlung, 'Doppelbehandlung']]);
  zeile('Bisher abgegebene Behandlungsmenge', e.anzahl ? `${e.anzahl}${DIESE}` : '');
  zeile('Behandlungszeitraum', e.von ? `von ${datumDE(e.von)} bis ${datumDE(e.bis)}${DIESE}` : '');

  kopf('Diagnostik');
  block('Therapeutische Diagnose', a.therapeutische_diagnose);
  zeile('Ärztliche Diagnose', [(v.icd || []).join(', '), v.diagnose].filter(Boolean).join(' · '));
  zeile('Diagnosegruppe/Indikationsschlüssel', v.diagnosegruppe);
  doc.y += 4;
  block('Therapeutische Diagnostik', a.diagnostik);
  block('Statusfeststellung', a.status);

  kopf('Behandlung');
  for (const [label, wert] of [['Ziel/e', a.ziele], ['Inhalt', a.inhalt], ['Verlauf', verlauf], ['Aktueller Stand', a.stand], ['Compliance', a.compliance], ['Prognose', a.prognose]]) block(label, wert);

  platz(108);
  doc.font(FETT).fontSize(10).text('Empfehlung', L, doc.y);
  doc.y -= 11.5;
  auswahl(Object.entries(EMPFEHLUNGEN).map(([k, label]) => /** @type {[boolean, string, string?]} */ (
    [(a.empfehlungen || []).includes(k), label, ...(k === 'wiedervorstellung' || k === 'andere_therapie' ? [a[k] || ''] : [])])));
  doc.y += 4;
  block('Begründung', a.begruendung);

  platz(110);
  const y6 = doc.y + 78;
  linie(doc, L, y6, R);
  doc.font(NORMAL).fontSize(9).text('Unterschrift Therapeutin oder Therapeut und Praxisstempel', L, y6 + 4, { width: B });
}

/**
 * Bericht v:2 auf das offene PDF-Dokument zeichnen.
 * Warum hier und nicht in therapiebericht.js: Verschlüsselung und Fax-Deckblatt bleiben gemeinsam, der Rest hat nichts gemein.
 * Zuerst benutzt: erzeugeBerichtPdf().
 * @param {any} doc @param {any} snapshot @param {{ verlauf?: string, datum: Date | string }} o
 */
export function zeichneLogoBericht(doc, snapshot, { verlauf = '', datum }) {
  const tag = datumDE(berlinHeute(new Date(datum)));
  folgeblaetterBeschriften(doc, snapshot, tag);
  if (snapshot.vorlage === 'anhang_a') zeichneAnhangA(doc, snapshot, t(verlauf), tag);
  else if (snapshot.vorlage === 'anhang_c') {
    const erste = doc.bufferedPageRange().count - 1;
    const rand = () => { doc.page.margins.bottom = RAND_UNTEN_C; };
    rand(); doc.on('pageAdded', rand);
    zeichneAnhangC(doc, snapshot, t(verlauf), tag);
    fusszeilenAnhangC(doc, erste);
  }
  else throw new Error('Berichtsvorlage unbekannt');
}
