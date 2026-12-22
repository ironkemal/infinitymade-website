/**
 * warteliste-einbuchen.js — Warteliste-Patienten über die 3-Spalten-Terminkarte einbuchen.
 *
 * Aufbau (ohne Fotos, 24h):
 *   Links  : Wartelisten-Kontext (Patient, Priorität, Leistung, Wunsch-Tage & Zeitfenster, Therapeut)
 *   Mitte  : Monatskalender (verfügbare Tage des gewählten Therapeuten)
 *   Rechts : Freie 24h-Zeitslots (passende Slots im Wunsch-Zeitfenster markiert)
 */
'use strict';
import {
  erstelleTerminPickerKarte,
  heuteBerlinIso,
  datumIso,
  formatDauer,
} from './termin-picker-karte.js?v=20261127tpk1';
import { berlinZuIso } from './anfrage-pruefung.js?v=20261210b02';
import { beanspruche, machtWiederWartend } from './warteliste-nachruecker.js?v=20261212tc1';
import { istAmStandort } from './standort-plan-regel.js?v=20261104zeit';
import { istAbgelaufen, teamName } from './warteliste-zusatzfelder.js?v=20261209d1';
import { ladeFreieZeiten, morgenBerlin, tageAb } from './anfrage-slots.js?v=20261222hd1';
import { ladeStandortPlan } from './standort-plan-laden.js?v=20261209sr1';

/** @type {Record<number, string>} */
const PRIO_TEXT = { 1: 'Normal', 2: 'Hoch', 3: 'Dringend' };
const WOCHENTAG_KUERZEL = ['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa'];

/**
 * Prüft, ob eine Uhrzeit ('HH:MM') im gewünschten Zeitfenster des Wartelisten-Eintrags liegt.
 * @param {string} slotHHMM
 * @param {string | null | undefined} von
 * @param {string | null | undefined} bis
 * @returns {boolean}
 */
export function passtInWunschZeitfenster(slotHHMM, von, bis) {
  const s = String(slotHHMM || '').slice(0, 5);
  if (!/^\d{2}:\d{2}$/.test(s)) return false;
  const v = von ? String(von).slice(0, 5) : '';
  const b = bis ? String(bis).slice(0, 5) : '';
  if (!v || !b) return true;
  return s >= v && s <= b;
}

/**
 * Prüft, ob ein Wochentag (0=So..6=Sa) zu den bevorzugten Tagen passt.
 * @param {number} weekday
 * @param {string[] | null | undefined} preferredDays
 * @returns {boolean}
 */
export function passtZuWunschTag(weekday, preferredDays) {
  if (!Array.isArray(preferredDays) || preferredDays.length === 0) return true;
  const k = WOCHENTAG_KUERZEL[weekday];
  return Boolean(k && preferredDays.includes(k));
}

/**
 * Text für eine leere Zeitliste, wenn der Server einen Grund meldet (get-slots `reason`).
 * @param {string} reason
 * @returns {string}
 */
export function leerGrundText(reason) {
  if (reason === 'standort_plan') return 'An diesem Tag ist die Person laut Standortplan an einem anderen Standort.';
  if (reason === 'working_hours_inactive') return 'An diesem Tag arbeitet die Person nicht.';
  if (reason === 'business_closed_day' || reason === 'custom_day_closed') return 'Die Praxis ist an diesem Tag geschlossen.';
  return 'Keine freien Lücken an diesem Tag.';
}

/**
 * Kalendertage, an denen die Person laut Standortplan an einem anderen Standort arbeitet, fallen weg
 * (gleiche Regel wie get-slots: kein Planeintrag für den Tag = alle Standorte). Ohne Standort bleibt alles.
 * @param {string[]} tage ISO-Daten
 * @param {import('./standort-plan-regel.js').StandortPlanZeile[]} plan
 * @param {string} empId
 * @param {string | null} standortId
 * @returns {string[]}
 */
