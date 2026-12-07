// A4 Versandprotokoll (`mail_versandprotokoll`):
// - Speichert ausschließlich Art, Bezug, Idempotenzschlüssel, HMAC-SHA256-Prüfwerte (mit Ablauf),
//   Kanal, Status (`in_arbeit -> angenommen | abgelehnt | unklar`), Fehlercode und Zeiten.
// - Niemals E-Mail-Adresse, Betreff oder Text im Klartext.
// - Subkey wird deterministisch aus DATA_ENCRYPTION_KEY abgeleitet (streng 64 Hex-Zeichen, sonst 503).
import crypto from 'node:crypto';

const HEX64_RE = /^[0-9a-f]{64}$/i;
export const IDEMPOTENZ_RE = /^[A-Za-z0-9:._-]{8,128}$/;
export const FEHLER_CODE_RE = /^[A-Za-z0-9_]{1,64}$/;
export const PRUEFWERT_TTL_TAGE = 14;

/**
 * Leitet den dedizierten HMAC-Subkey für das Versandprotokoll aus DATA_ENCRYPTION_KEY ab.
 * @param {string | undefined} [dek]
 * @returns {Buffer}
 */
export function mailProtokollSubkey(dek = process.env.DATA_ENCRYPTION_KEY) {
  const k = String(dek || '').trim();
  if (!HEX64_RE.test(k)) {
    throw Object.assign(new Error('Verschlüsselungsschlüssel (DATA_ENCRYPTION_KEY) nicht verfügbar.'), {
      status: 503,
      code: 'SCHLUESSEL_FEHLT',
    });
  }
  return crypto.createHmac('sha256', Buffer.from(k, 'hex'))
    .update('praxura:mail-protokoll:v1')
    .digest();
}

/**
 * Bildet eindeutig gerahmte HMAC-SHA256-Prüfwerte für Inhalt & Empfänger — kein Klartext im Rückgabewert.
 * @param {{
 *   art: string,
 *   bezugTyp?: string | null,
 *   bezugId?: string | null,
 *   empfaenger: string,
 *   betreff?: string,
 *   text?: string,
 *   html?: string | null,
 *   dek?: string,
 *   jetzt?: Date,
 * }} opts
 * @returns {{ inhalt_hmac: string, empfaenger_hmac: string, pruefwert_bis: string }}
 */
export function baueMailPruefwerte({
  art,
  bezugTyp = null,
  bezugId = null,
  empfaenger,
  betreff = '',
  text = '',
  html = null,
  dek = process.env.DATA_ENCRYPTION_KEY,
  jetzt = new Date(),
}) {
  const key = mailProtokollSubkey(dek);
  const empfaengerNorm = String(empfaenger || '').trim().toLowerCase();
  const inhaltRahmen = JSON.stringify([
    'inhalt:v1',
    String(art || ''),
    bezugTyp ? String(bezugTyp) : '',
    bezugId ? String(bezugId) : '',
    empfaengerNorm,
    String(betreff || ''),
    String(text || ''),
    html ? String(html) : '',
  ]);
  const empfaengerRahmen = JSON.stringify(['empfaenger:v1', empfaengerNorm]);
  const inhalt_hmac = crypto.createHmac('sha256', key).update(inhaltRahmen).digest('hex');
  const empfaenger_hmac = crypto.createHmac('sha256', key).update(empfaengerRahmen).digest('hex');
  const pruefwert_bis = new Date(jetzt.getTime() + PRUEFWERT_TTL_TAGE * 86400000).toISOString();
  return { inhalt_hmac, empfaenger_hmac, pruefwert_bis };
}

/**
 * Zeitkonstanter Vergleich zweier 64-Hex-HMACs.
 * @param {unknown} a
 * @param {unknown} b
 */
function hmacGleich(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  if (!HEX64_RE.test(a) || !HEX64_RE.test(b)) return false;
  return crypto.timingSafeEqual(Buffer.from(a, 'hex'), Buffer.from(b, 'hex'));
}

/**
 * Normalisiert Fehlercode auf erlaubtes DB-Muster (`^[A-Za-z0-9_]{1,64}$`), nie Rohmeldung.
 * @param {unknown} code
 * @returns {string | null}
 */
export function bereinigeFehlerCode(code) {
  if (code == null || code === '') return null;
  const s = String(code).replace(/[^A-Za-z0-9_]/g, '_').slice(0, 64);
  return FEHLER_CODE_RE.test(s) ? s : 'VERSAND_FEHLER';
}

/**
 * Reserviert einen Versand atomar über UNIQUE (owner_id, idempotenz_schluessel) mit Status `in_arbeit`.
 * - Frisch: `{ neu: true, zeile }`
 * - Doppelklick gleicher Inhalt (abgeschlossen): `{ neu: false, duplikat: true, zeile }`
 * - 2-Worker-Rennen (noch `in_arbeit`): `{ neu: false, konflikt: 'VERSAND_LAEUFT', status: 409, zeile }`
 * - Geänderter Inhalt (oder abgelaufener/genullter HMAC): `{ neu: false, konflikt: 'IDEMPOTENZ_KONFLIKT', status: 409, zeile }`
 * @param {any} supabase
 * @param {{
 *   ownerId: string,
 *   createdBy?: string | null,
 *   art: string,
 *   bezugTyp?: string | null,
 *   bezugId?: string | null,
 *   idempotenzSchluessel: string,
 *   kanal: 'smtp' | 'gmail',
 *   pruefwerte: { inhalt_hmac: string, empfaenger_hmac: string, pruefwert_bis: string },
 * }} opt
 */
