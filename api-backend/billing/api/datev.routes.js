// GET /api/billing/datev/export?from=YYYY-MM-DD&to=YYYY-MM-DD
// DATEV-Buchungsstapel (EXTF) der Geldeingänge eines Zeitraums — für den Steuerberater.
// Nur Inhaber (Finanzdaten der Praxis). Keine Außenverbindung (onprem O-215).
// Datenteil und Format: api-backend/lib/datev.js.

import express from 'express';
import { requireAuth, requireOwner } from '../../ai/auth.js';
import { berlinTagesgrenzen } from '../../lib/berlin-tag.js';
import { normalisiereEinstellungen, fehlendeAngaben, buchungenAus, erzeugeExtfCsv } from '../../lib/datev.js';
import { alleSeiten, inBloecken } from '../../lib/praxis-nutzung.js';

const ISO_TAG = /^\d{4}-\d{2}-\d{2}$/;

/** @param {{ supabase: import('@supabase/supabase-js').SupabaseClient<any> }} deps */
export function createDatevRouter({ supabase }) {
  const router = express.Router();

  router.get('/datev/export', requireAuth, requireOwner, async (req, res) => {
    const from = String(req.query?.from || '');
    const to = String(req.query?.to || '');
    if (!ISO_TAG.test(from) || !ISO_TAG.test(to) || from > to) {
      return res.status(400).json({ error: 'Bitte einen gültigen Zeitraum (von ≤ bis) wählen.' });
    }
    const von = berlinTagesgrenzen(from);
    const bis = berlinTagesgrenzen(to);
    if (!von || !bis) return res.status(400).json({ error: 'Ungültiger Zeitraum.' });
    const tenantId = req.auth?.tenantId;
    if (!tenantId) return res.status(401).json({ error: 'Nicht autorisiert.' });

    try {
      const { data: profil, error: pErr } = await supabase.from('profiles')
        .select('datev_einstellungen').eq('id', tenantId).maybeSingle();
      if (pErr) throw pErr;
      const e = normalisiereEinstellungen(profil?.datev_einstellungen);
      const fehlt = fehlendeAngaben(e);
      if (fehlt.length) {
        return res.status(409).json({ error: `DATEV-Angaben fehlen: ${fehlt.join(', ')}. Bitte unter Einstellungen → DATEV-Export eintragen.`, code: 'DATEV_ANGABEN_FEHLEN' });
      }

      // Seitenweise (PostgREST endet still nach 1000 Zeilen); ein Lesefehler wirft: nie eine Teildatei.
      const [gebucht, gezahlt, gkv] = await Promise.all([
        alleSeiten((a, z) => supabase.from('belegliste')
          .select('id, beleg_nr, type, zahlart, amount_eur, created_at, invoice_id, prescription_id, storno_von')
          .eq('owner_id', tenantId).gte('created_at', von.von).lt('created_at', bis.bisExklusiv)
          .order('beleg_nr', { ascending: true }).range(a, z)),
        alleSeiten((a, z) => supabase.from('rechnung_zahlungen').select('id, beleg_id, zahlungsdatum')
          .eq('owner_id', tenantId).gte('zahlungsdatum', from).lte('zahlungsdatum', to)
          .order('id', { ascending: true }).range(a, z)),
        alleSeiten((a, z) => supabase.from('abrechnung_zahlung')
          .select('art, betrag_eur, datum, einzel_rechnungsnummer, business_id, abrechnung:abrechnung_id (rechnungsnummer)')
          .eq('owner_id', tenantId).gte('datum', from).lte('datum', to)
          .order('id', { ascending: true }).range(a, z)),
      ]);

      // Zufluss zählt am Zahlungstag, nicht am Tag der Eingabe (§ 11 EStG): eine Überweisung vom 29.12., gebucht am 04.01.,
      // gehört in den Dezember. Belege ohne Rechnungszahlung behalten ihren Buchungstag.
      const zahltag = new Map(gezahlt.filter(z => z.beleg_id).map(z => [z.beleg_id, z.zahlungsdatum]));
      const vorhanden = new Set(gebucht.map(b => b.id));
      for (const z of await inBloecken([...vorhanden], (teil, a, b) => supabase.from('rechnung_zahlungen').select('id, beleg_id, zahlungsdatum')
        .eq('owner_id', tenantId).in('beleg_id', teil).order('id', { ascending: true }).range(a, b))) zahltag.set(z.beleg_id, z.zahlungsdatum);
      const nachgebucht = await inBloecken([...zahltag.keys()].filter(id => !vorhanden.has(id)), (teil, a, z) => supabase.from('belegliste')
        .select('id, beleg_nr, type, zahlart, amount_eur, created_at, invoice_id, prescription_id, storno_von')
        .eq('owner_id', tenantId).in('id', teil).order('id', { ascending: true }).range(a, z));
      const belege = [...gebucht, ...nachgebucht].map(b => ({ ...b, zahlungsdatum: zahltag.get(b.id) || null }))
        .filter(b => !b.zahlungsdatum || (b.zahlungsdatum >= from && b.zahlungsdatum <= to));

      // Storno-Originale können vor dem Zeitraum liegen — einzeln nachladen.
      const originalIds = [...new Set(belege.filter(b => b.storno_von).map(b => b.storno_von))];
      const originale = new Map();
      for (const o of await inBloecken(originalIds, (teil, a, z) => supabase.from('belegliste').select('id, type, invoice_id, prescription_id')
        .eq('owner_id', tenantId).in('id', teil).order('id', { ascending: true }).range(a, z))) originale.set(o.id, o);
      const invoiceIds = [...new Set([...belege.map(b => b.invoice_id), ...[...originale.values()].map(o => o.invoice_id)].filter(Boolean))];
      const invoiceTypen = new Map();
      const invoiceNr = new Map();
      const invoiceStandort = new Map();
      for (const i of await inBloecken(invoiceIds, (teil, a, z) => supabase.from('invoices').select('id, invoice_type, invoice_number, business_id')
        .eq('owner_id', tenantId).in('id', teil).order('id', { ascending: true }).range(a, z))) {
        invoiceTypen.set(i.id, i.invoice_type); invoiceNr.set(i.id, i.invoice_number); invoiceStandort.set(i.id, i.business_id);
      }

      // Standort als Kostenstelle (Ops #410): nur nötig, wenn die Praxis Kostenstellen eingetragen hat.
      const rezeptStandort = new Map();
      const rezeptIds = Object.keys(e.kostenstellen).length
        ? [...new Set([...belege.map(b => b.prescription_id), ...[...originale.values()].map(o => o.prescription_id)].filter(Boolean))]
        : [];
      for (const r of await inBloecken(rezeptIds, (teil, a, z) => supabase.from('prescriptions').select('id, business_id')
        .eq('owner_id', tenantId).in('id', teil).order('id', { ascending: true }).range(a, z))) rezeptStandort.set(r.id, r.business_id);

      const buchungen = buchungenAus({ belege, invoiceTypen, invoiceNr, originale, gkv, invoiceStandort, rezeptStandort }, e);
      const csv = erzeugeExtfCsv(buchungen, { einstellungen: e, von: from, bis: to, erzeugtAm: new Date() });
      const name = `EXTF_Buchungsstapel_${from}_${to}.csv`;
      res.setHeader('Content-Type', 'text/csv; charset=windows-1252');
      res.setHeader('Content-Disposition', `attachment; filename="${name}"`);
      return res.send(csv);
    } catch (err) {
      const e = /** @type {{ status?: number, message?: string, code?: string } | null} */ (err);
      if (e?.status === 400) return res.status(400).json({ error: e.message });
      console.error('[datev/export]', e?.code || 'Fehler');
      return res.status(500).json({ error: 'Der DATEV-Export konnte nicht erstellt werden.' });
    }
  });

  return router;
}
