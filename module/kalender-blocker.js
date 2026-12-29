// @ts-check
/**
 * kalender-blocker.js — Kalendereinträge ohne Patient: Teamsitzung, Fahrtzeit, Verwaltung (Phase 2.2).
 *
 * Warum (28.12.2026): Zeit ohne Patient ließ sich nur als erfundener Termin sperren. `time_offs` gilt ganztags,
 * Sondertage praxisweit. Ein Blocker ist eine normale Zeile in `bookings` (`lead_id` leer, `status` confirmed),
 * damit die Datenbanksperre `no_overlapping_bookings` und die Online-Buchung ihn ohne Migration beachten.
 *
 * Erkennungsmerkmal ist der Code der Leistung (INTERN_…), NICHT `is_internal` allein: das tragen auch die
 * Blanko-Bonuspositionen BLANKO_PD/BLANKO_MA, und die werden abgerechnet.
 *
 * Zwei Trigger bestimmen, wie die Leistungen angelegt sind (db-ustasi 28.12.2026):
 *   · `booking_raum_automatisch` belegt sonst ungefragt einen Behandlungsraum oder lehnt ab, wenn keiner frei
 *     ist. Nur `is_online_meeting = true` nimmt eine Leistung davon aus; ein bewusst gewählter Raum gilt trotzdem.
 *   · Leistungen gehören zu einem Standort. Deshalb je Standort ein eigener Satz.
 * Auf (owner_id, code) liegt keine Eindeutigkeit. Die Id wird darum aus Praxis, Standort und Code berechnet:
 * legen zwei Personen gleichzeitig an, scheitert die zweite am Primärschlüssel (23505) und liest nach.
 *
 * Erste Verwendung: dashboard.js (`montiereKalenderBlocker`), Ausschlüsse in kalender-kontextmenue.js u. a.
 */
import { alsISODatum, alsDatetimeLocal, zeitpunktAusFeld } from './datum.js?v=20261001a';
import { terminTraegerListe } from './kalender-team.js?v=20261214e1';
import { anzeigeName } from './team-ansicht.js?v=20261209team1';
import { emit } from './signal.js?v=20260813';
import { klartext } from './fehler-klartext.js?v=20261225bt2';
import { loescheGeprueft } from './loeschen-geprueft.js?v=20261229e13';
import { ladeRaumliste } from './raum-auswahl.js?v=20261228bi1';
import { raeumeDesStandorts } from './raum-plan.js?v=20261120raum1';
import { BLOCKER_TYPEN, blockerTyp, istInternerBlocker, blockerTitel } from './kalender-blocker-regel.js?v=20261228bi1';

export { BLOCKER_TYPEN, blockerTyp, istInternerBlocker, blockerTitel };
/** @typedef {import('./kalender-blocker-regel.js').BlockerCode} BlockerCode */

export const TITEL_MAX = 80;
export const NOTIZ_MAX = 500;

/**
 * Feste Id der internen Leistung: gleiche Praxis, gleicher Standort, gleicher Code → gleiche Id.
 * Kein Geheimnis, nur Schutz vor Dubletten. Ohne `crypto.subtle`, weil es auf einer Box ohne HTTPS fehlt.
 * @param {string} ownerId @param {string | null} businessId @param {string} code
 */
