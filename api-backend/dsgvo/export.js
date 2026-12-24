// DSGVO Art. 15 Datenauskunft — Erstellung des Export-Payloads.
//
// Liest fuer Inhaber alle exportierbaren Tabellen (owner_id/user_id = userId).
// Liest fuer Mitarbeiter STRENG NUR Tabellen mit mitarbeiterFilter (user_id/employee_id = userId),
// um einen unbefugten Abzug des Praxis-Mandanten zu verhindern (guvenlik). Was davon in die Datei
// kommt, legt mitarbeiterUmfang je Tabelle fest (klassifikation.js).

import { TABELLEN, KATEGORIEN } from './klassifikation.js';
import { berlinHeute } from '../lib/berlin-tag.js';

const PAGE_SIZE = 1000;

// In der Datei einer angestellten Person; der Wortlaut der Datenbank steht nur im Serverprotokoll.
const NICHT_LESBAR = 'Dieser Bereich konnte nicht gelesen werden.';

// Zugangsgeheimnisse gehören nicht in eine Datei, die in Downloads/Mail/Cloud landet
// (guvenlik S-42: profiles.b2b_gmail_refresh_token, calendar_integrations.*_token).
// Die Auskunft sagt nur, DASS ein Wert gespeichert ist.
const GEHEIM = /(^|_)(access_token|refresh_token|token|secret|password|passwort|pin_hash|code_hash)$/i;
/**
 * @param {Record<string, any>} row
 * @returns {Record<string, any>}
 */
export function geheimnisseAusblenden(row) {
  if (!row || typeof row !== 'object') return row;
  /** @type {Record<string, any>} */
  const out = {};
  for (const [k, v] of Object.entries(row)) {
    out[k] = GEHEIM.test(k) && v != null ? '[gespeichert — aus Sicherheitsgründen nicht exportiert]' : v;
  }
  return out;
}

/**
 * Liest eine Tabelle seitenweise in 1000er-Bloecken.
 * @param {{ from: (table: string) => any }} supabase
 * @param {string} table
 * @param {string} select
 * @param {string} filterCol
 * @param {string} filterVal
 * @param {{ ownerId: string, oderLeer: boolean } | null} [praxis] zusaetzlich nur diese Praxis (owner_id)
 */
export async function ladeTabelle(supabase, table, select, filterCol, filterVal, praxis = null) {
  let from = 0;
  let mitId = true;
  const allRows = [];

  while (true) {
    let query = supabase.from(table).select(select);
    query = query.eq(filterCol, filterVal);
    if (praxis) {
      query = praxis.oderLeer
        ? query.or(`owner_id.eq.${praxis.ownerId},owner_id.is.null`)
        : query.eq('owner_id', praxis.ownerId);
    }
    // Feste Reihenfolge, sonst überspringt/doppelt .range() Zeilen ab 1000. Tabellen ohne
    // `id` (zusammengesetzte Schlüssel) laufen ohne Sortierung — dort bleibt es bei < 1000.
    if (mitId && typeof query.order === 'function') query = query.order('id', { ascending: true });

    if (typeof query.range === 'function') {
      query = query.range(from, from + PAGE_SIZE - 1);
    }

    const { data: rows, error } = await query;
    if (error && mitId && /\bid\b.*does not exist|column .*\.id/i.test(error.message || '')) {
      mitId = false;
      continue;
    }
    if (error) throw error;
    // Eine leere Antwort des Servers ergibt null ohne Fehler: Das heisst nicht "keine Zeilen".
    if (!Array.isArray(rows)) throw new Error('Antwort der Datenbank ohne Liste');
    if (rows.length === 0) break;

    allRows.push(...rows);
    if (rows.length < PAGE_SIZE || typeof query.range !== 'function') break;
    from += PAGE_SIZE;
  }

  // data_access_log: Zeitspalte occurred_at -> created_at vereinheitlichen
  if (table === 'data_access_log') {
    return allRows.map(r => ({
      created_at: r.created_at || r.occurred_at || null,
      action: r.action || null,
      resource: r.resource || null,
      method: r.method || null,
    }));
  }

  return allRows.map(geheimnisseAusblenden);
}

