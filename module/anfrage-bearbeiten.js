/**
 * anfrage-bearbeiten.js — Eine Terminanfrage vor dem Bestätigen korrigieren.
 *
 * Herkunft
 * ────────
 * Ops-Karte „Terminanfrage vor dem Bestätigen bearbeiten können" (Besprechung
 * 31.08.2026). Neuer Code kommt in eine neue Datei — `dashboard.js` wächst
 * nicht mehr (Konsey 2026-08-13).
 *
 * Warum es das gibt
 * ─────────────────
 * Bisher kannte der Praxisinhaber genau zwei Antworten auf eine Anfrage:
 * annehmen wie eingetragen, oder ablehnen. Die Angaben kommen aber aus einem
 * öffentlichen Formular, das der Patient selbst ausfüllt — ein Zahlendreher in
 * der Uhrzeit, die falsche Leistung aus der Liste oder eine Sitzungszahl, die
 * nicht zur Verordnung passt, kostete deshalb die ganze Anfrage: ablehnen,
 * Patient anrufen, alles neu anlegen.
 *
 * Ein zweiter Fall führte zum selben Sackgassen-Gefühl: Wunschtermin inzwischen
 * belegt. Der Server antwortet dann mit 409, und vorher landete das als Toast —
 * der Dialog war zu, die Anfrage weiter offen, der Inhaber fing von vorn an.
 * Hier bleibt die Maske in diesem Fall stehen, mit der Meldung darüber, sodass
 * direkt eine andere Uhrzeit eingetragen werden kann.
 *
 * Grenze: nur Terminplanung, keine Verordnungsfakten
 * ─────────────────────────────────────────────────
 * Bearbeitbar sind Therapeut, Datum, Uhrzeit, Leistung, Sitzungszahl und die
 * interne Notiz. ICD, Diagnosegruppe, Krankenkasse, Arzt und Frequenz bleiben
 * unangetastet — die stehen auf dem Rezept und werden im Rezept-Modul
 * korrigiert, nicht nebenbei beim Bestätigen. Der Server hält dieselbe Grenze
 * (`anfrageKorrekturenPruefen` in `api-backend/server.js`); diese Maske ist die
 * Bequemlichkeit, nicht die Kontrolle.
 *
 * Es wird nur gesendet, was sich geändert hat: unveränderte Felder bleiben aus
 * dem Rumpf, und der Server fasst ein Feld nur an, wenn es mitkommt
 * (`undefined` = unverändert). So überschreibt ein Bestätigen ohne Änderung
 * nichts — auch nicht mit demselben Wert.
 */
'use strict';
import { ergoDauer } from './termin-dauer.js?v=20261228m3';
import { fb, istErgo } from './fachbereich-begriffe.js?v=20261229e13';
import { blockerTyp } from './kalender-blocker-regel.js?v=20261228bi1';
import { sitzungBeendet, MELDUNG_SITZUNG_BEENDET } from './api-sitzung.js?v=20261118s1';
import { starteAnfragePruefung } from './anfrage-pruefung.js?v=20261210b02';
import { starteSerieAuswahl } from './anfrage-serie.js?v=20261229e13';
import { tageszeitAus, zeitwunschHinweis, naechsterWunschtag } from './serien-vorschlag.js?v=20261220p2';
import { erstelleTerminPickerKarte, heuteBerlinIso, parseDatumIso, datumIso, formatDauer } from './termin-picker-karte.js?v=20261127tpk1';
import { mailStatusText } from './mail-entwurf.js?v=20261223ha2';
import { mountMailKi } from './mail-ki.js?v=20261228m3';

/** @type {object|null} Von `initAnfrageBearbeiten` gesetzter Zugang zur Dashboard-Umgebung. */
let ctx = null;

/**
 * @param {object} c
 *   API, escapeHtml, showToast, showHtmlModal, supabase
 *   getSession()   → Promise<{access_token}>
 *   getProfile()   → profiles-Zeile des angemeldeten Inhabers
 *   onFertig()     → nach erfolgreichem Bestätigen (Liste neu laden)
 */
export function initAnfrageBearbeiten(c) { ctx = c; }

/** 'HH:MM:SS' oder 'HH:MM' → 'HH:MM'; alles andere → ''. */
function zeitFuerFeld(wert) {
  const s = String(wert ?? '');
  return /^\d{2}:\d{2}/.test(s) ? s.substring(0, 5) : '';
}

/** Postgres `date` kommt als 'YYYY-MM-DD' — genau das, was <input type="date"> will. */
function datumFuerFeld(wert) {
  const s = String(wert ?? '');
  return /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : '';
}

/**
 * Ergotherapie (E3): Dauer je Leistung wie im Terminfenster (`ergoDauer`: gelernte Dauer, sonst
 * Regelzeit der Position). Andere Fachbereiche: unverändert. Anfragen tragen keine Verordnung,
 * deshalb gibt es hier keine Verdopplung für Doppelbehandlungen.
 */
async function mitErgoDauer(supabase, ownerId, dienste) {
  if (!istErgo()) return dienste;
  return Promise.all(dienste.map(async (dienst) => {
    const vorschlag = await ergoDauer({ supabase, ownerId, dienst, rx: null });
    return vorschlag?.minuten ? { ...dienst, duration_minutes: vorschlag.minuten } : dienst;
  }));
}

/** Gleiche Dauer für die Zeitvorschläge in der Liste der Anfragen. */
async function anfragenMitErgoDauer(supabase, ownerId, anfragen) {
  const ids = [...new Set(anfragen.map((r) => r.service_id).filter(Boolean))];
  if (!istErgo() || !supabase || !ids.length) return anfragen;
  const { data } = await supabase.from('services').select('id, duration_minutes, gkv_position_nr').in('id', ids);
  const jeId = new Map((await mitErgoDauer(supabase, ownerId, data || [])).map((d) => [d.id, d.duration_minutes]));
  return anfragen.map((r) => (jeId.get(r.service_id)
    ? { ...r, services: { ...r.services, duration_minutes: jeId.get(r.service_id) } } : r));
}

