/**
 * notiz-maske.js — zusätzliche Maskierung für diktierte Behandlungsnotizen (31.12.2026).
 *
 * Warum: Gemessen gingen verhörte Patientennamen, Angehörige, Orte, Arbeitgeber und gesprochene Nummern durch die
 * allgemeine Maske (guvenlik S-111). Hier kommt der ausgewählte Patient dazu: Der Server liest ihn selbst, der Browser nennt nur die Kennung.
 * Liefert Wörter und Satzteile aus dem Text, die pii-mask.js als Platzhalter ersetzt. Ersetzt weder Vorschau noch Testsperre:
 * Eine Wortliste findet nie alles. Erste Verwendung: tasks/notiz-korrektur.js (modus „gliedern“).
 */
import { hatModulRecht } from '../lib/modulrecht.js';
import { istFachwort } from './diktat-fachwoerter.js';

/** @typedef {{ value: string, type: string }} Entitaet */

const RE_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SPALTEN = 'id, owner_id, business_id, first_name, last_name, rufname, title, street, city, phone, handy, email, geburtsdatum, versichertennummer';

/** @param {string} message @param {number} status @param {string} code */
const fehler = (message, status, code) => Object.assign(new Error(message), { status, code });

/**
 * Patient zur Kennung (Akte oder Termin). Fremder Mandant, fehlendes Recht „Notizen“ oder kein Treffer: Abbruch.
 * @param {any} sb @param {{ userId: string, tenantId: string, role: string }} auth @param {unknown} bezug
 * @param {{ token?: string|null, rpc?: any }} [o]
 */
export async function ladeNotizPatient(sb, auth, bezug, { token = null, rpc } = {}) {
  const id = String(bezug || '');
  const nicht = () => fehler('Zu dieser Notiz ist kein Patient ausgewählt', 400, 'KI_SCHEMA');
  if (!RE_UUID.test(id)) throw nicht();
  const lies = async (/** @type {string} */ leadId) => {
    const r = await sb.from('leads').select(SPALTEN).eq('id', leadId).eq('owner_id', auth.tenantId).maybeSingle();
    if (r.error) throw fehler('Patientendaten für die Schwärzung nicht lesbar', 503, 'KI_WOERTERBUCH_FEHLER');
    return r.data;
  };
  let patient = await lies(id);
  if (!patient) {
    const t = await sb.from('bookings').select('lead_id').eq('id', id).eq('owner_id', auth.tenantId).maybeSingle();
    if (t.error) throw fehler('Termin für die Schwärzung nicht lesbar', 503, 'KI_WOERTERBUCH_FEHLER');
    if (t.data?.lead_id) patient = await lies(t.data.lead_id);
  }
  if (!patient) throw nicht();
  const darf = await hatModulRecht({ modul: 'notes', auth, ownerId: auth.tenantId, businessIds: patient.business_id ? [patient.business_id] : [], token, ...(rpc ? { rpc } : {}) });
  if (!darf) throw fehler('Für Notizen fehlt Ihnen das Recht', 403, 'KI_AUTH_REQUIRED');
  return patient;
}

/** Kölner Phonetik: gleicher Code = gleicher Klang („Meier“, „Mayr“). @param {string} wort */
export function koelner(wort) {
  const w = wort.toLowerCase().replace(/ä/g, 'a').replace(/ö/g, 'o').replace(/ü/g, 'u').replace(/ß/g, 's').normalize('NFD').replace(/[^a-z]/g, '');
  let roh = '';
  for (let i = 0; i < w.length; i++) {
    const c = w[i], v = w[i - 1] || '', n = w[i + 1] || '';
    if ('aeijouy'.includes(c)) roh += '0';
    else if (c === 'h') continue;
    else if (c === 'b' || (c === 'p' && n !== 'h')) roh += '1';
    else if ('dt'.includes(c)) roh += 'csz'.includes(n) && n ? '8' : '2';
    else if ('fvwp'.includes(c)) roh += '3';
    else if ('gkq'.includes(c)) roh += '4';
    else if (c === 'c') roh += (i === 0 ? 'ahkloqrux' : 'ahkoqux').includes(n || '-') && !'sz'.includes(v || '-') ? '4' : '8';
    else if (c === 'x') roh += 'ckq'.includes(v || '-') ? '8' : '48';
    else if (c === 'l') roh += '5';
    else if ('mn'.includes(c)) roh += '6';
    else if (c === 'r') roh += '7';
    else roh += '8';
  }
  const ohneDoppel = roh.replace(/(.)\1+/g, '$1');
  return ohneDoppel.slice(0, 1) + ohneDoppel.slice(1).replace(/0/g, '');
}

