// Begleitzettel zu einer schon erzeugten §302-Datei nachträglich erzeugen (E6c, B4).
//
//   POST /api/billing/abrechnung/:id/begleitzettel
//
// Die Kassendatei entsteht auch dann, wenn der Begleitzettel nicht gespeichert werden kann. Bis 24.12.2026 stand
// das nur im Log: storage-api 1.74.0 lehnt „text/html; charset=utf-8“ ab, weil der Bucket nur „text/html“ erlaubt,
// und die Praxis bekam nie einen Zettel. Hier wird er aus den eingefrorenen Zeilen (`abrechnung_zeile`) noch
// einmal gebaut, also mit den Beträgen der Datei und nicht mit den heutigen der Verordnung.
//
// Ein vorhandener Zettel wird nie ersetzt: `begleitzettel_path` wird nur gesetzt, solange es leer ist. Jeder Aufruf
// schreibt seine eigene Datei; wer bei zwei gleichzeitigen Aufrufen zu spät kommt, entfernt nur seine eigene.

import { createHash, randomUUID } from 'node:crypto';
import { posix } from 'node:path';
import { leseBearerToken } from '../../lib/konto-zugang.js';
import { hatAbrechnungsRecht } from '../../lib/modulrecht.js';
import { alleSeiten } from '../../lib/praxis-nutzung.js';
import { registriereVeroeffentlicht } from './artefakt-registry.js';

/** Steht in der Antwort jeder Erzeugung, deren Begleitzettel nicht gespeichert wurde. */
export const BEGLEITZETTEL_FEHLER = 'Begleitzettel konnte nicht gespeichert werden.';

/** @param {unknown} n */
const r2 = (n) => Math.round((Number(n) || 0) * 100) / 100;

/**
 * Aus den eingefrorenen Zeilen das, was baueBegleitzettel() von der frisch gebauten Datei braucht. Rein.
 * @param {string} dateiname
 * @param {any[]} zeilen  je Gesamtrechnung in Dateireihenfolge; die Gesamtrechnungen dürfen als Text sortiert sein (1, 10, 2)
 */
export function dateiAusZeilen(dateiname, zeilen) {
  /** @type {Map<string, any>} */
  const gruppen = new Map();
  zeilen.forEach((z, i) => {
    const key = `${z.einzel_rechnungsnummer}|${z.kostentraeger_ik}|${z.karten_ik || ''}`;
    let g = gruppen.get(key);
    if (!g) {
      g = { kartenIk: z.karten_ik, kostentraegerIk: z.kostentraeger_ik, einzelRechnungsnummer: z.einzel_rechnungsnummer,
        prescriptionCount: 0, prescriptionIndices: [], totals: { brutto: 0, gesZuzahlung: 0, netto: 0 } };
      gruppen.set(key, g);
    }
    g.prescriptionCount += 1;
    g.prescriptionIndices.push(i);
    g.totals.brutto = r2(g.totals.brutto + Number(z.brutto_eur));
    g.totals.gesZuzahlung = r2(g.totals.gesZuzahlung + Number(z.zuzahlung_eur));
    g.totals.netto = r2(g.totals.netto + Number(z.netto_eur));
  });
  // Eingefroren ist nur der ganze Name. Wo der Nachname beginnt („Anna von der Heide“), wird nicht geraten.
  const belege = zeilen.map((z) => ({ belegnummer: z.belegnummer, patient_name: String(z.patient_name || '').trim() || '—',
    verordnungsdatum: z.verordnungsdatum, brutto: Number(z.brutto_eur).toFixed(2) }));
  // Blätter in der Reihenfolge der Datei: Die Datenbank sortiert die Nummer als Text.
  const sortiert = [...gruppen.values()].sort((a, b) => Number(a.einzelRechnungsnummer) - Number(b.einzelRechnungsnummer));
  return { dta: { filename: dateiname, gruppen: sortiert }, belege };
}

/**
 * @param {import('express').Router} router
 * @param {{ supabase: import('@supabase/supabase-js').SupabaseClient<any>,
 *   mandantUndAbrechnung: (req: any, res: any) => Promise<{ tenantId: string, userId: string, abrechnung: any } | null>,
 *   baueBegleitzettel: (p: any) => Promise<string>,
 *   bereichFuerAbrechnung: (db: any, ab: any, opts: any) => Promise<{ bereich: string, eigenerAbrechnungscode: string }>,
 *   logAccess: (db: any, eintrag: any) => unknown }} deps
 */