/**
 * Lädt Therapeuten und Leistungen der Praxis.
 * Beides owner-weit — der Inhaber darf beim Bestätigen jeden seiner Therapeuten
 * und jede seiner Leistungen eintragen.
 */
// `profiles` hat KEINE Spalte `full_name` (db/SCHEMA.sql) — der Name steht in
// owner_first_name/owner_last_name, ersatzweise in email. Ein Select auf full_name
// laesst PostgREST die ganze Abfrage mit 400 abweisen: die Therapeutenliste waere
// leer und nur der Inhaber stuende drin.
function personName(p) {
  return [p?.owner_first_name, p?.owner_last_name].filter(Boolean).join(' ')
    || p?.business_name || p?.email || '—';
}

async function stammdatenLaden(ownerId) {
  const { supabase, getProfile } = ctx;
  const [{ data: team }, { data: leistungen }, { data: zuordnungen }] = await Promise.all([
    supabase.from('profiles')
      .select('id, owner_first_name, owner_last_name, business_name, email')
      .eq('owner_id', ownerId).eq('role', 'employee').neq('is_active', false),
    // `services.owner_id` ist nicht immer gefuellt — aeltere Leistungen haengen nur
    // an `user_id`. Alle fuenf anderen Leser im Dashboard fragen deshalb beide
    // Spalten ab; nur `owner_id` zu pruefen liesse Leistungen aus der Liste fallen.
    supabase.from('services').select('id, title, duration_minutes, gkv_position_nr, code')
      .or(`owner_id.eq.${ownerId},user_id.eq.${ownerId}`).order('title'),
    supabase.from('employee_services').select('employee_id, service_id'),
  ]);
  /** @type {Map<string, Set<string>>} */
  const serviceMitarbeiter = new Map();
  for (const z of (zuordnungen || [])) {
    if (!z?.service_id || !z?.employee_id) continue;
    const key = String(z.service_id);
    if (!serviceMitarbeiter.has(key)) serviceMitarbeiter.set(key, new Set());
    serviceMitarbeiter.get(key)?.add(String(z.employee_id));
  }
  const profil = getProfile();
  return {
    team: [{ id: profil.id, name: `${personName(profil)} (Sie)` },
           ...(team || []).map(p => ({ id: p.id, name: personName(p) }))],
    leistungen: await mitErgoDauer(supabase, ownerId, (leistungen || []).filter((/** @type {any} */ l) => !blockerTyp(l.code))),
    serviceMitarbeiter,
  };
}

export function therapeutenOptionenHtml(team, serviceId, gewaehltId, serviceMitarbeiter, escapeHtml) {
  const erlaubt = serviceId ? serviceMitarbeiter?.get(String(serviceId)) : null;
  const gefiltert = erlaubt && erlaubt.size > 0;
  let aktivId = gewaehltId ? String(gewaehltId) : '';
  if (!aktivId && gefiltert) {
    const erster = team.find(p => erlaubt.has(String(p.id)));
    if (erster) aktivId = String(erster.id);
  }
  return team.map(p => {
    const idStr = String(p.id);
    const zugeordnet = !gefiltert || erlaubt.has(idStr);
    const selected = idStr === aktivId ? ' selected' : '';
    const disabled = !zugeordnet && !selected ? ' disabled' : '';
    const label = zugeordnet ? p.name : `${p.name} (Leistung nicht zugeordnet)`;
    return `<option value="${escapeHtml(idStr)}"${selected}${disabled}>${escapeHtml(label)}</option>`;
  }).join('');
}

