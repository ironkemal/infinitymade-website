/**
 * anstellung.js — Beschäftigung und Urlaubsanspruch je Mitarbeiter (Physio/PILOT-PLAN.md M5).
 *
 * Verwaltet Anstellungsart (Vollzeit/Teilzeit), Wochenstunden und Jahresurlaubsanspruch.
 * Regeln: UI-Text nur Deutsch, Dark-Theme CSS-Variablen, jede Eingabe escapen.
 */

const STANDARD_ARBEITSTAGE = new Set([1, 2, 3, 4, 5]);

/** Vorgabe beim Wechsel auf Vollzeit (keine Praxiseinstellung dafür vorhanden). */
export const VOLLZEIT = Object.freeze({ wochenstunden: '40', urlaub: '30' });

/** Formulare mit ungespeicherten Änderungen. @type {Set<any>} */
const offeneFormulare = new Set();

/** Gibt es ein sichtbares Formular mit ungespeicherten Änderungen? */
export function ungespeichert() {
  for (const c of offeneFormulare) if (!c.isConnected) offeneFormulare.delete(c);
  return offeneFormulare.size > 0;
}

/**
 * Vor dem Verlassen fragen. true = weitergehen (Änderungen werden verworfen).
 * @param {(o: any) => Promise<boolean>} bestaetigen
 */
export async function verlassenErlaubt(bestaetigen) {
  if (!ungespeichert()) return true;
  const ok = await bestaetigen({ title: 'Ungespeicherte Änderungen', message: 'Die Änderungen an Anstellung und Urlaub sind noch nicht gespeichert. Verwerfen?', confirmText: 'Verwerfen', cancelText: 'Weiter bearbeiten', variant: 'danger' });
  if (ok) offeneFormulare.clear();
  return ok;
}

if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
  window.addEventListener('beforeunload', (e) => { if (ungespeichert()) { e.preventDefault(); e.returnValue = ''; } });
}

/**
 * Rein: Felder nach dem Wechsel der Beschäftigung. Zurück zum gespeicherten Typ stellt die
 * gespeicherten Werte wieder her; Vollzeit setzt die Vorgabe; Teilzeit ändert nichts von selbst.
 * @param {string} neu
 * @param {{ beschaeftigung: string, wochenstunden: string, urlaub: string }} gespeichert
 * @param {{ wochenstunden: string, urlaub: string }} jetzt
 */
export function felderNachWechsel(neu, gespeichert, jetzt) {
  if (neu === gespeichert.beschaeftigung) return { wochenstunden: gespeichert.wochenstunden, urlaub: gespeichert.urlaub };
  return neu === 'vollzeit' ? { ...VOLLZEIT } : { ...jetzt };
}

/** Rein: anteiliger Anspruch bei Teilzeit (BUrlG §3, auf die 30-Tage-Vorgabe bezogen). @param {number} arbeitstage */
export function teilzeitAnspruch(arbeitstage) {
  return Math.round((Number(VOLLZEIT.urlaub) * Math.min(5, arbeitstage)) / 5);
}

/**
 * @param {any} container @param {any} beschaeftigungEl @param {any} stundenEl @param {any} urlaubEl
 * @param {{ verbraucht?: number, arbeitstageProWoche?: number }} deps
 */
