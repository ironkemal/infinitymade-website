// DSGVO Art. 17 Recht auf Loeschung — Fall B (SaaS-Kontoloeschung).
//
// Rechtliche Vorgaben (compliance/LEGAL_DECISIONS.md 2026-10-02 §4, K1.4):
//   1. Stripe zuerst kuendigen (Customer bleibt fuer eigene Buchhaltung).
//   2. Prescriptions klassifizieren: behandelt -> Sperrbestand, unbehandelt -> loeschen.
//      Terminanfragen mit Beilage ebenso (legal-de 25.12.2026).
//   3. Sperrbestand in aufbewahrung_sperre festschreiben.
//   4. Loeschbare Tabellen bereinigen (Kinder vor Eltern).
//   5. leads ohne Bezug loeschen, mit Bezug auf Minimalsatz reduzieren.
//   6. businesses / aerzte nur loeschen wenn kein Sperrbestand existiert.
//   7. Storage bereinigen (behaltene Dokumente ausnehmen, avatars leeren).
//   8. Auth-Konten sperren statt loeschen (guvenlik S-40: CASCADE wuerde Sperrbestand toeten).
//   9. profiles anonymisieren (plan_status='deleted', ik_number bleibt).
//  10. Ehrliche Rueckmeldung: geloescht | teilweise_geloescht | fehler.

import { KATEGORIEN, BUCKETS, LEAD_BEZUEGE, TABELLEN } from './klassifikation.js';
import { jahresendePlus } from '../lib/berlin-tag.js';

// Fristkategorien fuer SaaS-Kontoloeschung (guvenlik S-61, CLAUDE_SYNC_AUDIT_REPORT §1.3)
export const FRIST_KATEGORIEN = ['behandlung', 'einwilligung', 'beleg', 'grundaufzeichnung', 'geschaeftsbrief'];

/** @type {Record<string, string[]>} */
export const KATEGORIE_TABELLEN = {
  behandlung: [
    'einheiten_korrekturen',
    'podologie_behandlungen',
    'anamnese',
    'pat_fussbefund',
    'messreihen',
    'patient_notes',
    'patient_notes_historie',
    'ueberweisungen',
    'therapieberichte',
    'podologie_empfangsnachweise',
    'patient_dokumente',
    'physio_befunde',
    'behandlungsnotizen',
    'anamnese_beschwerden',
  ],
  einwilligung: ['patient_consents'],
  beleg: ['invoices', 'ausfallrechnungen', 'abrechnung', 'abrechnung_zeile', 'abrechnung_uebermittlung', 'zuzahlung_befreiung', 'zuzahlung_befreiung_historie', 'prescription_session_abrechnungsanspruch'],
  grundaufzeichnung: ['rechnung_zahlungen', 'abrechnung_zahlung', 'belegliste', 'zuzahlung_korrekturen', 'zuzahlung_guthaben', 'booking_status_korrekturen', 'fahrten', 'fahrten_aenderungen', 'vehicles'],
  geschaeftsbrief: ['mahnungen'],
};

// Bewusst NICHT in KATEGORIE_TABELLEN — mit Grund. Der Drift-Test in klassifikation.test.js
// verlangt, dass jede Tabelle einer Fristkategorie entweder oben steht oder hier.
export const KATEGORIE_AUSNAHMEN = {
  prescriptions: 'über behandelteVoIds (Schritt 2) — unbehandelte VOs werden in 4a gelöscht',
  aerzte: 'Stammdaten, kein Behandlungsnachweis — allein lösen sie keine Sperre aus',
  zaa_fehler: 'kein owner_id, hängt an abrechnung (beleg)',
};

/**
 * Erzeugt den deutschen Antworttext fuer Fall B mit Frist-Bullets je Kategorie.
 *
 * @param {Array<{ kategorie: string, label: string, grundlage: string, gesperrt_bis: string }>} gesperrt
 * @returns {string}
 */
export function antworttextFallB(gesperrt = []) {
  if (!gesperrt || gesperrt.length === 0) {
    return 'Ihr Konto wurde gelöscht. Es verbleiben keine aufbewahrungspflichtigen Unterlagen.';
  }

  const bullets = gesperrt.map(({ label, grundlage, gesperrt_bis }) => {
    let datumFormatted = gesperrt_bis;
    if (typeof gesperrt_bis === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(gesperrt_bis)) {
      const [y, m, d] = gesperrt_bis.split('-');
      datumFormatted = `${d}.${m}.${y}`;
    }
    return `• ${label} (${grundlage}) – gesperrt bis frühestens ${datumFormatted}`;
  }).join('\n');

  return (
    'Ihr Konto wurde gelöscht – mit einer Ausnahme: Für die folgenden Unterlagen bestehen für Ihre Praxis ' +
    'gesetzliche Aufbewahrungspflichten. Wir verwahren sie in Ihrem Auftrag gesperrt (kein Zugriff, keine weitere ' +
    'Verarbeitung) und löschen sie nach Fristablauf automatisch:\n' +
    bullets + '\n' +
    'Eine vollständige Kopie dieser Unterlagen wurde Ihnen vor der Löschung zum Abruf bereitgestellt. Auf Anforderung ' +
    '(z. B. bei einer Betriebsprüfung) stellen wir sie erneut bereit oder löschen sie nach Herausgabe vollständig.'
  );
}

/**
 * Fuehrt die vollstaendige SaaS-Kontoloeschung nach Fall B durch.
 *
 * @param {any} supabase
 * @param {object} args
 * @param {string} args.ownerId
 * @param {string} [args.ownerEmail]
 * @param {string} args.vorgangId
 * @param {string} [args.stripeKey]
 * @returns {Promise<{ status: 'geloescht'|'teilweise_geloescht'|'fehler', gesperrt: Array<Record<string, unknown>>, unerwartet: string[], log: Array<Record<string, unknown>>, stripe_fehler?: boolean }>}
 */
export async function kontoLoeschen(supabase, args) {
  const erg = await kontoLoeschenIntern(supabase, args);
  // Der Freeze (keine NEUEN Abrechnungsdateien) gilt nur fuer einen laufenden Loeschlauf. Brach er VOR jeder
  // Loeschung ab (status 'fehler'), wird der Owner wieder freigegeben — sonst bliebe ein aktives Konto dauerhaft gesperrt.
  // Bei 'geloescht'/'teilweise_geloescht' bleibt der Freeze bewusst bestehen (Konto ist gesperrt/ausgelaufen).
  try {
    if (erg?.status === 'fehler' && Array.isArray(erg.log) && erg.log.some(l => l?.step === 'artefakt:owner_freeze' && l.ok === true)) {
      const { data, error } = await supabase.rpc('artefakt_owner_unfreeze', { p_owner: args.ownerId });
      erg.log.push({ step: 'artefakt:owner_unfreeze', ok: !error && data === true });
    }
  } catch (e) {
    erg?.log?.push({ step: 'artefakt:owner_unfreeze', ok: false, error: /** @type {Error} */ (e)?.message });
  }
  return erg;
}