function formularHtml(req, team, leistungen, serviceMitarbeiter) {
  const { escapeHtml } = ctx;
  const opt = (wert, text, gewaehlt) =>
    `<option value="${escapeHtml(String(wert))}"${String(wert) === String(gewaehlt) ? ' selected' : ''}>${escapeHtml(text)}</option>`;

  const therapeuten = therapeutenOptionenHtml(team, req.service_id, req.employee_id, serviceMitarbeiter, escapeHtml);
  // Steht die Leistung der Anfrage nicht in der Liste (geloescht, oder einem anderen
  // Standort zugeordnet), faellt das <select> auf "" zurueck. `aenderungenSammeln`
  // haelt das fuer eine Aenderung und wuerde die Leistung beim Bestaetigen loeschen,
  // ohne dass jemand das Feld angefasst hat. Deshalb hier ergaenzen statt verlieren —
  // der Titel kommt aus dem Join in /booking-request/list.
  const bekannt = leistungen.some(s => s.id === req.service_id);
  const liste = (!bekannt && req.service_id)
    ? [{ id: req.service_id, title: req.services?.title || 'Zugeordnete Leistung',
         duration_minutes: req.services?.duration_minutes }, ...leistungen]
    : leistungen;

  const dienste = liste.map(s =>
    opt(s.id, s.duration_minutes ? `${s.title} (${s.duration_minutes} Min)` : s.title, req.service_id)).join('');

  // Sitzungszahl: `verordnung_sitzungen` steuert die Serie (siehe
  // api-backend/booking/from-request.js), `session_count` ist der Wunsch aus dem
  // Formular. Ein Feld für beide — zwei Zahlen nebeneinander erklärt hier niemand.
  const sitzungen = Number(req.verordnung_sitzungen || req.session_count) || 1;

  return `
    <div id="anfBearbeitenFehler" hidden
         style="background:var(--danger-bg,#fee2e2);color:var(--danger,#b91c1c);
                border-radius:8px;padding:10px 12px;margin-bottom:12px;font-size:13px;line-height:1.45"></div>

    <div id="anfTerminPickerHost"></div>

    <div id="anfKontrollVorlage" hidden>
      <div class="tpk-inline-controls">
        ${zeitwunschAus(req.notizen) ? `
        <div id="anfZeitwunsch" class="tpk-wunsch-box">
          <strong>Wunsch des Patienten</strong>
          ${escapeHtml(zeitwunschAus(req.notizen)).replace(/\n/g, '<br>')}
        </div>` : ''}

        <div>
          <label class="form-label" for="anfEmp">Therapeut</label>
          <select id="anfEmp" class="form-input" style="width:100%">
            <option value="">— Therapeuten wählen —</option>
            ${therapeuten}
          </select>
        </div>

        <div>
          <label class="form-label" for="anfLeistung">Leistung</label>
          <select id="anfLeistung" class="form-input" style="width:100%">
            <option value="">— keine Leistung —</option>
            ${dienste}
          </select>
        </div>

        <div class="tpk-inline-pair">
          <div>
            <label class="form-label" for="anfDatum">Datum</label>
            <input id="anfDatum" class="form-input" type="date" style="width:100%"
                   value="${escapeHtml(datumFuerFeld(req.preferred_date))}">
          </div>
          <div>
            <label class="form-label" for="anfZeit">Uhrzeit</label>
            <input id="anfZeit" class="form-input" type="time" style="width:100%"
                   value="${escapeHtml(zeitFuerFeld(req.preferred_time))}">
          </div>
        </div>

        <div id="anfPruefHinweis" hidden role="status" style="font-size:13px;line-height:1.45;font-weight:500"></div>
        <div id="anfWunschHinweis" hidden role="status" style="font-size:13px;line-height:1.45;font-weight:500;color:var(--warning, #b45309)"></div>

        <div>
          <label class="form-label" for="anfSitzungen">${fb('Sitzungen')}</label>
          <input id="anfSitzungen" class="form-input" type="number" min="1" max="99" step="1"
                 style="width:100%" value="${sitzungen}">
        </div>

        <div id="anfSerie" hidden style="padding-top:10px;border-top:1px solid var(--border)"></div>
      </div>
    </div>

    <div style="margin-top:14px;">
      <label class="form-label" for="anfNotiz">Interne Notiz / Zeitwunsch</label>
      <textarea id="anfNotiz" class="form-input" rows="2" maxlength="500" style="width:100%;resize:vertical">${escapeHtml(req.notizen || '')}</textarea>
    </div>

    <div style="margin-top:12px;padding-top:12px;border-top:1px solid var(--border);display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap">
      <span style="font-size:12px;color:var(--text-sub)">Noch nicht buchen? Änderungen nur in der Anfrage speichern — es entsteht kein Termin und keine Mail.</span>
      <button type="button" id="anfNurSpeichernBtn" class="btn-secondary btn-sm">Nur Anfrage speichern</button>
    </div>
  `;
}

/**
 * Zeitwunsch aus der Notiz einer Widget-Anfrage („Zeit: Mo, Mi · Vormittag“, „Wie bald: …“).
 * Das Widget fragt kein Datum; die Praxis muss es hier festlegen und braucht den Wunsch dabei vor Augen.
 */
/**
 * Phase C6 (09.12.2026): Hat dieselbe Person noch eine weitere offene Anfrage in der Liste? Gleich = gleiche
 * Patientenakte oder gleicher Vor-/Nachname + Geburtsdatum (Groß-/Kleinschreibung und Leerraum egal). Nur Hinweis
 * für die Praxis — nichts wird blockiert, die öffentliche Anfrage verrät nichts (kein Orakel).
 * @param {{ id: string, status?: string, patient_id?: string|null, patients?: { vorname?: string, nachname?: string, geburtsdatum?: string }|null }} anfrage
 * @param {Array<typeof anfrage>} alle
 */
export function istDoppelteAnfrage(anfrage, alle) {
  if (anfrage?.status !== 'pending') return false;
  const norm = (v) => String(v ?? '').toLowerCase().replace(/\s+/g, ' ').trim();
  const schluessel = (a) => {
    const p = a?.patients;
    return p && norm(p.vorname) && norm(p.nachname) && p.geburtsdatum ? `${norm(p.vorname)}|${norm(p.nachname)}|${p.geburtsdatum}` : null;
  };
  const k = schluessel(anfrage);
  return (alle || []).some((b) => b?.id !== anfrage.id && b?.status === 'pending'
    && ((anfrage.patient_id && b.patient_id === anfrage.patient_id) || (k && schluessel(b) === k)));
}

export function zeitwunschAus(notizen) {
  return String(notizen || '').split('\n')
    .filter((z) => /^(Zeit|Wie bald|Erreichbarkeit):/.test(z))
    .join('\n');
}

/** Nur die tatsächlich geänderten Felder einsammeln. */
function aenderungenSammeln(req) {
  const wert = id => document.getElementById(id)?.value ?? '';
  const koerper = {};

  const datum = wert('anfDatum');
  if (datum !== datumFuerFeld(req.preferred_date)) koerper.preferred_date = datum;

  const zeit = wert('anfZeit');
  if (zeit !== zeitFuerFeld(req.preferred_time)) koerper.preferred_time = zeit;

  const leistung = wert('anfLeistung');
  if (leistung !== (req.service_id || '')) koerper.service_id = leistung || null;

  const sitzungen = Number(wert('anfSitzungen'));
  if (sitzungen !== (Number(req.verordnung_sitzungen || req.session_count) || 1)) {
    koerper.session_count = sitzungen;
    // Beide Spalten mitziehen: die Serie hängt an `verordnung_sitzungen`, die
    // Kartenansicht zeigt `session_count`. Nur eine zu ändern liesse die
    // Übersicht eine andere Zahl anzeigen als der Kalender hergibt.
    koerper.verordnung_sitzungen = sitzungen;
  }

  const notiz = wert('anfNotiz').trim();
  if (notiz !== String(req.notizen || '').trim()) koerper.notizen = notiz || null;

  return koerper;
}

/** Meldung im Dialog stehen lassen, statt ihn zu schliessen. */
function fehlerZeigen(text) {
  const box = document.getElementById('anfBearbeitenFehler');
  if (!box) return;
  box.textContent = text;
  box.hidden = false;
  box.scrollIntoView({ block: 'nearest' });
}