export function blockerLeistungsId(ownerId, businessId, code) {
  const text = `praxura-intern|${ownerId}|${businessId || '-'}|${code}`;
  const hex = [0x9e3779b1, 0x85ebca77, 0xc2b2ae3d, 0x27d4eb2f].map((saat) => {
    let h = saat ^ text.length;
    for (let i = 0; i < text.length; i++) {
      h = Math.imul(h ^ text.charCodeAt(i), 0x01000193);
      h ^= h >>> 15;
    }
    h = Math.imul(h ^ (h >>> 16), 0x85ebca6b);
    h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
    return ((h ^ (h >>> 16)) >>> 0).toString(16).padStart(8, '0');
  }).join('');
  // Version 8 (frei belegbar), Variante 10xx.
  const variante = ((parseInt(hex[16], 16) & 3) | 8).toString(16);
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-8${hex.slice(13, 16)}-${variante}${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}

/** @type {Map<string, Promise<Map<BlockerCode, string>>>} */
const laufend = new Map();

/**
 * Legt die drei internen Leistungen des Standorts bei Bedarf an und liefert Code → Id. Mehrfachaufruf ist folgenlos.
 * Wirft bei Fehlern: ohne gelesenen Bestand darf nichts angelegt werden (sonst Dubletten).
 * @param {{ supabase: any, ownerId: string, userId: string, businessId: string | null }} p
 *   `userId` = angemeldetes Konto; RLS lässt Mitarbeitende nur mit eigener `user_id` anlegen.
 * @returns {Promise<Map<BlockerCode, string>>}
 */
export function stelleBlockerLeistungenSicher({ supabase, ownerId, userId, businessId }) {
  const schluessel = `${ownerId}|${businessId || ''}`;
  const schon = laufend.get(schluessel);
  if (schon) return schon;
  const lauf = anlegen({ supabase, ownerId, userId, businessId }).finally(() => laufend.delete(schluessel));
  laufend.set(schluessel, lauf);
  return lauf;
}

/** @param {{ supabase: any, ownerId: string, userId: string, businessId: string | null }} p */
async function anlegen({ supabase, ownerId, userId, businessId }) {
  if (!ownerId || !userId) throw new Error('Bitte erneut anmelden.');
  const lese = async () => {
    const { data, error } = await supabase.from('services')
      .select('id,code,business_id,is_internal,is_online_meeting,created_at')
      .eq('owner_id', ownerId).in('code', BLOCKER_TYPEN.map((/** @type {any} */ t) => t.code)).order('created_at', { ascending: true });
    if (error) throw error;
    return /** @type {any[]} */ (data || []).filter((s) => !businessId || !s.business_id || s.business_id === businessId);
  };
  const waehle = (/** @type {any[]} */ zeilen, /** @type {string} */ code) => {
    const passend = zeilen.filter((s) => s.code === code);
    const fest = blockerLeistungsId(ownerId, businessId, code);
    return passend.find((s) => s.id === fest) || passend[0] || null;
  };
  let zeilen = await lese();
  const fehlend = BLOCKER_TYPEN.filter((/** @type {any} */ t) => !waehle(zeilen, t.code));
  if (fehlend.length) {
    const { error } = await supabase.from('services').insert(fehlend.map((/** @type {any} */ t) => ({
      id: blockerLeistungsId(ownerId, businessId, t.code),
      owner_id: ownerId, user_id: userId, ...(businessId ? { business_id: businessId } : {}),
      title: t.leistung, code: t.code, price: '0', duration_minutes: t.dauer, color: t.farbe,
      is_internal: true, is_online_meeting: true,
      description: 'Automatisch angelegt für interne Kalendereinträge. Wird nicht abgerechnet.',
    })));
    if (error && error.code !== '23505') throw error;
    zeilen = await lese();
  }
  /** @type {Map<BlockerCode, string>} */
  const ids = new Map();
  for (const t of BLOCKER_TYPEN) {
    const s = waehle(zeilen, t.code);
    if (!s) throw new Error('Interne Kalendereinträge konnten nicht eingerichtet werden.');
    // Von Hand umgestellt? Ohne beide Merkmale würde sie öffentlich buchbar bzw. belegte sie einen Raum.
    if (s.is_internal !== true || s.is_online_meeting !== true) {
      const { error } = await supabase.from('services').update({ is_internal: true, is_online_meeting: true }).eq('id', s.id);
      if (error) throw error;
    }
    ids.set(t.code, s.id);
  }
  return ids;
}

/**
 * @typedef {{ code: string, titel: string, empId: string, datum: string, von: string, bis: string, raumId?: string, notiz?: string }} BlockerEingabe
 */

/**
 * Prüft die Maske. Liefert das erste Problem samt Feld oder `null`.
 * @param {BlockerEingabe} e
 * @returns {{ feld: string, text: string } | null}
 */
export function pruefeBlocker(e) {
  if (!blockerTyp(e.code)) return { feld: 'typ', text: 'Bitte die Art des Eintrags wählen.' };
  const titel = String(e.titel || '').trim();
  if (!titel) return { feld: 'titel', text: 'Bitte einen Titel eingeben.' };
  if (titel.length > TITEL_MAX) return { feld: 'titel', text: `Der Titel darf höchstens ${TITEL_MAX} Zeichen haben.` };
  if (!e.empId) return { feld: 'person', text: 'Bitte eine Person wählen.' };
  if (!/^\d{4}-\d{2}-\d{2}$/.test(e.datum || '')) return { feld: 'datum', text: 'Bitte ein Datum wählen.' };
  if (!/^\d{2}:\d{2}$/.test(e.von || '')) return { feld: 'von', text: 'Bitte den Beginn eingeben.' };
  if (!/^\d{2}:\d{2}$/.test(e.bis || '')) return { feld: 'bis', text: 'Bitte das Ende eingeben.' };
  if (e.bis <= e.von) return { feld: 'bis', text: 'Das Ende muss nach dem Beginn liegen.' };
  if (String(e.notiz || '').length > NOTIZ_MAX) return { feld: 'notiz', text: `Die Notiz darf höchstens ${NOTIZ_MAX} Zeichen haben.` };
  return null;
}

/**
 * Felder für `bookings`. Bewusst ohne Patient, Telefon, Verordnung, Zahlart und Hausbesuch: nichts davon darf
 * einen Blocker in Abrechnung, Erinnerung oder Patientenverlauf ziehen.
 * @param {BlockerEingabe} e
 * @param {{ serviceId: string, original?: { start_time?: string, end_time?: string } | null }} o
 */
export function blockerFelder(e, { serviceId, original = null }) {
  return {
    user_id: e.empId,
    service_id: serviceId,
    start_time: zeitpunktAusFeld(`${e.datum}T${e.von}`, original?.start_time),
    end_time: zeitpunktAusFeld(`${e.datum}T${e.bis}`, original?.end_time),
    customer_name: String(e.titel).trim(),
    notes: String(e.notiz || '').trim() || null,
    room_id: (blockerTyp(e.code)?.raum && e.raumId) || null,
  };
}

/** @param {any} error */
export function blockerFehlerText(error) {
  const m = String(error?.message || '');
  if (error?.code === '23P01' || /no_overlapping_bookings|exclusion constraint/i.test(m)) {
    return 'Diese Person hat in dieser Zeit schon einen Termin. Bitte eine andere Zeit wählen.';
  }
  if (/closed_days|Praxis geschlossen/i.test(m)) return 'Die Praxis ist an diesem Tag geschlossen. Bitte einen anderen Tag wählen.';
  if (m.includes('TRAEGER_KEIN_BEHANDLER')) return 'Für dieses Konto führt die Praxis keinen Kalender. Bitte eine andere Person wählen.';
  if (/Kein freier Raum/i.test(m)) return 'Der Raum ist in dieser Zeit belegt. Bitte einen anderen Raum oder „Kein Raum“ wählen.';
  if (m.includes('PRAXIS_NUR_LESEN')) return 'Die Praxis ist auf „Nur Lesen“ gestellt. Es wurde nichts gespeichert.';
  if (['40001', 'PT409'].includes(String(error?.code || ''))) return 'Der Kalender wird gerade geändert. Bitte noch einmal speichern.';
  return klartext(m) || 'Das hat nicht geklappt. Bitte noch einmal versuchen.';
}

/** @param {string} hhmm @param {number} min  Nie über Mitternacht hinaus. */
export function plusMinuten(hhmm, min) {
  const [h, m] = hhmm.split(':').map(Number);
  const t = Math.max(0, Math.min(23 * 60 + 55, h * 60 + m + min));
  return `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}`;
}

/** @param {string} von @param {string} bis */
const minutenZwischen = (von, bis) => {
  const [a, b] = [von, bis].map((s) => { const [h, m] = s.split(':').map(Number); return h * 60 + m; });
  return b - a;
};

/** Vorgabe für einen neuen Eintrag: heute die nächste halbe Stunde, sonst 09:00. @param {string} tag @param {Date} jetzt */
export function vorgabeBeginn(tag, jetzt) {
  if (tag !== alsISODatum(jetzt)) return '09:00';
  const halbe = Math.ceil((jetzt.getHours() * 60 + jetzt.getMinutes()) / 30) * 30;
  return halbe > 22 * 60 ? '22:00' : plusMinuten('00:00', halbe);
}

/** @param {unknown} s */
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => (
  { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c] || c));