/**
 * Liest eine Tabelle fuer die Auskunft einer angestellten Person, im Umfang aus `mitarbeiterUmfang`.
 * Warum: Rechte Dritter begrenzen die Kopie (Art. 15 Abs. 4 DSGVO). Schon die Abfrage holt deshalb
 * nur die erlaubten Spalten. Fehlt die Festlegung oder ist sie unbekannt, wird nichts gelesen.
 * Zuerst benutzt: exportErstellen.
 *
 * @param {{ from: (table: string) => any }} supabase
 * @param {{ table: string, mitarbeiterFilter?: string, mitarbeiterUmfang?: { inhalt: string, praxis: string, spalten?: string[], datum?: string, bezeichnung?: string } }} t
 * @param {{ userId: string, tenantId: string }} person
 * @returns {Promise<unknown>} Zeilen, bei 'anzahl' ein Objekt mit Anzahl und Zeitraum
 */
async function ladeFuerMitarbeiter(supabase, t, { userId, tenantId }) {
  const u = t.mitarbeiterUmfang;
  const select = u?.inhalt === 'alles' ? '*'
    : u?.inhalt === 'spalten' ? u.spalten?.join(',')
    : u?.inhalt === 'anzahl' ? u.datum
    : undefined;
  if (!u || !select || !['pflicht', 'oder_leer', 'nur_person'].includes(u.praxis)) {
    throw new Error('Umfang für Mitarbeitende nicht festgelegt, Bereich deshalb weggelassen');
  }
  const praxis = u.praxis === 'nur_person' ? null : { ownerId: tenantId, oderLeer: u.praxis === 'oder_leer' };
  const rows = await ladeTabelle(supabase, t.table, select, /** @type {string} */ (t.mitarbeiterFilter), userId, praxis);
  if (u.inhalt !== 'anzahl') return rows;

  // Zeilen ohne Datum zaehlen mit, verschieben aber den Zeitraum nicht.
  const tage = rows.map((r) => /** @type {Record<string, any>} */ (r)[select]).filter(Boolean).map((wert) => berlinHeute(new Date(wert))).sort();
  return {
    bezeichnung: u.bezeichnung,
    anzahl: rows.length,
    erster_tag: tage[0] ?? null,
    letzter_tag: tage.at(-1) ?? null,
  };
}

/**
 * Sagt der angestellten Person, was in ihrer Datei fehlt, warum, und wer weiterhilft.
 * Warum: Die Aufzaehlung kommt aus `mitarbeiterUmfang`, damit Text und Inhalt nicht auseinanderlaufen.
 * Wortlaut von legal-de (24.12.2026). Zuerst benutzt: exportErstellen.
 *
 * @param {boolean} mitFehlern
 */
function hinweiseFuerMitarbeiter(mitFehlern) {
  const umfaenge = TABELLEN.flatMap((t) => (t.mitarbeiterFilter && t.mitarbeiterUmfang ? [t.mitarbeiterUmfang] : []));
  const namen = (/** @type {string} */ inhalt) => umfaenge
    .flatMap((u) => (u.inhalt === inhalt && u.bezeichnung ? [u.bezeichnung] : [])).join(', ');
  return {
    was_fehlt: [
      `Nur Anzahl, erster und letzter Tag, ohne Inhalt: ${namen('anzahl')}. Gezählt wird jeder gespeicherte Eintrag, auch stornierte Behandlungen und Notizen und frühere Fassungen eines Befunds oder einer Notiz.`,
      `Nur einzelne Angaben: ${namen('spalten')}.`,
      'Falls Sie mit diesem Konto früher in einer anderen Praxis gearbeitet haben: Termine, Behandlungen, Arbeitszeiten und ähnliche Einträge von dort sind nicht enthalten. Bitte fragen Sie dort nach. Pausenzeiten, Einstellungen und Einträge ohne gespeicherte Praxis können auch aus dieser Zeit stammen.',
      'Ihr Name oder Ihre Kennung kann auch an anderen Stellen gespeichert sein, zum Beispiel in Zugriffs- und Änderungsprotokollen oder als Vermerk, wer etwas erfasst hat. Diese Stellen sind hier nicht einzeln aufgeführt.',
      'Nicht enthalten sind Angaben zu Zwecken, Empfängern, Speicherdauer und Herkunft der Daten und zu Ihren weiteren Rechten (Art. 15 Abs. 1 DSGVO). Bitte fragen Sie danach in der Praxis.',
    ],
    ...Object.fromEntries(umfaenge.flatMap((u) => (u.hinweis ? [u.hinweis] : []))),
    warum: 'Unterlagen, von denen Sie nur die Anzahl oder einzelne Angaben sehen, enthalten Daten von Patientinnen und Patienten oder können sie enthalten, zum Beispiel Namen, Diagnosen und Adressen. Diese Daten unterliegen der Schweigepflicht, und Ihre Kopie darf die Rechte anderer Personen nicht beeinträchtigen (Art. 15 Abs. 4 DSGVO, § 29 Abs. 1 Satz 2 BDSG).',
    an_wen_wenden: 'Wenn Sie mehr wissen möchten, wenden Sie sich bitte an die Praxisinhaberin oder den Praxisinhaber. Für die Unterlagen der Praxis und Ihre Beschäftigtendaten ist die Praxis verantwortlich. Bei technischen Fragen zur Datei oder zu Daten, die Praxura selbst verarbeitet: support@praxura.de. Bitte schicken Sie die Datei dabei nicht mit.',
    beschwerde: 'Sie können sich bei einer Datenschutz-Aufsichtsbehörde beschweren, zum Beispiel in dem Bundesland, in dem die Praxis liegt (Art. 77 DSGVO). Sie können Ihr Auskunftsrecht auch gerichtlich geltend machen (Art. 79 DSGVO).',
    ...(mitFehlern ? { nicht_lesbar: 'Einige Bereiche konnten nicht gelesen werden und fehlen in dieser Datei. Sie stehen unter „errors_per_table“. Bitte laden Sie die Datei später noch einmal herunter.' } : {}),
  };
}

