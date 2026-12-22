// POST /api/lizenz/aktualisieren — Knopf "Lizenz aktualisieren" unter Einstellungen > Paket & Abo (O-33, Schritt 4).
// Nur Box, nur Inhaber:in. Ruft den Lizenzdienst bei Merkez ab (merkez-istemci/lizenz.js). Gesendet wird nur die
// zuletzt bekannte Lizenznummer, nie eine Mitarbeiterzahl oder Praxisdaten (G4).
// Fehler lassen die vorhandene Lizenz unveraendert; Daten, Lesen und Export sind nie betroffen.

import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { requireAuth, requireOwner } from '../ai/auth.js';
import { istKutu } from '../lib/dagitim.js';

/** @type {Record<string, { status: number, text: string }>} */
const FEHLER = {
  inaktiv: { status: 409, text: 'Die Lizenzprüfung ist auf dieser Box noch nicht eingerichtet.' },
  keine_merkez_url: { status: 409, text: 'Die Box ist noch nicht mit dem Praxura-Lizenzdienst verbunden.' },
  keine_kimlik: { status: 409, text: 'Die Box ist noch nicht registriert. Bitte Praxura kontaktieren.' },
  netz: { status: 502, text: 'Der Lizenzdienst ist derzeit nicht erreichbar. Bitte später erneut versuchen.' },
  merkez_fehler: { status: 502, text: 'Der Lizenzdienst ist derzeit nicht erreichbar. Bitte später erneut versuchen.' },
  unbekannt: { status: 404, text: 'Diese Box ist beim Lizenzdienst nicht bekannt. Bitte Praxura kontaktieren (kontakt@praxura.de).' },
  signatur_abgelehnt: { status: 502, text: 'Der Lizenzdienst hat die Anfrage dieser Box abgelehnt. Bitte Praxura kontaktieren (kontakt@praxura.de).' },
};
const UNGUELTIG = { status: 502, text: 'Die erhaltene Lizenz konnte nicht übernommen werden. Die bisherige Lizenz bleibt gültig. Bitte Praxura kontaktieren (kontakt@praxura.de).' };

/** Anzeigefelder ohne Interna. @param {any} z */
export function lizenzAnzeige(z) {
  if (!z) return null;
  return {
    vorhanden: !!z.vorhanden, paket: z.paket, max_behandler: z.max_behandler, max_standorte: z.max_standorte,
    gueltig_bis: z.gueltig_bis, pruefen_bis: z.pruefen_bis, geprueft_am: z.geprueft_am, modus: z.modus,
    ki_aktiv: !!z.ki_aktiv, hinweis: z.hinweis, uhr_unplausibel: !!z.uhr_unplausibel,
  };
}

/** @type {Record<string, [number, string]>} Fehlercodes aus azubi_setzen/vertretung_aktivieren (0176). */
const PLATZ_FEHLER = {
  VERTRETUNG_NICHT_MOEGLICH: [409, 'Eine Vertretung kann nur mit gültiger Lizenz freigeschaltet werden.'],
  VERTRETUNG_LAEUFT: [409, 'Es läuft bereits eine Vertretung.'],
  VERTRETUNG_VERBRAUCHT: [409, 'Die zwei Vertretungen für dieses Kalenderjahr sind aufgebraucht.'],
  AZUBI_NICHT_MOEGLICH: [409, 'Das Azubi-Merkmal wird erst mit Lizenz gebraucht.'],
  AZUBI_BELEGT: [409, 'Es gibt bereits ein aktives Azubi-Konto. Bitte dort zuerst das Merkmal beenden.'],
  AZUBI_ABGELAUFEN: [409, 'Die 90 Tage für dieses Konto sind abgelaufen. Es zählt jetzt wie alle anderen.'],
  PLAN_LIMIT: [409, 'Behandler-Limit erreicht: Ohne das Azubi-Merkmal wäre kein Platz im Paket frei.'],
  KONTO_NICHT_ZUORDENBAR: [404, 'Mitarbeiter nicht gefunden.'],
};

