/**
 * anfrage-pruefung.js — Live-Hinweis unter Datum/Uhrzeit der Anfrage-Maske.
 *
 * Der Terminwähler zeigt freie Zeiten über die öffentliche Slot-Abfrage; sie blendet
 * jeden Konflikt aus, auch reine Hinweise (Zertifikat fehlt, Pause, Urlaub). Für den
 * Inhaber stand dort „Keine freien Zeiten“, obwohl die Bestätigung möglich war
 * (Live 06.12.2026). Dieser Hinweis nutzt dieselbe Serverprüfung wie die Bestätigung
 * (/booking/termin-pruefen) und unterscheidet Hinweis (buchbar) von Sperre (nicht buchbar).
 */
'use strict';

/** Berlin-Ortszeit (YYYY-MM-DD, HH:MM) -> ISO-Zeitpunkt in UTC, unabhängig von der Browser-Zeitzone. */
export function berlinZuIso(datum, zeit) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(datum || '') || !/^\d{2}:\d{2}/.test(zeit || '')) return null;
  // Beim Tippen liefert datetime-local kurz Jahre wie "0002"; Intl gibt das Jahr dann ohne
  // führende Nullen aus und Date.parse unten scheitert (RangeError, Gesamttest 10.12. B-02).
  if (Number(datum.slice(0, 4)) < 1900) return null;
  const alsUtc = Date.parse(`${datum}T${zeit.slice(0, 5)}:00Z`);
  if (!Number.isFinite(alsUtc)) return null;
  const teile = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Europe/Berlin', hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit',
  }).formatToParts(new Date(alsUtc)).reduce((o, t) => ({ ...o, [t.type]: t.value }), /** @type {Record<string,string>} */ ({}));
  const berlinAlsUtc = Date.parse(`${teile.year}-${teile.month}-${teile.day}T${teile.hour}:${teile.minute}:00Z`);
  if (!Number.isFinite(berlinAlsUtc)) return null;
  return new Date(alsUtc - (berlinAlsUtc - alsUtc)).toISOString();
}

/**
 * Ergebnis der Serverprüfung als Anzeige.
 * @param {{ konflikte?: { grund: string, sperre?: boolean }[] }} antwort
 * @returns {{ art: 'frei' | 'hinweis' | 'sperre', text: string }}
 */
export function pruefAnzeige(antwort) {
  const konflikte = antwort?.konflikte || [];
  if (!konflikte.length) return { art: 'frei', text: 'Termin frei ✓' };
  const harte = konflikte.filter(k => k.sperre);
  if (harte.length) return { art: 'sperre', text: 'Nicht möglich: ' + harte.map(k => k.grund).join(' ') };
  return { art: 'hinweis', text: 'Hinweis: ' + konflikte.map(k => k.grund).join(' ') + ' Sie können trotzdem bestätigen.' };
}

export const FARBE = { frei: 'var(--success)', hinweis: 'var(--warning, #b45309)', sperre: 'var(--danger)' };

/**
 * Prüft einen Zeitpunkt über /booking/termin-pruefen. null = nichts prüfbar oder Prüfung fehlgeschlagen.
 * @param {{ api: string, getToken: () => Promise<string | null | undefined>, fetchFn?: typeof fetch }} d
 * @param {{ empId: string, datum: string, zeit: string, serviceId: string, dauer: number }} f
 * @returns {Promise<{ art: 'frei' | 'hinweis' | 'sperre', text: string } | null>}
 */
export async function pruefeZeitpunkt({ api, getToken, fetchFn = fetch }, f) {
  const startIso = berlinZuIso(f.datum, f.zeit);
  if (!f.empId || !startIso) return null;
  try {
    const token = await getToken();
    const r = await fetchFn(`${api}/booking/termin-pruefen`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ empId: f.empId, startIso, dauer: f.dauer, serviceIds: f.serviceId ? [f.serviceId] : [] }),
    });
    if (!r.ok) return null;
    return pruefAnzeige(await r.json());
  } catch {
    return null;
  }
}

/**
 * Hängt die Prüfung an die Felder der Maske. Gibt `pruefen` zurück (sofort aufrufbar).
 * @param {{ host: HTMLElement, felder: () => { empId: string, datum: string, zeit: string, serviceId: string, dauer: number },
 *   api: string, getToken: () => Promise<string | null | undefined>, fetchFn?: typeof fetch, wartezeit?: number }} o
 */
export function starteAnfragePruefung({ host, felder, api, getToken, fetchFn = fetch, wartezeit = 400 }) {
  let lauf = 0;
  /** @type {ReturnType<typeof setTimeout> | undefined} */
  let timer;
  async function pruefen() {
    const nr = ++lauf;
    const a = await pruefeZeitpunkt({ api, getToken, fetchFn }, felder());
    if (nr !== lauf) return;               // veraltete Antwort
    if (!a) { host.textContent = ''; host.hidden = true; return; }
    host.textContent = a.text;
    host.style.color = FARBE[a.art];
    host.hidden = false;
  }
  const spaeter = () => { clearTimeout(timer); timer = setTimeout(pruefen, wartezeit); };
  return { pruefen, spaeter };
}