/**
 * @param {any} supabase
 * @param {{ ownerId: string, ownerEmail?: string, vorgangId: string, stripeKey?: string }} args
 * @returns {Promise<{ status: 'geloescht'|'teilweise_geloescht'|'fehler', gesperrt: Array<Record<string, unknown>>, unerwartet: string[], log: Array<Record<string, unknown>>, stripe_fehler?: boolean }>}
 */
async function kontoLoeschenIntern(supabase, { ownerId, ownerEmail, vorgangId, stripeKey }) {
  /** @type {Array<Record<string, unknown>>} */
  const log = [];
  /** @type {string[]} */
  const unerwartet = [];
  /** @type {Array<Record<string, unknown>>} */
  const gesperrt = [];

  // ── 0. K4 Artefakt-Schutz: Freeze RPC & Registry Preflight ──────────────────
  try {
    const { data: freezeData, error: freezeErr } = await supabase.rpc('artefakt_owner_freeze', {
      p_owner: ownerId,
    });
    if (freezeErr || freezeData !== true) {
      unerwartet.push('artefakt:owner_freeze');
      log.push({
        step: 'artefakt:owner_freeze',
        ok: false,
        error: freezeErr ? freezeErr.message : (freezeData === false ? 'freeze returned false' : 'freeze returned non-true'),
      });
      return {
        status: 'fehler',
        gesperrt: [],
        unerwartet: ['artefakt:owner_freeze'],
        log,
      };
    }
    log.push({ step: 'artefakt:owner_freeze', ok: true });
  } catch (err) {
    unerwartet.push('artefakt:owner_freeze');
    log.push({ step: 'artefakt:owner_freeze', ok: false, error: /** @type {Error} */ (err).message });
    return {
      status: 'fehler',
      gesperrt: [],
      unerwartet: ['artefakt:owner_freeze'],
      log,
    };
  }

  const nonRetiredProtectedPaths = new Set();
  try {
    const allowedStates = new Set(['reserved', 'published', 'retire_pending', 'retired']);
    let offset = 0;
    let expectedCount = null;
    let fetchedCount = 0;

    while (true) {
      const { data: rows, error: regErr, count } = await supabase
        .from('abrechnung_artefakt_version')
        .select('storage_path,state', { count: 'exact' })
        .eq('owner_id', ownerId)
        .order('id')
        .range(offset, offset + 999);

      if (regErr) {
        throw new Error(`registry query error: ${regErr.message}`);
      }
      if (!Array.isArray(rows)) {
        throw new Error('registry data must be an array');
      }
      if (typeof count !== 'number' || !Number.isInteger(count) || count < 0) {
        throw new Error(`invalid count: ${count}`);
      }
      if (expectedCount === null) {
        expectedCount = count;
      } else if (expectedCount !== count) {
        throw new Error(`unstable count: expected ${expectedCount}, got ${count}`);
      }

      for (const row of rows) {
        if (!row || typeof row.storage_path !== 'string' || !row.storage_path.startsWith(`${ownerId}/`)) {
          throw new Error(`malformed or unowned storage_path: ${row?.storage_path}`);
        }
        if (!row.state || !allowedStates.has(row.state)) {
          throw new Error(`malformed state: ${row?.state}`);
        }
        if (row.state !== 'retired') {
          nonRetiredProtectedPaths.add(row.storage_path);
        }
      }

      fetchedCount += rows.length;
      if (rows.length === 0 || fetchedCount >= expectedCount) {
        break;
      }
      offset += 1000;
    }

    if (fetchedCount !== expectedCount) {
      throw new Error(`count mismatch: expected ${expectedCount}, fetched ${fetchedCount}`);
    }

    log.push({
      step: 'artefakt:registry_check',
      ok: true,
      count: expectedCount,
      protectedCount: nonRetiredProtectedPaths.size,
    });
  } catch (err) {
    unerwartet.push('artefakt:registry_check');
    log.push({ step: 'artefakt:registry_check', ok: false, error: /** @type {Error} */ (err).message });
    return {
      status: 'fehler',
      gesperrt: [],
      unerwartet: ['artefakt:registry_check'],
      log,
    };
  }

  // ── 1. Stripe zuerst ────────────────────────────────────────────────────────
  // profiles lesen: stripe_subscription_id pruefen
  let stripeSubId = null;
  try {
    const { data: prof, error: pErr } = await supabase
      .from('profiles')
      .select('stripe_subscription_id, stripe_customer_id')
      .eq('id', ownerId)
      .maybeSingle();

    if (pErr) throw pErr;
    stripeSubId = prof?.stripe_subscription_id || null;
  } catch (err) {
    // Ohne Abo-Kenntnis kein Löschen — sonst läuft ein Abo eines gelöschten Kontos weiter.
    console.error('[dsgvo-loeschen] Stripe Profil-Lookup fehlgeschlagen — Abbruch vor jeder Loeschung:', /** @type {Error} */ (err).message);
    return { status: 'fehler', gesperrt: [], unerwartet: ['profiles:stripe'], log: [{ step: 'stripe:profile_lookup', ok: false }] };
  }

  if (stripeSubId) {
    if (!stripeKey) {
      console.error('[dsgvo-loeschen] STRIPE_SECRET_KEY fehlt — Abbruch vor jeder Loeschung');
      return {
        status: 'fehler',
        stripe_fehler: true,
        gesperrt: [],
        unerwartet: ['stripe'],
        log: [{ step: 'stripe:cancel_subscription', ok: false, error: 'STRIPE_SECRET_KEY fehlt' }],
      };
    }

    try {
      const res = await fetch(`https://api.stripe.com/v1/subscriptions/${encodeURIComponent(stripeSubId)}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${stripeKey}` },
      });

      if (!res.ok && res.status !== 404) {
        console.error(`[dsgvo-loeschen] Stripe Kuendigung fehlgeschlagen: HTTP ${res.status}`);
        return {
          status: 'fehler',
          stripe_fehler: true,
          gesperrt: [],
          unerwartet: ['stripe'],
          log: [{ step: 'stripe:cancel_subscription', ok: false, status: res.status }],
        };
      }
      log.push({ step: 'stripe:cancel_subscription', ok: true, status: res.status });
    } catch (err) {
      console.error('[dsgvo-loeschen] Stripe Netzfehler:', /** @type {Error} */ (err).message);
      return {
        status: 'fehler',
        stripe_fehler: true,
        gesperrt: [],
        unerwartet: ['stripe'],
        log: [{ step: 'stripe:cancel_subscription', ok: false, error: /** @type {Error} */ (err).message }],
      };
    }
    // Stripe Customer wird bewusst NICHT geloescht (unsere eigenen Belege nach § 147 AO, legal-de Punkt 7).
  }

  // ── 2. Behandelt-Regel fuer prescriptions (db-ustasi) ───────────────────────
  // VO ist behandelt wenn belegnummer, abrechnung_id, abrechnung_status oder extern_abgerechnet_am gesetzt ist,
  // oder Relationen auf Behandlungen/Sitzungen/Rechnungen existieren.
  const behandelteVoIds = new Set();
  const unbehandelteVoIds = new Set();

  try {
    const vos = await alleNachId(() => supabase
      .from('prescriptions')
      .select('id, belegnummer, abrechnung_id, abrechnung_status, extern_abgerechnet_am, zuzahlung_kassiert_am, zuzahlung_kassiert_eur, status')
      .eq('owner_id', ownerId));

    /** @type {string[]} */
    const kandidaten = [];
    for (const vo of vos) {
      // Kassierte Zuzahlung = Beleg; in_therapy/completed/billed = Behandlung begonnen/abgerechnet.
      if (vo.belegnummer || vo.abrechnung_id || vo.abrechnung_status || vo.extern_abgerechnet_am
        || vo.zuzahlung_kassiert_am || Number(vo.zuzahlung_kassiert_eur || 0) > 0
        || ['in_therapy', 'completed', 'billed'].includes(vo.status)) {
        behandelteVoIds.add(vo.id);
      } else {
        kandidaten.push(vo.id);
      }
    }

    if (kandidaten.length > 0) {
      // Hilfsfunktion: Pruefe Relation auf Vorhandensein
      /**
       * @param {string} tabelle
       * @param {string} spalte
       * @param {Record<string, unknown> | null} [filterExtra=null]
       */
      async function pruefeRelation(tabelle, spalte, filterExtra = null) {
        try {
          // Ein Fehler darf NIE zu „unbehandelt → löschen" führen. Fail-closed: alleNachId wirft beim
          // ersten Lesefehler, dann gelten alle Kandidaten als behandelt.
          for (let i = 0; i < kandidaten.length; i += 100) {
            const teil = kandidaten.slice(i, i + 100);
            const rows = await alleNachId(() => {
              let q = supabase.from(tabelle).select(`id, ${spalte}`).in(spalte, teil);
              for (const [k, v] of Object.entries(filterExtra || {})) q = q.eq(k, v);
              return q;
            });
            for (const r of rows) {
              const val = r[spalte];
              if (val) behandelteVoIds.add(val);
            }
          }
        } catch (e) {
          console.error(`[dsgvo-loeschen] Fehler beim Behandelt-Check (${tabelle}) — alle Kandidaten bleiben:`, /** @type {Error} */ (e).message);
          for (const id of kandidaten) behandelteVoIds.add(id);
        }
      }

      await pruefeRelation('prescription_sessions', 'prescription_id', { status: 'done' });
      await pruefeRelation('prescription_diagnostik', 'prescription_id', { status: 'done' });
      await pruefeRelation('podologie_behandlungen', 'verordnung_id');
      await pruefeRelation('bookings', 'verordnung_id', { status: 'completed' });
      await pruefeRelation('invoices', 'prescription_id');
      await pruefeRelation('invoices', 'verordnung_id');
      await pruefeRelation('abrechnung_zeile', 'prescription_id');
      await pruefeRelation('belegliste', 'prescription_id');
      await pruefeRelation('zuzahlung_korrekturen', 'prescription_id');
      await pruefeRelation('zuzahlung_korrekturen', 'verordnung_id');
      await pruefeRelation('einheiten_korrekturen', 'prescription_id');
      await pruefeRelation('messreihen', 'prescription_id');
      await pruefeRelation('behandlungsnotizen', 'prescription_id');
      // guvenlik S-61, CLAUDE_SYNC_AUDIT_REPORT §1.3: Therapiebericht = Behandlungsdokumentation (§ 630f BGB), FK RESTRICT — ohne diese Prüfung bricht 4a mit 23503 ab.
      await pruefeRelation('therapieberichte', 'prescription_id');
      // Diese hängen per CASCADE/SET NULL an der VO (FKs live 02.10.2026) — ohne sie verlöre
      // ein Delete eine Mahnung (Geschäftsbrief, CASCADE!) bzw. den Belegbezug.
      await pruefeRelation('mahnungen', 'prescription_id');
      await pruefeRelation('zaa_fehler', 'prescription_id');
      await pruefeRelation('zuzahlung_guthaben', 'quelle_prescription_id');
      await pruefeRelation('zuzahlung_guthaben', 'quelle_verordnung_id');

      for (const id of kandidaten) {
        if (!behandelteVoIds.has(id)) {
          unbehandelteVoIds.add(id);
        }
      }
    }
    log.push({ step: 'prescriptions:classify', ok: true, behandelt: behandelteVoIds.size, unbehandelt: unbehandelteVoIds.size });
  } catch (err) {
    // Ohne Klassifikation weder Sperre noch Löschung entscheidbar → Abbruch, nichts gelöscht.
    console.error('[dsgvo-loeschen] VO-Klassifikation fehlgeschlagen — Abbruch vor jeder Loeschung:', /** @type {Error} */ (err).message);
    return { status: 'fehler', gesperrt: [], unerwartet: ['prescriptions:classify'], log };
  }

  // ── 2b. Terminanfragen mit Beilage: gehört sie zu einer Behandlung? (guvenlik S-102) ──
  /** @type {Awaited<ReturnType<typeof anfragenMitBehandlung>>} */
  let anfragen;
  try {
    anfragen = await anfragenMitBehandlung(supabase, ownerId, behandelteVoIds);
    log.push({ step: 'booking_requests:classify', ok: true, behandelt: anfragen.ids.size });
  } catch (err) {
    console.error('[dsgvo-loeschen] Einstufung der Terminanfragen fehlgeschlagen — Abbruch vor jeder Loeschung:', /** @type {Error} */ (err).message);
    return { status: 'fehler', gesperrt: [], unerwartet: ['booking_requests:classify'], log };
  }

  // ── 3. Sperrbestand ermitteln & aufbewahrung_sperre schreiben ────────────────
  // Fristen je Kategorie berechnen und Sperre eintragen
  const fristKategorien = FRIST_KATEGORIEN;
  // Fail-closed: ein Zählfehler zählt als „Zeilen vorhanden". Lieber eine Sperre zu viel
  // als ein gelöschtes businesses (CASCADE auf Rechnungen/Abrechnungen/Verordnungen).
  /** @param {string} tbl */
  async function hatZeilenIn(tbl) {
    const { count, error } = await supabase.from(tbl).select('*', { count: 'exact', head: true }).eq('owner_id', ownerId);
    if (error) {
      console.error(`[dsgvo-loeschen] Zählung ${tbl} fehlgeschlagen — gilt als vorhanden:`, error.message);
      return true;
    }
    return (count || 0) > 0;
  }
  // Steuert Schritt 6 (services/aerzte/businesses). Bewusst NICHT aus `gesperrt` abgeleitet:
  // scheitert der Upsert einer Sperre, existieren die Unterlagen trotzdem.
  let sperrbestandVorhanden = false;

  for (const kat of fristKategorien) {
    let hatZeilen = kat === 'behandlung' && (behandelteVoIds.size > 0 || anfragen.ids.size > 0);
    for (const tbl of KATEGORIE_TABELLEN[kat]) {
      if (hatZeilen) break;
      hatZeilen = await hatZeilenIn(tbl);
    }
    if (hatZeilen) sperrbestandVorhanden = true;

    if (hatZeilen) {
      const jahre = KATEGORIEN[kat].jahre;
      const gesperrt_bis = jahresendePlus(jahre);
      const grundlage = KATEGORIEN[kat].grundlage;
      const label = KATEGORIEN[kat].label;

      try {
        const { error: spErr } = await supabase
          .from('aufbewahrung_sperre')
          .upsert({
            owner_id: ownerId,
            patient_id: null,
            kategorie: kat,
            gesperrt_bis,
            grundlage,
            vorgang_id: vorgangId,
          }, { onConflict: 'owner_id,patient_id,kategorie' });

        if (spErr) throw spErr;

        gesperrt.push({
          kategorie: kat,
          label,
          grundlage,
          gesperrt_bis,
        });
      } catch (err) {
        console.error(`[dsgvo-loeschen] aufbewahrung_sperre Eintrag fuer ${kat} fehlgeschlagen:`, /** @type {Error} */ (err).message);
        unerwartet.push(`aufbewahrung_sperre:${kat}`);
      }
    }
  }
  log.push({ step: 'sperre:persist', ok: true, gesperrt });

  // ── 4. Loeschen der Kategorie 'loeschen' (Kinder vor Eltern) ─────────────────

  // 4a. Unbehandelte Rezepte: zuerst Dokumente, dann Rezepte (CASCADE nimmt sessions/validations)
  if (unbehandelteVoIds.size > 0) {
    const unbIds = Array.from(unbehandelteVoIds);
    try {
      for (let i = 0; i < unbIds.length; i += 100) {
        const teil = unbIds.slice(i, i + 100);
        await supabase.from('prescription_documents').delete().in('prescription_id', teil);
        const { error: voDelErr } = await supabase.from('prescriptions').delete().in('id', teil);
        if (voDelErr) throw voDelErr;
      }
      log.push({ step: 'delete:prescriptions:unbehandelt', ok: true, anzahl: unbIds.length });
    } catch (err) {
      console.error('[dsgvo-loeschen] Loeschen unbehandelter Rezepte fehlgeschlagen:', /** @type {Error} */ (err).message);
      unerwartet.push('prescriptions:unbehandelt');
      log.push({ step: 'delete:prescriptions:unbehandelt', ok: false, error: /** @type {Error} */ (err).message });
    }
  }

  // 4b. Terminanfragen, dann patients (FK). Vor den Terminen: Bricht der Lauf dazwischen ab, fände der nächste sonst
  //     Anfragen ohne Termin und hielte sie für behandelt (guvenlik 25.12.2026).
  let anfragenErledigt = false;
  try {
    await loescheAusser(supabase, 'booking_requests', ownerId, anfragen.ids);
    await loescheAusser(supabase, 'patients', ownerId, anfragen.interessenten);
    // Behaltene Anfragen auf das kürzen, was Beilage und Verordnung zuordnet (legal-de 25.12.2026).
    for (const [tbl, ids, leer] of /** @type {Array<[string, Set<string>, Record<string, null>]>} */ ([
      ['booking_requests', anfragen.ids, { notizen: null, alternativ_termine: null, alternativ_angeboten_at: null, preferred_date: null, preferred_time: null, dokument_name: null }],
      ['patients', anfragen.interessenten, { email: null, telefon: null }],
    ])) {
      for (const teil of paketeAus(ids)) {
        const { error } = await supabase.from(tbl).update(leer).eq('owner_id', ownerId).in('id', teil);
        if (error) throw new Error(`${tbl} kürzen: ${error.message}`);
      }
    }
    anfragenErledigt = true;
    log.push({ step: 'delete:booking_requests', ok: true, behalten: anfragen.ids.size });
  } catch (err) {
    console.error('[dsgvo-loeschen] Loeschen der Terminanfragen fehlgeschlagen:', /** @type {Error} */ (err).message);
    unerwartet.push('booking_requests');
    log.push({ step: 'delete:booking_requests', ok: false, error: /** @type {Error} */ (err).message });
  }

  // 4c. bookings. FKs live (02.10.2026): fahrten.booking_id und booking_status_korrekturen
  //     CASCADE, ausfallrechnungen/pat_fussbefund/prescription_sessions SET NULL, Kinder per
  //     group_parent_id CASCADE. Ein Termin mit Bezug zum Sperrbestand bleibt deshalb stehen
  //     (er ist Teil der Dokumentation); gelöscht wird nur, was nirgends hängt. booking_leistungen
  //     der gelöschten Termine räumt CASCADE ab, die der bleibenden bleiben (welche Leistung).
  //     Scheitert eine Bezugsabfrage: KEIN Termin wird gelöscht.
  try {
    if (!anfragenErledigt) throw new Error('Terminanfragen nicht verarbeitet, Termine bleiben für den nächsten Lauf');
    // Termine behaltener Anfragen: nur über sie führt ein Weg von der Beilage zur Patientenakte.
    const geschuetzt = new Set(anfragen.termine);
    const bezug = async (/** @type {string} */ tbl, select = 'id, booking_id', filter = 'owner_id') => {
      const rows = await alleNachId(() => supabase.from(tbl).select(select)
        .eq(filter, ownerId).not('booking_id', 'is', null));
      for (const r of rows) geschuetzt.add(r.booking_id);
    };
    await bezug('booking_status_korrekturen');
    await bezug('fahrten');
    await bezug('ausfallrechnungen');
    await bezug('pat_fussbefund');
    await bezug('behandlungsnotizen');
    await bezug('prescription_sessions', 'id,booking_id,prescriptions!inner(owner_id)', 'prescriptions.owner_id');
    await bezug('prescription_diagnostik', 'id,booking_id,prescriptions!inner(owner_id)', 'prescriptions.owner_id');

    const termine = await alleNachId(() => supabase
      .from('bookings').select('id, group_parent_id, verordnung_id').eq('owner_id', ownerId));
    for (const t of termine) {
      // Auch eine Verordnung, die erst nach der Einstufung dazukam, schützt ihren Termin.
      if (t.verordnung_id && !unbehandelteVoIds.has(t.verordnung_id)) geschuetzt.add(t.id);
    }
    // Eltern geschützter Kinder schützen, sonst nimmt CASCADE das Kind mit.
    let gewachsen = true;
    while (gewachsen) {
      gewachsen = false;
      for (const t of termine) {
        if (geschuetzt.has(t.id) && t.group_parent_id && !geschuetzt.has(t.group_parent_id)) {
          geschuetzt.add(t.group_parent_id);
          gewachsen = true;
        }
      }
    }
    const zuLoeschen = termine.map((/** @type {{ id: string }} */ t) => t.id).filter((/** @type {string} */ id) => !geschuetzt.has(id));
    for (let i = 0; i < zuLoeschen.length; i += 200) {
      const { error: bErr } = await supabase.from('bookings').delete().in('id', zuLoeschen.slice(i, i + 200));
      if (bErr) throw new Error(`bookings delete: ${bErr.message}`);
    }
    log.push({ step: 'delete:bookings', ok: true, geloescht: zuLoeschen.length, geschuetzt: geschuetzt.size });
  } catch (err) {
    console.error('[dsgvo-loeschen] Loeschen von bookings fehlgeschlagen:', /** @type {Error} */ (err).message);
    unerwartet.push('bookings');
    log.push({ step: 'delete:bookings', ok: false });
  }

  // 4d. Tabellen ohne owner_id ueber bekannte Beziehungen aufraeumen
  /** @type {string[]} */
  let empIds = [];
  try {
    const { data: empRows, error: empErr } = await supabase.from('profiles').select('id').eq('owner_id', ownerId);
    if (empErr) throw new Error(`profiles: ${empErr.message}`);
    empIds = (empRows || []).map((/** @type {{ id: string }} */ e) => e.id);

    const { data: bizRows, error: bizErr } = await supabase.from('businesses').select('id').eq('owner_id', ownerId);
    if (bizErr) throw new Error(`businesses: ${bizErr.message}`);
    const bizIds = (bizRows || []).map((/** @type {{ id: string }} */ b) => b.id);

    const pruefe = (/** @type {{ error?: { message: string } | null }} */ { error }, /** @type {string} */ was) => { if (error) throw new Error(`${was}: ${error.message}`); };
    // Der Inhaber hat keine owner_id, behandelt aber oft selbst (db-ustasi 25.12.2026).
    const personen = [ownerId, ...empIds];
    pruefe(await supabase.from('employee_services').delete().in('employee_id', personen), 'employee_services');
    pruefe(await supabase.from('employee_business_assignments').delete().in('employee_id', personen), 'employee_business_assignments');
    pruefe(await supabase.from('employee_scope_overrides').delete().in('employee_id', personen), 'employee_scope_overrides');
    if (bizIds.length > 0) {
      const grp = await supabase.from('employee_groups').select('id').in('business_id', bizIds);
      pruefe(grp, 'employee_groups select');
      const grpIds = (grp.data || []).map((/** @type {{ id: string }} */ g) => g.id);
      if (grpIds.length > 0) {
        pruefe(await supabase.from('group_scopes').delete().in('group_id', grpIds), 'group_scopes');
      }
      pruefe(await supabase.from('employee_groups').delete().in('business_id', bizIds), 'employee_groups');
    }
    log.push({ step: 'delete:employee_relations', ok: true });
  } catch (err) {
    console.error('[dsgvo-loeschen] Aufraeumen der Mitarbeiter-/Standortrelationen fehlgeschlagen:', /** @type {Error} */ (err).message);
    unerwartet.push('employee_relations');
    log.push({ step: 'delete:employee_relations', ok: false, error: /** @type {Error} */ (err).message });
  }

  // 4e. pending_signups mit RPC leeren
  if (ownerEmail) {
    try {
      const { data: pendings, error: psErr } = await supabase
        .from('pending_signups')
        .select('id')
        .eq('email', ownerEmail);
      if (psErr) throw psErr;

      for (const p of pendings || []) {
        const { error: rpcErr } = await supabase.rpc('pending_signup_delete', { p_pending_id: p.id });
        if (rpcErr) throw rpcErr;
      }
      log.push({ step: 'delete:pending_signups', ok: true });
    } catch (err) {
      console.error('[dsgvo-loeschen] pending_signups RPC fehlgeschlagen:', /** @type {Error} */ (err).message);
      unerwartet.push('pending_signups');
      log.push({ step: 'delete:pending_signups', ok: false, error: /** @type {Error} */ (err).message });
    }
  }

  // 4f. praxis_formulare
  try {
    // Vorlagen, nach denen ein Patientendokument unterschrieben wurde, bleiben (FK RESTRICT).
    const unterschrieben = await alleNachId(() => supabase.from('patient_dokumente').select('id, formular_id')
      .eq('owner_id', ownerId).not('formular_id', 'is', null));
    await loescheAusser(supabase, 'praxis_formulare', ownerId, new Set(unterschrieben.map((d) => d.formular_id)));
    log.push({ step: 'delete:praxis_formulare', ok: true });
  } catch (err) {
    console.error('[dsgvo-loeschen] Loeschen von praxis_formulare fehlgeschlagen:', /** @type {Error} */ (err).message);
    unerwartet.push('praxis_formulare');
    log.push({ step: 'delete:praxis_formulare', ok: false, error: /** @type {Error} */ (err).message });
  }

  // 4g. Weitere Standard-Loeschtabellen
  const einfacheLoeschTabellen = [
    { table: 'kiosk_pins', filter: 'user_id' },
    { table: 'chatbot_usage', filter: 'owner_id' },
    { table: 'feedbacks', filter: 'user_id' },
    { table: 'ai_audit_log', filter: 'tenant_id' },
    { table: 'warteliste', filter: 'owner_id' },
    { table: 'termin_mitteilungen', filter: 'owner_id' },
    { table: 'referral_drafts', filter: 'owner_id' },
    // Vor Schritt 5: ein Patient mit offener Aufgabe gälte sonst als verknüpft und bliebe gekürzt stehen (guvenlik S-103).
    { table: 'praxis_aufgaben', filter: 'owner_id' },
    { table: 'time_offs', filter: 'owner_id' },
    { table: 'breaks', filter: 'user_id' },
    { table: 'working_hours', filter: 'owner_id' },
    // guvenlik S-61, CLAUDE_SYNC_AUDIT_REPORT §1.2: Mitarbeiterzeilen werden ohne owner_id angelegt (routes/mitarbeiter-zugang.js)
    { table: 'working_hours', filter: 'user_id' },
    { table: 'custom_days', filter: 'owner_id' },
    { table: 'rooms', filter: 'owner_id' },
    { table: 'mitarbeiter_anstellung', filter: 'owner_id' },
    { table: 'employee_standort_plan', filter: 'owner_id' },
    { table: 'calendar_integrations', filter: 'user_id' },
    { table: 'document_vorlagen', filter: 'owner_id' },
    { table: 'data_sharing_settings', filter: 'owner_id' },
    { table: 'attendance', filter: 'owner_id' },
    { table: 'therapist_certificates', filter: 'owner_id' },
    { table: 'terapeut_zertifikat', filter: 'owner_id' },
    { table: 'betriebsart_empfaenger', filter: 'owner_id' },
    // 0118/0163: profiles wird nur anonymisiert, die ON DELETE CASCADE greift bei der DSGVO-Loeschung nie
    { table: 'mail_versandprotokoll', filter: 'owner_id' },
    { table: 'praxis_mailversand', filter: 'owner_id' },
    { table: 'user_preferences', filter: 'user_id' },
    { table: 'email_logs', filter: 'owner_id' },
    { table: 'patient_bezugspersonen', filter: 'owner_id' },
    { table: 'b2b_contacts', filter: 'owner_id' },
    { table: 'scraper_data', filter: 'owner_id' },
  ];

  for (const { table, filter } of einfacheLoeschTabellen) {
    const stepName = table === 'working_hours' ? `delete:${table}:${filter}` : `delete:${table}`;
    try {
      // guvenlik S-61: Mitarbeiter werden gebannt statt geloescht, die auth-CASCADE greift fuer
      // sie nie — ihre user_id-Zeilen (calendar_integrations mit Google-Token!) hier mitnehmen.
      const q = supabase.from(table).delete();
      const { error: dErr } = filter === 'user_id'
        ? await q.in('user_id', [ownerId, ...empIds])
        : await q.eq(filter, ownerId);
      if (dErr && dErr.code !== 'PGRST116') {
        throw dErr;
      }
      log.push({ step: stepName, ok: true });
    } catch (err) {
      console.error(`[dsgvo-loeschen] Loeschen von ${table} (${filter}) fehlgeschlagen:`, /** @type {Error} */ (err).message);
      unerwartet.push(table);
      log.push({ step: stepName, ok: false, error: /** @type {Error} */ (err).message });
    }
  }

  // ── 5. leads (Patientenstamm) ───────────────────────────────────────────────
  // Ohne jeden Bezug loeschen; mit verbliebenem Bezug minimieren (reine Personenmerkmale NULLen)
  try {
    const leadRows = await alleNachId(() => supabase
      .from('leads').select('id').eq('owner_id', ownerId));

    for (const lead of leadRows) {
      let hatBezug = false;

      for (const [tbl, col] of LEAD_BEZUEGE) {
        const { count, error: cErr } = await supabase
          .from(tbl)
          .select('*', { count: 'exact', head: true })
          .eq(col, lead.id);
        // Fail-closed: Zählfehler = Bezug. Ein gelöschter Lead nähme per CASCADE
        // patient_notes, messreihen, pat_fussbefund, zuzahlung_* mit.
        if (cErr || (count || 0) > 0) {
          hatBezug = true;
          break;
        }
      }

      if (!hatBezug) {
        const { error: ldErr } = await supabase.from('leads').delete().eq('id', lead.id);
        if (ldErr) {
          console.error('[dsgvo-loeschen] Loeschen von ungebundenem Lead fehlgeschlagen:', lead.id, ldErr.message);
          unerwartet.push('leads');
        }
      } else {
        // Minimierung: Kontaktdaten und Trackingfelder entfernen, Beleg-Identitaet behalten
        const { error: lmErr } = await supabase.from('leads').update({
          phone: null,
          phone_normalized: null,
          handy: null,
          handy_normalized: null,
          email: null,
          website: null,
          google_url: null,
          notes: null,
          besondere_wuensche: null,
          // Rechnungsempfänger (0211): Daten Dritter; ausgestellte Rechnungen tragen ihren eigenen Snapshot
          rechnung_an_art: null, rechnung_an_beziehung: null, rechnung_an_name: null, rechnung_an_strasse: null, rechnung_an_plz: null,
          rechnung_an_ort: null, rechnung_an_email: null, rechnung_an_nachweis_am: null, rechnung_an_kostenuebernahme_am: null,
          rufname: null,   // nur Ansprache; verstorben/verstorben_am bleiben beim Beleg (Aufbewahrung, Konsey 3a)
          metadata: {},
          categories: null,
          category_name: null,
          location: null,
          lat: null,
          lng: null,
          distance_km: null,
          duration_min: null,
          route_calculated_at: null,
          total_score: null,
          reviews_count: null,
          hausbesuch: null,
          behandlungsort: null,
        }).eq('id', lead.id);

        if (lmErr) {
          console.error('[dsgvo-loeschen] Minimierung von Lead fehlgeschlagen:', lead.id, lmErr.message);
          unerwartet.push('leads');
        }
      }
    }
    log.push({ step: 'leads:process', ok: true });
  } catch (err) {
    console.error('[dsgvo-loeschen] Verarbeitung von leads fehlgeschlagen:', /** @type {Error} */ (err).message);
    unerwartet.push('leads');
    log.push({ step: 'leads:process', ok: false, error: /** @type {Error} */ (err).message });
  }

  // ── 6. businesses / aerzte ──────────────────────────────────────────────────
  // Nur loeschen, wenn kein Sperrbestand existiert (sonst blockiert CASCADE auf Unterlagen)
  // services gehört dazu: bleibende Termine/booking_leistungen zeigen darauf (NO ACTION/RESTRICT).
  if (!sperrbestandVorhanden && unerwartet.length === 0) {
    try {
      for (const tbl of ['services', 'aerzte', 'businesses']) {
        const { error: dErr } = await supabase.from(tbl).delete().eq('owner_id', ownerId);
        if (dErr) throw new Error(`${tbl}: ${dErr.message}`);
      }
      log.push({ step: 'delete:businesses_and_aerzte', ok: true });
    } catch (err) {
      console.error('[dsgvo-loeschen] Loeschen von businesses/aerzte fehlgeschlagen:', /** @type {Error} */ (err).message);
      unerwartet.push('businesses');
      log.push({ step: 'delete:businesses_and_aerzte', ok: false, error: /** @type {Error} */ (err).message });
    }
  }

  // ── 7. Storage bereinigen ───────────────────────────────────────────────────
  await bereinigeStorage(supabase, ownerId, unerwartet, log, nonRetiredProtectedPaths);

  // ── 8. Konten sperren statt loeschen (guvenlik S-40) ─────────────────────────
  // Auth-User-DELETE wuerde per CASCADE den gesetzlichen Sperrbestand vernichten!
  try {
    const { data: empList, error: elErr } = await supabase
      .from('profiles')
      .select('id')
      .eq('owner_id', ownerId);
    // Owner wird trotzdem gebannt; fehlende Mitarbeiterliste ist ein hörbarer Rest.
    if (elErr) {
      console.error('[dsgvo-loeschen] Mitarbeiterliste fuer Bann fehlgeschlagen:', elErr.message);
      unerwartet.push('auth:mitarbeiterliste');
    }

    const alleNutzerIds = [ownerId, ...(empList || []).map((/** @type {{ id: string }} */ e) => e.id)];

    for (const uid of alleNutzerIds) {
      if (supabase.auth?.admin?.updateUserById) {
        const { error: banErr } = await supabase.auth.admin.updateUserById(uid, {
          ban_duration: '876000h', // 100 Jahre Bann
          email: `geloescht+${uid}@invalid.praxura`,
          app_metadata: { einrichtung_hash: null, einrichtung_bis: null },
        });
        if (banErr) {
          console.error(`[dsgvo-loeschen] Auth-Bann fehlgeschlagen fuer User ${uid}:`, banErr.message);
          unerwartet.push('auth:ban');
        }
      }

      // Aktive Sitzungen beenden (Token-Revocation)
      // Restfenster bei Fehler: ausgegebene Access-Tokens bis Ablauf — requireAuth weist
      // plan_status='deleted' (Owner) bzw. is_active=false (Mitarbeiter) trotzdem ab.
      const { error: sErr } = await supabase.rpc('auth_sitzungen_beenden', { p_user: uid });
      if (sErr) console.error(`[dsgvo-loeschen] Sitzungsbeendigung fehlgeschlagen fuer ${uid}:`, sErr.message);
    }
    // Kommentar: Bann sperrt auch OAuth-Login (Google-Identitäten). NIE auth.admin.deleteUser aufrufen.
    log.push({ step: 'auth:ban_accounts', ok: true, anzahl: alleNutzerIds.length });
  } catch (err) {
    console.error('[dsgvo-loeschen] Kontensperrung fehlgeschlagen:', /** @type {Error} */ (err).message);
    unerwartet.push('auth:ban');
    log.push({ step: 'auth:ban_accounts', ok: false, error: /** @type {Error} */ (err).message });
  }

  // ── 9. profiles anonymisieren ───────────────────────────────────────────────
  try {
    // Inhaber-Profil anonymisieren: ik_number BLEIBT fuer die GoBD-Zuordnung des Sperrbestands
    const { error: opErr } = await supabase.from('profiles').update({
      business_name: '[gelöscht]',
      owner_first_name: '[gelöscht]',
      owner_last_name: '[gelöscht]',
      street: null,
      house_number: null,
      zip: null,
      city: null,
      phone: null,
      avatar_url: null,
      praxis_logo_url: null,
      praxis_impressum_url: null,
      praxis_datenschutz_url: null,
      // 0069 + Altspalte plz (db-ustasi 09.10.2026): gleiche Kategorie wie business_name/zip.
      // Die Stempel-DATEI löscht bereinigeStorage (praxis-stempel, pfadQuellen []).
      praxis_inhaber: null,
      praxis_stempel_path: null,
      plz: null,
      booking_slug: null,
      iban: null,
      bic: null,
      bank_name: null,
      steuernummer: null,
      ust_id: null,
      kim_adresse: null,
      telematik_id: null,
      datev_einstellungen: {},
      b2b_gmail_refresh_token: null,
      email: null,
      whatsapp_number: null,
      b2b_from_email: null,
      b2b_sender_name: null,
      clinic_lat: null,
      clinic_lng: null,
      deletion_scheduled_at: null,
      plan_status: 'deleted',
      is_active: false,
    }).eq('id', ownerId);

    if (opErr) throw opErr;

    // Mitarbeiterprofile deaktivieren (Namen bleiben wegen Behandlungsnachweis § 630f Abs. 1 BGB erhalten)
    // guvenlik S-57, S-61, CLAUDE_SYNC_AUDIT_REPORT §1.2: booking_slug ist über anon-Policy auffindbar (S-57)
    const { error: maErr } = await supabase.from('profiles').update({
      phone: null,
      email: null,
      avatar_url: null,
      is_active: false,
      booking_slug: null,
      anrede: null,
      street: null,
      house_number: null,
      zip: null,
      plz: null,
      city: null,
    }).eq('owner_id', ownerId);
    if (maErr) throw maErr;

    // Standorte, die wegen Sperrbestand stehen bleiben (Schritt 6): Kontakt + Slug + Anschrift/Geo weg,
    // sonst blieben sie über die anon-Policy „Public booking lookup businesses" auffindbar (S-57,
    // db-ustasi 09.10.2026). business_name offen (prüfen, ob aufbewahrte Belege es live lesen statt aus Snapshot; guvenlik S-61).
    // ik_number bleibt wie im Profil (GoBD-Zuordnung).
    const { error: bzErr } = await supabase.from('businesses').update({
      booking_slug: null,
      email: null,
      phone: null,
      street: null,
      house_number: null,
      zip: null,
      city: null,
      clinic_lat: null,
      clinic_lng: null,
    }).eq('owner_id', ownerId);
    if (bzErr) throw bzErr;

    log.push({ step: 'profiles:anonymize', ok: true });
  } catch (err) {
    console.error('[dsgvo-loeschen] Profil-Anonymisierung fehlgeschlagen:', /** @type {Error} */ (err).message);
    unerwartet.push('profiles');
    log.push({ step: 'profiles:anonymize', ok: false, error: /** @type {Error} */ (err).message });
  }

  // ── 10. Status bestimmen ───────────────────────────────────────────────────
  /** @type {'geloescht' | 'teilweise_geloescht' | 'fehler'} */
  let status = 'geloescht';
  if (unerwartet.length > 0) {
    status = 'fehler';
  } else if (gesperrt.length > 0) {
    status = 'teilweise_geloescht';
  }

  return {
    status,
    gesperrt,
    unerwartet,
    log,
  };
}