/** Meldet das Mailergebnis ehrlich und öffnet bei Bedarf den Kopierdialog (A2). */
function meldeMailNachAktion(json, basisText, basisTyp = 'success') {
  const { showToast } = ctx;
  const st = json?.mail_status;
  if (st === 'angenommen') {
    showToast(`${basisText} — E-Mail: ${mailStatusText('angenommen')}`, basisTyp);
    return;
  }
  if (st === 'nicht_gesendet') {
    showToast(`${basisText} — E-Mail: ${mailStatusText('nicht_gesendet')}`, 'error');
    globalThis.mailEntwurfOeffnen?.(json.mailEntwurf, globalThis, { status: 'nicht_gesendet', hinweis: json.mail_hinweis });
    return;
  }
  if (st === 'unklar') {
    showToast(`${basisText} — E-Mail: ${mailStatusText('unklar')} (bitte Postausgang prüfen)`, 'info');
    globalThis.mailEntwurfOeffnen?.(json.mailEntwurf, globalThis, { status: 'unklar', hinweis: json.mail_hinweis });
    return;
  }
  if (st === 'nicht_eingerichtet') {
    if (globalThis.mailEntwurfOeffnen?.(json.mailEntwurf, globalThis, { status: 'nicht_eingerichtet', hinweis: json.mail_hinweis })) {
      showToast(`${basisText} — E-Mail: ${mailStatusText('nicht_eingerichtet')} (Entwurf geöffnet)`, 'info');
      return;
    }
    showToast(basisText, basisTyp);
    return;
  }
  if (json?.mailEntwurf && globalThis.mailEntwurfOeffnen?.(json.mailEntwurf)) {
    showToast(`${basisText} — Mail-Entwurf geöffnet (bitte dort senden).`, 'info');
    return;
  }
  showToast(basisText, basisTyp);
}

/** Rückmeldung nach dem Anlegen — eine Serie kann teilweise durchgehen. */
function ergebnisMelden(json) {
  const { showToast } = ctx;
  // Weiche Konflikte (z. B. Zertifikat fehlt, Urlaub, Pause) blockieren den Inhaber nicht,
  // er soll sie aber sehen.
  if (Array.isArray(json.warnungen) && json.warnungen.length) {
    showToast(`Termin angelegt — bitte beachten: ${json.warnungen.join(' · ')}`, 'info');
  }
  let basisText = 'Termin bestätigt ✓';
  let basisTyp = 'success';
  if (json.serie_ausdruecklich) {
    // Folgetermine kamen aus der Maske: genau melden, was angelegt wurde und was nicht.
    const angelegt = json.sessions_created || 1;
    const datumKurz = (/** @type {string} */ iso) => iso.slice(8, 10) + '.' + iso.slice(5, 7) + '.';
    if (json.folge_konflikte?.length) {
      const liste = json.folge_konflikte.map((/** @type {any} */ k) => `${datumKurz(k.date)} ${k.time} (${k.grund})`).join('; ');
      basisText = `${angelegt} Termin(e) angelegt. Nicht angelegt: ${liste}`;
      basisTyp = 'info';
    } else if (angelegt < (json.sessions_total || 1)) {
      basisText = `${angelegt} von ${json.sessions_total} Terminen angelegt — die übrigen bitte später planen.`;
      basisTyp = 'info';
    } else {
      basisText = angelegt > 1 ? `Alle ${angelegt} Termine der Serie wurden angelegt ✓` : 'Termin bestätigt ✓';
    }
  } else if (json.sessions_total > 1) {
    if (json.needs_manual_scheduling) {
      basisText = `1. Termin bestätigt ✓ — ${json.sessions_total - 1} weitere Termine bitte manuell als Serie planen (Frequenz erfordert mehrere Wochentage).`;
      basisTyp = 'info';
    } else if (json.sessions_conflicts > 0) {
      basisText = `${json.sessions_created} von ${json.sessions_total} Terminen angelegt — ${json.sessions_conflicts} Termin(e) waren belegt und müssen manuell geplant werden.`;
      basisTyp = 'info';
    } else {
      basisText = `Alle ${json.sessions_total} Termine der Serie wurden angelegt ✓`;
    }
  }
  meldeMailNachAktion(json, basisText, basisTyp);
}

/**
 * Öffnet die Maske. `req` ist ein Datensatz aus `/booking-request/list`.
 * `vorgabe`: Zeit, die auf der Seite „Termin-Anfragen" schon gewählt wurde. Sie wird nur in die
 * Felder eingetragen; `req` bleibt der Stand des Servers, sonst fände `aenderungenSammeln` keinen
 * Unterschied und Datum/Uhrzeit gingen beim Bestätigen nicht mit.
 * @param {object} req
 * @param {{ datum: string, zeit: string } | null} [vorgabe]
 */