function beobachteFormular(container, beschaeftigungEl, stundenEl, urlaubEl, deps) {
  if (typeof beschaeftigungEl.addEventListener !== 'function') return;
  const gespeichert = { beschaeftigung: beschaeftigungEl.value, wochenstunden: stundenEl.value, urlaub: urlaubEl.value };
  const offen = container.querySelector('.anst-offen');
  const vorschau = container.querySelector('.anst-vorschau');
  offeneFormulare.delete(container);

  const pruefe = () => {
    const geaendert = beschaeftigungEl.value !== gespeichert.beschaeftigung || stundenEl.value !== gespeichert.wochenstunden || urlaubEl.value !== gespeichert.urlaub;
    if (geaendert) offeneFormulare.add(container); else offeneFormulare.delete(container);
    if (offen) offen.hidden = !geaendert;
    if (!vorschau) return;
    vorschau.textContent = '';
    const tage = Number(urlaubEl.value);
    if (urlaubEl.value !== '' && Number.isFinite(tage) && typeof deps.verbraucht === 'number') {
      vorschau.append(`Jahresanspruch ${tage} Tage, davon übrig: ${Math.max(0, tage - deps.verbraucht)}${geaendert ? ' (nach dem Speichern)' : ''}. `);
    }
    const wochentage = deps.arbeitstageProWoche;
    if (beschaeftigungEl.value === 'teilzeit' && wochentage && urlaubEl.value !== String(teilzeitAnspruch(wochentage))) {
      const vorschlag = container.ownerDocument.createElement('button');
      vorschlag.type = 'button';
      vorschlag.className = 'btn-ghost btn-sm';
      vorschlag.textContent = `Vorschlag übernehmen: ${teilzeitAnspruch(wochentage)} Tage (${wochentage} Arbeitstage je Woche)`;
      vorschlag.onclick = () => { urlaubEl.value = String(teilzeitAnspruch(wochentage)); pruefe(); };
      vorschau.append(vorschlag);
    }
  };
  beschaeftigungEl.addEventListener('change', () => {
    const f = felderNachWechsel(beschaeftigungEl.value, gespeichert, { wochenstunden: stundenEl.value, urlaub: urlaubEl.value });
    stundenEl.value = f.wochenstunden;
    urlaubEl.value = f.urlaub;
    pruefe();
  });
  stundenEl.addEventListener('input', pruefe);
  urlaubEl.addEventListener('input', pruefe);
  pruefe();
}

/**
 * Escapet HTML-Sonderzeichen.
 * @param {any} s
 * @returns {string}
 */
function escapeHtml(s) {
  return String(s ?? '').replace(/[&<>"']/g, c => /** @type {string} */ (({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
  })[c]));
}

/**
 * Zählt Tage von von bis bis einschließlich, die in arbeitstage liegen.
 * von und bis dürfen reines Datum '2026-11-02' oder Zeitstempel '2026-11-02T00:00:00+00:00' sein:
 * es zählt immer die ersten 10 Zeichen, gerechnet in UTC, damit Sommerzeit nichts verschiebt.
 * Ungültige Eingabe liefert 0. arbeitstage leer oder fehlend: Montag bis Freitag.
 *
 * @param {string} von
 * @param {string} bis
 * @param {Set<number>} [arbeitstage] 0 = Sonntag, 1 = Montag, ..., 6 = Samstag
 * @returns {number}
 */
export function arbeitstageImZeitraum(von, bis, arbeitstage) {
  if (!von || !bis) return 0;

  const vonStr = String(von).slice(0, 10);
  const bisStr = String(bis).slice(0, 10);

  const datumRegex = /^\d{4}-\d{2}-\d{2}$/;
  if (!datumRegex.test(vonStr) || !datumRegex.test(bisStr)) return 0;

  const [vy, vm, vd] = vonStr.split('-').map(Number);
  const [by, bm, bd] = bisStr.split('-').map(Number);

  const cur = new Date(Date.UTC(vy, vm - 1, vd));
  const end = new Date(Date.UTC(by, bm - 1, bd));

  if (isNaN(cur.getTime()) || isNaN(end.getTime())) return 0;
  if (cur.getUTCFullYear() !== vy || cur.getUTCMonth() !== vm - 1 || cur.getUTCDate() !== vd) return 0;
  if (end.getUTCFullYear() !== by || end.getUTCMonth() !== bm - 1 || end.getUTCDate() !== bd) return 0;
  if (cur > end) return 0;

  let tageSet = arbeitstage;
  if (!tageSet || !(tageSet instanceof Set) || tageSet.size === 0) {
    if (Array.isArray(arbeitstage) && arbeitstage.length > 0) {
      tageSet = new Set(arbeitstage);
    } else {
      tageSet = STANDARD_ARBEITSTAGE;
    }
  }

  let count = 0;
  while (cur <= end) {
    const day = cur.getUTCDay();
    if (tageSet.has(day)) {
      count++;
    }
    cur.setUTCDate(cur.getUTCDate() + 1);
  }
  return count;
}

/**
 * Liest working_hours (day_of_week, is_active) des Mitarbeiters, liefert Set der aktiven Tage.
 * Keine Zeilen oder Fehler: Montag bis Freitag. Wirft nie.
 *
 * Mit mitStatus=true keine erfundene Mo–Fr-Vorgabe: { arbeitstage, fehler, vorhanden }.
 * @param {{ supabase: any, empId: string, mitStatus?: boolean }} params
 * @returns {Promise<Set<number>|{arbeitstage:Set<number>,fehler:boolean,vorhanden:boolean}>}
 */