/**
 * Alle Zeilen einer Abfrage, die über Behalten oder Löschen entscheidet (guvenlik S-98). PostgREST endet still bei
 * 1000 Zeilen. Geblättert wird über die letzte `id`, nicht über den Versatz (`alleSeiten`): das Team kann während
 * der Löschung noch schreiben, und eine gelöschte Zeile ließe sonst eine andere überspringen.
 * Wirft beim ersten Lesefehler: nie eine Teilmenge.
 * @param {() => any} baue Abfrage mit `id` in der Auswahl, ohne Sortierung und Bereich
 * @returns {Promise<any[]>}
 */
export async function alleNachId(baue) {
  /** @type {any[]} */
  const zeilen = [];
  /** @type {string | number | null} */
  let nach = null;
  while (true) {
    /** @type {any} */
    const seite = nach === null ? baue() : baue().gt('id', nach);
    const { data, error } = await seite.order('id').limit(1000);
    if (error) throw error;
    if (!data?.length) return zeilen;
    const letzte = data[data.length - 1].id;
    if (letzte == null || letzte === nach) throw new Error('Blättern ohne eindeutige id');
    zeilen.push(...data);
    nach = letzte;
  }
}

/**
 * @param {Iterable<string>} ids
 * @returns {string[][]} Pakete zu 100 IDs (Länge der URL)
 */