export async function oeffneAnfrageBearbeiten(req, vorgabe = null) {
  const { API, showHtmlModal, showToast, getSession, getProfile, onFertig } = ctx;
  const ownerId = getProfile()?.id;
  if (!ownerId || !req) return;
  /** @type {ReturnType<typeof starteSerieAuswahl> | null} */
  let serie = null;

  let stamm;
  try {
    stamm = await stammdatenLaden(ownerId);
  } catch {
    showToast('Therapeuten und Leistungen konnten nicht geladen werden.', 'error');
    return;
  }

  const modalBox = document.querySelector('#htmlModal .modal');
  modalBox?.classList.add('modal--termin-picker');
  const entferneModalBreite = () => modalBox?.classList.remove('modal--termin-picker');

  showHtmlModal({
    title: 'Anfrage bearbeiten und bestätigen',
    confirmText: 'Termin bestätigen',
    html: formularHtml(req, stamm.team, stamm.leistungen, stamm.serviceMitarbeiter),
    afterRender: () => {
      document.getElementById('htmlModalCancel')?.addEventListener('click', entferneModalBreite, { once: true });
      document.querySelector('#htmlModal .modal-close')?.addEventListener('click', entferneModalBreite, { once: true });
      document.getElementById('anfLeistung')?.addEventListener('change', (ev) => {
        const empEl = /** @type {HTMLSelectElement | null} */ (document.getElementById('anfEmp'));
        const sid = /** @type {HTMLSelectElement} */ (ev.target)?.value || '';
        if (empEl) empEl.innerHTML = therapeutenOptionenHtml(stamm.team, sid, empEl.value, stamm.serviceMitarbeiter, ctx.escapeHtml);
      });

      const host = document.getElementById('anfTerminPickerHost');
      const vorlage = document.getElementById('anfKontrollVorlage');
      if (host && vorlage) {
        const patientTitel = [
          req.patients?.vorname || req.vorname || req.first_name,
          req.patients?.nachname || req.nachname || req.last_name,
        ].filter(Boolean).join(' ') || req.customer_name || 'Patientenanfrage';
        const initialDate = vorgabe?.datum || datumFuerFeld(req.preferred_date) || naechsterWunschtag(heuteBerlinIso(), req.notizen);
        const datumInitEl = /** @type {HTMLInputElement | null} */ (document.getElementById('anfDatum'));
        if (datumInitEl && (vorgabe || !datumInitEl.value) && initialDate) datumInitEl.value = initialDate;
        const zeitInitEl = /** @type {HTMLInputElement | null} */ (document.getElementById('anfZeit'));
        if (zeitInitEl && vorgabe?.zeit) zeitInitEl.value = vorgabe.zeit;
        const initialTime = vorgabe?.zeit || zeitFuerFeld(req.preferred_time) || null;
        const initDt = parseDatumIso(initialDate);

        const gewaehlteDauer = () => {
          const sid = /** @type {HTMLSelectElement | null} */ (document.getElementById('anfLeistung'))?.value;
          const srv = stamm.leistungen.find(s => String(s.id) === String(sid));
          return Number(srv?.duration_minutes || req.services?.duration_minutes) || 30;
        };

        // Der Picker setzt Datum/Zeit per .value — das löst kein `change` aus. Dieser Hook wird
        // weiter unten belegt und hält Live-Hinweis und Folgetermine aktuell.
        let nachTerminWahl = () => {};

        const karte = erstelleTerminPickerKarte(host, {
          compact: true,
          initialYear: initDt?.getFullYear(),
          initialMonth: initDt?.getMonth(),
          selectedDate: initialDate,
          selectedSlot: initialTime,
          slotsHint: 'Klick auf eine Uhrzeit übernimmt den Terminvorschlag. Jede andere Uhrzeit können Sie auch direkt in das Feld Uhrzeit eintragen.',
          emptySlotsText: 'Keine freien Zeiten an diesem Tag.',
          context: {
            showMonogram: true,
            kicker: patientTitel,
            subtitle: 'Terminanfrage',
            meta: [{ icon: 'clock', text: formatDauer(gewaehlteDauer()) || '30 Min.' }],
          },
          onMonthChange: async (y, m) => { await ladeMonatsTage(y, m); },
          onDateSelect: async (iso) => {
            const datumEl = /** @type {HTMLInputElement | null} */ (document.getElementById('anfDatum'));
            if (datumEl) datumEl.value = iso;
            nachTerminWahl();
            await ladeFreieSlots(iso);
          },
          onSlotSelect: (slot, iso) => {
            const datumEl = /** @type {HTMLInputElement | null} */ (document.getElementById('anfDatum'));
            const zeitEl = /** @type {HTMLInputElement | null} */ (document.getElementById('anfZeit'));
            if (datumEl && iso) datumEl.value = iso;
            if (zeitEl) zeitEl.value = slot.value;
            nachTerminWahl();
          },
        });

        while (vorlage.firstChild) karte.infoExtraEl.appendChild(vorlage.firstChild);
        vorlage.remove();

        const aktualisiereKontext = () => {
          karte.setContext({
            showMonogram: true,
            kicker: patientTitel,
            subtitle: 'Terminanfrage',
            meta: [{ icon: 'clock', text: formatDauer(gewaehlteDauer()) || '30 Min.' }],
          });
        };

        const ladeMonatsTage = async (year, month0) => {
          const empId = /** @type {HTMLSelectElement | null} */ (document.getElementById('anfEmp'))?.value || ownerId;
          const tageImMonat = new Date(year, month0 + 1, 0).getDate();
          const von = `${year}-${String(month0 + 1).padStart(2, '0')}-01`;
          const bis = `${year}-${String(month0 + 1).padStart(2, '0')}-${String(tageImMonat).padStart(2, '0')}`;
          try {
            const [{ data: wh }, { data: cd }] = await Promise.all([
              ctx.supabase.from('working_hours').select('day_of_week,is_active').eq('user_id', empId),
              ctx.supabase.from('custom_days').select('date,type,start_time,end_time').eq('owner_id', ownerId).gte('date', von).lte('date', bis),
            ]);
            const openDow = new Set((wh || []).filter(w => w.is_active).map(w => w.day_of_week));
            const fallbackOpen = openDow.size > 0 ? openDow : new Set([1, 2, 3, 4, 5]);
            const closedSet = new Set((cd || []).filter(c => !c.start_time && !c.end_time && (c.type === 'closed' || c.type === 'holiday')).map(c => c.date));
            const frei = [];
            for (let d = 1; d <= tageImMonat; d++) {
              const dt = new Date(year, month0, d);
              const iso = datumIso(dt);
              if (fallbackOpen.has(dt.getDay()) && !closedSet.has(iso)) frei.push(iso);
            }
            karte.setAvailableDates(frei);
          } catch {
            karte.setAvailableDates(null);
          }
        };

        const ladeFreieSlots = async (iso) => {
          const empId = /** @type {HTMLSelectElement | null} */ (document.getElementById('anfEmp'))?.value;
          if (!empId) {
            karte.setSlots([], { emptyText: 'Bitte zuerst einen Therapeuten wählen.' });
            return;
          }
          karte.setLoading(true);
          try {
            const serviceId = /** @type {HTMLSelectElement | null} */ (document.getElementById('anfLeistung'))?.value || undefined;
            const res = await fetch(`${API}/booking/get-slots`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ userId: empId, date: iso, duration: gewaehlteDauer(), serviceId }),
            });
            if (!res.ok) {
              karte.setSlots([], { emptyText: 'Freie Zeiten konnten nicht geladen werden.' });
              return;
            }
            const json = await res.json().catch(() => ({}));
            const slots = (json.slots || []).map((t) => ({ value: String(t), label: String(t) }));
            karte.setSlots(slots, { emptyText: 'Keine freien Zeiten an diesem Tag.' });
          } catch {
            karte.setSlots([], { emptyText: 'Freie Zeiten konnten nicht geladen werden.' });
          }
        };

        document.getElementById('anfEmp')?.addEventListener('change', async () => {
          const { year, month } = karte.getMonth();
          await ladeMonatsTage(year, month);
          const sel = karte.getSelectedDate();
          if (sel) await ladeFreieSlots(sel);
        });
        document.getElementById('anfLeistung')?.addEventListener('change', async () => {
          aktualisiereKontext();
          const sel = karte.getSelectedDate();
          if (sel) await ladeFreieSlots(sel);
        });
        document.getElementById('anfDatum')?.addEventListener('change', async (ev) => {
          const v = /** @type {HTMLInputElement} */ (ev.target).value;
          if (parseDatumIso(v)) {
            karte.selectDate(v, false);
            await ladeFreieSlots(v);
          }
        });
        document.getElementById('anfZeit')?.addEventListener('change', (ev) => {
          karte.setSelectedSlot(/** @type {HTMLInputElement} */ (ev.target).value || null);
        });

        // Live-Hinweis zur gewählten Zeit (gleiche Prüfung wie beim Bestätigen).
        const pruefung = starteAnfragePruefung({
          host: /** @type {HTMLElement} */ (document.getElementById('anfPruefHinweis')),
          felder: () => ({
            empId: /** @type {HTMLSelectElement | null} */ (document.getElementById('anfEmp'))?.value || '',
            datum: /** @type {HTMLInputElement | null} */ (document.getElementById('anfDatum'))?.value || '',
            zeit: /** @type {HTMLInputElement | null} */ (document.getElementById('anfZeit'))?.value || '',
            serviceId: /** @type {HTMLSelectElement | null} */ (document.getElementById('anfLeistung'))?.value || '',
            dauer: gewaehlteDauer(),
          }),
          api: API,
          getToken: async () => (await getSession())?.access_token,
        });
        for (const id of ['anfEmp', 'anfLeistung', 'anfDatum', 'anfZeit']) {
          document.getElementById(id)?.addEventListener('change', pruefung.spaeter);
        }
        pruefung.pruefen();

        // Folgetermine: Vorschlag aus den Wunschtagen, abwähl-/änderbar, mit Prüfung je Zeile.
        const wertVon = (/** @type {string} */ id) => /** @type {HTMLInputElement | null} */ (document.getElementById(id))?.value || '';
        serie = starteSerieAuswahl({
          host: /** @type {HTMLElement} */ (document.getElementById('anfSerie')),
          req,
          felder: () => ({
            empId: wertVon('anfEmp'), datum: wertVon('anfDatum'), zeit: wertVon('anfZeit'),
            serviceId: wertVon('anfLeistung'), dauer: gewaehlteDauer(), sitzungen: Number(wertVon('anfSitzungen')) || 1,
          }),
          api: API,
          getToken: async () => (await getSession())?.access_token,
        });
        serie.vorschlagen();
        // Weicht die Uhrzeit von der Wunsch-Tageszeit ab, nur warnen — die Praxis entscheidet.
        const wunschZeit = tageszeitAus(req.notizen);
        const wunschZeigen = () => {
          const el = /** @type {HTMLElement | null} */ (document.getElementById('anfWunschHinweis'));
          if (!el) return;
          const t = zeitwunschHinweis(wertVon('anfZeit'), wunschZeit);
          el.textContent = t ? `${t} — gewählte Uhrzeit ${wertVon('anfZeit')} liegt außerhalb.` : '';
          el.hidden = !t;
        };
        wunschZeigen();
        let serieTimer;
        const serieSpaeter = () => { clearTimeout(serieTimer); serieTimer = setTimeout(() => serie?.aktualisieren(), 250); };
        nachTerminWahl = () => { pruefung.spaeter(); wunschZeigen(); serieSpaeter(); };
        document.getElementById('anfZeit')?.addEventListener('change', wunschZeigen);
        for (const id of ['anfSitzungen', 'anfDatum', 'anfZeit', 'anfEmp', 'anfLeistung']) {
          document.getElementById(id)?.addEventListener('change', serieSpaeter);
        }

        const { year, month } = karte.getMonth();
        ladeMonatsTage(year, month);
        if (initialDate) ladeFreieSlots(initialDate);
      }

      const saveBtn = document.getElementById('anfNurSpeichernBtn');
      if (!saveBtn) return;
      saveBtn.addEventListener('click', async () => {
        const sitzungen = Number(document.getElementById('anfSitzungen')?.value);
        if (!Number.isInteger(sitzungen) || sitzungen < 1 || sitzungen > 99) {
          fehlerZeigen(fb('Sitzungszahl muss zwischen 1 und 99 liegen.'));
          return;
        }
        const empId = document.getElementById('anfEmp')?.value || null;
        const koerper = {
          request_id: req.id,
          owner_id: ownerId,
          ...aenderungenSammeln(req),
        };
        if ((empId || '') !== (req.employee_id || '')) koerper.employee_id = empId;

        saveBtn.disabled = true;
        saveBtn.textContent = 'Speichert…';
        try {
          const session = await getSession();
          const r = await fetch(`${API}/booking-request/update`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session?.access_token}` },
            body: JSON.stringify(koerper),
          });
          const json = await r.json().catch(() => ({}));
          if (!r.ok) {
            fehlerZeigen(json.error || 'Speichern fehlgeschlagen.');
            return;
          }
          showToast('Anfrage aktualisiert ✓', 'success');
          entferneModalBreite();
          globalThis.closeHtmlModal?.();
          onFertig?.();
        } catch (e) {
          fehlerZeigen(e.message || 'Speichern fehlgeschlagen.');
        } finally {
          saveBtn.disabled = false;
          saveBtn.textContent = 'Nur Anfrage speichern';
        }
      });
    },
    onConfirm: async () => {
      const empId = document.getElementById('anfEmp')?.value;
      if (!empId) { fehlerZeigen('Bitte einen Therapeuten wählen.'); return false; }

      const datum = document.getElementById('anfDatum')?.value;
      const zeit = document.getElementById('anfZeit')?.value;
      // Ohne Wunschzeit legt der Server den Termin auf „jetzt". Beim Bestätigen
      // aus dieser Maske ist das nie gewollt, also hier verlangen.
      if (!datum || !zeit) { fehlerZeigen('Bitte Datum und Uhrzeit angeben.'); return false; }

      const sitzungen = Number(document.getElementById('anfSitzungen')?.value);
      if (!Number.isInteger(sitzungen) || sitzungen < 1 || sitzungen > 99) {
        fehlerZeigen(fb('Sitzungszahl muss zwischen 1 und 99 liegen.')); return false;
      }

      const leistungId = /** @type {HTMLSelectElement | null} */ (document.getElementById('anfLeistung'))?.value;
      const gewaehlt = istErgo() ? stamm.leistungen.find((s) => String(s.id) === String(leistungId)) : null;
      const koerper = {
        ...(gewaehlt?.duration_minutes ? { dauer_minuten: gewaehlt.duration_minutes } : {}),
        request_id: req.id,
        owner_id: ownerId,
        employee_id: empId,
        ...aenderungenSammeln(req),
      };
      // Gewählte Folgetermine (leer = nur der erste Termin; fehlt das Feld, gilt die Frequenz-Automatik).
      const folge = serie?.sammle();
      if (folge) {
        if (folge.some(f => !/^\d{4}-\d{2}-\d{2}$/.test(f.date) || !f.time)) { fehlerZeigen('Bitte bei jedem gewählten Folgetermin Datum und Uhrzeit angeben.'); return false; }
        koerper.folgetermine = folge;
      }

      try {
        const session = await getSession();
        const r = await fetch(`${API}/booking-request/approve`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session?.access_token}` },
          body: JSON.stringify(koerper),
        });
        const json = await r.json().catch(() => ({}));
        if (!r.ok) {
          // 409 = Wunschtermin inzwischen belegt. Genau dafür bleibt die Maske
          // offen: eine andere Uhrzeit eintragen und erneut bestätigen.
          fehlerZeigen(json.error || 'Bestätigung fehlgeschlagen.');
          return false;
        }
        entferneModalBreite();
        ergebnisMelden(json);
        onFertig?.();
      } catch (e) {
        fehlerZeigen(e.message || 'Bestätigung fehlgeschlagen.');
        return false;
      }
    },
  });
}