const LADE_SPALTEN = 'id,user_id,business_id,lead_id,verordnung_id,start_time,end_time,customer_name,notes,room_id,status,services(title,code,is_internal)';

const MASKE = `<div class="modal kal-blocker" role="document">
  <div class="modal-header">
    <span class="modal-title" id="kbTitelzeile"></span>
    <button type="button" class="modal-close" data-kb="zu" aria-label="Schließen">✕</button>
  </div>
  <form class="modal-body" id="kbForm" novalidate>
    <fieldset class="kb-typen">
      <legend class="form-label">Art</legend>
      ${BLOCKER_TYPEN.map((/** @type {any} */ t) => `<label class="kb-typ"><input type="radio" name="kbTyp" value="${t.code}"><span>${esc(t.kurz)}</span></label>`).join('')}
    </fieldset>
    <div class="form-group">
      <label class="form-label" for="kbTitel">Titel</label>
      <input class="form-input" id="kbTitel" type="text" maxlength="${TITEL_MAX}" autocomplete="off" aria-describedby="kbHinweis">
      <p class="form-hint" id="kbHinweis">Sichtbar für das ganze Team. Bitte keine Patientennamen eintragen.</p>
    </div>
    <div class="form-group">
      <label class="form-label" for="kbPerson">Person</label>
      <select class="form-select" id="kbPerson"></select>
    </div>
    <div class="kb-zeiten">
      <div class="form-group"><label class="form-label" for="kbDatum">Datum</label><input class="form-input" id="kbDatum" type="date"></div>
      <div class="form-group"><label class="form-label" for="kbVon">Von</label><input class="form-input" id="kbVon" type="time" step="300"></div>
      <div class="form-group"><label class="form-label" for="kbBis">Bis</label><input class="form-input" id="kbBis" type="time" step="300"></div>
    </div>
    <div class="form-group" id="kbRaumGruppe" hidden>
      <label class="form-label" for="kbRaum">Raum (optional)</label>
      <select class="form-select" id="kbRaum"></select>
    </div>
    <div class="form-group">
      <label class="form-label" for="kbNotiz">Notiz (optional)</label>
      <textarea class="form-input" id="kbNotiz" rows="2" maxlength="${NOTIZ_MAX}"></textarea>
    </div>
    <p class="kb-fehler" id="kbFehler" role="alert" hidden></p>
  </form>
  <div class="modal-footer">
    <button type="button" class="btn-ghost kb-loeschen" data-kb="loeschen" hidden>Entfernen</button>
    <button type="button" class="btn-ghost" data-kb="zu">Abbrechen</button>
    <button type="submit" class="btn-primary" form="kbForm" id="kbSpeichern">Speichern</button>
  </div>
</div>`;