function paketeAus(ids) {
  const alle = [...ids];
  return Array.from({ length: Math.ceil(alle.length / 100) }, (_, i) => alle.slice(i * 100, i * 100 + 100));
}

/**
 * Löscht alle Zeilen der Praxis außer den genannten.
 * @param {any} supabase
 * @param {string} tabelle
 * @param {string} ownerId
 * @param {Set<string>} behalten
 */
async function loescheAusser(supabase, tabelle, ownerId, behalten) {
  if (!behalten.size) {
    const { error } = await supabase.from(tabelle).delete().eq('owner_id', ownerId);
    if (error) throw new Error(`${tabelle}: ${error.message}`);
    return;
  }
  const zeilen = await alleNachId(() => supabase.from(tabelle).select('id').eq('owner_id', ownerId));
  for (const teil of paketeAus(zeilen.map((z) => z.id).filter((id) => !behalten.has(id)))) {
    const { error } = await supabase.from(tabelle).delete().eq('owner_id', ownerId).in('id', teil);
    if (error) throw new Error(`${tabelle}: ${error.message}`);
  }
}

/**
 * Terminanfragen, deren Beilage (Verordnung, Arztmeldung) zur Behandlungsdokumentation gehört (§ 630f BGB, legal-de
 * 25.12.2026, guvenlik S-102): Ein Termin wurde behandelt oder die Akte des Patienten enthält Behandlungen. Eine bloße
 * Ausfallrechnung oder Fahrt genügt nicht. Lässt sich die Akte nicht finden, gilt ein vergangener Termin als behandelt.
 * Nur `approved`: Stornierte löscht fristen.js spätestens nach 6 Monaten, auch bei gelöschten Konten.
 * Wirft bei jedem Lesefehler.
 * @param {any} supabase
 * @param {string} ownerId
 * @param {Set<string>} behandelteVoIds
 * @returns {Promise<{ ids: Set<string>, termine: Set<string>, interessenten: Set<string> }>}
 */