export async function ladeArbeitstage({ supabase, empId, mitStatus = false }) {
  /**
   * @param {Set<number>} arbeitstage
   * @param {boolean} [fehler]
   */
  const ergebnis = (arbeitstage, fehler = false) => mitStatus
    ? { arbeitstage, fehler, vorhanden: !fehler && arbeitstage.size > 0 }
    : arbeitstage;
  const ersatz = (fehler = false) => ergebnis(mitStatus ? new Set() : new Set(STANDARD_ARBEITSTAGE), fehler);
  try {
    if (!supabase || !empId) return ersatz(true);
    const { data, error } = await supabase
      .from('working_hours')
      .select('day_of_week, is_active')
      .eq('user_id', empId);
    if (error) return ersatz(true);
    if (!Array.isArray(data) || data.length === 0) return ersatz();
    const aktive = data.filter(w => w && w.is_active && Number.isInteger(w.day_of_week) && w.day_of_week >= 0 && w.day_of_week <= 6);
    return ergebnis(new Set(aktive.map(w => w.day_of_week)));
  } catch {
    return ersatz(true);
  }
}

/**
 * Rein. Zählt nur Einträge mit type === 'urlaub'.
 * Liefert { anspruch, verbraucht, rest }, rest nie negativ.
 *
 * Optional jahr begrenzt auf das Kalenderjahr; jeder Arbeitstag zählt höchstens einmal.
 * @param {{ abwesenheiten?: Array<{ type?: string, start_date?: string, end_date?: string } | any>, anspruch?: number, arbeitstage?: Set<number> | number[], jahr?: number }} [params]
 * @returns {{ anspruch: number, verbraucht: number, rest: number }}
 */
export function urlaubsKennzahlen({ abwesenheiten, anspruch, arbeitstage, jahr } = {}) {
  const normierterAnspruch = (typeof anspruch === 'number' && !isNaN(anspruch))
    ? anspruch
    : 30;

  const urlaubListe = Array.isArray(abwesenheiten)
    ? abwesenheiten.filter(a => a && a.type === 'urlaub')
    : [];

  // Datumsfelder zählen als Kalendertage wie arbeitstageImZeitraum; doppelte
  // oder überlappende Einträge dürfen keinen Arbeitstag mehrfach verbrauchen.
  const verbrauchteTage = new Set();
  const tage = arbeitstage instanceof Set && arbeitstage.size ? arbeitstage
    : Array.isArray(arbeitstage) && arbeitstage.length ? new Set(arbeitstage) : STANDARD_ARBEITSTAGE;
  const begrenzt = typeof jahr === 'number' && Number.isInteger(jahr) && jahr >= 1000 && jahr <= 9999;
  const jahresVon = `${jahr}-01-01`, jahresBis = `${jahr}-12-31`;
  for (const eintrag of urlaubListe) {
    // Vor dem Clipping validieren, damit ungültige Grenzdaten nicht gültig werden.
    if (!arbeitstageImZeitraum(eintrag.start_date, eintrag.end_date, new Set([0, 1, 2, 3, 4, 5, 6]))) continue;
    let von = String(eintrag.start_date).slice(0, 10);
    let bis = String(eintrag.end_date).slice(0, 10);
    if (begrenzt) {
      if (von < jahresVon) von = jahresVon;
      if (bis > jahresBis) bis = jahresBis;
    }
    const cur = new Date(`${von}T00:00:00Z`);
    const ende = new Date(`${bis}T00:00:00Z`);
    while (cur <= ende) {
      if (tage.has(cur.getUTCDay())) verbrauchteTage.add(cur.toISOString().slice(0, 10));
      cur.setUTCDate(cur.getUTCDate() + 1);
    }
  }
  const verbraucht = verbrauchteTage.size;

  const rest = Math.max(0, normierterAnspruch - verbraucht);

  return {
    anspruch: normierterAnspruch,
    verbraucht,
    rest,
  };
}

/**
 * maybeSingle auf mitarbeiter_anstellung.
 * Fehler oder keine Zeile: { beschaeftigung: 'vollzeit', wochenstunden: null, urlaub_jahrestage: 30, vorhanden: false }.
 * Sonst Zeile plus vorhanden: true. Wirft nie.
 *
 * @param {{ supabase: any, empId: string }} params
 * @returns {Promise<any>}
 */