export function tageNachStandortPlan(tage, plan, empId, standortId) {
  if (!standortId || !Array.isArray(plan) || !plan.length) return tage;
  return tage.filter((iso) => istAmStandort(plan, empId, iso, standortId, [standortId]));
}

/**
 * Standort einer Leistung (services.business_id); null bei standortfreier Leistung oder Lesefehler.
 * @param {any} supabase
 * @param {string} serviceId
 * @returns {Promise<string | null>}
 */
export async function leseLeistungsStandort(supabase, serviceId) {
  try {
    const { data } = await supabase.from('services').select('business_id').eq('id', serviceId).maybeSingle();
    return data?.business_id || null;
  } catch {
    return null;
  }
}

/**
 * Freie Zeiten zum Wunsch, für die Kacheln der Seite „Warteliste". Gleiche Route, gleicher Standort und
 * gleiche Dauer wie im Dialog unten, damit keine Zeit angeboten wird, die dort nicht buchbar ist.
 * Ohne Wunsch-Behandler:in: die erste Person, der die Leistung zugeordnet ist.
 * @param {any} eintrag
 * @param {{ supabase: any, API: string, token: string | undefined, team: any[], fetchImpl?: typeof fetch, jetzt?: Date }} o
 * @returns {Promise<{ zeiten: Array<{ datum: string, zeit: string, passt: boolean }>, behandlerId: string, person: string }>}
 */
export async function freieZeitenFuerEintrag(eintrag, { supabase, API, token, team, fetchImpl, jetzt }) {
  if (!token) throw new Error('Sitzung abgelaufen');
  const behandler = team.filter((m) => m?.id && m.ist_behandler !== false && m.is_active !== false);
  let person = behandler.find((m) => m.id === eintrag.behandler_id);
  if (!person && !eintrag.behandler_id) {
    /** @type {string[]} */
    let zugeordnet = [];
    if (eintrag.service_id) {
      const { data, error } = await supabase.from('employee_services').select('employee_id').eq('service_id', eintrag.service_id);
      if (error) throw error;
      zugeordnet = (data || []).map((/** @type {any} */ z) => z.employee_id);
    }
    person = behandler.find((m) => zugeordnet.includes(m.id)) || (zugeordnet.length ? undefined : behandler[0]);
  }
  if (!person) return { zeiten: [], behandlerId: '', person: '' };
  const heute = heuteBerlinIso();
  const wochentage = (Array.isArray(eintrag.preferred_days) ? eintrag.preferred_days : []).map((k) => WOCHENTAG_KUERZEL.indexOf(k)).filter((n) => n >= 0);
  const zeiten = await ladeFreieZeiten({
    req: { employee_id: person.id, business_id: eintrag.business_id || eintrag.services?.business_id || null, services: { duration_minutes: dauerVon(eintrag) } },
    API, token, fehlerMelden: true, ...(fetchImpl ? { fetchImpl } : {}),
    tage: tageAb({ start: morgenBerlin(jetzt), wochentage, bis: istAbgelaufen(eintrag, heute) ? null : eintrag.gueltig_bis }),
    passt: (/** @type {string} */ z) => passtInWunschZeitfenster(z, eintrag.preferred_time_from, eintrag.preferred_time_to),
  });
  // Zeiten im Wunschfenster zuerst; sonst stünde ein früher, aber unpassender Tag vorn.
  return { zeiten: [...zeiten.filter((z) => z.passt), ...zeiten.filter((z) => !z.passt)], behandlerId: person.id, person: teamName(person) };
}

/** Phase D: gewünschte Dauer vor der Leistungsdauer. @param {any} eintrag @param {any} [service] */
const dauerVon = (eintrag, service) => Number(eintrag.dauer_min) || Number(eintrag.services?.duration_minutes) || Number(service?.duration_minutes) || 30;

