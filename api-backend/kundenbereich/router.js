/**
 * Kundenbereich `/api/kunden/*` — Selbstbedienung für Praxisinhaber (Konsey 23.12.2026, onprem O-291, guvenlik S-90).
 *
 * Browser → praxura.de/kunden-api/* (Vercel-Rewrite, damit das Cookie Erstanbieter ist) → hier → Ops-DB.
 * Regeln: `customer_id` kommt IMMER aus der Sitzung · fremde und unbekannte IDs antworten gleich (404) · feste
 * Spaltenlisten, nie `*` · ins Log nur Fehlercodes · keine Patientendaten · kein Produkt-Supabase, kein process.env
 * (Abhängigkeiten kommen von außen, damit der Ordner mit der Ops-DB umziehen kann).
 */
import express, { Router } from 'express';
import { findePatientendaten, PHI_HINWEIS } from '../lib/support-phi-sperre.js';
import { hashePasswort, pruefePasswort, passwortGueltig, neuesGeheimnis, sha256 } from './krypto.js';
import { pruefeLoesung, stelleAufgabe } from '../lib/anfrage-pow.js';
import { berechneEnde, geldZurueckBis, naechstesEnde, heuteBerlin } from './fristen.js';

export const COOKIE = '__Host-praxura_kunden';
export const BUCKET = 'kunden-dokumente';
const SITZUNG_MS = 12 * 3600e3;
const LEERLAUF_MS = 3600e3;
const RESET_MS = 3600e3;
export const LINK_VON_HAND_MS = 24 * 3600e3;
export const EINLADUNG_MS = 7 * 86400e3;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DATUM = /^\d{4}-\d{2}-\d{2}$/;
const KUENDIGUNGSART = Object.freeze({
  ordentlich: 'Ordentlich, zum nächstmöglichen Zeitpunkt',
  ordentlich_spaeter: 'Ordentlich, zu einem späteren Termin',
  geld_zurueck: '60 Tage Geld zurück (AGB § 4)',
  umsatzsteuer: 'Wegfall der Kleinunternehmerregelung (AGB § 5 Abs. 5)',
  ausserordentlich: 'Außerordentlich aus wichtigem Grund',
});
const TICKET_ART = new Set(['support', 'abrechnung', 'sonstiges']);
const KUNDE_SPALTEN = 'id, display_name, box_name, contact_name, contact_email, contact_phone, address_street, address_zip, address_city, staff_count, avv_signed_at, vertrag_uebergabe_am';
const KONTAKT = Object.freeze({ kontaktName: ['contact_name', 120], telefon: ['contact_phone', 40], strasse: ['address_street', 160], plz: ['address_zip', 10], ort: ['address_city', 120] });

