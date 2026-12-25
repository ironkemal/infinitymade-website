/**
 * Kundenbereich, Gegenseite in Ops: `/api/cockpit/kunden/*` (nur founder und sales).
 * Zugang einladen/sperren, Rechnungs- und Vertrags-PDF ablegen, Zahlungsstatus, Kündigung als bearbeitet markieren.
 * Erste Verwendung: ops/kundenbereich.js.
 */
import express, { Router } from 'express';
import { createHash, randomUUID } from 'node:crypto';
import { Antwort, BUCKET, daten, EINLADUNG_MS, huelle, LINK_VON_HAND_MS, neuerLink, normMail, protokoll } from './router.js';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DATUM = /^\d{4}-\d{2}-\d{2}$/;
const MAX_PDF = 5 * 1024 * 1024;

/**
 * @param {{ ops: () => any, basisUrl: string, mail: (m: any) => Promise<boolean>, rolle: (rollen: string[]) => any, uhr?: () => Date }} opt
 */
export function createKundenBetreiberRouter({ ops: holeOps, basisUrl, mail, rolle, uhr = () => new Date() }) {
  const router = Router();
  const ops = () => { const o = holeOps(); if (!o) throw new Antwort(503, 'DIENST_NICHT_VERFUEGBAR'); return o; };
  router.use(rolle(['founder', 'sales'])); // vor dem Parser: Fremde schicken uns keine 7 MB
  router.use(express.json({ limit: '7mb' }));
  /** @param {any} req @param {string} [name] */
  const id = (req, name = 'id') => { const v = String(req.params[name] || ''); if (!UUID.test(v)) throw new Antwort(404, 'NICHT_GEFUNDEN'); return v; };
  /** @param {unknown} v @param {number} max */
  const pflicht = (v, max) => { const t = typeof v === 'string' ? v.replace(/\s+/g, ' ').trim() : ''; if (!t || t.length > max) throw new Antwort(400, 'EINGABE_UNGUELTIG'); return t; };
  /** @param {unknown} v @param {boolean} [leer] */
  const datum = (v, leer = false) => { if (leer && !v) return null; const s = String(v || ''); if (!DATUM.test(s) || Number.isNaN(Date.parse(s))) throw new Antwort(400, 'DATUM_UNGUELTIG'); return s; };

  router.get('/:kunde', huelle(async (req, res) => {
    const kunde = id(req, 'kunde');
    const lies = async (/** @type {string} */ t, /** @type {string} */ s, /** @type {string} */ o) => daten(await ops().from(t).select(s).eq('customer_id', kunde).order(o, { ascending: false }).limit(200));
    const [zugaenge, rechnungen, dokumente, kuendigungen, passwort] = await Promise.all([
      lies('ops_kunden_zugaenge', 'id, email, name, status, vertrag_frei, selbst_registriert_at, letzter_login_at, created_at', 'created_at'),
      lies('ops_kunden_rechnungen', 'id, art, storno_zu, rechnungs_nr, rechnungsdatum, faellig_am, betrag_cent, zeitraum, status, bezahlt_am, ausgeblendet_am', 'rechnungsdatum'),
      lies('ops_kunden_dokumente', 'id, art, titel, created_at, ausgeblendet_am', 'created_at'),
      lies('ops_kunden_kuendigungen', 'id, absender_name, absender_email, art, grund, wunsch_ende, berechnetes_ende, eingegangen_at, mail_gesendet_at, status', 'eingegangen_at'),
      ops().from('ops_kunden_log').select('zugang_id, zeit').eq('customer_id', kunde).in('aktion', ['passwort_gesetzt', 'passwort_geaendert']).order('zeit', { ascending: false }).limit(200).then(daten),
    ]);
    const zuletzt = (/** @type {string} */ z) => passwort.find((/** @type {any} */ p) => p.zugang_id === z)?.zeit ?? null;
    res.json({ zugaenge: zugaenge.map((/** @type {any} */ z) => ({ ...z, passwort_at: zuletzt(z.id) })), rechnungen, dokumente, kuendigungen });
  }));

  /**
   * Link per E-Mail senden. Nur wenn das nicht klappt, geht er EINMAL an Ops zurück (guvenlik 24.12.2026): wer ihn hat, kann das
   * Konto übernehmen, darum erst nach dem Eintrag, wer ihn gesehen hat. Ohne Eintrag kein Link.
   * @param {any} req @param {string} kunde @param {any} z @param {string} geheim @param {number} dauer @param {any} inhalt
   */
  async function sendeLink(req, kunde, z, geheim, dauer, inhalt) {
    const href = `${basisUrl}/kundenbereich#token=${geheim}`;
    let gesendet = false;
    try { gesendet = await mail({ an: z.email, anrede: `Guten Tag ${z.name},`, ...inhalt, aktion: { label: inhalt.knopf, href } }); } catch (e) { console.error('[kundenbereich] link', /** @type {any} */ (e)?.code || 'fehler'); }
    if (gesendet || !(await protokoll(ops(), kunde, z.id, `ops_link_gezeigt:${req.cockpitUser.id}`))) return { gesendet };
    return { gesendet, link: href, linkFuer: z.email, linkStunden: Math.round(dauer / 3600e3) };
  }
  /** @param {any} req @param {string} kunde @param {any} z @param {string} praxis */
  async function einladen(req, kunde, z, praxis) {
    const geheim = await neuerLink(ops(), z.id, 'einladung', uhr());
    return sendeLink(req, kunde, z, geheim, EINLADUNG_MS, { an: z.email, betreff: 'Ihr Zugang zum Praxura-Kundenbereich', titel: 'Willkommen im Kundenbereich', knopf: 'Passwort festlegen',
        absaetze: [`für ${praxis} ist der Kundenbereich eingerichtet. Dort finden Sie Vertrag, Rechnungen und Dokumente und erreichen unseren Support.`, 'Legen Sie über den Link Ihr Passwort fest. Er gilt 7 Tage und nur einmal.', 'Der Kundenbereich ist getrennt von Ihrer Praxissoftware. Patientendaten gehören nicht hinein.'] });
  }
  router.post('/:kunde/zugaenge', huelle(async (req, res) => {
    const kunde = id(req, 'kunde'), email = normMail(req.body?.email), name = pflicht(req.body?.name, 120);
    if (!email) throw new Antwort(400, 'EMAIL_UNGUELTIG');
    const k = daten(await ops().from('ops_customers').select('id, display_name').eq('id', kunde).maybeSingle());
    if (!k) throw new Antwort(404, 'NICHT_GEFUNDEN');
    const neu = await ops().from('ops_kunden_zugaenge').insert({ customer_id: kunde, email, name, vertrag_frei: req.cockpitUser.role === 'founder', erstellt_von: req.cockpitUser.id }).select('id, email, name').single();
    if (neu.error?.code === '23505') {
      const da = daten(await ops().from('ops_kunden_zugaenge').select('id').eq('email', email).eq('customer_id', kunde).maybeSingle());
      throw new Antwort(409, da ? 'SCHON_ZUGANG' : 'EMAIL_VERGEBEN'); // eigenes Konto derselben Praxis: freigeben statt einladen
    }
    const z = daten(neu);
    const versand = await einladen(req, kunde, z, k.display_name);
    await protokoll(ops(), kunde, z.id, 'eingeladen');
    res.status(201).json({ id: z.id, ...versand });
  }));
  router.post('/:kunde/zugaenge/:id/:aktion', huelle(async (req, res) => {
    const kunde = id(req, 'kunde'), zid = id(req), aktion = req.params.aktion;
    const z = daten(await ops().from('ops_kunden_zugaenge').select('id, email, name, status, passwort_hash').eq('id', zid).eq('customer_id', kunde).maybeSingle());
    if (!z) throw new Antwort(404, 'NICHT_GEFUNDEN');
    let versand = {};
    if (aktion === 'sperren') {
      daten(await ops().from('ops_kunden_zugaenge').update({ status: 'gesperrt' }).eq('id', zid));
      daten(await ops().from('ops_kunden_sitzungen').delete().eq('zugang_id', zid));
      daten(await ops().from('ops_kunden_tokens').update({ benutzt_at: uhr().toISOString() }).eq('zugang_id', zid).is('benutzt_at', null));
    } else if (aktion === 'freigeben') {
      if (z.status !== 'gesperrt') throw new Antwort(409, 'NICHT_GESPERRT');
      daten(await ops().from('ops_kunden_zugaenge').update({ status: z.passwort_hash ? 'aktiv' : 'eingeladen', fehlversuche: 0, gesperrt_bis: null }).eq('id', zid));
    } else if (aktion === 'vertrag-freigeben' || aktion === 'vertrag-zuruecknehmen') {
      if (req.cockpitUser.role !== 'founder') throw new Antwort(403, 'NUR_GRUENDER'); // ab hier sieht die Person Vertrag und Rechnungen
      if (z.status === 'gesperrt') throw new Antwort(409, 'NICHT_AKTIV');
      daten(await ops().from('ops_kunden_zugaenge').update({ vertrag_frei: aktion === 'vertrag-freigeben' }).eq('id', zid));
    } else if (aktion === 'erneut-einladen') {
      if (z.status !== 'eingeladen') throw new Antwort(409, 'SCHON_AKTIV');
      const k = daten(await ops().from('ops_customers').select('display_name').eq('id', kunde).maybeSingle());
      versand = await einladen(req, kunde, z, k?.display_name || 'Ihre Praxis');
    } else if (aktion === 'passwort-link') {
      if (req.cockpitUser.role !== 'founder') throw new Antwort(403, 'NUR_GRUENDER'); // öffnet ein aktives Konto
      if (z.status !== 'aktiv') throw new Antwort(409, 'NICHT_AKTIV');
      const geheim = await neuerLink(ops(), zid, 'reset', uhr(), LINK_VON_HAND_MS); // das alte Passwort gilt, bis das neue gesetzt ist
      versand = await sendeLink(req, kunde, z, geheim, LINK_VON_HAND_MS, { betreff: 'Neues Passwort für Ihren Praxura-Kundenbereich', titel: 'Passwort neu setzen', knopf: 'Neues Passwort festlegen',
        absaetze: ['über den Link legen Sie ein neues Passwort fest. Er gilt 24 Stunden und nur einmal.', 'Ihr bisheriges Passwort bleibt gültig, bis Sie ein neues festlegen. Haben Sie keinen Link angefordert, müssen Sie nichts tun.'] });
    } else throw new Antwort(404, 'NICHT_GEFUNDEN');
    await protokoll(ops(), kunde, zid, `ops_${aktion}`);
    res.json({ ok: true, ...versand });
  }));

  /** PDF prüfen und unter servergewähltem Namen ablegen. @param {string} kunde @param {unknown} base64 */
  async function legeAb(kunde, base64) {
    const roh = typeof base64 === 'string' && /^[A-Za-z0-9+/]+={0,2}$/.test(base64) ? Buffer.from(base64, 'base64') : Buffer.alloc(0);
    if (roh.length < 100 || roh.length > MAX_PDF || roh.subarray(0, 5).toString('latin1') !== '%PDF-') throw new Antwort(400, 'KEIN_GUELTIGES_PDF');
    const pfad = `${kunde}/${randomUUID()}.pdf`;
    const { error } = await ops().storage.from(BUCKET).upload(pfad, roh, { contentType: 'application/pdf', upsert: false });
    if (error) throw new Antwort(502, 'ABLAGE_FEHLGESCHLAGEN');
    return { storage_path: pfad, sha256: createHash('sha256').update(roh).digest('hex') };
  }
  /** Zeile zur Datei anlegen; schlägt das fehl, die Datei wieder entfernen. @param {string} tabelle @param {any} zeile @param {any} datei */
  async function trageEin(tabelle, zeile, datei) {
    const r = await ops().from(tabelle).insert({ ...zeile, ...datei }).select('id').single();
    if (r.error) {
      await ops().storage.from(BUCKET).remove([datei.storage_path]);
      if (r.error.code === '23505') throw new Antwort(409, 'NUMMER_VERGEBEN');
      if (r.error.code === '23503') throw new Antwort(404, 'NICHT_GEFUNDEN');
    }
    return daten(r).id;
  }
  router.post('/:kunde/rechnungen', huelle(async (req, res) => {
    const kunde = id(req, 'kunde'), b = req.body || {}, art = b.art === 'storno' ? 'storno' : 'rechnung';
    const betrag = Number(b.betragCent);
    if (!Number.isSafeInteger(betrag) || betrag < 0) throw new Antwort(400, 'BETRAG_UNGUELTIG');
    let stornoZu = null, ganz = false;
    if (art === 'storno') {
      stornoZu = String(b.stornoZu || '');
      const zu = UUID.test(stornoZu) ? daten(await ops().from('ops_kunden_rechnungen').select('id, betrag_cent').eq('id', stornoZu).eq('customer_id', kunde).eq('art', 'rechnung').maybeSingle()) : null;
      if (!zu) throw new Antwort(400, 'STORNO_OHNE_RECHNUNG');
      // Nur wenn alles storniert ist, gilt die Rechnung als storniert; sonst verschwände ein offener Rest aus Ops und Kundenbereich.
      const bisher = daten(await ops().from('ops_kunden_rechnungen').select('betrag_cent').eq('storno_zu', stornoZu).eq('customer_id', kunde)) || [];
      const summe = bisher.reduce((/** @type {number} */ n, /** @type {any} */ x) => n + x.betrag_cent, betrag);
      if (summe > zu.betrag_cent) throw new Antwort(400, 'STORNO_ZU_HOCH');
      ganz = summe === zu.betrag_cent;
    }
    const zeile = { customer_id: kunde, art, storno_zu: stornoZu, rechnungs_nr: pflicht(b.nummer, 60), rechnungsdatum: datum(b.datum), faellig_am: datum(b.faellig, true), betrag_cent: betrag, zeitraum: b.zeitraum ? pflicht(b.zeitraum, 120) : null, status: art === 'storno' ? 'storniert' : 'offen', erstellt_von: req.cockpitUser.id };
    const neu = await trageEin('ops_kunden_rechnungen', zeile, await legeAb(kunde, b.pdf));
    if (ganz) daten(await ops().from('ops_kunden_rechnungen').update({ status: 'storniert' }).eq('id', stornoZu).eq('customer_id', kunde));
    await protokoll(ops(), kunde, null, `ops_${art}_neu`);
    res.status(201).json({ id: neu });
  }));
  router.post('/:kunde/dokumente', huelle(async (req, res) => {
    const kunde = id(req, 'kunde'), b = req.body || {};
    if (!['avv', 'vertrag', 'sonstiges'].includes(b.art)) throw new Antwort(400, 'EINGABE_UNGUELTIG');
    const zeile = { customer_id: kunde, art: b.art, titel: pflicht(b.titel, 160), erstellt_von: req.cockpitUser.id };
    const neu = await trageEin('ops_kunden_dokumente', zeile, await legeAb(kunde, b.pdf));
    await protokoll(ops(), kunde, null, 'ops_dokument_neu');
    res.status(201).json({ id: neu });
  }));
  router.patch('/:kunde/rechnungen/:id', huelle(async (req, res) => {
    const kunde = id(req, 'kunde'), b = req.body || {};
    /** @type {Record<string, any>} */
    const neu = {};
    if (b.status === 'bezahlt') Object.assign(neu, { status: 'bezahlt', bezahlt_am: datum(b.bezahltAm) });
    else if (b.status === 'offen') Object.assign(neu, { status: 'offen', bezahlt_am: null });
    else if (b.status !== undefined) throw new Antwort(400, 'STATUS_UNGUELTIG');
    if (typeof b.ausgeblendet === 'boolean') neu.ausgeblendet_am = b.ausgeblendet ? uhr().toISOString() : null;
    if (!Object.keys(neu).length) throw new Antwort(400, 'NICHTS_ZU_AENDERN');
    let q = ops().from('ops_kunden_rechnungen').update(neu).eq('id', id(req)).eq('customer_id', kunde);
    if (neu.status) q = q.eq('art', 'rechnung').neq('status', 'storniert');
    if (!daten(await q.select('id').maybeSingle())) throw new Antwort(404, 'NICHT_GEFUNDEN');
    await protokoll(ops(), kunde, null, 'ops_rechnung_geaendert');
    res.json({ ok: true });
  }));
  router.patch('/:kunde/dokumente/:id', huelle(async (req, res) => {
    const kunde = id(req, 'kunde');
    if (typeof req.body?.ausgeblendet !== 'boolean') throw new Antwort(400, 'EINGABE_UNGUELTIG');
    if (!daten(await ops().from('ops_kunden_dokumente').update({ ausgeblendet_am: req.body.ausgeblendet ? uhr().toISOString() : null }).eq('id', id(req)).eq('customer_id', kunde).select('id').maybeSingle())) throw new Antwort(404, 'NICHT_GEFUNDEN');
    res.json({ ok: true });
  }));
  router.patch('/:kunde/kuendigungen/:id', huelle(async (req, res) => {
    const kunde = id(req, 'kunde'), status = String(req.body?.status || '');
    if (!['bearbeitet', 'einvernehmlich_fortgesetzt'].includes(status)) throw new Antwort(400, 'STATUS_UNGUELTIG');
    if (!daten(await ops().from('ops_kunden_kuendigungen').update({ status, bearbeitet_von: req.cockpitUser.id, bearbeitet_at: uhr().toISOString() }).eq('id', id(req)).eq('customer_id', kunde).select('id').maybeSingle())) throw new Antwort(404, 'NICHT_GEFUNDEN');
    await protokoll(ops(), kunde, null, `ops_kuendigung_${status}`);
    res.json({ ok: true });
  }));
  router.use((/** @type {any} */ err, /** @type {any} */ _q, /** @type {any} */ res, /** @type {any} */ _n) => {
    if (!res.headersSent) res.status(err?.status === 413 ? 413 : 400).json({ error: err?.status === 413 ? 'DATEI_ZU_GROSS' : 'ANFRAGE_UNGUELTIG' });
  });
  return router;
}