/** Lädt nur die Liste; eine abgewiesene Sitzung wird höchstens einmal erneuert.
 * "Sitzung beendet" nur, wenn Supabase selbst die Sitzung ablehnt (module/api-sitzung.js, Live-Test 18.11.2026). */
export async function ladeAnfragenDaten({ auth, api, ownerId, status, fetchFn = fetch, supabase = null }) {
  const gelesen = await auth.getSession();
  let token = gelesen.error ? null : gelesen.data?.session?.access_token;
  // Ohne Session gibt es nichts zu erneuern. Niemals einen leeren Bearer senden.
  if (!token) throw new Error('Nicht angemeldet. Bitte melden Sie sich neu an.');
  for (let versuch = 0; versuch < 2; versuch++) {
    let antwort;
    try {
      antwort = await fetchFn(`${api}/booking-request/list?owner_id=${encodeURIComponent(ownerId)}&status=${encodeURIComponent(status)}`, { headers: { Authorization: `Bearer ${token}` } });
    } catch { throw new Error('Netzwerkfehler. Bitte Verbindung prüfen und erneut laden.'); }
    if (antwort.status === 401) {
      if (await sitzungBeendet(auth)) throw new Error(MELDUNG_SITZUNG_BEENDET);
      if (versuch) throw new Error('Der Server hat die Anmeldung nicht angenommen. Bitte Seite neu laden.');
      const erneuert = await auth.refreshSession();
      token = erneuert.error ? null : erneuert.data?.session?.access_token;
      if (!token) throw new Error(MELDUNG_SITZUNG_BEENDET);
      continue;
    }
    if (!antwort.ok) throw new Error('Serverfehler beim Laden der Anfragen. Bitte erneut versuchen.');
    const json = await antwort.json();
    if (!Array.isArray(json.requests)) throw new Error('Anfragen konnten nicht geladen werden.');
    return anfragenMitErgoDauer(supabase, ownerId, json.requests);
  }
}