class Antwort extends Error {
  /** @param {number} status @param {string} code @param {Record<string, unknown>} [mehr] */
  constructor(status, code, mehr = {}) { super(code); this.status = status; this.code = code; this.mehr = mehr; }
}
/** Supabase-Ergebnis auspacken; Fehlertexte (können Werte enthalten) nie weiterreichen. @param {any} r */
export const daten = (r) => { if (r.error) throw new Antwort(500, 'DATENBANKFEHLER', { intern: r.error.code || 'unbekannt' }); return r.data; };
/** @param {unknown} v @param {number} max */
const text = (v, max) => (typeof v === 'string' ? v.replace(/\r\n?/g, '\n').trim().slice(0, max + 1) : '');
/** @param {unknown} v */
export const normMail = (v) => { const m = text(v, 254).toLowerCase(); return /^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>"]+$/.test(m) && m.length <= 254 ? m : ''; };
/** Strenger für das offene Netz: „x1,opfer@…“ ginge sonst an „opfer@…“ (guvenlik S-107). @param {unknown} v */
export const netzMail = (v) => { const m = normMail(v); return /^[a-z0-9._+'-]+@[a-z0-9.-]+\.[a-z]{2,}$/.test(m) ? m : ''; };
/** Einzeiler aus dem Netz: ohne Steuer- und Richtungszeichen. @param {unknown} v @param {number} max */
const zeile = (v, max) => text(v, max * 2).replace(/[\p{Cc}\p{Cf}]+/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
const ANFRAGE_ART = new Set(['kontakt', 'vormerkung', 'termin']);
const ANFRAGE_SEITE = new Set(['startseite', 'kontakt', 'vorregistrierung', 'demo-booking']);
const FACHBEREICH = new Set(['podologie', 'physiotherapie', 'ergotherapie', 'logopaedie', 'interdisziplinaer']);
const GEFUNDEN = new Set(['google', 'ki', 'empfehlung', 'social', 'verband', 'sonstiges']);
/** Nur die Kampagnen-Kennung des Links (utm_*), gelesen aus dem Referer, den der Browser ohnehin schickt (§ 25 TDDDG). @param {unknown} referer @param {string} basisUrl */
export function kampagneAus(referer, basisUrl) {
  let u; try { u = new URL(String(referer || '')); } catch { return null; }
  if (u.origin !== basisUrl) return null;
  const k = ['utm_source', 'utm_medium', 'utm_campaign'].map((n) => (u.searchParams.get(n) || '').toLowerCase().replace(/[^a-z0-9 ._-]+/g, ' ').trim().slice(0, 38)).filter(Boolean).join(' / ');
  return k || null;
}
/** @param {string | null} iso */
const deutsch = (iso) => (iso ? iso.split('-').reverse().join('.') : '');

/** Gemeinsame Hülle: kein Cache, Fehler ohne Text. @param {(req: any, res: any) => Promise<any>} fn */
export const huelle = (fn) => async (/** @type {any} */ req, /** @type {any} */ res) => {
  res.set('Cache-Control', 'no-store');
  try { await fn(req, res); } catch (e) {
    const a = e instanceof Antwort ? e : new Antwort(500, 'INTERNER_FEHLER', { intern: /** @type {any} */ (e)?.code || /** @type {any} */ (e)?.name });
    if (a.status >= 500) console.error('[kundenbereich]', a.code, a.mehr.intern);
    const { intern: _intern, ...mehr } = a.mehr;
    if (!res.headersSent) res.status(a.status).json({ error: a.code, ...mehr });
  }
};
export { Antwort };

/** @param {any} ops @param {string | null} customerId @param {string | null} zugangId @param {string} aktion @returns {Promise<boolean>} false = nicht geschrieben */
export async function protokoll(ops, customerId, zugangId, aktion) {
  const { error } = await ops.from('ops_kunden_log').insert({ customer_id: customerId, zugang_id: zugangId, aktion });
  if (error) console.error('[kundenbereich] log', error.code);
  return !error;
}

/** Neuen Einmal-Link anlegen; ältere offene Links dieses Zugangs verfallen. @param {any} ops @param {string} zugangId @param {'einladung'|'reset'} art @param {Date} jetzt @param {number} [dauer] Millisekunden */
export async function neuerLink(ops, zugangId, art, jetzt, dauer = art === 'reset' ? RESET_MS : EINLADUNG_MS) {
  daten(await ops.from('ops_kunden_tokens').update({ benutzt_at: jetzt.toISOString() }).eq('zugang_id', zugangId).is('benutzt_at', null));
  const geheim = neuesGeheimnis();
  daten(await ops.from('ops_kunden_tokens').insert({ token_hash: sha256(geheim), zugang_id: zugangId, art, gueltig_bis: new Date(jetzt.getTime() + dauer).toISOString() }));
  return geheim;
}

/** Datei senden, nur aus dem Ordner des Kunden. @param {any} ops @param {any} res @param {string} customerId @param {string} pfad @param {string} name */
async function sendePdf(ops, res, customerId, pfad, name) {
  if (!pfad.startsWith(`${customerId}/`) || pfad.includes('..')) throw new Antwort(404, 'NICHT_GEFUNDEN');
  const { data, error } = await ops.storage.from(BUCKET).download(pfad);
  if (error || !data) throw new Antwort(502, 'DATEI_NICHT_ABRUFBAR');
  res.set({ 'Content-Type': 'application/pdf', 'X-Content-Type-Options': 'nosniff', 'Content-Disposition': `attachment; filename="${name.replace(/[^A-Za-z0-9._-]+/g, '-')}.pdf"` });
  res.send(Buffer.from(await data.arrayBuffer()));
}

/**
 * @param {{
 *   ops: () => any, basisUrl: string, uhr?: () => Date,
 *   mail: (m: { an: string, betreff: string, titel: string, anrede: string, absaetze: string[], zeilen?: Array<{label: string, wert: string}>, aktion?: {label: string, href: string} }) => Promise<boolean>,
 *   powGeheimnis?: () => string, mailAn?: () => boolean, lizenzLesen?: (boxName: string) => Promise<string | null>, betreiberMail: string,
 * }} opt
 */
export function createKundenRouter({ ops: holeOps, basisUrl, mail, powGeheimnis = () => { throw new Error('POW_GEHEIMNIS_FEHLT'); }, mailAn = () => true, lizenzLesen = async () => null, betreiberMail, uhr = () => new Date() }) {
  const router = Router();
  const seite = `${basisUrl}/kundenbereich`;
  const ops = () => { const o = holeOps(); if (!o) throw new Antwort(503, 'DIENST_NICHT_VERFUEGBAR'); return o; };
  /** @param {Parameters<typeof mail>[0]} m */
  const sende = async (m) => { try { return await mail(m); } catch (e) { console.error('[kundenbereich] mail', /** @type {any} */ (e)?.code || 'fehler'); return false; } };

  router.use((_req, res, next) => { res.set('Cache-Control', 'no-store'); next(); });
  router.use((req, res, next) => {
    if (req.method === 'GET' || req.method === 'HEAD') return next();
    const ok = req.get('origin') === basisUrl && req.get('sec-fetch-site') === 'same-origin' && req.get('x-praxura-kunden') === '1';
    return ok ? next() : res.status(403).json({ error: 'HERKUNFT_ABGELEHNT' });
  });
  router.use(express.json({ limit: '16kb' }));

  /** @param {any} res @param {string} wert @param {number} sek */
  const setzeCookie = (res, wert, sek) => res.append('Set-Cookie', `${COOKIE}=${wert}; Path=/; Max-Age=${sek}; Secure; HttpOnly; SameSite=Strict`);
  /** @param {any} req */
  const leseCookie = (req) => { for (const t of String(req.headers.cookie || '').split(';')) { const [k, ...v] = t.trim().split('='); if (k === COOKIE) return v.join('='); } return ''; };

  /** @param {any} req */
  async function sitzung(req) {
    const wert = leseCookie(req);
    if (!/^[A-Za-z0-9_-]{43}$/.test(wert)) throw new Antwort(401, 'NICHT_ANGEMELDET');
    const jetzt = uhr();
    const hash = sha256(wert);
    const s = daten(await ops().from('ops_kunden_sitzungen').select('zugang_id, gueltig_bis, zuletzt_at').eq('token_hash', hash).maybeSingle());
    if (!s || new Date(s.gueltig_bis) <= jetzt || jetzt.getTime() - new Date(s.zuletzt_at).getTime() > LEERLAUF_MS) throw new Antwort(401, 'NICHT_ANGEMELDET');
    const z = daten(await ops().from('ops_kunden_zugaenge').select('id, customer_id, email, name, status').eq('id', s.zugang_id).maybeSingle());
    if (!z || z.status !== 'aktiv') throw new Antwort(401, 'NICHT_ANGEMELDET');
    if (jetzt.getTime() - new Date(s.zuletzt_at).getTime() > 60e3) daten(await ops().from('ops_kunden_sitzungen').update({ zuletzt_at: jetzt.toISOString() }).eq('token_hash', hash));
    return { ...z, hash };
  }
  /** @param {(req: any, res: any, z: any) => Promise<any>} fn */
  const mitKonto = (fn) => huelle(async (req, res) => fn(req, res, await sitzung(req)));
  /** @param {string} id */
  const kunde = async (id) => { const k = daten(await ops().from('ops_customers').select(KUNDE_SPALTEN).eq('id', id).maybeSingle()); if (!k) throw new Antwort(401, 'NICHT_ANGEMELDET'); return k; };
  /** @param {any} req */
  const idAus = (req) => { const id = String(req.params.id || ''); if (!UUID.test(id)) throw new Antwort(404, 'NICHT_GEFUNDEN'); return id; };
  /** @param {any[]} teile */
  const ohnePatienten = (teile) => { const t = findePatientendaten(teile); if (t.treffer) throw new Antwort(422, 'PATIENTENDATEN', { hinweis: PHI_HINWEIS }); };

  // ── Anfragen von der Website (ohne Anmeldung) ────────────────────────────
  router.get('/aufgabe', huelle(async (_req, res) => { res.json(stelleAufgabe({ geheimnis: powGeheimnis() })); }));
  router.post('/anfrage', huelle(async (req, res) => {
    const b = req.body || {}, art = String(b.art || ''), email = netzMail(b.email), name = zeile(b.name, 120), jetzt = uhr();
    if (text(b.webseite, 10)) return res.json({ ok: true }); // Falle für Skripte
    if (!ANFRAGE_ART.has(art) || !email || !name) throw new Antwort(400, 'EINGABE_UNGUELTIG');
    const pow = pruefeLoesung(b.pow, { geheimnis: powGeheimnis(), jetzt: jetzt.getTime() });
    if (!pow.ok) throw new Antwort(400, pow.code, { code: pow.code });
    res.json({ ok: true }); // vor der Datenbank: verrät nicht, ob es die Adresse schon gibt
    const fach = String(b.fachbereich || '').toLowerCase().replace(/ä/g, 'ae');
    const praxis = zeile(b.praxis, 160), nachricht = text(b.nachricht, 5000).slice(0, 5000), termin = new Date(String(b.termin || ''));
    const heikel = findePatientendaten([name, praxis, nachricht]).treffer; // Text bleibt dann nur im Postfach
    const r = await ops().rpc('ops_anfrage_eingang', { p: {
      challenge: pow.challenge, laeuft_ab: pow.laeuftAb, art, name, email, praxis: praxis || null, nachricht: heikel ? null : nachricht || null, text_zurueckgehalten: Boolean(heikel),
      fachbereich: FACHBEREICH.has(fach) ? fach : null, seite: ANFRAGE_SEITE.has(b.seite) ? b.seite : null, kampagne: kampagneAus(req.get('referer'), basisUrl),
      gefunden_ueber: GEFUNDEN.has(b.gefunden) ? b.gefunden : null, termin_am: art === 'termin' && !Number.isNaN(termin.getTime()) ? termin.toISOString() : null,
    } });
    if (r.error) console.error('[kundenbereich] anfrage', r.error.code || 'fehler');
    else if (r.data === 'voll') console.error('[kundenbereich] anfrage', 'GRENZE_ERREICHT');
  }));

  // ── Anmeldung ────────────────────────────────────────────────────────────
  router.post('/login', huelle(async (req, res) => {
    const email = normMail(req.body?.email);
    const jetzt = uhr();
    const z = email ? daten(await ops().from('ops_kunden_zugaenge').select('id, customer_id, passwort_hash, status, gesperrt_bis').eq('email', email).maybeSingle()) : null;
    const stimmt = await pruefePasswort(req.body?.passwort, z?.passwort_hash);
    const gesperrt = z?.gesperrt_bis && new Date(z.gesperrt_bis) > jetzt;
    if (!z || z.status !== 'aktiv' || gesperrt || !stimmt) {
      if (z && z.status === 'aktiv' && !gesperrt) daten(await ops().rpc('ops_kunden_fehlversuch', { p_zugang: z.id }));
      throw new Antwort(401, 'ANMELDUNG_FEHLGESCHLAGEN');
    }
    const wert = neuesGeheimnis();
    daten(await ops().from('ops_kunden_sitzungen').insert({ token_hash: sha256(wert), zugang_id: z.id, gueltig_bis: new Date(jetzt.getTime() + SITZUNG_MS).toISOString(), zuletzt_at: jetzt.toISOString() }));
    daten(await ops().from('ops_kunden_zugaenge').update({ fehlversuche: 0, gesperrt_bis: null, letzter_login_at: jetzt.toISOString() }).eq('id', z.id));
    await protokoll(ops(), z.customer_id, z.id, 'login');
    setzeCookie(res, wert, SITZUNG_MS / 1000);
    res.json({ ok: true });
  }));
  router.post('/logout', huelle(async (req, res) => {
    const wert = leseCookie(req);
    if (wert) daten(await ops().from('ops_kunden_sitzungen').delete().eq('token_hash', sha256(wert)));
    setzeCookie(res, '', 0);
    res.json({ ok: true });
  }));
  router.post('/passwort-vergessen', huelle(async (req, res) => {
    const email = normMail(req.body?.email);
    const an = mailAn(); // allgemeine Einstellung, nie das Ergebnis für dieses eine Konto
    res.json({ ok: true, mailAus: !an }); // immer gleich und sofort: verrät nicht, ob es das Konto gibt
    if (!email || !an) return; // ohne Mail auch kein neuer Link: er würde den von Hand gesendeten entwerten
    const z = daten(await ops().from('ops_kunden_zugaenge').select('id, customer_id, name, status').eq('email', email).maybeSingle());
    if (!z || z.status === 'gesperrt') return; // auch wer die Einladung verstreichen ließ, bekommt hier einen neuen Link
    const jetzt = uhr();
    const letzter = daten(await ops().from('ops_kunden_tokens').select('created_at').eq('zugang_id', z.id).order('created_at', { ascending: false }).limit(1));
    if (letzter?.[0] && jetzt.getTime() - new Date(letzter[0].created_at).getTime() < 120e3) return; // Mailflut bremsen
    const geheim = await neuerLink(ops(), z.id, 'reset', jetzt);
    await sende({ an: email, betreff: 'Neues Passwort für Ihren Praxura-Kundenbereich', titel: 'Passwort neu setzen', anrede: `Guten Tag ${z.name},`, absaetze: ['über den Link legen Sie ein neues Passwort fest. Er gilt 60 Minuten und nur einmal.', 'Haben Sie das nicht angefordert, müssen Sie nichts tun.'], aktion: { label: 'Neues Passwort festlegen', href: `${seite}#token=${geheim}` } });
    await protokoll(ops(), z.customer_id, z.id, 'reset_angefordert');
  }));
  router.post('/passwort-setzen', huelle(async (req, res) => {
    const token = text(req.body?.token, 100);
    if (!passwortGueltig(req.body?.passwort)) throw new Antwort(400, 'PASSWORT_ZU_KURZ');
    if (!/^[A-Za-z0-9_-]{43}$/.test(token)) throw new Antwort(400, 'LINK_UNGUELTIG');
    const jetzt = uhr();
    const hash = await hashePasswort(req.body.passwort);
    const t = daten(await ops().from('ops_kunden_tokens').update({ benutzt_at: jetzt.toISOString() }).eq('token_hash', sha256(token)).is('benutzt_at', null).gt('gueltig_bis', jetzt.toISOString()).select('zugang_id').maybeSingle());
    if (!t) throw new Antwort(400, 'LINK_UNGUELTIG');
    const z = daten(await ops().from('ops_kunden_zugaenge').update({ passwort_hash: hash, status: 'aktiv', fehlversuche: 0, gesperrt_bis: null }).eq('id', t.zugang_id).neq('status', 'gesperrt').select('id, customer_id, email, name').maybeSingle());
    if (!z) throw new Antwort(400, 'LINK_UNGUELTIG');
    daten(await ops().from('ops_kunden_sitzungen').delete().eq('zugang_id', z.id));
    await protokoll(ops(), z.customer_id, z.id, 'passwort_gesetzt');
    await meldePasswort(z);
    res.json({ ok: true });
  }));
  /** @param {any} z */
  const meldePasswort = (z) => sende({ an: z.email, betreff: 'Ihr Passwort wurde geändert', titel: 'Passwort geändert', anrede: `Guten Tag ${z.name},`, absaetze: ['das Passwort für Ihren Praxura-Kundenbereich wurde gerade geändert. Alle Anmeldungen wurden beendet.', `Waren Sie das nicht? Schreiben Sie bitte sofort an ${betreiberMail}.`] });
  router.post('/passwort-aendern', mitKonto(async (req, res, z) => {
    if (!passwortGueltig(req.body?.neu)) throw new Antwort(400, 'PASSWORT_ZU_KURZ');
    const h = daten(await ops().from('ops_kunden_zugaenge').select('passwort_hash, gesperrt_bis').eq('id', z.id).maybeSingle());
    if ((h?.gesperrt_bis && new Date(h.gesperrt_bis) > uhr()) || !(await pruefePasswort(req.body?.alt, h?.passwort_hash))) {
      daten(await ops().rpc('ops_kunden_fehlversuch', { p_zugang: z.id }));
      throw new Antwort(403, 'PASSWORT_FALSCH');
    }
    daten(await ops().from('ops_kunden_zugaenge').update({ passwort_hash: await hashePasswort(req.body.neu) }).eq('id', z.id));
    daten(await ops().from('ops_kunden_sitzungen').delete().eq('zugang_id', z.id));
    await protokoll(ops(), z.customer_id, z.id, 'passwort_geaendert');
    await meldePasswort(z);
    setzeCookie(res, '', 0);
    res.json({ ok: true });
  }));

  // ── Konto und Vertrag ────────────────────────────────────────────────────
  router.get('/ich', mitKonto(async (_req, res, z) => {
    const k = await kunde(z.customer_id);
    const b = daten(await ops().from('ops_customer_billing').select('paket, billing_cycle, sepa_mandate_ref, sepa_mandate_signed_at, iban_hint').eq('customer_id', z.customer_id).maybeSingle());
    let lizenzBis = null, lizenzAbrufbar = true;
    if (k.box_name) { try { lizenzBis = await lizenzLesen(k.box_name); } catch { lizenzAbrufbar = false; } }
    const kuendigung = daten(await ops().from('ops_kunden_kuendigungen').select('art, eingegangen_at, berechnetes_ende').eq('customer_id', z.customer_id).neq('status', 'einvernehmlich_fortgesetzt').order('eingegangen_at', { ascending: false }).limit(1));
    const heute = heuteBerlin(uhr());
    res.json({
      person: { name: z.name, email: z.email },
      praxis: { name: k.display_name, kontaktName: k.contact_name, telefon: k.contact_phone, strasse: k.address_street, plz: k.address_zip, ort: k.address_city },
      vertrag: { paket: b?.paket ?? null, behandler: k.staff_count, zahlweise: b?.billing_cycle ?? null, uebergabeAm: k.vertrag_uebergabe_am, avvUnterzeichnetAm: k.avv_signed_at, lizenzBis, lizenzAbrufbar, naechstesEnde: naechstesEnde(k.vertrag_uebergabe_am, heute), geldZurueckBis: geldZurueckBis(k.vertrag_uebergabe_am) },
      sepa: b?.sepa_mandate_ref ? { referenz: b.sepa_mandate_ref, unterzeichnetAm: b.sepa_mandate_signed_at, ibanEnde: String(b.iban_hint || '').replace(/\s/g, '').slice(-4) } : null,
      kuendigung: kuendigung?.[0] ? { art: KUENDIGUNGSART[/** @type {keyof typeof KUENDIGUNGSART} */ (kuendigung[0].art)], eingegangenAm: kuendigung[0].eingegangen_at, ende: kuendigung[0].berechnetes_ende } : null,
    });
  }));
  router.patch('/kontakt', mitKonto(async (req, res, z) => {
    /** @type {Record<string, string>} */
    const neu = {};
    for (const [feld, [spalte, max]] of Object.entries(KONTAKT)) {
      if (req.body?.[feld] === undefined) continue;
      const w = text(req.body[feld], Number(max)).replace(/\n/g, ' ');
      if (!w || w.length > Number(max)) throw new Antwort(400, 'FELD_UNGUELTIG', { feld });
      neu[String(spalte)] = w;
    }
    if (!Object.keys(neu).length) throw new Antwort(400, 'NICHTS_ZU_AENDERN');
    const k = await kunde(z.customer_id);
    daten(await ops().from('ops_customers').update(neu).eq('id', z.customer_id));
    await protokoll(ops(), z.customer_id, z.id, 'kontakt_geaendert');
    for (const an of new Set([z.email, normMail(k.contact_email)].filter(Boolean))) await sende({ an, betreff: 'Ihre Kontaktdaten wurden geändert', titel: 'Kontaktdaten geändert', anrede: `Guten Tag ${z.name},`, absaetze: [`die Kontaktdaten von ${k.display_name} wurden im Kundenbereich geändert.`, `Waren Sie das nicht? Schreiben Sie bitte an ${betreiberMail}.`] });
    res.json({ ok: true });
  }));

  // ── Rechnungen und Dokumente ─────────────────────────────────────────────
  router.get('/rechnungen', mitKonto(async (_req, res, z) => {
    res.json({ rechnungen: daten(await ops().from('ops_kunden_rechnungen').select('id, art, storno_zu, rechnungs_nr, rechnungsdatum, faellig_am, betrag_cent, zeitraum, status, bezahlt_am').eq('customer_id', z.customer_id).is('ausgeblendet_am', null).order('rechnungsdatum', { ascending: false }).limit(500)) });
  }));
  router.get('/dokumente', mitKonto(async (_req, res, z) => {
    res.json({ dokumente: daten(await ops().from('ops_kunden_dokumente').select('id, art, titel, created_at').eq('customer_id', z.customer_id).is('ausgeblendet_am', null).order('created_at', { ascending: false }).limit(200)) });
  }));
  for (const [weg, tabelle, spalte, vorsatz] of /** @type {const} */ ([['/rechnungen/:id/pdf', 'ops_kunden_rechnungen', 'rechnungs_nr', 'Rechnung'], ['/dokumente/:id/pdf', 'ops_kunden_dokumente', 'titel', 'Dokument']])) {
    router.get(weg, mitKonto(async (req, res, z) => {
      const d = daten(await ops().from(tabelle).select(`storage_path, ${spalte}`).eq('id', idAus(req)).eq('customer_id', z.customer_id).is('ausgeblendet_am', null).maybeSingle());
      if (!d) throw new Antwort(404, 'NICHT_GEFUNDEN');
      await sendePdf(ops(), res, z.customer_id, d.storage_path, `${vorsatz}-${d[spalte]}`);
      await protokoll(ops(), z.customer_id, z.id, `${vorsatz.toLowerCase()}_geladen`);
    }));
  }

  // ── Support ──────────────────────────────────────────────────────────────
  /** @param {string} id @param {any} z */
  const ticket = async (id, z) => { const t = daten(await ops().from('ops_tickets').select('id, ticket_no, subject, category, status, created_at').eq('id', id).eq('customer_id', z.customer_id).eq('source', 'portal').maybeSingle()); if (!t) throw new Antwort(404, 'NICHT_GEFUNDEN'); return t; };
  router.get('/tickets', mitKonto(async (_req, res, z) => {
    res.json({ tickets: daten(await ops().from('ops_tickets').select('id, ticket_no, subject, category, status, created_at').eq('customer_id', z.customer_id).eq('source', 'portal').order('created_at', { ascending: false }).limit(200)) });
  }));
  router.get('/tickets/:id', mitKonto(async (req, res, z) => {
    const t = await ticket(idAus(req), z);
    const m = daten(await ops().from('ops_ticket_messages').select('id, sender_type, sender_name, body, created_at').eq('ticket_id', t.id).eq('is_internal_note', false).order('created_at', { ascending: true }).limit(500));
    res.json({ ticket: t, nachrichten: m });
  }));
  router.post('/tickets', mitKonto(async (req, res, z) => {
    const betreff = text(req.body?.betreff, 200).replace(/\n/g, ' '), nachricht = text(req.body?.nachricht, 5000), art = String(req.body?.art || 'support');
    if (!betreff || betreff.length > 200 || !nachricht || nachricht.length > 5000 || !TICKET_ART.has(art)) throw new Antwort(400, 'EINGABE_UNGUELTIG');
    ohnePatienten([betreff, nachricht]);
    const seit = new Date(uhr().getTime() - 3600e3).toISOString();
    if ((daten(await ops().from('ops_tickets').select('id').eq('customer_id', z.customer_id).eq('source', 'portal').gt('created_at', seit).limit(10)) || []).length >= 10) throw new Antwort(429, 'ZU_VIELE_ANFRAGEN');
    const k = await kunde(z.customer_id);
    const t = daten(await ops().from('ops_tickets').insert({ customer_id: z.customer_id, source: 'portal', practice_name: k.display_name, contact_email: z.email, category: art, priority: 'normal', status: 'neu', subject: betreff, tech_context: {} }).select('id, ticket_no').single());
    daten(await ops().from('ops_ticket_messages').insert({ ticket_id: t.id, sender_type: 'praxis', sender_name: z.name, body: nachricht, is_internal_note: false }));
    await protokoll(ops(), z.customer_id, z.id, 'ticket_neu');
    await sende({ an: betreiberMail, betreff: `[Kundenbereich #${t.ticket_no}] ${betreff}`, titel: 'Neue Anfrage im Kundenbereich', anrede: 'Hallo,', absaetze: [`${k.display_name} hat eine Anfrage gestellt. Bitte in Ops beantworten.`] });
    res.status(201).json({ id: t.id, nummer: t.ticket_no });
  }));
  router.post('/tickets/:id/nachrichten', mitKonto(async (req, res, z) => {
    const t = await ticket(idAus(req), z), nachricht = text(req.body?.nachricht, 5000);
    if (!nachricht || nachricht.length > 5000) throw new Antwort(400, 'EINGABE_UNGUELTIG');
    ohnePatienten([nachricht]);
    daten(await ops().from('ops_ticket_messages').insert({ ticket_id: t.id, sender_type: 'praxis', sender_name: z.name, body: nachricht, is_internal_note: false }));
    if (t.status === 'geloest' || t.status === 'wartet') daten(await ops().from('ops_tickets').update({ status: 'in_arbeit', resolved_at: null }).eq('id', t.id).eq('customer_id', z.customer_id));
    await sende({ an: betreiberMail, betreff: `[Kundenbereich #${t.ticket_no}] Neue Nachricht`, titel: 'Neue Nachricht im Kundenbereich', anrede: 'Hallo,', absaetze: [`Zu Anfrage #${t.ticket_no} ist eine Nachricht eingegangen. Bitte in Ops beantworten.`] });
    res.status(201).json({ ok: true });
  }));

  // ── Kündigung ────────────────────────────────────────────────────────────
  router.post('/kuendigung', mitKonto(async (req, res, z) => {
    const art = String(req.body?.art || ''), grund = text(req.body?.grund, 2000), wunsch = req.body?.wunschtermin ? String(req.body.wunschtermin) : null;
    if (!Object.hasOwn(KUENDIGUNGSART, art) || grund.length > 2000) throw new Antwort(400, 'EINGABE_UNGUELTIG');
    if (wunsch && (!DATUM.test(wunsch) || Number.isNaN(Date.parse(wunsch)))) throw new Antwort(400, 'EINGABE_UNGUELTIG');
    ohnePatienten([grund]);
    const jetzt = uhr(), k = await kunde(z.customer_id);
    const r = berechneEnde({ art, uebergabe: k.vertrag_uebergabe_am, eingang: heuteBerlin(jetzt), wunsch });
    if (!r.ok) throw new Antwort(400, r.code);
    const eintrag = await ops().from('ops_kunden_kuendigungen').insert({ customer_id: z.customer_id, zugang_id: z.id, absender_name: z.name, absender_email: z.email, art, grund: grund || null, wunsch_ende: art === 'ordentlich_spaeter' ? wunsch : null, berechnetes_ende: r.ende, eingegangen_at: jetzt.toISOString() }).select('id, eingegangen_at').single();
    if (eintrag.error?.code === '23505') throw new Antwort(409, 'BEREITS_EINGEGANGEN');
    const e = daten(eintrag);
    await protokoll(ops(), z.customer_id, z.id, 'kuendigung');
    const f = (/** @type {Intl.DateTimeFormatOptions} */ o) => new Intl.DateTimeFormat('de-DE', { timeZone: 'Europe/Berlin', ...o }).format(jetzt);
    const am = f({ day: '2-digit', month: '2-digit', year: 'numeric' }), um = f({ hour: '2-digit', minute: '2-digit' });
    const bezeichnung = KUENDIGUNGSART[/** @type {keyof typeof KUENDIGUNGSART} */ (art)];
    const zeilen = [{ label: 'Vertrag', wert: `Praxura, ${k.display_name}` }, { label: 'Art', wert: bezeichnung }, { label: 'Gewünschter Zeitpunkt', wert: art === 'ordentlich_spaeter' ? deutsch(wunsch) : 'nächstmöglich' }, { label: 'Grund', wert: grund || 'nicht angegeben' }];
    const ende = art === 'ausserordentlich' ? 'Diese E-Mail bestätigt nur den Eingang, nicht den Kündigungsgrund. Zum Vertragsende melden wir uns.'
      : r.ende ? `Der Vertrag endet nach unserer Berechnung am ${deutsch(r.ende)}.` : 'Das Vertragsende teilen wir Ihnen per E-Mail mit. Ihre Kündigung ist davon unabhängig eingegangen.';
    const gesendet = await sende({ an: z.email, betreff: `Eingang Ihrer Kündigung – Praxura, ${k.display_name}`, titel: 'Eingang Ihrer Kündigung', anrede: `Guten Tag ${z.name},`, zeilen,
      absaetze: [`wir bestätigen den Eingang Ihrer Kündigung am ${am} um ${um} Uhr.`, ende, ...(art === 'geld_zurueck' ? ['Bereits gezahlte Lizenzgebühren erstatten wir innerhalb von 14 Tagen nach Zugang der Kündigung. Ausgenommen sind Einrichtungspaket, Zusatzleistungen und Serverkosten (AGB § 4 Abs. 3).'] : []), 'Sie müssen nichts weiter tun. Nach Vertragsende wechselt die Software in den Lesemodus; Ihre Daten bleiben auf Ihrem Server und können exportiert werden. Falls eine Angabe nicht stimmt, antworten Sie bitte auf diese E-Mail.', 'Yavuz Kemal Demir – InfinityMade, Industriestraße 33, 53721 Siegburg'] });
    if (gesendet) daten(await ops().from('ops_kunden_kuendigungen').update({ mail_gesendet_at: uhr().toISOString() }).eq('id', e.id));
    await sende({ an: betreiberMail, betreff: `Kündigung eingegangen: ${k.display_name}`, titel: 'Kündigung eingegangen', anrede: 'Hallo,', absaetze: ['Bitte in Ops prüfen und den Vertrag dort beenden. Nichts wurde automatisch abgeschaltet.', ...(gesendet ? [] : ['ACHTUNG: Die Eingangsbestätigung an den Kunden ging nicht raus. Bitte von Hand senden.'])], zeilen });
    res.status(201).json({ eingegangenAm: e.eingegangen_at, ende: r.ende, art: bezeichnung, bestaetigungGesendet: gesendet, email: z.email });
  }));

  router.use((_req, res) => { res.status(404).json({ error: 'NICHT_GEFUNDEN' }); });
  // Eigener Fänger: der Parser-Fehlertext enthält Teile des Bodys (auch Passwörter) und darf nicht ins Log.
  router.use((/** @type {any} */ err, /** @type {any} */ _req, /** @type {any} */ res, /** @type {any} */ _next) => {
    const status = err?.status === 413 ? 413 : err?.status >= 400 && err?.status < 500 ? 400 : 500;
    if (status === 500) console.error('[kundenbereich]', err?.code || err?.name);
    if (!res.headersSent) res.status(status).json({ error: status === 500 ? 'INTERNER_FEHLER' : 'ANFRAGE_UNGUELTIG' });
  });
  return router;
}