/**
 * Erstellt den DSGVO Art. 15 Auskunfts-Export: fuer die Inhabung vollstaendig, fuer Mitarbeiter im
 * Umfang aus `mitarbeiterUmfang`.
 *
 * @param {{ from: (table: string) => any }} supabase
 * @param {object} params
 * @param {string} params.userId
 * @param {string} params.tenantId
 * @param {string} params.role 'owner' | 'employee'
 * @param {{ id?: string, email?: string, created_at?: string, last_sign_in_at?: string, email_confirmed_at?: string, user_metadata?: Record<string, unknown> | null } | null} [params.authUser] Supabase Auth User Metadaten
 * @param {boolean} [params.istKutu] Box-Modus (SaaS-Tabellen ueberspringen)
 * @returns {Promise<object>} Export-Payload
 */
export async function exportErstellen(supabase, { userId, tenantId, role, authUser, istKutu = false }) {
  /** @type {Record<string, unknown>} */
  const data = {};
  /** @type {Record<string, string>} */
  const errors = {};

  const istMitarbeiter = role === 'employee';
  // Person und Praxis tragen jeden Filter: Fehlt eine Kennung, geht keine Abfrage hinaus.
  if (istMitarbeiter && ![userId, tenantId].every((id) => typeof id === 'string' && id.trim())) {
    throw new Error('Auskunft ohne Person oder Praxis nicht möglich');
  }

  for (const t of TABELLEN) {
    // In der Box SaaS-eigene Tabellen ueberspringen
    if (istKutu && t.nurSaas) continue;

    // Mitarbeiter duerfen nur eigene Zeilen exportieren; Inhaber alle Tabellen mit export-Konfiguration
    const filterCol = istMitarbeiter ? t.mitarbeiterFilter : t.export?.filter;
    if (!filterCol) continue;

    try {
      data[t.table] = istMitarbeiter
        ? await ladeFuerMitarbeiter(supabase, t, { userId, tenantId })
        : await ladeTabelle(supabase, t.table, t.export?.select || '*', filterCol, userId);
    } catch (err) {
      errors[t.table] = istMitarbeiter ? NICHT_LESBAR : /** @type {Error} */ (err).message || `status ${/** @type {{ status?: number }} */ (err).status || 500}`;
      console.error(`[dsgvo-export] Auskunft unvollstaendig: ${t.table} (${filterCol}) ->`, /** @type {Error} */ (err).message || err);
    }
  }

  // Konsey 29.11.2026 §8: Auskunft an Melder UND Betroffene für eigene Ausfallmeldungs-Protokolle
  // (nur resource='ausfall_melden', ohne fremde Mandantenzeilen oder fremde Personen-IDs).
  if (istMitarbeiter) {
    try {
      const qMelder = supabase
        .from('data_access_log')
        .select('id, occurred_at, action, metadata')
        .eq('owner_id', tenantId)
        .eq('resource', 'ausfall_melden')
        .eq('user_id', userId);
      const qBetroffener = supabase
        .from('data_access_log')
        .select('id, occurred_at, action, metadata')
        .eq('owner_id', tenantId)
        .eq('resource', 'ausfall_melden')
        .eq('metadata->>betroffener_id', userId);
      const [rM, rB] = await Promise.all([qMelder, qBetroffener]);
      // Ein halbes Protokoll saehe vollstaendig aus: lieber keines und den Fehler nennen.
      if (rM.error || rB.error) throw rM.error || rB.error;
      if (!Array.isArray(rM.data) || !Array.isArray(rB.data)) throw new Error('Antwort der Datenbank ohne Liste');
      /** @type {Map<string, Record<string, unknown>>} */
      const eintraege = new Map();
      for (const [rolle, rows] of /** @type {Array<[string, any[]]>} */ ([
        ['melder', rM.data],
        ['betroffener', rB.data],
      ])) {
        for (const r of rows) {
          const key = `${r.id ?? `${r.occurred_at}-${r.action}`}:${rolle}`;
          eintraege.set(key, {
            created_at: r.occurred_at || null,
            action: r.action || null,
            zieltag: r.metadata?.zieltag || null,
            rolle,
          });
        }
      }
      if (eintraege.size > 0) {
        data.ausfall_meldungen_protokoll = [...eintraege.values()];
      }
    } catch (err) {
      errors.ausfall_meldungen_protokoll = NICHT_LESBAR;
      console.error('[dsgvo-export] ausfall_meldungen_protokoll Fehler:', /** @type {Error} */ (err).message || err);
    }
  }

  // Gesperrten Bestand aus aufbewahrung_sperre lesen
  // Sperrvermerk gehört zur Praxis, nicht zur Mitarbeiterin (guvenlik: kein Praxis-Abzug).
  /** @type {Array<Record<string, unknown>>} */
  let gesperrt = [];
  if (!istMitarbeiter) try {
    const { data: sperrRows, error: sErr } = await supabase
      .from('aufbewahrung_sperre')
      .select('*')
      .eq('owner_id', tenantId);

    if (sErr) {
      console.error('[dsgvo-export] aufbewahrung_sperre Fehler:', sErr.message);
      errors.aufbewahrung_sperre = 'nicht lesbar';
    } else if (sperrRows) {
      gesperrt = sperrRows.map((/** @type {Record<string, any>} */ r) => ({
        kategorie: r.kategorie,
        label: KATEGORIEN[r.kategorie]?.label || r.kategorie,
        grundlage: r.grundlage || KATEGORIEN[r.kategorie]?.grundlage,
        gesperrt_am: r.gesperrt_am,
        gesperrt_bis: r.gesperrt_bis,
        patient_id: r.patient_id,
        vorgang_id: r.vorgang_id,
      }));
    }
  } catch (err) {
    console.error('[dsgvo-export] aufbewahrung_sperre Exception:', /** @type {Error} */ (err).message || err);
  }

  const auth_meta = authUser ? {
    id: authUser.id,
    email: authUser.email,
    created_at: authUser.created_at,
    last_sign_in_at: authUser.last_sign_in_at,
    email_confirmed_at: authUser.email_confirmed_at,
    user_metadata: authUser.user_metadata || null,
  } : null;

  const mitFehlern = Object.keys(errors).length > 0;
  const payload = {
    generated_at: new Date().toISOString(),
    user_id: userId,
    legal_basis: 'DSGVO Art. 15 (Recht auf Auskunft)',
    note: istMitarbeiter
      ? 'Kopie von Daten, die zu Ihrem Konto und Ihrer Beschäftigung gespeichert sind (Art. 15 Abs. 3 DSGVO). Die Datei enthält nicht alles: Was fehlt, warum, und an wen Sie sich wenden können, steht unter „hinweise“.'
      : 'Vollständige Kopie der zu Ihrer Person gespeicherten Daten. Bei Fragen: support@praxura.de',
    ...(istMitarbeiter ? { hinweise: hinweiseFuerMitarbeiter(mitFehlern) } : {}),
    auth: auth_meta,
    data,
    errors_per_table: mitFehlern ? errors : undefined,
    gesperrt,
  };

  return payload;
}
