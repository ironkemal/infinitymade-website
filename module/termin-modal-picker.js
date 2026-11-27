/**
 * termin-modal-picker.js — 3-Spalten-Terminkarte im „Neuer Termin / Verschieben“-Modal (#bookingModal).
 *
 * Synchronisiert sich bidirektional mit #bkStart, #bkEmployee, #bkService,
 * #bkDurationValue und #bkCustomerSearch, ohne bestehende Modal-IDs oder
 * Konflikt-/Raumprüfungen zu verändern.
 */
'use strict';
import {
  erstelleTerminPickerKarte,
  heuteBerlinIso,
  parseDatumIso,
  datumIso,
  formatDauer,
} from './termin-picker-karte.js?v=20261127tpk1';

/**
 * Zerlegt einen datetime-local-Wert ('YYYY-MM-DDTHH:MM') in { date, time }.
 * @param {string} val
 * @returns {{ date: string | null, time: string | null }}
 */
export function zerlegeDatetimeLocal(val) {
  const m = /^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2})/.exec(String(val || '').trim());
  if (!m) return { date: null, time: null };
  return { date: m[1], time: m[2] };
}

/**
 * Baut aus Datum ('YYYY-MM-DD') und Uhrzeit ('HH:MM') einen datetime-local-Wert.
 * @param {string} dateIso
 * @param {string} timeHHMM
 * @returns {string}
 */
export function baueDatetimeLocal(dateIso, timeHHMM) {
  const d = String(dateIso || '').trim();
  const t = String(timeHHMM || '').trim().slice(0, 5);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d) || !/^\d{2}:\d{2}$/.test(t)) return '';
  return `${d}T${t}`;
}

/**
 * Verdrahtet die 3-Spalten-Terminkarte mit #bookingModal.
 * @param {{
 *   supabase: any,
 *   API: string,
 *   getOwnerId: () => string | null,
 *   getBusinessId?: () => string | null,
 *   getDauerMin?: () => number | null | undefined,
 * }} ctx
 */
