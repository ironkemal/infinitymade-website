/**
 * datum-dreiteilig.js — Geburtsdatum als drei Felder TT / MM / JJJJ statt Kalender.
 *
 * Melih 10.12.2026 (Vorschlag 4, Terminanfrage): Im Handy-Kalender bis 1955 zurückzublättern
 * ist für ältere Patient:innen mühsam. Drei Ziffernfelder mit Zahlentastatur gehen schneller.
 *
 * Fortschreitende Verbesserung: Das vorhandene <input type="date"> bleibt im DOM (versteckt)
 * und trägt weiter den ISO-Wert (JJJJ-MM-TT). Vorhandener Code liest `.value` wie bisher;
 * ist das Datum unvollständig oder unmöglich (31.02.), bleibt `.value` leer und
 * `datumHinweis()` liefert den passenden Fehlertext. Fehlerrahmen (`.error` am versteckten
 * Feld) wird auf die drei Felder gespiegelt.
 * Erste Verwendung: booking-request.js (Schritt „Ihre Daten“ und Patientensuche).
 */

const TEILE = /** @type {const} */ ([
  { key: 'tag', label: 'Tag', platz: 'TT', laenge: 2, auto: 'bday-day' },
  { key: 'monat', label: 'Monat', platz: 'MM', laenge: 2, auto: 'bday-month' },
  { key: 'jahr', label: 'Jahr', platz: 'JJJJ', laenge: 4, auto: 'bday-year' },
]);

/**
 * Tag, Monat, Jahr (Text) -> Status und ISO-Datum.
 * @param {string} tag @param {string} monat @param {string} jahr
 * @param {{ min?: string, max?: string }} [grenzen] ISO-Grenzen, inklusiv
 * @returns {{ status: 'leer'|'teilweise'|'ungueltig'|'ausserhalb'|'ok', iso: string }}
 */
export function datumAusTeilen(tag, monat, jahr, grenzen = {}) {
  const t = String(tag ?? '').trim(), m = String(monat ?? '').trim(), j = String(jahr ?? '').trim();
  if (!t && !m && !j) return { status: 'leer', iso: '' };
  if (!/^\d{1,2}$/.test(t) || !/^\d{1,2}$/.test(m) || !/^\d{4}$/.test(j)) return { status: 'teilweise', iso: '' };
  const tn = Number(t), mn = Number(m), jn = Number(j);
  const d = new Date(Date.UTC(jn, mn - 1, tn));
  if (mn < 1 || mn > 12 || tn < 1 || d.getUTCMonth() !== mn - 1 || d.getUTCDate() !== tn) return { status: 'ungueltig', iso: '' };
  const iso = `${j}-${String(mn).padStart(2, '0')}-${String(tn).padStart(2, '0')}`;
  if ((grenzen.min && iso < grenzen.min) || (grenzen.max && iso > grenzen.max)) return { status: 'ausserhalb', iso: '' };
  return { status: 'ok', iso };
}

/**
 * Eingefügter Text („07.03.1958“, „7/3/1958“, „1958-03-07“) -> Teile, sonst null.
 * @param {string} text
 */
export function teileAusText(text) {
  const s = String(text ?? '').trim();
  let r = /^(\d{1,2})[.\/\-\s]+(\d{1,2})[.\/\-\s]+(\d{4})$/.exec(s);
  if (r) return { tag: r[1], monat: r[2], jahr: r[3] };
  r = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(s);
  if (r) return { tag: r[3], monat: r[2], jahr: r[1] };
  r = /^(\d{2})(\d{2})(\d{4})$/.exec(s);
  if (r) return { tag: r[1], monat: r[2], jahr: r[3] };
  return null;
}

const HINWEISE = {
  teilweise: 'Bitte Tag, Monat und Jahr vollständig eingeben, z. B. 07.03.1958.',
  ungueltig: 'Dieses Datum gibt es nicht. Bitte prüfen Sie Tag und Monat.',
  ausserhalb: 'Bitte prüfen Sie das Geburtsdatum.',
};

/**
 * Fehlertext für ein unvollständiges oder unmögliches Datum; '' wenn leer oder in Ordnung.
 * @param {HTMLInputElement | null} input das ursprüngliche Datumsfeld
 */