export async function ladeAnstellung({ supabase, empId }) {
  const VORGABE = {
    beschaeftigung: 'vollzeit',
    wochenstunden: null,
    urlaub_jahrestage: 30,
    vorhanden: false,
  };

  try {
    if (!supabase || !empId) {
      return { ...VORGABE };
    }
    const { data, error } = await supabase
      .from('mitarbeiter_anstellung')
      .select('*')
      .eq('employee_id', empId)
      .maybeSingle();

    // Lesefehler ist nicht „keine Zeile": Speichern überschriebe sonst echte Vertragswerte mit der Vorgabe.
    if (error) {
      return { ...VORGABE, fehler: true };
    }
    if (!data) {
      return { ...VORGABE };
    }

    return {
      ...data,
      vorhanden: true,
    };
  } catch {
    return { ...VORGABE, fehler: true };
  }
}

/**
 * Rein, liefert { ok: true, werte } oder { ok: false, meldung }.
 * Leere Wochenstunden werden null. Komma als Dezimaltrennzeichen wie '19,5' ist erlaubt.
 * Meldungen auf Deutsch.
 *
 * @param {{ beschaeftigung?: string, wochenstunden?: any, urlaubJahrestage?: any }} [params]
 * @returns {{ ok: boolean, werte?: any, meldung?: string }}
 */
export function pruefeAnstellung({ beschaeftigung, wochenstunden, urlaubJahrestage } = {}) {
  const b = typeof beschaeftigung === 'string' ? beschaeftigung.trim() : '';
  if (b !== 'vollzeit' && b !== 'teilzeit') {
    return { ok: false, meldung: 'Bitte wählen Sie Vollzeit oder Teilzeit aus.' };
  }

  let cleanWochenstunden = null;
  if (wochenstunden !== null && wochenstunden !== undefined && String(wochenstunden).trim() !== '') {
    const rawStd = String(wochenstunden).trim().replace(',', '.');
    const numStd = Number(rawStd);
    if (isNaN(numStd) || numStd < 0 || numStd > 80) {
      return { ok: false, meldung: 'Wochenstunden müssen zwischen 0 und 80 liegen.' };
    }
    cleanWochenstunden = Math.round(numStd * 10) / 10;
  }

  let cleanTage = 30;
  if (urlaubJahrestage !== undefined) {
    if (urlaubJahrestage === null || String(urlaubJahrestage).trim() === '') {
      return { ok: false, meldung: 'Urlaubsanspruch muss zwischen 0 und 60 Tagen liegen.' };
    }
    const rawTage = String(urlaubJahrestage).trim().replace(',', '.');
    const numTage = Number(rawTage);
    if (isNaN(numTage) || !Number.isInteger(numTage) || numTage < 0 || numTage > 60) {
      return { ok: false, meldung: 'Urlaubsanspruch muss zwischen 0 und 60 Tagen liegen.' };
    }
    cleanTage = numTage;
  }

  return {
    ok: true,
    werte: {
      beschaeftigung: b,
      wochenstunden: cleanWochenstunden,
      urlaub_jahrestage: cleanTage,
      urlaubJahrestage: cleanTage,
    },
  };
}

/**
 * Prüft, dann upsert mit onConflict 'employee_id'.
 * Rückgabe { ok: true } oder { ok: false, meldung }.
 * Datenbankfehler: 'Anstellung konnte nicht gespeichert werden.' Wirft nie.
 *
 * @param {{ supabase: any, ownerId: string, employeeId: string, beschaeftigung: string, wochenstunden: any, urlaubJahrestage: any }} params
 * @returns {Promise<{ ok: boolean, meldung?: string }>}
 */
export async function speichereAnstellung({
  supabase,
  ownerId,
  employeeId,
  beschaeftigung,
  wochenstunden,
  urlaubJahrestage,
}) {
  try {
    if (!ownerId || !employeeId) {
      return { ok: false, meldung: 'Mitarbeiter oder Inhaber fehlt.' };
    }
    const check = pruefeAnstellung({ beschaeftigung, wochenstunden, urlaubJahrestage });
    if (!check.ok) {
      return check;
    }
    if (!supabase) {
      return { ok: false, meldung: 'Anstellung konnte nicht gespeichert werden.' };
    }

    const payload = {
      employee_id: employeeId,
      owner_id: ownerId,
      beschaeftigung: check.werte.beschaeftigung,
      wochenstunden: check.werte.wochenstunden,
      urlaub_jahrestage: check.werte.urlaub_jahrestage,
    };

    const { error } = await supabase
      .from('mitarbeiter_anstellung')
      .upsert(payload, { onConflict: 'employee_id' });

    if (error) {
      return { ok: false, meldung: 'Anstellung konnte nicht gespeichert werden.' };
    }
    return { ok: true };
  } catch {
    return { ok: false, meldung: 'Anstellung konnte nicht gespeichert werden.' };
  }
}

