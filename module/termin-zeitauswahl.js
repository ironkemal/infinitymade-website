/**
 * termin-zeitauswahl.js — Tastaturfreundliche 24-Stunden-Zeitauswahl neben #bkStart
 * (Prüfbericht 20.12.2026, Niedrig #3).
 *
 * Hält ein <select id="bkStartZeit"> (06:00–21:45 im 15-Minuten-Raster) bidirektional
 * mit dem vorhandenen <input type="datetime-local" id="bkStart"> synchron, sodass alle
 * bestehenden Leser/Schreiber von #bkStart unverändert weiterfunktionieren.
 */

/** Erzeugt die 24h-Zeitschritte ('06:00' … '21:45'). */
export function zeitschritte(vonStunde = 6, bisStunde = 21, schrittMin = 15) {
  /** @type {string[]} */
  const out = [];
  for (let h = vonStunde; h <= bisStunde; h++) {
    for (let m = 0; m < 60; m += schrittMin) {
      out.push(`${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`);
    }
  }
  return out;
}

/** Kombiniert das Datum aus `aktuell` (oder `ersatzDatum`) mit `zeit` ('HH:MM') zu 'YYYY-MM-DDTHH:MM'. */
export function kombiniereDatumUndZeit(aktuell, zeit, ersatzDatum) {
  if (!/^\d{2}:\d{2}$/.test(String(zeit || ''))) return String(aktuell || '');
  const m = /^(\d{4}-\d{2}-\d{2})/.exec(String(aktuell || ''));
  const datum = m ? m[1] : ersatzDatum;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(datum || ''))) return '';
  return `${datum}T${zeit}`;
}

/** Extrahiert 'HH:MM' aus einem datetime-local-Wert ('YYYY-MM-DDTHH:MM…'), sonst ''. */
export function zeitAusDatetimeLocal(wert) {
  const m = /T(\d{2}:\d{2})/.exec(String(wert || ''));
  return m ? m[1] : '';
}

/** Verdrahtet #bkStart und #bkStartZeit bidirektional. */
export function mountTerminZeitauswahl(doc = document) {
  const startEl = /** @type {HTMLInputElement | null} */ (doc.getElementById('bkStart'));
  const zeitEl = /** @type {HTMLSelectElement | null} */ (doc.getElementById('bkStartZeit'));
  if (!startEl || !zeitEl || zeitEl.dataset.wired === '1') return;
  zeitEl.dataset.wired = '1';

  const schritte = zeitschritte();
  const fuellen = (extraZeit = '') => {
    const werte = extraZeit && !schritte.includes(extraZeit) ? [extraZeit, ...schritte].sort() : schritte;
    zeitEl.innerHTML = `<option value="">Uhrzeit…</option>` + werte.map(z => `<option value="${z}">${z} Uhr</option>`).join('');
  };
  fuellen();

  const syncVonStart = () => {
    const z = zeitAusDatetimeLocal(startEl.value);
    if (z && !Array.from(zeitEl.options).some(o => o.value === z)) fuellen(z);
    zeitEl.value = z;
  };

  zeitEl.addEventListener('change', () => {
    if (!zeitEl.value) return;
    const heute = new Date().toISOString().slice(0, 10);
    const neu = kombiniereDatumUndZeit(startEl.value, zeitEl.value, heute);
    if (neu && neu !== startEl.value) {
      startEl.value = neu;
      startEl.dispatchEvent(new Event('input', { bubbles: true }));
      startEl.dispatchEvent(new Event('change', { bubbles: true }));
    }
  });
  startEl.addEventListener('input', syncVonStart);
  startEl.addEventListener('change', syncVonStart);
  zeitEl.addEventListener('focus', syncVonStart);
  syncVonStart();
}
