// verordnung-scan.js — einen falsch abgelegten Scan einer Verordnung entfernen.
//
// Endpunkt: POST /api/verordnung-scan/:id/entfernen  { grund }
//
// Der Browser legt Anlagen zur Verordnung nur an (Migration 0192): ändern und löschen kann er sie nicht.
// Landet aber der Scan eines anderen Patienten in der Akte, muss er dort wieder heraus (Art. 5 Abs. 1 lit. d,
// Art. 17 DSGVO; legal-de 25.12.2026). Dieser Weg ist deshalb eng:
//   - nur `art = 'verordnung_scan'`, also die Kopie. Genehmigungen, Befreiungen und Berichte bleiben fest.
//   - Inhaber, oder wer den Scan selbst abgelegt hat.
//   - fester Grund. Erst der Protokolleintrag, dann die Datei, zuletzt die Zeile: Bricht es dazwischen ab, bleibt
//     die Zeile sichtbar und der Vorgang lässt sich wiederholen — es bleibt keine Datei ohne Eintrag zurück.
// Kein Name, kein Pfad und kein Dateiname im Protokoll oder im Server-Log.

import express from 'express';
import rateLimit from 'express-rate-limit';
import { requireAuth as defaultRequireAuth } from '../ai/auth.js';
import { istPraxisPfad } from '../lib/storage-pfad.js';

export const SCAN_ART = 'verordnung_scan';
const BUCKET = 'patient-documents';
/** Gründe, die die Oberfläche anbietet (module/verordnung-belege.js). */
export const ENTFERNEN_GRUENDE = ['falscher_patient', 'falsche_verordnung', 'unlesbar'];

/**
 * @param {{ supabase?: any, requireAuth?: any, skipRateLimit?: boolean }} [options]
 */
export function createVerordnungScanRouter(options = {}) {
  const router = express.Router();
  const supabase = options.supabase;
  const auth = options.requireAuth || defaultRequireAuth;
  const limiter = options.skipRateLimit
    ? (/** @type {any} */ _req, /** @type {any} */ _res, /** @type {any} */ next) => next()
    : rateLimit({
      windowMs: 60 * 60 * 1000,
      limit: 30,
      standardHeaders: 'draft-7',
      legacyHeaders: false,
      keyGenerator: (/** @type {any} */ req) => req.auth?.userId || 'unauth',
      message: { error: 'Zu viele Vorgänge in kurzer Zeit. Bitte später erneut versuchen.' },
    });

  router.post('/verordnung-scan/:id/entfernen', auth, limiter, async (/** @type {any} */ req, /** @type {any} */ res) => {
    const id = String(req.params.id || '');
    const grund = String(req.body?.grund || '');
    if (!/^\d{1,15}$/.test(id)) return res.status(400).json({ error: 'Scan nicht gefunden.' });
    if (!ENTFERNEN_GRUENDE.includes(grund)) return res.status(400).json({ error: 'Bitte einen Grund wählen.' });
    const { userId, tenantId } = req.auth || {};
    if (!userId || !tenantId) return res.status(401).json({ error: 'Bitte neu anmelden.' });

    try {
      const { data: zeile, error: leseFehler } = await supabase
        .from('prescription_documents')
        .select('id, prescription_id, storage_path, uploaded_by')
        .eq('id', id).eq('owner_id', tenantId).eq('art', SCAN_ART)
        .maybeSingle();
      if (leseFehler) throw leseFehler;
      if (!zeile) return res.status(404).json({ error: 'Scan nicht gefunden.' });
      if (userId !== tenantId && zeile.uploaded_by !== userId) {
        return res.status(403).json({ error: 'Diesen Scan kann nur die Praxisinhaberin, der Praxisinhaber oder die Person entfernen, die ihn abgelegt hat.' });
      }

      const { error: protokollFehler } = await supabase.from('data_access_log').insert({
        user_id: userId,
        owner_id: tenantId,
        method: 'API',
        path: '/api/verordnung-scan/entfernen',
        resource: 'prescription_documents',
        resource_id: String(zeile.id),
        action: 'SCAN_ENTFERNT',
        metadata: { grund, prescription_id: zeile.prescription_id },
      });
      if (protokollFehler) throw protokollFehler;   // ohne Nachweis wird nichts entfernt

      // Ein Pfad außerhalb der Praxis (Altzeile, siehe lib/storage-pfad.js) wird nie an die Ablage gegeben.
      if (!istPraxisPfad(zeile.storage_path, tenantId)) throw new Error('PFAD_UNGUELTIG');
      const { error: dateiFehler } = await supabase.storage.from(BUCKET).remove([zeile.storage_path]);
      if (dateiFehler) throw dateiFehler;

      const { data: weg, error: zeilenFehler } = await supabase.from('prescription_documents')
        .delete().eq('id', zeile.id).eq('owner_id', tenantId).eq('art', SCAN_ART).select('id');
      if (zeilenFehler) throw zeilenFehler;
      return res.json({ ok: true, entfernt: (weg || []).length });
    } catch (err) {
      const e = /** @type {any} */ (err);
      console.error('[verordnung-scan] Entfernen fehlgeschlagen:', e?.code || e?.statusCode || e?.name || 'Fehler');
      return res.status(500).json({ error: 'Der Scan konnte nicht entfernt werden. Bitte erneut versuchen.' });
    }
  });

  return router;
}