export function mountBegleitzettelNeuRoutes(router, { supabase, mandantUndAbrechnung, baueBegleitzettel, bereichFuerAbrechnung, logAccess }) {
  router.post('/abrechnung/:id/begleitzettel', async (req, res) => {
    try {
      const wer = await mandantUndAbrechnung(req, res);
      if (!wer) return;
      const { tenantId, userId, abrechnung: ab } = wer;
      if (userId !== tenantId) {
        // Recht am Standort der Abrechnung, ohne Standort nur die Inhaberin (wie die Leseregel `abrechnung_lesen`).
        const praxen = ab.business_id ? [ab.business_id] : [];
        if (!(await hatAbrechnungsRecht({ auth: { userId, role: 'employee' }, ownerId: tenantId, businessIds: praxen, token: leseBearerToken(req) || '' }))) {
          return res.status(403).json({ error: 'Keine Berechtigung für die Abrechnung.' });
        }
      }
      if (ab.begleitzettel_path) return res.status(409).json({ error: 'Zu dieser Abrechnung gibt es schon einen Begleitzettel. Bitte die Seite neu laden.' });
      if (ab.status === 'verworfen' || !ab.storage_path) return res.status(409).json({ error: 'Zu dieser Abrechnung gibt es keine gültige Datei.' });

      const zeilen = await alleSeiten((von, bis) => supabase.from('abrechnung_zeile')
        .select('id, therapie_bereich, kostentraeger_ik, karten_ik, einzel_rechnungsnummer, sort_order, belegnummer, patient_name, verordnungsdatum, brutto_eur, zuzahlung_eur, netto_eur, herkunft')
        .eq('abrechnung_id', ab.id).eq('owner_id', tenantId)
        .order('einzel_rechnungsnummer', { ascending: true }).order('sort_order', { ascending: true }).order('id', { ascending: true })
        .range(von, bis));
      // Nachträglich rekonstruierte Zeilen tragen nicht die Beträge der eingereichten Datei.
      if (!zeilen.length || zeilen.some((z) => z.herkunft === 'rekonstruiert')) {
        return res.status(422).json({ error: 'Zu dieser Datei fehlen die eingefrorenen Belegzeilen. Der Begleitzettel kann nicht erzeugt werden.' });
      }

      const [profilRes, certRes, kkRes, fach] = await Promise.all([
        supabase.from('profiles').select('business_name, street, house_number, zip, city, phone, ik_number, sector').eq('id', tenantId).single(),
        supabase.from('terapeut_zertifikat').select('ik_nummer').eq('owner_id', tenantId).maybeSingle(),
        supabase.from('kostentraeger').select('ik, name').eq('ik', ab.kostentraeger_ik).limit(1).maybeSingle(),
        bereichFuerAbrechnung(supabase, ab, { tenantId }),
      ]);
      if (profilRes.error) throw profilRes.error;
      const p = profilRes.data;
      const html = await baueBegleitzettel({
        ...dateiAusZeilen(ab.dateiname, zeilen),
        kk: kkRes.data, kostentraegerIk: ab.kostentraeger_ik, now: new Date(ab.created_at),
        praxis: {
          name: p.business_name || 'Praxis',
          strasse: [p.street, p.house_number].filter(Boolean).join(' '),
          plz_ort: [p.zip, p.city].filter(Boolean).join(' ').trim(),
          telefon: p.phone || '',
          ik: certRes.data?.ik_nummer || p.ik_number,
        },
        sammelRechnungsnummer: ab.rechnungsnummer,
        bereich: fach.bereich, eigenerAbrechnungscode: fach.eigenerAbrechnungscode,
      });

      const pfad = `${posix.dirname(ab.storage_path)}/begleitzettel-${randomUUID()}.html`;
      const bytes = Buffer.from(html, 'utf8');
      const up = await supabase.storage.from('abrechnungen').upload(pfad, bytes, { contentType: 'text/html', upsert: false });
      if (up.error) {
        console.error('[abrechnung/begleitzettel] Speichern fehlgeschlagen:', up.error.message);
        return res.status(502).json({ error: BEGLEITZETTEL_FEHLER });
      }
      const { data: gesetzt, error: kopfErr } = await supabase.from('abrechnung').update({ begleitzettel_path: pfad })
        .eq('id', ab.id).eq('owner_id', tenantId).is('begleitzettel_path', null).select('id');
      // Ausgang unbekannt: Der Kopf könnte schon auf die Datei zeigen, also nichts entfernen.
      if (kopfErr) throw kopfErr;
      if (!gesetzt?.length) {
        const weg = await supabase.storage.from('abrechnungen').remove([pfad]);
        if (weg.error) console.error('[abrechnung/begleitzettel] Überzählige Datei nicht entfernt:', pfad, weg.error.message);
        return res.status(409).json({ error: 'Zu dieser Abrechnung gibt es schon einen Begleitzettel. Bitte die Seite neu laden.' });
      }
      await registriereVeroeffentlicht({ db: supabase, ownerId: tenantId, abrechnungId: ab.id,
        dateien: [{ pfad, role: 'begleit', sha256: createHash('sha256').update(bytes).digest('hex') }] });
      logAccess(supabase, { userId, ownerId: tenantId, ip: req.ip, userAgent: req.headers['user-agent'], method: 'POST', path: req.path,
        resource: 'abrechnung', resourceId: ab.id, action: 'begleitzettel-neu', statusCode: 200, metadata: { dateiname: ab.dateiname } });
      return res.json({ ok: true, begleitzettelPath: pfad });
    } catch (e) {
      console.error('[abrechnung/begleitzettel]', e instanceof Error ? e.name : 'Fehler');
      return res.status(500).json({ error: 'Der Begleitzettel konnte nicht erzeugt werden.' });
    }
  });
}