/**
 * Öffnet den 3-Spalten-Einbuchungsdialog für einen Wartelisten-Eintrag.
 * @param {{
 *   eintrag: any,
 *   supabase: any,
 *   API: string,
 *   escapeHtml: (s: any) => string,
 *   showToast: (msg: string, type?: string) => void,
 *   showHtmlModal: (opts: any) => void,
 *   getSession: () => Promise<any>,
 *   getOwnerId: () => string | null,
 *   getProfile: () => any,
 *   getTeam: () => any[],
 *   getServices: () => any[],
 *   getBusinessId?: () => string | null,
 *   onFertig?: () => void | Promise<void>,
 *   vorgabe?: { datum: string, zeit: string, behandlerId?: string } | null,  Kachel der Seite „Warteliste"
 * }} opts
 */
export async function oeffneWartelisteEinbuchen(opts) {
  const {
    eintrag, supabase, API, escapeHtml, showToast, showHtmlModal,
    getSession, getOwnerId, getProfile, getTeam, getServices, getBusinessId, onFertig, vorgabe = null,
  } = opts;
  const ownerId = getOwnerId?.();
  if (!ownerId || !eintrag) return;

  const profil = getProfile?.();
  const teamRaw = Array.isArray(getTeam?.()) ? getTeam() : [];
  const team = teamRaw.length
    ? teamRaw.map(m => ({
      id: m.id,
      name: [m.owner_first_name, m.owner_last_name].filter(Boolean).join(' ')
        || m.business_name || m.full_name || m.email || 'Mitarbeiter',
    }))
    : (profil ? [{ id: profil.id, name: [profil.owner_first_name, profil.owner_last_name].filter(Boolean).join(' ') || profil.business_name || 'Praxis' }] : []);

  const services = Array.isArray(getServices?.()) ? getServices() : [];
  const service = services.find(s => String(s.id) === String(eintrag.service_id));
  // Phase D: benötigte Dauer aus dem Wunsch vor der Leistungsdauer.
  // Leistungsdauer aus dem Join zuerst: getServices() kennt Leistungen anderer Standorte nicht (sonst still 30 Min.).
  const dauerMin = dauerVon(eintrag, service);

  const l = eintrag.leads || {};
  const patientName = `${l.first_name || ''} ${l.last_name || ''}`.trim() || l.title || 'Patient';
  const serviceName = eintrag.services?.title || service?.title || 'Behandlung';
  const tageText = Array.isArray(eintrag.preferred_days) && eintrag.preferred_days.length
    ? eintrag.preferred_days.join(', ')
    : 'Alle Tage';
  const zeitText = (eintrag.preferred_time_from && eintrag.preferred_time_to)
    ? `${String(eintrag.preferred_time_from).slice(0, 5)} – ${String(eintrag.preferred_time_to).slice(0, 5)} Uhr`
    : 'Flexibel';
  const prioText = PRIO_TEXT[Number(eintrag.priority) || 1] || 'Normal';

  let gewaehltesDatum = vorgabe?.datum || heuteBerlinIso();
  /** Vorgewählte Uhrzeit; gilt erst, wenn der Server sie für den Tag noch als frei meldet. */
  let vorZeit = vorgabe?.zeit || null;
  /** @type {string | null} */
  let gewaehlteZeit = null;
  // Standort kommt aus dem Wunsch bzw. der Leistung, nicht aus der Kopfzeile: eine Leistung von
  // Standort A lässt sich an B nicht buchen (Trigger 0134). Ohne beides wählt der Server per Standortplan.
  let standortWunsch = eintrag.business_id || eintrag.services?.business_id || service?.business_id || null;
  // Die Leistung fehlt in getServices(), wenn sie zu einem anderen Standort als der Kopfzeile gehört. Dann
  // wählte der Server den Standardstandort und die DB lehnte ab (live belegt 09.12.2026). Standort direkt lesen.
  if (!standortWunsch && eintrag.service_id) standortWunsch = await leseLeistungsStandort(supabase, eintrag.service_id);
  /** Standort, für den die angezeigten Zeiten gelten (Antwort von get-slots). @type {string | null} */
  let slotStandort = null;

  const modalBox = document.querySelector('#htmlModal .modal');
  modalBox?.classList.add('modal--termin-picker');
  const entferneBreite = () => modalBox?.classList.remove('modal--termin-picker');

  // Phase D: gewünschte Behandler:in vorwählen, sonst die erste.
  const wunschPerson = eintrag.behandler_id || vorgabe?.behandlerId;
  const vorwahl = team.some(m => String(m.id) === String(wunschPerson)) ? String(wunschPerson) : String(team[0]?.id ?? '');
  const empOptions = team.map((m) =>
    `<option value="${escapeHtml(String(m.id))}"${String(m.id) === vorwahl ? ' selected' : ''}>${escapeHtml(m.name)}</option>`
  ).join('');

  showHtmlModal({
    title: 'Nachrücker einbuchen',
    confirmText: 'Termin einbuchen',
    html: `
      <div id="wlEinbuchenFehler" hidden
           style="background:var(--danger-bg,#fee2e2);color:var(--danger,#b91c1c);
                  border-radius:8px;padding:10px 12px;margin-bottom:12px;font-size:13px;"></div>
      <div id="wlEinbuchenPickerHost"></div>
      <div id="wlEinbuchenKontrollVorlage" hidden>
        <div class="tpk-inline-controls">
          <div class="tpk-wunsch-box">
            <strong>Wunschfenster (Priorität: ${escapeHtml(prioText)})</strong>
            ${escapeHtml(tageText)} · ${escapeHtml(zeitText)}
            ${eintrag.notes ? `<br>${escapeHtml(eintrag.notes)}` : ''}
          </div>
          <div>
            <label class="form-label" for="wlEinbuchenEmp">Therapeut</label>
            <select id="wlEinbuchenEmp" class="form-input" style="width:100%">${empOptions}</select>
          </div>
        </div>
      </div>
    `,
    afterRender: () => {
      document.getElementById('htmlModalCancel')?.addEventListener('click', entferneBreite, { once: true });
      document.querySelector('#htmlModal .modal-close')?.addEventListener('click', entferneBreite, { once: true });

      const host = document.getElementById('wlEinbuchenPickerHost');
      const vorlage = document.getElementById('wlEinbuchenKontrollVorlage');
      if (!host || !vorlage) return;

      const karte = erstelleTerminPickerKarte(host, {
        compact: true,
        selectedDate: gewaehltesDatum,
        initialYear: Number(gewaehltesDatum.slice(0, 4)),
        initialMonth: Number(gewaehltesDatum.slice(5, 7)) - 1,
        slotsHint: 'Passende Zeiten im Wunschfenster sind markiert.',
        emptySlotsText: 'Keine freien Lücken an diesem Tag.',
        context: {
          showMonogram: true,
          kicker: patientName,
          subtitle: `Warteliste · ${prioText}`,
          title: serviceName,
          meta: [{ icon: 'clock', text: formatDauer(dauerMin) || '30 Min.' }],
        },
        onMonthChange: async (y, m) => { await ladeMonat(y, m); },
        onDateSelect: async (iso) => {
          gewaehltesDatum = iso;
          gewaehlteZeit = null; vorZeit = null;
          karte.setSelectedSlot(null);
          await ladeSlots(iso);
        },
        onSlotSelect: (slot, iso) => {
          if (iso) gewaehltesDatum = iso;
          gewaehlteZeit = slot.value;
        },
      });

      while (vorlage.firstChild) karte.infoExtraEl.appendChild(vorlage.firstChild);
      vorlage.remove();

      const ladeMonat = async (year, month0) => {
        const empId = (/** @type {HTMLSelectElement | null} */ (document.getElementById('wlEinbuchenEmp')))?.value || ownerId;
        const tageImMonat = new Date(year, month0 + 1, 0).getDate();
        const von = `${year}-${String(month0 + 1).padStart(2, '0')}-01`;
        const bis = `${year}-${String(month0 + 1).padStart(2, '0')}-${String(tageImMonat).padStart(2, '0')}`;
        try {
          const [{ data: wh }, { data: cd }, plan] = await Promise.all([
            supabase.from('working_hours').select('day_of_week,is_active').eq('user_id', empId),
            supabase.from('custom_days').select('date,type,start_time,end_time').eq('owner_id', ownerId).gte('date', von).lte('date', bis),
            standortWunsch ? ladeStandortPlan(supabase, { ownerId, employeeIds: [empId] }) : Promise.resolve([]),
          ]);
          const openDow = new Set((wh || []).filter(w => w.is_active).map(w => w.day_of_week));
          const effektiv = openDow.size > 0 ? openDow : new Set([1, 2, 3, 4, 5]);
          const closedSet = new Set((cd || []).filter(c => !c.start_time && !c.end_time && (c.type === 'closed' || c.type === 'holiday')).map(c => c.date));
          /** @type {string[]} */
          const kandidaten = [];
          /** @type {Record<string, 'open'>} */
          const marker = {};
          for (let d = 1; d <= tageImMonat; d++) {
            const dt = new Date(year, month0, d);
            const iso = datumIso(dt);
            if (effektiv.has(dt.getDay()) && !closedSet.has(iso)) {
              kandidaten.push(iso);
              if (Array.isArray(eintrag.preferred_days) && eintrag.preferred_days.length && passtZuWunschTag(dt.getDay(), eintrag.preferred_days)) {
                marker[iso] = 'open';
              }
            }
          }
          const frei = tageNachStandortPlan(kandidaten, plan, empId, standortWunsch);
          for (const iso of Object.keys(marker)) if (!frei.includes(iso)) delete marker[iso];
          karte.setAvailableDates(frei);
          karte.setDayMarkers(marker);
        } catch {
          karte.setAvailableDates(null);
        }
      };

      const ladeSlots = async (iso) => {
        const empId = (/** @type {HTMLSelectElement | null} */ (document.getElementById('wlEinbuchenEmp')))?.value || ownerId;
        karte.setLoading(true);
        slotStandort = null;
        try {
          // Angemeldete Praxis-Route: nur sie liefert Standort und Standortplan-Grund (guvenlik S-59).
          const token = (await getSession?.())?.access_token;
          const res = await fetch(`${API}/booking/get-slots-praxis`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
            body: JSON.stringify({
              userId: empId,
              businessId: standortWunsch,
              date: iso,
              duration: dauerMin,
            }),
          });
          if (!res.ok) {
            karte.setSlots([], { emptyText: 'Freie Lücken konnten nicht geladen werden.' });
            return;
          }
          const json = await res.json().catch(() => ({}));
          slotStandort = typeof json.businessId === 'string' ? json.businessId : null;
          const raw = Array.isArray(json.slots) ? json.slots : [];
          if (!raw.length && json.reason) {
            karte.setSlots([], { emptyText: leerGrundText(json.reason) });
            return;
          }
          const hatFenster = Boolean(eintrag.preferred_time_from && eintrag.preferred_time_to);
          const slots = raw.map((t) => {
            const val = String(t);
            const passend = hatFenster && passtInWunschZeitfenster(val, eintrag.preferred_time_from, eintrag.preferred_time_to);
            return { value: val, label: val, meta: passend ? 'Wunschzeit' : '' };
          });
          karte.setSlots(slots, { emptyText: 'Keine freien Lücken an diesem Tag.' });
          if (vorZeit && iso === vorgabe?.datum) {
            if (slots.some((s) => s.value === vorZeit)) { gewaehlteZeit = vorZeit; karte.setSelectedSlot(vorZeit); }
            else {
              const box = document.getElementById('wlEinbuchenFehler');
              if (box) { box.textContent = `${vorZeit} Uhr ist inzwischen vergeben. Bitte eine andere Zeit wählen.`; box.hidden = false; }
            }
            vorZeit = null;
          }
        } catch {
          karte.setSlots([], { emptyText: 'Freie Lücken konnten nicht geladen werden.' });
        }
      };

      document.getElementById('wlEinbuchenEmp')?.addEventListener('change', async () => {
        // Die Zeit galt für die vorige Person.
        gewaehlteZeit = null; vorZeit = null; karte.setSelectedSlot(null);
        const { year, month } = karte.getMonth();
        await ladeMonat(year, month);
        const sel = karte.getSelectedDate();
        if (sel) await ladeSlots(sel);
      });

      const { year, month } = karte.getMonth();
      ladeMonat(year, month);
      ladeSlots(gewaehltesDatum);
    },
    onConfirm: async () => {
      const fehlerBox = document.getElementById('wlEinbuchenFehler');
      const melde = (txt) => {
        if (!fehlerBox) return;
        fehlerBox.textContent = txt;
        fehlerBox.hidden = false;
      };
      const empId = (/** @type {HTMLSelectElement | null} */ (document.getElementById('wlEinbuchenEmp')))?.value;
      if (!empId) { melde('Bitte einen Therapeuten wählen.'); return false; }
      if (!gewaehltesDatum || !gewaehlteZeit) { melde('Bitte Tag und Uhrzeit auswählen.'); return false; }

      // Phase D: Uhrzeit ist Praxiszeit (Europe/Berlin), nicht die Zeitzone des Browsers.
      const startIso = berlinZuIso(gewaehltesDatum, gewaehlteZeit);
      if (!startIso) { melde('Ungültige Uhrzeit.'); return false; }
      const startDate = new Date(startIso);
      const endDate = new Date(startDate.getTime() + dauerMin * 60000);

      try {
        const payload = {
          // Ohne owner_id vergleicht der Raum-Trigger (0134) den Mandanten der Leistung mit NULL und meldet
          // „Leistung gehört nicht zu diesem Mandanten oder Standort“ (live reproduziert 09.12.2026).
          owner_id: ownerId,
          user_id: empId,
          lead_id: eintrag.lead_id || l.id || null,
          service_id: eintrag.service_id || null,
          business_id: slotStandort || standortWunsch || getBusinessId?.() || null,
          customer_name: patientName,
          customer_phone: l.phone || null,
          customer_email: l.email || null,
          start_time: startDate.toISOString(),
          end_time: endDate.toISOString(),
          status: 'confirmed',
          notes: eintrag.notes ? `Warteliste: ${eintrag.notes}` : 'Über Warteliste eingebucht',
        };
        // Phase D: erst den Eintrag beanspruchen (serverseitig atomar, nur aus „wartend“), dann den Termin anlegen.
        // Zwei Empfangskräfte gleichzeitig: genau eine bucht ein. Scheitert der Termin, geht der Eintrag zurück.
        const session = await getSession?.();
        const token = session?.access_token;
        if (!token) { melde('Sitzung abgelaufen. Bitte neu anmelden.'); return false; }
        const anspruch = await beanspruche({ apiBase: API, token, eintragId: eintrag.id });
        if (!anspruch.ok) { melde(anspruch.text); return false; }

        const { data: neu, error: insErr } = await supabase.from('bookings').insert(payload).select('id').single();
        if (insErr) {
          await machtWiederWartend({ apiBase: API, token, eintragId: eintrag.id }).catch(() => {});
          melde('Termin konnte nicht angelegt werden: ' + insErr.message); return false;
        }
        await fetch(`${API}/warteliste/${encodeURIComponent(eintrag.id)}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
          body: JSON.stringify({ matched_booking_id: neu?.id }),
        }).catch(() => {});

        entferneBreite();
        showToast(`${patientName} für ${gewaehlteZeit} Uhr eingebucht ✓`, 'success');
        await onFertig?.();
      } catch (e) {
        melde(e?.message || 'Einbuchen fehlgeschlagen.');
        return false;
      }
    },
  });
}