/** @param {string} a @param {string} b */
function abstand(a, b) {
  let z = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const n = [i];
    for (let j = 1; j <= b.length; j++) n[j] = Math.min(z[j] + 1, n[j - 1] + 1, z[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    z = n;
  }
  return z[b.length];
}

/** Alltagswörter, die wie ein Name klingen können. Exakte Treffer maskiert die allgemeine Maske trotzdem. */
const ALLTAG = new Set(('patient patientin heute gestern morgen haben hatte wurde werden waren etwas immer wieder schon noch dann aber oder nicht kein keine einen eine einer eines dieser diese beide beiden '
  + 'links rechts linke rechte linken rechten oben unten knie fuss fuß hand arm bein kopf nacken schulter ruecken rücken huefte hüfte ziel uebung übung uebungen übungen treppe treppen gang gehen stehen sitzen liegen '
  + 'schmerz schmerzen massage lymphe spange nagel haut gut sehr mehr weniger besser minuten sekunden wochen tage mal termin behandlung therapie').split(' '));

/** Klingt und schreibt sich ein Wort wie der Name? @param {string} wort @param {string} name */
export function klingtWie(wort, name) {
  const a = wort.toLowerCase(), b = name.toLowerCase();
  if (a === b) return true;
  if (b.length < 4 || a.length < 3 || ALLTAG.has(a) || istFachwort(wort)) return false;
  return koelner(a) === koelner(b) && abstand(a, b) <= Math.max(2, Math.floor(Math.max(a.length, b.length) * 0.34));
}

const ZIFFER = '(?:null|eins?|zwei|zwo|drei|vier|fünf|sechs|sieben|acht|neun|\\d{1,4})';
const ZAHLWORT = '(?:\\d+|(?:ein|zwei|drei|vier|fünf|sechs|sieben|acht|neun|zehn|elf|zwölf|zwanzig|dreißig|vierzig|fünfzig|sechzig|siebzig|achtzig|neunzig|hundert|und|zehn)+)';
const VERWANDT = '(?:Mutter|Vater|Tochter|Töchter|Sohn|Söhne|Ehemann|Ehefrau|Mann|Frau|Bruder|Schwester|Enkel|Enkelin|Oma|Opa|Tante|Onkel|Cousine?|Nachbar|Nachbarin|Freund|Freundin|Partner|Partnerin|Lebensgefährt(?:e|in)|Kollege|Kollegin|Chef|Chefin|Schwager|Schwägerin|Schwiegermutter|Schwiegervater|Schwiegertochter|Schwiegersohn|Hund|Betreuer|Betreuerin|Pflegerin|Pfleger)';
/** Häufige Vornamen ohne Alltags- oder Fachbedeutung (kein „Rose“, „Ernst“, „Mark“). Fängt Dritte, die nirgends gespeichert sind. */
const VORNAMEN = new Set(('Hans Peter Klaus Wolfgang Jürgen Dieter Manfred Uwe Günter Günther Horst Helmut Heinz Karl Werner Gerhard Herbert Walter Bernd Rolf Rainer Joachim Michael Thomas Andreas Stefan Stephan Christian Martin Frank '
  + 'Matthias Markus Alexander Sebastian Daniel Tobias Florian Jan Lukas Leon Finn Paul Jonas Felix Maximilian Moritz Noah Elias Ben Emil Friedrich Wilhelm Heinrich Hermann Josef Franz Georg Johannes Ralf Jörg Holger Sven Torsten '
  + 'Maria Ursula Monika Petra Elisabeth Sabine Renate Helga Karin Brigitte Ingrid Erika Andrea Gisela Claudia Susanne Gabriele Christa Christine Hildegard Anna Birgit Barbara Gerda Martina Heike Angelika Irmgard Ute Ilse Elke Margarete '
  + 'Marion Hannelore Edith Waltraud Gertrud Roswitha Silke Anja Nicole Stefanie Katharina Julia Sandra Melanie Lena Laura Lea Emma Mia Hannah Sophie Marie Johanna Charlotte Frieda Ruth Lieselotte Inge Heidi Bärbel Doris Jutta Cornelia '
  + 'Mehmet Mustafa Ahmet Ali Hasan Hüseyin Ayşe Fatma Emine Zeynep Elif Mohammed Yusuf Olga Natalia Irina Svetlana Vladimir Sergej').split(' '));
/** Ganze Fundstelle wird Platzhalter; Gruppe 1, wo nur ein Teil gemeint ist. */
const MUSTER = [
  // Angehörige: „Tochter Sabine“, „ihr Mann heißt Karl“
  new RegExp(`(?<!\\p{L})${VERWANDT}(?:\\s+(?:(?:heißt|namens|ist|die|der)\\s+)?|,\\s*(?:die|der)\\s+)(\\p{Lu}[\\p{L}-]{2,}(?:\\s+\\p{Lu}[\\p{L}-]{2,})?)`, 'gu'),
  // Wohnort und Reiseziel: nur nach einem Verb, sonst träfe es „in Rückenlage“
  /(?<!\p{L})(?:wohn\w*|leb(?:t|en|te)|komm(?:t|en)|zieh(?:t|en)|zog|fähr(?:t|en)|fuhr|geboren|stammt|reist?e?)\s+(?:\p{Ll}+\s+){0,3}?(?:in|aus|nach|bei|von)\s+(\p{Lu}[\p{L}-]{2,}(?:\s+(?:am|an der|im|bei)\s+\p{Lu}[\p{L}-]+)?)/gu,
  /(?<!\p{L})(?:in|aus|nach)\s+(\p{Lu}[\p{L}-]{2,})\s+(?:wohn\w*|leb(?:t|en|te)|gezogen|gefahren|umgezogen|geboren)/gu,
  /(?<!\p{L})(?:Doktor|Dr\.?|Professor|Prof\.?)\s+(\p{Lu}[\p{L}-]{2,})/gu,
  /(?<!\p{L})(?:Bad|Sankt|St\.)\s+\p{Lu}[\p{L}-]{2,}/gu,
  // Straße, auch mit gesprochener Hausnummer
  new RegExp(`(?<!\\p{L})\\p{L}*(?:straße|strasse|gasse|allee|weg|platz|ring|ufer)\\s+${ZAHLWORT}(?!\\p{L})`, 'giu'),
  /(?<!\p{L})\p{L}{3,}(?:straße|strasse|gasse|allee)(?!\p{L})/giu,
  // Gesprochene Nummern ab fünf Ziffern
  new RegExp(`(?<!\\p{L})${ZIFFER}(?:[\\s,-]+${ZIFFER}){4,}(?!\\p{L})`, 'giu'),
  // Geburtsdatum in Worten: bis zum Satzende
  /(?<!\p{L})(?:geboren|Geburtstag|Geburtsdatum|Jahrgang)[^.!?\n]*/giu,
  /(?<!\p{L})\p{L}+(?:s?ten|te)\s+(?:Januar|Februar|März|April|Mai|Juni|Juli|August|September|Oktober|November|Dezember)\s+(?:geboren|neunzehn\p{L}*|\d{4})/gu,
  // Arbeitgeber und Beruf: der ganze Rest des Satzteils
  /(?<!\p{L})(?:arbeitet|angestellt|beschäftigt|Arbeitgeber|Firma|Beruf|von Beruf|Geschäftsführer\w*|Bürgermeister\w*)(?!\p{L})[^.!?,\n]*/giu,
  // Kontaktangaben
  /(?<!\p{L})(?:Telefon\w*|Handynummer|Nummer|Versichertennummer|E-?Mail\w*)\s+(?:ist|lautet|von)?\s*[^.!?,\n]{4,}/giu,
];

/**
 * @param {string} text
 * @param {Record<string, any>} patient Zeile aus `leads`
 * @returns {Entitaet[]}
 */
export function notizEntitaeten(text, patient) {
  /** @type {Map<string, string>} */
  const funde = new Map();
  const dazu = (/** @type {unknown} */ wert, /** @type {string} */ typ) => { const w = String(wert ?? '').trim(); if (w.length >= 2 && !funde.has(w)) funde.set(w, typ); };
  const teile = (/** @type {unknown} */ s) => String(s ?? '').split(/[\s\-/.,()]+/).filter((t) => t.length >= 3 && !/^(?:von|van|der|den|dem|zur|zum|und|bei|dr|prof|herr|frau|am|an|im)$/i.test(t));
  // 1. Genaue Angaben des Patienten
  for (const feld of ['title', 'street', 'city', 'phone', 'handy', 'email', 'versichertennummer']) if (patient[feld] && text.toLowerCase().includes(String(patient[feld]).toLowerCase())) dazu(patient[feld], feld === 'title' ? 'NAME' : 'SCHWAERZUNG');
  const gb = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(patient.geburtsdatum || ''));
  if (gb) for (const m of text.matchAll(new RegExp(`(?<!\\d)0?${Number(gb[3])}\\.\\s?0?${Number(gb[2])}\\.(?:\\s?(?:${gb[1]}|${gb[1].slice(2)}))?`, 'g'))) dazu(m[0], 'SCHWAERZUNG');
  // 2. Verhörte Namen, Straße und Ort: jedes Wort und je zwei Nachbarwörter zusammen („Schmidt bauer“)
  const namen = [...new Set([patient.first_name, patient.last_name, patient.rufname, patient.title].flatMap(teile))];
  const orte = [...new Set([String(patient.street || '').replace(/\d.*$/, ''), patient.city].flatMap(teile))];
  const woerter = [...text.matchAll(/[\p{L}\p{M}]+/gu)];
  woerter.forEach((m, i) => {
    if (VORNAMEN.has(m[0]) || (m[0].endsWith('s') && VORNAMEN.has(m[0].slice(0, -1)))) dazu(m[0], 'SCHWAERZUNG');
    for (const [liste, typ] of /** @type {Array<[string[], string]>} */ ([[namen, 'NAME'], [orte, 'SCHWAERZUNG']])) {
      for (const n of liste) {
        const genitiv = /s$/i.test(m[0]) ? m[0].slice(0, -1) : '';
        if (klingtWie(m[0], n) || (genitiv && klingtWie(genitiv, n))) dazu(m[0], typ);
        const naechstes = woerter[i + 1];
        if (naechstes && n.length >= 6 && /^\s$/.test(text.slice((m.index || 0) + m[0].length, naechstes.index)) && !ALLTAG.has(m[0].toLowerCase()) && klingtWie(m[0] + naechstes[0], n)) dazu(`${m[0]} ${naechstes[0]}`, typ);
      }
    }
  });
  // 3. Angaben im Zusammenhang
  for (const re of MUSTER) for (const m of text.matchAll(re)) { const w = m[1] ?? m[0]; if (!istFachwort(w)) dazu(w, 'SCHWAERZUNG'); }
  return [...funde].map(([value, type]) => ({ value, type })).sort((a, b) => b.value.length - a.value.length || (a.value < b.value ? -1 : 1));
}