/** @type {null | { neu: (vorgabe?: { datum?: string, von?: string, empId?: string }) => void, bearbeiten: (b: any) => Promise<void> }} */
let instanz = null;

/**
 * Öffnet einen internen Eintrag in seiner eigenen Maske. `true` heißt: erledigt, der Aufrufer zeigt weder
 * Patientenpanel noch Terminmaske (dort hingen „Sitzung abschließen“, „Nicht erschienen“ und Ausfallrechnung).
 * @param {any} b
 */
export function oeffneAlsBlocker(b) {
  if (!instanz || !b?.id || !istInternerBlocker(b)) return false;
  void instanz.bearbeiten(b);
  return true;
}

/**
 * Einmal beim Start: Knopf in der Kalender-Werkzeugleiste und Maske.
 * @param {{
 *   supabase: any,
 *   getOwnerId: () => string,
 *   getUserId: () => string,
 *   getStandortId: () => string | null,
 *   getTeam: () => any[],
 *   getPerson: () => string,
 *   getTag: () => Date,
 *   toast: (text: string, art?: string) => void,
 *   frage: (o: object) => Promise<any>,
 * }} deps
 */
export function montiereKalenderBlocker(deps) {
  if (instanz) return instanz;
  const leiste = document.querySelector('#panel-calendar .cal-emp-leiste');
  if (!leiste) return null;

  const knopf = document.createElement('button');
  knopf.type = 'button';
  knopf.id = 'calBlockerBtn';
  knopf.className = 'btn-ghost btn-sm cal-blocker-btn';
  knopf.setAttribute('aria-haspopup', 'dialog');
  knopf.textContent = 'Blocker / Intern';
  // Neben „Abwesenheit eintragen“: in der Zeile darüber rutschte „+ Termin“ bei 1366 und 1440 px in eine eigene Zeile.
  leiste.querySelector('#calEmpChips')?.after(knopf);
  if (!knopf.isConnected) leiste.append(knopf);

  const modal = document.createElement('div');
  modal.className = 'modal-overlay';
  modal.id = 'kalenderBlockerModal';
  modal.hidden = true;
  modal.innerHTML = MASKE;
  // Vor #confirmModal: gleiche Ebene, die Rückfrage muss darüber liegen.
  const rueckfrage = document.getElementById('confirmModal');
  if (rueckfrage) rueckfrage.before(modal); else document.body.append(modal);

  const feld = (/** @type {string} */ id) => /** @type {any} */ (modal.querySelector(`#${id}`));
  const loeschKnopf = /** @type {HTMLButtonElement} */ (modal.querySelector('[data-kb="loeschen"]'));
  /** @type {any} */ let bestand = null;
  let beschaeftigt = false;
  let dauer = 60;
  let lauf = 0;

  const code = () => /** @type {HTMLInputElement | null} */ (modal.querySelector('[name="kbTyp"]:checked'))?.value || '';
  const standort = () => (bestand ? bestand.business_id || null : deps.getStandortId());
  const zeigeFehler = (/** @type {string} */ text, /** @type {string} */ id = '') => {
    feld('kbFehler').textContent = text;
    feld('kbFehler').hidden = !text;
    modal.querySelectorAll('[aria-invalid]').forEach((el) => el.removeAttribute('aria-invalid'));
    if (id && feld(id)) { feld(id).setAttribute('aria-invalid', 'true'); feld(id).focus(); }
  };
  const sperre = (/** @type {boolean} */ an) => {
    beschaeftigt = an;
    feld('kbSpeichern').disabled = an;
    feld('kbSpeichern').textContent = an ? 'Speichert …' : 'Speichern';
    loeschKnopf.disabled = an;
  };
  const schliessen = () => { if (!beschaeftigt) { lauf++; modal.hidden = true; } };

  const ladeRaeume = async (/** @type {string} */ gewaehlt) => {
    const meiner = lauf;
    const raeume = raeumeDesStandorts(await ladeRaumliste(deps.supabase, deps.getOwnerId()), standort())
      .filter((/** @type {any} */ r) => r.aktiv !== false || r.id === gewaehlt);
    if (meiner !== lauf) return;
    feld('kbRaum').innerHTML = '<option value="">Kein Raum</option>'
      + raeume.map((/** @type {any} */ r) => `<option value="${esc(r.id)}">${esc(r.name)}</option>`).join('');
    // Liste nicht ladbar: den gespeicherten Raum behalten, statt ihn beim Speichern still zu leeren.
    if (gewaehlt && !raeume.some((/** @type {any} */ r) => r.id === gewaehlt)) {
      feld('kbRaum').insertAdjacentHTML('beforeend', `<option value="${esc(gewaehlt)}">Bisheriger Raum</option>`);
    }
    feld('kbRaum').value = gewaehlt;
    zeigeRaum();
  };
  const zeigeRaum = () => { feld('kbRaumGruppe').hidden = !blockerTyp(code())?.raum || feld('kbRaum').options.length < 2; };

  /** @param {BlockerEingabe} e */
  const zeige = (e) => {
    lauf++;
    sperre(false);
    zeigeFehler('');
    feld('kbTitelzeile').textContent = bestand ? 'Internen Eintrag bearbeiten' : 'Interner Eintrag';
    loeschKnopf.hidden = !bestand;
    modal.querySelectorAll('[name="kbTyp"]').forEach((r) => { const el = /** @type {HTMLInputElement} */ (r); el.checked = el.value === e.code; });
    feld('kbTitel').value = e.titel;
    feld('kbPerson').innerHTML = `${e.empId ? '' : '<option value="">Bitte wählen</option>'}${terminTraegerListe(deps.getTeam(), e.empId || null)
      .map((/** @type {any} */ m) => `<option value="${esc(m.id)}">${esc(anzeigeName(m))}</option>`).join('')}`;
    feld('kbPerson').value = e.empId;
    feld('kbDatum').value = e.datum;
    feld('kbVon').value = e.von;
    feld('kbBis').value = e.bis;
    feld('kbNotiz').value = e.notiz || '';
    dauer = minutenZwischen(e.von, e.bis);
    feld('kbRaum').innerHTML = '<option value="">Kein Raum</option>';
    zeigeRaum();
    modal.hidden = false;
    void ladeRaeume(e.raumId || '');
  };

  /** @returns {BlockerEingabe} */
  const lese = () => ({
    code: code(), titel: feld('kbTitel').value, empId: feld('kbPerson').value, datum: feld('kbDatum').value,
    von: feld('kbVon').value, bis: feld('kbBis').value, raumId: feld('kbRaum').value, notiz: feld('kbNotiz').value,
  });

  const neu = (/** @type {{ datum?: string, von?: string, empId?: string }} */ vorgabe = {}) => {
    bestand = null;
    const typ = BLOCKER_TYPEN[0];
    const datum = vorgabe.datum || alsISODatum(deps.getTag());
    const von = vorgabe.von || vorgabeBeginn(datum, new Date());
    const person = vorgabe.empId || deps.getPerson();
    const waehlbar = terminTraegerListe(deps.getTeam());
    // Ohne eindeutige Person bleibt das Feld leer, wie bei neuen Terminen: nie still beim Falschen eintragen.
    const empId = waehlbar.some((/** @type {any} */ m) => m.id === person) ? person : waehlbar.length === 1 ? String(waehlbar[0].id) : '';
    zeige({ code: typ.code, titel: typ.titel, empId, datum, von, bis: plusMinuten(von, typ.dauer) });
  };

  const bearbeiten = async (/** @type {any} */ b) => {
    // Frisch laden: Tagesübersicht und Monat liefern weder Standort noch Raum.
    const { data, error } = await deps.supabase.from('bookings').select(LADE_SPALTEN)
      .eq('owner_id', deps.getOwnerId()).eq('id', b.id).maybeSingle();
    if (error || !data || data.status === 'cancelled') {
      deps.toast(error ? 'Eintrag konnte nicht geladen werden. Bitte noch einmal versuchen.' : 'Diesen Eintrag gibt es nicht mehr.', 'error');
      if (!error) emit('bookings:changed', { quelle: 'blocker' });
      return;
    }
    if (!istInternerBlocker(data)) { deps.toast('Dieser Termin gehört inzwischen zu einem Patienten. Bitte neu öffnen.', 'warning'); return; }
    bestand = data;
    const [datum, von] = alsDatetimeLocal(data.start_time).split('T');
    zeige({
      code: data.services.code, titel: blockerTitel(data), empId: data.user_id, datum, von,
      bis: alsDatetimeLocal(data.end_time).split('T')[1] || plusMinuten(von, 30), raumId: data.room_id || '', notiz: data.notes || '',
    });
  };

  const speichern = async () => {
    if (beschaeftigt) return;
    const eingabe = lese();
    const problem = pruefeBlocker(eingabe);
    if (problem) {
      zeigeFehler(problem.text, { titel: 'kbTitel', person: 'kbPerson', datum: 'kbDatum', von: 'kbVon', bis: 'kbBis', notiz: 'kbNotiz' }[problem.feld]);
      return;
    }
    zeigeFehler('');
    sperre(true);
    try {
      const ownerId = deps.getOwnerId(), businessId = standort();
      const ids = await stelleBlockerLeistungenSicher({ supabase: deps.supabase, ownerId, userId: deps.getUserId(), businessId });
      const felder = blockerFelder(eingabe, { serviceId: String(ids.get(/** @type {BlockerCode} */ (eingabe.code))), original: bestand });
      const { data, error } = bestand
        ? await deps.supabase.from('bookings').update(felder).eq('id', bestand.id).eq('owner_id', ownerId).is('lead_id', null).select('id')
        : await deps.supabase.from('bookings').insert({
          ...felder, owner_id: ownerId, ...(businessId ? { business_id: businessId } : {}), lead_id: null, status: 'confirmed',
        }).select('id');
      if (error) throw error;
      // RLS trifft ohne Recht still 0 Zeilen; ohne Zeile keine Erfolgsmeldung.
      if (!data?.length) throw new Error('Nicht gespeichert. Der Eintrag wurde inzwischen geändert oder entfernt.');
      sperre(false);
      const geaendert = !!bestand;
      schliessen();
      deps.toast(geaendert ? 'Eintrag geändert.' : 'Eintrag gespeichert.', 'success');
      emit('bookings:changed', { id: data[0].id, quelle: 'blocker' });
    } catch (e) {
      console.warn('[kalender-blocker]', e);
      sperre(false);
      zeigeFehler(blockerFehlerText(e));
    }
  };

  const entfernen = async () => {
    if (!bestand || beschaeftigt) return;
    const ziel = bestand;
    const ja = await deps.frage({
      title: 'Eintrag entfernen?', message: `„${blockerTitel(ziel)}“ wird aus dem Kalender entfernt. Die Zeit ist danach wieder frei.`,
      confirmText: 'Entfernen', cancelText: 'Behalten', variant: 'danger',
    });
    if (ja !== true || bestand !== ziel) return;
    sperre(true);
    let weg = false;
    try {
      // Löschen statt absagen: es gibt keinen Patienten, dem abgesagt würde, und kein „Abgesagt“ im Raster.
      weg = await loescheGeprueft(deps.supabase.from('bookings').delete()
        .eq('id', ziel.id).eq('owner_id', deps.getOwnerId()).is('lead_id', null).is('verordnung_id', null), deps.toast);
    } catch (e) {
      zeigeFehler(blockerFehlerText(e));
    } finally { sperre(false); }
    if (!weg) return;
    schliessen();
    deps.toast('Eintrag entfernt.', 'success');
    emit('bookings:changed', { id: ziel.id, quelle: 'blocker' });
  };

  knopf.addEventListener('click', () => neu());
  modal.addEventListener('click', (ev) => {
    const ziel = ev.target instanceof Element ? ev.target.closest('[data-kb]') : null;
    if (ziel?.getAttribute('data-kb') === 'zu') schliessen();
    if (ziel?.getAttribute('data-kb') === 'loeschen') void entfernen();
  });
  feld('kbForm').addEventListener('submit', (/** @type {Event} */ ev) => { ev.preventDefault(); void speichern(); });
  modal.querySelectorAll('[name="kbTyp"]').forEach((r) => r.addEventListener('change', () => {
    const typ = blockerTyp(code());
    if (!typ) return;
    const titel = feld('kbTitel');
    // Nur eine unveränderte Vorgabe ersetzen, nie eigenen Text.
    if (!titel.value.trim() || BLOCKER_TYPEN.some((/** @type {any} */ t) => t.titel === titel.value.trim())) titel.value = typ.titel;
    if (!bestand && feld('kbVon').value) { feld('kbBis').value = plusMinuten(feld('kbVon').value, typ.dauer); dauer = typ.dauer; }
    zeigeRaum();
  }));
  feld('kbVon').addEventListener('change', () => { if (feld('kbVon').value && dauer > 0) feld('kbBis').value = plusMinuten(feld('kbVon').value, dauer); });
  feld('kbBis').addEventListener('change', () => { if (feld('kbVon').value && feld('kbBis').value) dauer = minutenZwischen(feld('kbVon').value, feld('kbBis').value); });

  instanz = { neu, bearbeiten };
  return instanz;
}
