/**
 * Kundenbereich: kostenloses Konto selbst anlegen, bestätigen und drei freiwillige Fragen beantworten.
 *
 * Warum (Kemal 25.12.2026): Interessenten sollen ein Konto haben können, ohne Kunde zu sein. guvenlik-Auflagen: der Zugang entsteht
 * erst, wenn Link UND Passwort stimmen · Antwort kommt vor Datenbank und Passwort-Rechnung und ist für bekannte und unbekannte
 * Adressen gleich · Mengen zählt die Datenbank · eigene Schlange fürs Rechnen, damit Anmeldungen nie warten.
 * Standard AUS (`kontoAn`, legal-de). Datenbank: ops/schema-konto.sql. Erste Verwendung: ./router.js.
 */
import { hashePasswort, neuesGeheimnis, passwortGueltig, pruefePasswort, sha256 } from './krypto.js';
import { pruefeLoesung } from '../lib/anfrage-pow.js';
import { Antwort, daten, FACHBEREICH, huelle, kampagneAus, netzMail, ohnePatienten, text, zeile } from './gemeinsam.js';

/** Stand der Nutzungsbedingungen in kundenbereich/kunden.js; bei Textänderung beide anpassen. */
export const BEDINGUNGEN = '2026-12';
const LINK_MS = 24 * 3600e3;
const MAX_WARTEND = 5;
/** Auswahl „Wie viele behandeln?“ → genaue Zahl oder nur Text. @type {Record<string, [number | null, string]>} */
const PERSONEN = { 1: [1, '1'], 2: [2, '2'], 3: [3, '3'], 4: [4, '4'], 5: [5, '5'], '6-10': [null, '6 bis 10'], '11+': [null, 'mehr als 10'] };

/**
 * @param {import('express').Router} router
 * @param {{ ops: () => any, uhr: () => Date, seite: string, basisUrl: string, sende: (m: any) => Promise<boolean>, powGeheimnis: () => string, kontoAn: () => boolean,
 *   mitKonto: (fn: (req: any, res: any, z: any) => Promise<any>) => any, oeffneSitzung: (res: any, z: { id: string, customer_id: string }) => Promise<void> }} k
 */
export function kontoRouten(router, { ops, uhr, seite, basisUrl, sende, powGeheimnis, kontoAn, mitKonto, oeffneSitzung }) {
  let wartend = 0;
  /** @type {Promise<any>} */ let kette = Promise.resolve();
  /** Eine Rechnung nach der anderen: die zweite scrypt-Bahn bleibt immer für Anmeldungen frei. @param {string} passwort */
  const rechne = (passwort) => { const lauf = kette.then(() => hashePasswort(passwort)); kette = lauf.catch(() => {}); return lauf; };

  router.get('/konto', huelle(async (_req, res) => { res.json({ offen: kontoAn(), bedingungen: BEDINGUNGEN }); }));

  router.post('/konto', huelle(async (req, res) => {
    if (!kontoAn()) throw new Antwort(404, 'NICHT_GEFUNDEN');
    const b = req.body || {}, email = netzMail(b.email), name = zeile(b.name, 120), praxis = zeile(b.praxis, 160), jetzt = uhr();
    if (text(b.webseite, 10)) return res.json({ ok: true }); // Falle für Skripte
    if (!email || !name || !praxis) throw new Antwort(400, 'EINGABE_UNGUELTIG');
    if (!passwortGueltig(b.passwort)) throw new Antwort(400, 'PASSWORT_ZU_KURZ');
    if (b.unternehmer !== true) throw new Antwort(400, 'UNTERNEHMER_FEHLT');
    ohnePatienten([name, praxis]);
    if (wartend >= MAX_WARTEND) throw new Antwort(503, 'UEBERLASTET');
    const pow = pruefeLoesung(b.pow, { geheimnis: powGeheimnis(), jetzt: jetzt.getTime() });
    if (!pow.ok) throw new Antwort(400, pow.code, { code: pow.code });
    wartend++;
    try {
      res.json({ ok: true }); // ab hier verrät nichts mehr, ob es die Adresse schon gibt
      const geheim = neuesGeheimnis();
      const id = daten(await ops().rpc('ops_konto_beginnen', { p: {
        challenge: pow.challenge, laeuft_ab: pow.laeuftAb, email, name, praxis, token_hash: sha256(geheim), gueltig_bis: new Date(jetzt.getTime() + LINK_MS).toISOString(),
        kampagne: kampagneAus(req.get('referer'), basisUrl), bedingungen: BEDINGUNGEN,
      } }));
      if (!id) return;
      daten(await ops().from('ops_kunden_registrierungen').update({ passwort_hash: await rechne(b.passwort) }).eq('id', id));
      // Kein Name und kein Praxisname: die Adresse kann einer fremden Person gehören.
      await sende({ an: email, betreff: 'Bitte bestätigen Sie Ihre E-Mail-Adresse', titel: 'E-Mail-Adresse bestätigen', anrede: 'Guten Tag,',
        absaetze: ['für diese Adresse wurde ein kostenloses Konto im Praxura-Kundenbereich angelegt. Bitte bestätigen Sie es innerhalb von 24 Stunden.', 'Waren Sie das nicht? Dann müssen Sie nichts tun. Ohne Bestätigung löschen wir die Angaben nach 7 Tagen.', 'Yavuz Kemal Demir · Praxura · Industriestraße 33, 53721 Siegburg · kontakt@praxura.de'],
        aktion: { label: 'E-Mail-Adresse bestätigen', href: `${seite}#bestaetigen=${geheim}` } });
    } finally { wartend--; }
  }));

  router.post('/konto-bestaetigen', huelle(async (req, res) => {
    const token = text(req.body?.token, 100);
    if (!/^[A-Za-z0-9_-]{43}$/.test(token)) throw new Antwort(400, 'LINK_UNGUELTIG');
    const hash = daten(await ops().rpc('ops_konto_versuch', { p_token_hash: sha256(token) }));
    if (!hash) throw new Antwort(400, 'LINK_UNGUELTIG');
    if (!(await pruefePasswort(req.body?.passwort, hash))) throw new Antwort(403, 'PASSWORT_FALSCH');
    const id = daten(await ops().rpc('ops_konto_bestaetigen', { p_token_hash: sha256(token) }));
    const z = id ? daten(await ops().from('ops_kunden_zugaenge').select('id, customer_id').eq('id', id).maybeSingle()) : null;
    if (!z) throw new Antwort(409, 'KONTO_VORHANDEN');
    await oeffneSitzung(res, z);
    res.json({ ok: true });
  }));

  // Antwort ist immer gleich: ob ein Feld schon von uns ausgefüllt war, erfährt niemand.
  router.post('/fragen', mitKonto(async (req, res, z) => {
    const b = req.body || {}, p = Object.hasOwn(PERSONEN, String(b.personen)) ? PERSONEN[String(b.personen)] : null;
    const software = zeile(b.software, 80), telefon = zeile(b.telefon, 40).replace(/[^0-9+()/ -]/g, '').trim();
    ohnePatienten([software]);
    const angaben = [p && `Personen: ${p[1]}`, software && `Bisheriges Programm: ${software}`, telefon && `Telefon: ${telefon}`].filter(Boolean).join('\n');
    daten(await ops().rpc('ops_konto_fragen', { p_zugang: z.id, p: { fachbereich: FACHBEREICH.has(b.fachbereich) ? b.fachbereich : null, personen: p?.[0] ?? null, software: software || null, telefon: telefon || null, text: angaben || null } }));
    res.json({ ok: true });
  }));
}