/**
 * @param {object} o
 * @param {any} [o.supabase]  serverseitiger Client (RPCs)
 * @param {{ erneuern: () => Promise<{ok: boolean, grund?: string, zustand: any}>, abgleichen?: () => Promise<void> }} o.dienst
 * @param {any} [o.auth]
 * @param {any} [o.owner]  Inhaber-Pruefung (strenge Form, guvenlik S-60); Tests koennen ersetzen
 * @param {() => boolean} [o.kutu]
 */
export function createLizenzRouter({ dienst, supabase = null, auth = requireAuth, owner = requireOwner, kutu = istKutu }) {
  const limiter = rateLimit({
    windowMs: 60 * 1000, limit: 5, standardHeaders: 'draft-7', legacyHeaders: false,
    keyGenerator: (/** @type {any} */ req) => /** @type {string} */ (req.auth?.userId || req.ip),
    message: { error: 'Zu viele Anfragen. Bitte warten Sie eine Minute.' },
  });
  const router = Router();
  router.post('/lizenz/aktualisieren', auth, owner, limiter, async (/** @type {any} */ req, /** @type {any} */ res) => {
    if (!kutu()) return res.status(404).json({ error: 'Not found' });
    if (!req.auth?.userId || req.auth.userId !== req.auth.tenantId) return res.status(403).json({ error: 'Nur die Inhaberin bzw. der Inhaber kann die Lizenz aktualisieren.' });
    try {
      const r = await dienst.erneuern();
      if (r.ok) return res.json({ ok: true, lizenz: lizenzAnzeige(r.zustand) });
      const f = (r.grund && FEHLER[r.grund]) || UNGUELTIG;
      return res.status(f.status).json({ error: f.text, code: r.grund || 'ungueltig', lizenz: lizenzAnzeige(r.zustand) });
    } catch (err) {
      console.error('[lizenz] Aktualisierung fehlgeschlagen:', /** @type {Error} */ (err)?.message || err);
      return res.status(500).json({ error: 'Die Lizenz konnte nicht aktualisiert werden.' });
    }
  });
  /** Gemeinsamer Rahmen der beiden Platz-Aktionen: nur Box, nur Inhaber:in. */
  const platzAktion = (/** @type {string} */ weg, /** @type {(req: any) => [string, object] | null} */ aufruf) => {
    router.post(weg, auth, owner, limiter, async (/** @type {any} */ req, /** @type {any} */ res) => {
      if (!kutu()) return res.status(404).json({ error: 'Not found' });
      if (!req.auth?.userId || req.auth.userId !== req.auth.tenantId) return res.status(403).json({ error: 'Nur die Inhaberin bzw. der Inhaber darf das ändern.' });
      const rpc = aufruf(req);
      if (!rpc) return res.status(400).json({ error: 'Ungültige Angaben.' });
      try {
        const { data, error } = await supabase.rpc(rpc[0], rpc[1]);
        if (error) {
          const code = Object.keys(PLATZ_FEHLER).find((k) => String(error.message).includes(k));
          if (code) return res.status(PLATZ_FEHLER[code][0]).json({ error: PLATZ_FEHLER[code][1], code });
          console.error(`[lizenz] ${rpc[0]}:`, error.message);
          return res.status(500).json({ error: 'Die Änderung konnte nicht gespeichert werden.' });
        }
        await dienst.abgleichen?.();
        return res.json({ ok: true, bis: data ?? null });
      } catch (err) {
        console.error(`[lizenz] ${rpc[0]}:`, /** @type {Error} */ (err)?.message || err);
        return res.status(500).json({ error: 'Die Änderung konnte nicht gespeichert werden.' });
      }
    });
  };
  platzAktion('/lizenz/vertretung', (req) => ['vertretung_aktivieren', { p_owner: req.auth.userId }]);
  platzAktion('/lizenz/azubi', (req) => {
    const { mitarbeiter_id: id, azubi } = req.body || {};
    if (typeof id !== 'string' || !/^[0-9a-f-]{36}$/i.test(id) || typeof azubi !== 'boolean') return null;
    return ['azubi_setzen', { p_owner: req.auth.userId, p_konto: id, p_wert: azubi }];
  });
  return router;
}