export async function reserviereMailVersand(supabase, opt) {
  const {
    ownerId, createdBy = null, art, bezugTyp = null, bezugId = null,
    idempotenzSchluessel, kanal, pruefwerte,
  } = opt;

  const { data, error } = await supabase.from('mail_versandprotokoll').insert({
    owner_id: ownerId,
    created_by: createdBy,
    art,
    bezug_typ: bezugTyp,
    bezug_id: bezugId,
    idempotenz_schluessel: idempotenzSchluessel,
    inhalt_hmac: pruefwerte.inhalt_hmac,
    empfaenger_hmac: pruefwerte.empfaenger_hmac,
    pruefwert_bis: pruefwerte.pruefwert_bis,
    kanal,
    status: 'in_arbeit',
    fehler_code: null,
  }).select('id, status, kanal, fehler_code, inhalt_hmac, abgeschlossen_at').single();

  if (!error) return { neu: true, duplikat: false, konflikt: null, zeile: data };

  if (error.code === '42P01' || error.code === 'PGRST205') {
    throw Object.assign(new Error('Versandprotokoll ist noch nicht eingerichtet. Bitte Datenbankstand prüfen.'), {
      status: 503,
      code: 'PROTOKOLL_FEHLT',
    });
  }

  if (error.code === '23505') {
    const { data: vorhanden, error: leseErr } = await supabase.from('mail_versandprotokoll')
      .select('id, status, kanal, fehler_code, inhalt_hmac, abgeschlossen_at')
      .eq('owner_id', ownerId)
      .eq('idempotenz_schluessel', idempotenzSchluessel)
      .maybeSingle();
    if (leseErr) throw leseErr;
    if (!vorhanden || !hmacGleich(vorhanden.inhalt_hmac, pruefwerte.inhalt_hmac)) {
      return { neu: false, duplikat: false, konflikt: 'IDEMPOTENZ_KONFLIKT', status: 409, zeile: vorhanden || null };
    }
    if (vorhanden.status === 'in_arbeit') {
      return { neu: false, duplikat: false, konflikt: 'VERSAND_LAEUFT', status: 409, zeile: vorhanden };
    }
    return { neu: false, duplikat: true, konflikt: null, zeile: vorhanden };
  }

  throw error;
}

/**
 * Schließt einen reservierten Protokolleintrag ab (`angenommen | abgelehnt | unklar`).
 * @param {any} supabase
 * @param {{ id: string, ownerId: string, status: 'angenommen' | 'abgelehnt' | 'unklar', fehlerCode?: string | null }} opt
 */
export async function schliesseMailVersandAb(supabase, { id, ownerId, status, fehlerCode = null }) {
  try {
    const { error } = await supabase.from('mail_versandprotokoll')
      .update({
        status,
        fehler_code: bereinigeFehlerCode(fehlerCode),
        abgeschlossen_at: new Date().toISOString(),
      })
      .eq('id', id)
      .eq('owner_id', ownerId);
    if (error) console.error('[mail-protokoll] Abschluss fehlgeschlagen', error.code || '');
  } catch (e) {
    console.error('[mail-protokoll] Abschluss-Fehler', (/** @type {any} */ (e))?.code || 'DB_FEHLER');
  }
}

/**
 * A5: Atomare 24h-Cap-Prüfung & Reservierung für Eingangsbestätigungen über
 * `public.reserviere_eingangsbestaetigung` (guvenlik S-76 A5-4, db-ustasi 07.12.2026).
 * Fail-closed bei fehlender RPC/Tabelle (`PGRST202`/`42883`/`42P01`/`PGRST205`).
 * @param {any} supabase
 * @param {{
 *   ownerId: string,
 *   bezugId: string,
 *   idempotenzSchluessel: string,
 *   kanal: 'smtp' | 'gmail',
 *   pruefwerte: { inhalt_hmac: string, empfaenger_hmac: string, pruefwert_bis: string },
 *   saasLimit: boolean,
 * }} opt
 */
export async function reserviereEingangsbestaetigung(supabase, {
  ownerId,
  bezugId,
  idempotenzSchluessel,
  kanal,
  pruefwerte,
  saasLimit,
}) {
  if (!IDEMPOTENZ_RE.test(String(idempotenzSchluessel || ''))) {
    throw Object.assign(new Error('Ungültiger Idempotenzschlüssel.'), { status: 400, code: 'UNGUELTIGE_EINGABE' });
  }
  const { data, error } = await supabase.rpc('reserviere_eingangsbestaetigung', {
    p_owner_id: ownerId,
    p_bezug_id: bezugId,
    p_idempotenz_schluessel: idempotenzSchluessel,
    p_inhalt_hmac: pruefwerte.inhalt_hmac,
    p_empfaenger_hmac: pruefwerte.empfaenger_hmac,
    p_pruefwert_bis: pruefwerte.pruefwert_bis,
    p_kanal: kanal,
    p_saas_limit: Boolean(saasLimit),
  });
  if (error) {
    const code = String(error.code || '');
    if (code === '42883' || code === 'PGRST202' || code === '42P01' || code === 'PGRST205') {
      throw Object.assign(new Error('Versandprotokoll-RPC ist noch nicht eingerichtet.'), {
        status: 503,
        code: 'PROTOKOLL_FEHLT',
      });
    }
    throw error;
  }
  const zeile = Array.isArray(data) ? data[0] : data;
  if (!zeile || typeof zeile.ok !== 'boolean') {
    throw Object.assign(new Error('Unerwartete Antwort der Reservierungs-RPC.'), { status: 500, code: 'RPC_UNGUELTIG' });
  }
  return {
    ok: zeile.ok,
    grund: String(zeile.grund || ''),
    protokollId: zeile.protokoll_id || null,
  };
}