export function datumHinweis(input) {
  const status = /** @type {keyof typeof HINWEISE | undefined} */ (input?.dataset.datumStatus);
  return (status && HINWEISE[status]) || '';
}

/**
 * Ersetzt die Anzeige eines <input type="date"> durch drei Ziffernfelder.
 * @param {HTMLInputElement | null} input
 */
export function macheDreiteilig(input) {
  if (!input || input.dataset.dreiteilig) return;
  input.dataset.dreiteilig = '1';
  const basisId = input.id || 'datum';
  const gruppe = document.createElement('div');
  gruppe.className = 'br-datum3';
  gruppe.setAttribute('role', 'group');
  const label = input.id ? document.querySelector(`label[for="${input.id}"]`) : null;
  if (label) {
    if (!label.id) label.id = `${basisId}Label`;
    gruppe.setAttribute('aria-labelledby', label.id);
  }

  /** @type {HTMLInputElement[]} */
  const felder = TEILE.map((teil, i) => {
    const f = document.createElement('input');
    f.type = 'text';
    f.id = `${basisId}-${teil.key}`;
    f.className = `br-datum3-feld br-datum3-${teil.key}`;
    f.inputMode = 'numeric';
    f.autocomplete = /** @type {any} */ (input.autocomplete === 'bday' ? teil.auto : 'off');
    f.maxLength = teil.laenge;
    f.placeholder = teil.platz;
    f.setAttribute('aria-label', teil.label);
    if (i > 0) {
      const trenner = document.createElement('span');
      trenner.className = 'br-datum3-trenner';
      trenner.setAttribute('aria-hidden', 'true');
      trenner.textContent = '.';
      gruppe.append(trenner);
    }
    gruppe.append(f);
    return f;
  });
  if (label) label.htmlFor = felder[0].id;
  if (input.getAttribute('aria-describedby')) felder.forEach((f) => f.setAttribute('aria-describedby', /** @type {string} */ (input.getAttribute('aria-describedby'))));

  const uebertrage = () => {
    const r = datumAusTeilen(felder[0].value, felder[1].value, felder[2].value, { min: input.min, max: input.max });
    input.value = r.iso;
    input.dataset.datumStatus = r.status;
    // Korrigiert: alte Fehlermeldung weg (Konvention der Seite: Meldung hat die id `<feld>Error`).
    if (r.status === 'ok' && input.classList.contains('error')) {
      input.classList.remove('error');
      const meldung = document.getElementById(`${input.id}Error`);
      if (meldung) { meldung.textContent = ''; meldung.classList.remove('visible'); meldung.style.display = 'none'; }
    }
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.dispatchEvent(new Event('change', { bubbles: true }));
  };

  felder.forEach((f, i) => {
    f.addEventListener('input', () => {
      const roh = f.value;
      if (/[.\/\-\s]/.test(roh) && i < 2) {
        f.value = roh.replace(/\D/g, '');
        felder[i + 1].focus();
      } else {
        f.value = roh.replace(/\D/g, '');
        if (f.value.length >= f.maxLength && i < 2) felder[i + 1].focus();
      }
      uebertrage();
    });
    f.addEventListener('keydown', (e) => {
      if (e.key === 'Backspace' && !f.value && i > 0) { e.preventDefault(); felder[i - 1].focus(); }
    });
    f.addEventListener('blur', () => {
      if (i < 2 && f.value.length === 1 && f.value !== '0') { f.value = '0' + f.value; uebertrage(); }
    });
    f.addEventListener('paste', (e) => {
      const teile = teileAusText(e.clipboardData?.getData('text') || '');
      if (!teile) return;
      e.preventDefault();
      felder[0].value = teile.tag.padStart(2, '0');
      felder[1].value = teile.monat.padStart(2, '0');
      felder[2].value = teile.jahr;
      felder[2].focus();
      uebertrage();
    });
  });

  // Fehlerrahmen vom versteckten Feld auf die sichtbaren Felder spiegeln.
  const spiegle = () => felder.forEach((f) => f.classList.toggle('error', input.classList.contains('error')));
  new MutationObserver(spiegle).observe(input, { attributes: true, attributeFilter: ['class'] });

  input.type = 'hidden';
  input.after(gruppe);
  input.dataset.datumStatus = 'leer';
}
