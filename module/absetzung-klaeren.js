// Absetzung klären — was die Oberfläche über gesperrte Absetzungen wissen muss (SK0, 23.12.2026).
//
// Ob eine Verordnung noch einmal eingereicht werden darf, entscheidet allein der Server
// (`api-backend/billing/utils/absetzung-sperre.js`). Hier wird nur gefragt, getrennt und angezeigt, nie gerechnet.

/**
 * Welche dieser Verordnungen sind wegen einer Absetzung gesperrt?
 * @param {{ supabase: any, apiBase: string }} ctx @param {string[]} ids
 * @returns {Promise<Record<string, { error: string, hinweis?: string, abrechnungId?: string }> | null>} null = nicht prüfbar
 */
export async function ladeAbsetzungSperren({ supabase, apiBase }, ids) {
  if (!ids.length) return {};
  try {
    const { data: { session } } = await supabase.auth.getSession();
    const res = await fetch(`${apiBase}/billing/abrechnung/absetzung-sperren`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${session?.access_token}` },
      body: JSON.stringify({ verordnungIds: ids }),
    });
    const json = await res.json();
    return res.ok && json.sperren ? json.sperren : null;
  } catch (e) {
    console.error('[absetzung-klaeren]', e);
    return null;
  }
}

const NICHT_PRUEFBAR = Object.freeze({ error: 'Absetzung nicht prüfbar, bitte neu laden.' });
/**
 * Sperre einer Verordnung. Hat der Server nicht geantwortet, gilt jede als gesperrt, die noch auf „abgesetzt" steht; die übrigen
 * bleiben nutzbar, er prüft sie beim Einreichen.
 * @param {Record<string, any> | null} sperren Antwort von `ladeAbsetzungSperren` @param {string} id
 * @param {string | null | undefined} abrechnungStatus Rohwert aus `prescriptions`
 * @returns {{ error: string, hinweis?: string, abrechnungId?: string } | undefined}
 */
export const sperreFuer = (sperren, id, abrechnungStatus) =>
  sperren ? sperren[id] : (['rejected', 'teilabsetzung'].includes(abrechnungStatus || '') ? NICHT_PRUEFBAR : undefined);

/**
 * Die Rückfrage zu einem womöglich geratenen Altbetrag, auf jedem Weg im selben Wortlaut.
 * @param {string} meldung Text des Servers, nennt die Belege
 */
export const betragRueckfrage = (meldung) => ({
  title: 'Hat die Kasse nichts bezahlt?', message: meldung, confirmText: 'Ja, nichts bezahlt', cancelText: 'Abbrechen',
});

const NACH_ERSTELLEN = ['ALTER_BELEG_NICHT_MARKIERT', 'BELEGNUMMER_OFFEN'];
/** Die neue Datei gilt, aber etwas ist noch zu tun: Der alte Beleg steht noch auf „abgesetzt", oder eine Belegnummer wurde nicht
 * gespeichert. @param {any} json @returns {string} '' = nichts zu melden */
export const altBelegWarnung = (json) =>
  (Array.isArray(json?.warnungen) ? json.warnungen : []).filter((/** @type {any} */ w) => NACH_ERSTELLEN.includes(w?.code)).map((/** @type {any} */ w) => w.text).join(' ');