/**
 * Rein. Inhaber: Auswahl Beschäftigung (Vollzeit, Teilzeit), Feld Wochenstunden, Feld Urlaubsanspruch in Tagen, Knopf 'Speichern'.
 * Sonst nur lesbarer Text ohne Eingaben.
 *
 * @param {any} [anstellung]
 * @param {{ istInhaber?: boolean, idSuffix?: string }} [optionen]
 * @returns {string} HTML
 */
export function anstellungHtml(anstellung = {}, { istInhaber = false, idSuffix = '' } = {}) {
  // IDs je Mitarbeiter eindeutig: mehrere offene Karten duerfen sich nicht ueberdecken (Live-Test F7).
  const sfx = String(idSuffix || '').replace(/[^A-Za-z0-9_-]/g, '');
  const id = (/** @type {string} */ name) => `anstellung${name}${sfx ? `-${sfx}` : ''}`;
  const beschaeftigung = anstellung?.beschaeftigung === 'teilzeit' ? 'teilzeit' : 'vollzeit';
  const beschaeftigungLabel = beschaeftigung === 'teilzeit' ? 'Teilzeit' : 'Vollzeit';
  const stundenText = anstellung?.wochenstunden != null
    ? `${String(anstellung.wochenstunden).replace('.', ',')} Std. / Woche`
    : 'Keine Wochenstunden hinterlegt';
  const urlaubTage = anstellung?.urlaub_jahrestage ?? 30;
  const urlaubText = `${urlaubTage} Tage / Jahr`;

  if (!istInhaber) {
    return `
<div class="card anstellung-ansicht" style="padding:16px;background:var(--bg-card-solid);border:1px solid var(--border);border-radius:8px;">
  <h4 style="margin:0 0 12px;font-size:14px;font-weight:600;color:var(--text-main);">Anstellung &amp; Urlaub</h4>
  <div style="display:flex;flex-direction:column;gap:8px;font-size:13px;">
    <div>
      <span style="color:var(--text-muted);">Beschäftigung:</span>
      <strong style="color:var(--text-main);margin-left:6px;">${escapeHtml(beschaeftigungLabel)}</strong>
    </div>
    <div>
      <span style="color:var(--text-muted);">Wochenstunden:</span>
      <span style="color:var(--text-main);margin-left:6px;">${escapeHtml(stundenText)}</span>
    </div>
    <div>
      <span style="color:var(--text-muted);">Jahresurlaub:</span>
      <span style="color:var(--text-main);margin-left:6px;">${escapeHtml(urlaubText)}</span>
    </div>
  </div>
</div>
    `.trim();
  }

  const wochenstundenWert = anstellung?.wochenstunden != null
    ? String(anstellung.wochenstunden).replace('.', ',')
    : '';

  return `
<div class="card anstellung-formular" style="padding:16px;background:var(--bg-card-solid);border:1px solid var(--border);border-radius:8px;">
  <h4 style="margin:0 0 12px;font-size:14px;font-weight:600;color:var(--text-main);">Anstellung &amp; Urlaub</h4>
  <div style="display:flex;flex-wrap:wrap;gap:12px;align-items:flex-end;">
    <div style="flex:1;min-width:140px;">
      <label class="form-label" for="${id('Beschaeftigung')}" style="display:block;margin-bottom:4px;color:var(--text-main);font-size:13px;font-weight:500;">Beschäftigung</label>
      <select id="${id('Beschaeftigung')}" class="form-input anst-beschaeftigung" style="width:100%;">
        <option value="vollzeit"${beschaeftigung === 'vollzeit' ? ' selected' : ''}>Vollzeit</option>
        <option value="teilzeit"${beschaeftigung === 'teilzeit' ? ' selected' : ''}>Teilzeit</option>
      </select>
    </div>
    <div style="width:120px;">
      <label class="form-label" for="${id('Wochenstunden')}" style="display:block;margin-bottom:4px;color:var(--text-main);font-size:13px;font-weight:500;">Wochenstunden</label>
      <input type="text" id="${id('Wochenstunden')}" class="form-input anst-wochenstunden" placeholder="z. B. 38,5" value="${escapeHtml(wochenstundenWert)}" style="width:100%;">
    </div>
    <div style="width:120px;">
      <label class="form-label" for="${id('UrlaubJahrestage')}" style="display:block;margin-bottom:4px;color:var(--text-main);font-size:13px;font-weight:500;">Urlaub (Tage)</label>
      <input type="number" id="${id('UrlaubJahrestage')}" class="form-input anst-urlaub" min="0" max="60" value="${escapeHtml(urlaubTage)}" style="width:100%;">
    </div>
    <button type="button" id="${id('SpeichernBtn')}" class="btn-primary anst-speichern" style="height:36px;white-space:nowrap;">Speichern</button>
  </div>
  <p class="anst-offen" role="status" hidden>Ungespeicherte Änderungen</p>
  <div class="anst-vorschau form-hint" role="status"></div>
  <div class="form-hint" style="margin-top:8px;font-size:12px;color:var(--text-muted);">Vertragliche Arbeitszeit und Urlaubsanspruch in Tagen pro Kalenderjahr. Praxura ist kein Lohn- oder Arbeitszeiterfassungssystem; gesetzliche Aufbewahrungspflichten erfüllen Sie in Ihrer Lohnbuchhaltung.</div>
</div>
  `.trim();
}