/**
 * Sucht ab dem Wunschtag vorwärts nach freien Zeiten beim selben Therapeuten.
 * Bricht ab, sobald genug zusammen ist — nicht mehr Abfragen als nötig.
 */
export async function sucheAlternativTermine(req, empId, maxVorschlaege = 6, maxTage = 7) {
  const { API } = ctx;
  const start = req?.preferred_date ? new Date(req.preferred_date + 'T12:00:00') : new Date();
  const dauer = req?.services?.duration_minutes || 30;
  const gefunden = [];

  for (let i = 1; i <= maxTage && gefunden.length < maxVorschlaege; i++) {
    const tag = new Date(start.getTime() + i * 86400000);
    const datum = datumIso(tag);
    try {
      const r = await fetch(`${API}/booking/get-slots`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ userId: empId, date: datum, duration: dauer, serviceId: req?.service_id || null }),
      });
      const json = await r.json();
      for (const s of (json.slots || [])) {
        const zeit = (typeof s === 'string' ? s : s.time || s.start || '').substring(0, 5);
        if (!zeit) continue;
        gefunden.push({ date: datum, time: zeit, employee_id: empId });
        if (gefunden.length >= maxVorschlaege) break;
      }
    } catch {
      // Ein Tag ohne Antwort ist kein Grund abzubrechen — der nächste zählt.
    }
  }
  return gefunden;
}