async function anfragenMitBehandlung(supabase, ownerId, behandelteVoIds) {
  const erg = { ids: new Set(), termine: new Set(), interessenten: new Set() };
  const anfragen = await alleNachId(() => supabase.from('booking_requests')
    .select('id, patient_id, booking_id, booking_ids')
    .eq('owner_id', ownerId).eq('status', 'approved').not('dokument_pfad', 'is', null));
  if (!anfragen.length) return erg;

  /** @param {any} a @returns {string[]} */
  const termineVon = (a) => [...new Set([a.booking_id, ...(Array.isArray(a.booking_ids) ? a.booking_ids : [])].filter(Boolean))];
  // Aus den eigenen Terminen gesucht statt nach ID gefragt: `booking_ids` ist jsonb ohne FK, ein ungültiger Wert
  // ließe sonst jede Löschung scheitern.
  const gesucht = new Set(anfragen.flatMap(termineVon));
  const termine = new Map((await alleNachId(() => supabase.from('bookings')
    .select('id, lead_id, status, no_show, start_time, verordnung_id').eq('owner_id', ownerId)))
    .filter((t) => gesucht.has(t.id)).map((t) => [t.id, t]));

  /**
   * @param {string} tabelle
   * @param {string} spalte
   * @param {Iterable<string>} werte
   * @param {string} [mehr]
   */
  const lies = async (tabelle, spalte, werte, mehr = '') => {
    /** @type {any[]} */
    const zeilen = [];
    for (const teil of paketeAus(werte)) {
      zeilen.push(...await alleNachId(() => supabase.from(tabelle).select(`id, ${spalte}${mehr}`).in(spalte, teil)));
    }
    return zeilen;
  };

  const behandelteTermine = new Set();
  for (const t of termine.values()) {
    if (t.status === 'completed' || behandelteVoIds.has(t.verordnung_id)) behandelteTermine.add(t.id);
  }
  for (const tbl of ['pat_fussbefund', 'behandlungsnotizen']) {
    for (const z of await lies(tbl, 'booking_id', termine.keys())) behandelteTermine.add(z.booking_id);
  }
  for (const z of await lies('prescription_sessions', 'booking_id', termine.keys(), ', status')) {
    if (z.status === 'done') behandelteTermine.add(z.booking_id);
  }
  for (const z of await lies('prescription_diagnostik', 'booking_id', termine.keys(), ', status')) {
    if (z.status === 'done') behandelteTermine.add(z.booking_id);
  }

  const leadIds = new Set([...termine.values()].map((t) => t.lead_id).filter(Boolean));
  const behandelteLeads = new Set();
  const behandlung = new Set(TABELLEN.filter((t) => t.kategorie === 'behandlung').map((t) => t.table));
  for (const [tbl, spalte] of LEAD_BEZUEGE) {
    if (!behandlung.has(tbl)) continue;
    for (const z of await lies(tbl, spalte, leadIds)) {
      if (tbl !== 'prescriptions' || behandelteVoIds.has(z.id)) behandelteLeads.add(z[spalte]);
    }
  }

  const jetzt = Date.now();
  for (const a of anfragen) {
    const eigene = termineVon(a).map((id) => termine.get(id)).filter(Boolean);
    const behandelt = eigene.some((t) => behandelteTermine.has(t.id) || behandelteLeads.has(t.lead_id)
      || (!t.lead_id && !t.no_show && t.status !== 'cancelled' && Date.parse(t.start_time) <= jetzt))
      || !eigene.length;
    if (!behandelt) continue;
    erg.ids.add(a.id);
    if (a.patient_id) erg.interessenten.add(a.patient_id);
    for (const t of eigene) erg.termine.add(t.id);
  }
  return erg;
}