export function initTerminModalPicker(ctx) {
  const modalOverlay = document.getElementById('bookingModal');
  const toggleBtn = document.getElementById('bkTerminPickerToggle');
  const panelEl = document.getElementById('bkTerminPickerPanel');
  if (!modalOverlay || !toggleBtn || !panelEl) return;

  const modalBox = modalOverlay.querySelector('.modal');
  /** @type {ReturnType<typeof erstelleTerminPickerKarte> | null} */
  let karte = null;
  let offen = false;

  const leseKontext = () => {
    const patient = (/** @type {HTMLInputElement | null} */ (document.getElementById('bkCustomerSearch')))?.value?.trim()
      || (/** @type {HTMLInputElement | null} */ (document.getElementById('bkCustomer')))?.value?.trim()
      || 'Neuer Termin';
    const empSel = /** @type {HTMLSelectElement | null} */ (document.getElementById('bkEmployee'));
    const empName = empSel?.selectedOptions?.[0]?.textContent?.trim() || 'Mitarbeiter';
    const srvSel = /** @type {HTMLSelectElement | null} */ (document.getElementById('bkService'));
    const srvName = srvSel?.selectedOptions?.[0]?.textContent?.trim() || '';
    const dauerInput = Number((/** @type {HTMLInputElement | null} */ (document.getElementById('bkDurationValue')))?.value);
    const dauer = (Number.isFinite(dauerInput) && dauerInput > 0 ? dauerInput : Number(ctx.getDauerMin?.())) || 30;
    return { patient, empName, empId: empSel?.value || null, srvName, dauer };
  };

  const aktualisiereKontext = () => {
    if (!karte) return;
    const k = leseKontext();
    const meta = [
      { icon: /** @type {'clock'} */ ('clock'), text: formatDauer(k.dauer) || '30 Min.' },
      { icon: /** @type {'globe'} */ ('globe'), text: 'Europe/Berlin' },
    ];
    karte.setContext({
      showMonogram: true,
      kicker: k.empName,
      subtitle: 'Terminplanung',
      title: k.srvName || k.patient,
      description: k.srvName && k.patient !== 'Neuer Termin' ? `Patient: ${k.patient}` : '',
      meta,
    });
  };

  const ladeMonatsTage = async (year, month0) => {
    if (!karte) return;
    const ownerId = ctx.getOwnerId?.();
    const empId = leseKontext().empId || ownerId;
    if (!ownerId || !empId) { karte.setAvailableDates(null); return; }
    const tageImMonat = new Date(year, month0 + 1, 0).getDate();
    const von = `${year}-${String(month0 + 1).padStart(2, '0')}-01`;
    const bis = `${year}-${String(month0 + 1).padStart(2, '0')}-${String(tageImMonat).padStart(2, '0')}`;
    try {
      const [{ data: wh }, { data: cd }] = await Promise.all([
        ctx.supabase.from('working_hours').select('day_of_week,is_active').eq('user_id', empId),
        ctx.supabase.from('custom_days').select('date,type,start_time,end_time').eq('owner_id', ownerId).gte('date', von).lte('date', bis),
      ]);
      const openDow = new Set((wh || []).filter(w => w.is_active).map(w => w.day_of_week));
      const effektiv = openDow.size > 0 ? openDow : new Set([1, 2, 3, 4, 5]);
      const closedSet = new Set((cd || []).filter(c => !c.start_time && !c.end_time && (c.type === 'closed' || c.type === 'holiday')).map(c => c.date));
      const frei = [];
      for (let d = 1; d <= tageImMonat; d++) {
        const dt = new Date(year, month0, d);
        const iso = datumIso(dt);
        if (effektiv.has(dt.getDay()) && !closedSet.has(iso)) frei.push(iso);
      }
      karte.setAvailableDates(frei);
    } catch {
      karte.setAvailableDates(null);
    }
  };

  const ladeFreieSlots = async (iso) => {
    if (!karte) return;
    const k = leseKontext();
    const empId = k.empId || ctx.getOwnerId?.();
    if (!empId) {
      karte.setSlots([], { emptyText: 'Bitte zuerst einen Mitarbeiter wählen.' });
      return;
    }
    karte.setLoading(true);
    try {
      const res = await fetch(`${ctx.API}/booking/get-slots`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          userId: empId,
          businessId: ctx.getBusinessId?.() || null,
          date: iso,
          duration: k.dauer,
        }),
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

  const oeffnePicker = async () => {
    offen = true;
    panelEl.hidden = false;
    modalBox?.classList.add('modal--termin-picker');
    toggleBtn.setAttribute('aria-expanded', 'true');
    toggleBtn.textContent = 'Freie Zeiten ausblenden';

    const startVal = (/** @type {HTMLInputElement | null} */ (document.getElementById('bkStart')))?.value || '';
    const { date, time } = zerlegeDatetimeLocal(startVal);
    const zielDatum = date || heuteBerlinIso();
    const zielDt = parseDatumIso(zielDatum);

    if (!karte) {
      karte = erstelleTerminPickerKarte(panelEl, {
        compact: true,
        initialYear: zielDt?.getFullYear(),
        initialMonth: zielDt?.getMonth(),
        selectedDate: zielDatum,
        selectedSlot: time,
        slotsHint: 'Klick auf eine Uhrzeit übernimmt Datum und Uhrzeit.',
        onMonthChange: async (y, m) => { await ladeMonatsTage(y, m); },
        onDateSelect: async (iso) => { await ladeFreieSlots(iso); },
        onSlotSelect: (slot, iso) => {
          const bkStart = /** @type {HTMLInputElement | null} */ (document.getElementById('bkStart'));
          const neu = baueDatetimeLocal(iso || zielDatum, slot.value);
          if (bkStart && neu) {
            bkStart.value = neu;
            bkStart.dispatchEvent(new Event('input', { bubbles: true }));
            bkStart.dispatchEvent(new Event('change', { bubbles: true }));
          }
        },
      });
    } else {
      karte.selectDate(zielDatum, false);
      karte.setSelectedSlot(time);
    }

    aktualisiereKontext();
    const { year, month } = karte.getMonth();
    await ladeMonatsTage(year, month);
    await ladeFreieSlots(zielDatum);
  };

  const schliessePicker = () => {
    offen = false;
    panelEl.hidden = true;
    modalBox?.classList.remove('modal--termin-picker');
    toggleBtn.setAttribute('aria-expanded', 'false');
    toggleBtn.textContent = 'Freie Zeiten wählen';
  };

  toggleBtn.addEventListener('click', () => {
    if (offen) schliessePicker();
    else oeffnePicker();
  });

  // Änderungen an Mitarbeiter, Leistung, Dauer, Patient oder Startzeit spiegeln
  ['bkEmployee', 'bkService', 'bkDurationValue', 'bkCustomerSearch'].forEach((id) => {
    document.getElementById(id)?.addEventListener('change', async () => {
      if (!offen || !karte) return;
      aktualisiereKontext();
      const { year, month } = karte.getMonth();
      if (id === 'bkEmployee') await ladeMonatsTage(year, month);
      const sel = karte.getSelectedDate();
      if (sel) await ladeFreieSlots(sel);
    });
  });

  document.getElementById('bkStart')?.addEventListener('change', async (ev) => {
    if (!offen || !karte) return;
    const { date, time } = zerlegeDatetimeLocal(/** @type {HTMLInputElement} */ (ev.target).value);
    if (date) {
      karte.selectDate(date, false);
      karte.setSelectedSlot(time);
      await ladeFreieSlots(date);
    }
  });

  // Wenn das Modal geschlossen wird, Picker sauber zuklappen
  const observer = new MutationObserver(() => {
    if (modalOverlay.hidden && offen) schliessePicker();
  });
  observer.observe(modalOverlay, { attributes: true, attributeFilter: ['hidden'] });
}