/**
 * Ablehnen oder bis zu drei Alternativtermine anbieten (aus dashboard.js ausgelagert, A2).
 * @param {{ requestId: string, req: any, tl: Record<string, string> }} opt
 */
export async function oeffneAnfrageAblehnen({ requestId, req, tl, afterRender }) {
  const { API, showHtmlModal, showToast, getSession, getProfile, onFertig } = ctx;
  const ownerId = getProfile()?.id;
  const empId = req?.employee_id || ownerId;
  const hatEmail = Boolean(req?.patients?.email);

  showHtmlModal({
    title: tl.anfragen_ablehnen,
    confirmText: tl.anfragen_absage_senden,
    html: `
      <label style="display:block;font-size:13px;color:var(--text-sub);margin-bottom:6px">${tl.anfragen_decline_reason}</label>
      <div id="declineMailKiHost"></div>
      <textarea id="declineReasonInput" class="form-input" style="width:100%;height:70px;resize:vertical"></textarea>
      ${hatEmail ? `
        <label class="anfragen-alt-toggle" style="display:flex;align-items:center;gap:8px;margin-top:16px;font-size:14px;color:var(--text-main);cursor:pointer">
          <input type="checkbox" id="altAnbietenCb"> ${tl.anfragen_alt_anbieten}
        </label>
        <div id="altSlotsWrap" hidden style="margin-top:10px">
          <p style="font-size:12px;color:var(--text-sub);margin-bottom:8px">${tl.anfragen_alt_hint}</p>
          <div id="altSlotsList"></div>
        </div>`
        : `<p style="margin-top:14px;font-size:12px;color:var(--text-sub)">${tl.anfragen_alt_keine_mail}</p>`}
    `,
    afterRender: () => {
      const reasonEl = /** @type {HTMLTextAreaElement | null} */ (document.getElementById('declineReasonInput'));
      const kiHost = document.getElementById('declineMailKiHost');
      if (reasonEl && kiHost) {
        const prof = getProfile?.();
        mountMailKi({
          hostEl: kiHost,
          textEl: reasonEl,
          aktionen: ['verbessern', 'kuerzen'],
          contextId: `decline:${requestId}`,
          apiBase: `${API}/ai`,
          getToken: async () => (await getSession?.())?.access_token || null,
          isOwner: () => prof?.role === 'owner',
          getRole: () => prof?.role || 'employee',
        });
      }
      afterRender?.();
      const cb = document.getElementById('altAnbietenCb');
      const wrap = document.getElementById('altSlotsWrap');
      const list = document.getElementById('altSlotsList');
      if (!cb || !wrap || !list) return;
      let geladen = false;
      cb.addEventListener('change', async () => {
        wrap.hidden = !cb.checked;
        if (!cb.checked || geladen) return;
        geladen = true;
        list.innerHTML = '<div class="loading-spinner" style="margin:16px auto"></div>';
        const slots = await sucheAlternativTermine(req, empId);
        if (!slots.length) {
          list.innerHTML = `<p style="font-size:13px;color:var(--text-sub)">${tl.anfragen_alt_leer}</p>`;
          return;
        }
        list.innerHTML = slots.map((s, i) => {
          const datum = new Date(s.date + 'T12:00:00').toLocaleDateString('de-DE', { weekday: 'short', day: '2-digit', month: '2-digit' });
          return `<label style="display:flex;align-items:center;gap:8px;padding:6px 0;font-size:14px;color:var(--text-main);cursor:pointer">
            <input type="checkbox" class="alt-slot-cb" data-idx="${i}"> ${datum} · ${s.time} Uhr
          </label>`;
        }).join('');
        list.dataset.slots = JSON.stringify(slots);
        // Höchstens drei — mehr Auswahl hilft niemandem und macht die Mail unübersichtlich.
        list.querySelectorAll('.alt-slot-cb').forEach(box => {
          box.addEventListener('change', () => {
            const gewaehlt = list.querySelectorAll('.alt-slot-cb:checked').length;
            if (gewaehlt > 3) { box.checked = false; showToast(tl.anfragen_alt_max, 'info'); }
          });
        });
      });
    },
    onConfirm: async () => {
      const reason = document.getElementById('declineReasonInput')?.value?.trim() || '';
      const list = document.getElementById('altSlotsList');
      const alleSlots = list?.dataset.slots ? JSON.parse(list.dataset.slots) : [];
      const gewaehlt = Array.from(list?.querySelectorAll('.alt-slot-cb:checked') || [])
        .map(box => alleSlots[Number(box.dataset.idx)]).filter(Boolean);

      try {
        const session = await getSession();
        const token = session?.access_token;
        const gegenangebot = gewaehlt.length > 0;
        const r = await fetch(`${API}/booking-request/${gegenangebot ? 'offer' : 'decline'}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
          body: JSON.stringify(gegenangebot
            ? { request_id: requestId, owner_id: ownerId, reason, alternatives: gewaehlt }
            : { request_id: requestId, owner_id: ownerId, reason }),
        });
        const json = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(json.error || 'Fehler');
        meldeMailNachAktion(json, gegenangebot ? tl.anfragen_alt_gesendet : 'Anfrage abgelehnt', gegenangebot ? 'success' : 'info');
        onFertig?.();
      } catch (e) {
        showToast(e.message || 'Fehler beim Ablehnen', 'error');
        return false;
      }
    },
  });
}