/**
 * Raeumt Storage-Objekte fuer einen geloeschten Mandanten auf.
 * @param {any} supabase
 * @param {string} ownerId
 * @param {string[]} unerwartet
 * @param {Array<Record<string, unknown>>} log
 * @param {Set<string>} [nonRetiredProtectedPaths]
 */
export async function bereinigeStorage(supabase, ownerId, unerwartet, log, nonRetiredProtectedPaths = new Set()) {
  for (const b of BUCKETS) {
    try {
      if (b.bucket === 'abrechnungen') {
        log.push({
          step: `storage:${b.bucket}`,
          ok: true,
          geloescht: 0,
          retainedCount: nonRetiredProtectedPaths ? nonRetiredProtectedPaths.size : 0,
          nonRetiredCount: nonRetiredProtectedPaths ? nonRetiredProtectedPaths.size : 0,
          policy: 'unknown_historical_retained',
          historicalPolicy: 'unknown_historical_retained',
          anmerkung: 'abrechnungen bucket: list/remove bypassed; unknown historical files without registry and non-retired artifacts retained',
        });
        continue;
      }

      if (supabase.storage?.from) {
        const bucketClient = supabase.storage.from(b.bucket);
        /** @type {string[]} */
        const vorhandene = [];

        /** @param {string} prefix */
        async function listRekursiv(prefix) {
          // Erst alles auflisten, gelöscht wird danach: der Versatz bleibt stabil.
          for (let offset = 0; ; offset += 1000) {
            const { data: items, error } = await bucketClient.list(prefix, { limit: 1000, offset, sortBy: { column: 'name', order: 'asc' } });
            if (error) throw new Error(`list: ${error.message}`);

            for (const item of items || []) {
              const itemPath = prefix ? `${prefix}/${item.name}` : item.name;
              if (item.id === null) {
                await listRekursiv(itemPath);
              } else {
                vorhandene.push(itemPath);
              }
            }
            if (!items || items.length < 1000) return;
          }
        }

        await listRekursiv(ownerId);

        // Behalten-Liste erst NACH dem Auflisten lesen: Eine Datei, die das Team währenddessen hochlädt, hat dann
        // ihren Eintrag schon oder steht nicht in `vorhandene`. Unvollständige Liste = im Zweifel liegen lassen
        // (guvenlik S-32, S-98): ein Lesefehler wirft.
        const behaltenePfade = new Set();
        for (const [tabelle, spalte] of b.pfadQuellen) {
          const rows = await alleNachId(() => supabase
            .from(tabelle).select(`id, ${spalte}`).eq('owner_id', ownerId).not(spalte, 'is', null));
          for (const r of rows) behaltenePfade.add(r[spalte]);
        }
        const zuLoeschendeDateien = vorhandene.filter((p) => b.bucket === 'avatars' || !behaltenePfade.has(p));

        for (let i = 0; i < zuLoeschendeDateien.length; i += 100) {
          const chunk = zuLoeschendeDateien.slice(i, i + 100);
          const { error: delErr } = await bucketClient.remove(chunk);
          if (delErr) {
            console.error(`[dsgvo-loeschen] Storage-Loeschfehler in ${b.bucket}:`, delErr.message);
            unerwartet.push(`storage:${b.bucket}`);
          }
        }
        log.push({ step: `storage:${b.bucket}`, ok: true, geloescht: zuLoeschendeDateien.length });
      }
    } catch (err) {
      console.error(`[dsgvo-loeschen] Storage-Bereinigung in ${b.bucket} fehlgeschlagen:`, /** @type {Error} */ (err).message);
      unerwartet.push(`storage:${b.bucket}`);
      log.push({ step: `storage:${b.bucket}`, ok: false, error: /** @type {Error} */ (err).message });
    }
  }
}