/**
 * Baut die Oberfläche, lädt, speichert, ruft nach Erfolg nachSpeichern() auf.
 * Fehler stören den Rest der Seite nicht.
 *
 * @param {HTMLElement|any} container
 * @param {object} [deps]
 * @param {any} [deps.supabase]
 * @param {string} [deps.ownerId]
 * @param {string} [deps.empId]
 * @param {boolean} [deps.istInhaber]
 * @param {(msg: string, typ?: string) => void} [deps.showToast]
 * @param {() => Promise<void>|void} [deps.nachSpeichern]
 * @param {number} [deps.verbraucht] Urlaubstage dieses Jahres, für die Vorschau
 * @param {number} [deps.arbeitstageProWoche] aus der Verfügbarkeit, für den Teilzeit-Vorschlag
 */
export async function mountAnstellung(container, deps = {}) {
  if (!container) return;
  const {
    supabase,
    ownerId,
    empId,
    istInhaber = false,
    showToast = () => {},
    nachSpeichern = () => {},
  } = deps;

  try {
    const anstellung = await ladeAnstellung({ supabase, empId: /** @type {string} */ (empId) });
    if (anstellung.fehler) {
      container.innerHTML = '<p class="form-hint">Anstellung ist gerade nicht verfügbar.</p>';
      return;
    }
    container.innerHTML = anstellungHtml(anstellung, { istInhaber, idSuffix: empId });

    if (!istInhaber) return;

    const btn = typeof container.querySelector === 'function'
      ? container.querySelector('.anst-speichern')
      : null;
    const beschaeftigungEl = typeof container.querySelector === 'function'
      ? container.querySelector('.anst-beschaeftigung')
      : null;
    const stundenEl = typeof container.querySelector === 'function'
      ? container.querySelector('.anst-wochenstunden')
      : null;
    const urlaubEl = typeof container.querySelector === 'function'
      ? container.querySelector('.anst-urlaub')
      : null;

    if (btn && beschaeftigungEl && stundenEl && urlaubEl) {
      beobachteFormular(container, beschaeftigungEl, stundenEl, urlaubEl, deps);
      btn.addEventListener('click', async () => {
        btn.disabled = true;
        try {
          const res = await speichereAnstellung({
            supabase,
            ownerId: /** @type {string} */ (ownerId),
            employeeId: /** @type {string} */ (empId),
            beschaeftigung: beschaeftigungEl.value,
            wochenstunden: stundenEl.value,
            urlaubJahrestage: urlaubEl.value,
          });

          if (!res.ok) {
            showToast(res.meldung || 'Fehler beim Speichern', 'error');
            return;
          }

          showToast('Anstellung gespeichert ✓');
          offeneFormulare.delete(container);
          try {
            await nachSpeichern();
          } catch {
            // Nachspeichern-Fehler ignorieren
          }
        } catch {
          showToast('Anstellung konnte nicht gespeichert werden.', 'error');
        } finally {
          btn.disabled = false;
        }
      });
    }
  } catch {
    // Fehler stören den Rest der Seite nicht
  }
}
