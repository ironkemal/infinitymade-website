import { API_BASE, IST_KUTU } from './supabase-config.js';
import { getPublicClient } from './module/public-supabase.js?v=20261009k15';
import { ladeKennung } from './module/public-owner.js?v=20261102w7';
import { praxisRechtstexteAnbringen, NICHT_EINGERICHTET } from './module/termin-rechtstexte.js?v=20261123sp1';
import { apiFehlertext } from './module/api-sitzung.js?v=20261118s1';

const supabase = await getPublicClient();
const API = API_BASE; // O-01, 11.09.2026

const params = new URLSearchParams(location.search);
// Zwei Linkschemata (Reform-Sprint S4): ?u=<slug> und ?business=<owner_id> — beide gueltig,
// wie auf booking-request.html. owner_id ist eine UUID und geht durch den UUID-Zweig unten.
// Nur filtern, wenn der Link ?s= ausdruecklich setzt. Der fruehere Standard 'erst' liess
// jede Praxis ohne Leistung mit „erst" im Titel (z.B. jede neue Podologie-Praxis) mit
// „Keine Dienstleistungen verfuegbar" dastehen (canli-test 28.09.2026).
const serviceFilter = (params.get('s') || '').trim().toLowerCase();

const state = {
  ownerId: null, companyName: null,
  employeeId: null, employeeName: null,
  serviceId: null, serviceTitle: null, durationMinutes: null,
  selectedDate: null, selectedTime: null
};

function goStep(id) {
  document.querySelectorAll('.step').forEach(el => el.classList.remove('active'));
  document.getElementById('step-' + id).classList.add('active');
}

function showError(msg) {
  document.getElementById('bizName').textContent = 'Fehler';
  // Fund 5 (QA 17.11.2026): die Fehlerseite trug weiter die Überschrift „Person auswählen".
  const titel = document.querySelector('#step-employees .step-title');
  if (titel) titel.textContent = 'Seite nicht verfügbar';
  document.getElementById('empList').innerHTML = `<div style="color:#ef4444;font-size:14px;">${msg}</div>`;
}

function updateSidebar() {
  const hasSel = state.employeeName || state.serviceTitle || state.selectedTime;
  document.getElementById('selDivider').style.display = hasSel ? 'block' : 'none';

  const empBlock = document.getElementById('selEmpBlock');
  if (state.employeeName) {
    empBlock.classList.add('show');
    document.getElementById('selEmpVal').textContent = state.employeeName;
  } else {
    empBlock.classList.remove('show');
  }

  const srvBlock = document.getElementById('selSrvBlock');
  if (state.serviceTitle) {
    srvBlock.classList.add('show');
    document.getElementById('selSrvVal').textContent = state.serviceTitle;
  } else {
    srvBlock.classList.remove('show');
  }

  const dateBlock = document.getElementById('selDateBlock');
  if (state.selectedDate && state.selectedTime) {
    dateBlock.classList.add('show');
    const d = new Date(state.selectedDate).toLocaleDateString('de-DE', { weekday: 'short', day: 'numeric', month: 'short' });
    document.getElementById('selDateVal').textContent = `${d} · ${state.selectedTime} Uhr`;
  } else {
    dateBlock.classList.remove('show');
  }
}

async function init() {
  const kn = await ladeKennung(supabase, location.search);
  if (!kn) { showError('Unternehmen nicht gefunden.'); return; }
  if (kn.businessId) state.businessId = kn.businessId;
  const { data: prof } = await supabase.from('profiles_public')
    .select('id,business_name,owner_first_name,owner_last_name,accepts_bookings,role,owner_id,ist_behandler')
    .eq('id', kn.employeeId || kn.ownerId).maybeSingle();
  const profile = prof || (kn.businessId ? { id: kn.ownerId, business_name: kn.businessName, role: 'owner', accepts_bookings: true } : null);
  if (profile && kn.businessName) profile.business_name = kn.businessName;
  if (!profile) { showError('Unternehmen nicht gefunden.'); return; }

  const isEmployee = profile.role === 'employee' && profile.owner_id;
  state.ownerId = isEmployee ? profile.owner_id : profile.id;
  state.employeeId = isEmployee ? profile.id : null;
  // business_name kann leer sein (Owner hat es nie ausgefuellt) -- ohne Fallback
  // stirbt hier die ganze Seite (TypeError auf null.charAt), gefunden 11.09.2026
  // beim canli-test nach O-01, aber vorbestehend (seit mind. 2026-05-11).
  const displayName = profile.business_name
    || [profile.owner_first_name, profile.owner_last_name].filter(Boolean).join(' ')
    || 'Praxis';
  state.companyName = displayName;
  document.getElementById('bizAvatar').textContent = displayName.charAt(0).toUpperCase();
  document.getElementById('bizName').textContent = displayName;

  const ownerName = profile.owner_first_name && profile.owner_last_name
    ? profile.owner_first_name + ' ' + profile.owner_last_name
    : '';
  document.getElementById('bizOwner').textContent = ownerName;

  if (profile.accepts_bookings === false) {
    document.getElementById('empList').innerHTML = '<div class="slots-empty">Dieses Unternehmen nimmt derzeit keine Online-Termine an.<br>Bitte kontaktieren Sie uns telefonisch.</div>';
    return;
  }

  // Direktlink auf Empfang/Verwaltung: nicht buchbar, der Termin würde erst beim Speichern scheitern (0148).
  if (isEmployee && profile.ist_behandler === false) {
    document.getElementById('empList').innerHTML = '<div class="slots-empty">Bei dieser Person können keine Online-Termine gebucht werden.<br>Bitte kontaktieren Sie uns telefonisch.</div>';
    return;
  }

  // K2b.15: Impressum/Datenschutz der Praxis; ohne Name + Anschrift keine Online-Buchung (legal-de 09.10.2026).
  const recht = await praxisRechtstexteAnbringen({ sb: supabase, ownerId: state.ownerId, businessId: state.businessId, employeeId: state.employeeId, istKutu: IST_KUTU });
  if (!recht.vollstaendig) {
    const box = document.createElement('div');
    box.className = 'slots-empty';
    box.textContent = NICHT_EINGERICHTET;
    box.dataset.grund = recht.grund || '';
    document.getElementById('empList').replaceChildren(box);
    return;
  }

  if (isEmployee) {
    state.employeeName = profile.business_name || [profile.owner_first_name, profile.owner_last_name].filter(Boolean).join(' ') || 'Mitarbeiter';
    state.ownerId = profile.owner_id || profile.id;
    updateSidebar();
    document.getElementById('backToEmp').style.display = 'none';
    await loadServices(state.employeeId);
    return;
  }

  updateSidebar();

  const { data: employees } = await supabase.from('profiles_public')
    .select('id,business_name,owner_first_name,owner_last_name,role,ist_behandler')
    .or(`id.eq.${state.ownerId},owner_id.eq.${state.ownerId}`);

  // Empfang/Verwaltung (ist_behandler = false) ist nie buchbar: der Termin würde an der
  // DB-Sperre 0148 scheitern (O-33). Fehlt die Spalte (alte DB), bleibt jede Person sichtbar.
  let visibleEmps = (employees || []).filter(e => e.ist_behandler !== false);

  // Multi-business: belirli bir business slug ile gelinmişse, sadece
  // o business'a atanmış employee'leri (+ owner) göster
  if (state.businessId) {
    const { data: assigned } = await supabase
      .from('employee_business_assignments')
      .select('employee_id')
      .eq('business_id', state.businessId);
    const assignedSet = new Set((assigned || []).map(a => a.employee_id));
    visibleEmps = visibleEmps.filter(e => e.role === 'owner' || assignedSet.has(e.id));
  }

  if (!visibleEmps.length) {
    document.getElementById('empList').innerHTML = '<div class="slots-empty">Keine Mitarbeiter verfügbar.</div>';
    return;
  }

  // Tek kişi varsa (sadece owner) direkt hizmet adımına geç
  if (visibleEmps.length === 1) {
    const e = visibleEmps[0];
    state.employeeId = e.id;
    state.employeeName = e.business_name || [e.owner_first_name, e.owner_last_name].filter(Boolean).join(' ') || 'Mitarbeiter';
    document.getElementById('backToEmp').style.display = 'none';
    updateSidebar();
    await loadServices(e.id);
    return;
  }

  // Festes Gerüst ohne Daten; Namen kommen danach nur über textContent/dataset hinein, nie als HTML.
  document.getElementById('empList').innerHTML = visibleEmps.map(() =>
    `<button class="list-btn emp-btn" style="display:flex;align-items:center;gap:14px;">
      <div class="emp-avatar" aria-hidden="true" style="width:40px;height:40px;border-radius:10px;background:var(--panel);border:1px solid var(--border);color:var(--text);display:flex;align-items:center;justify-content:center;font-size:14px;font-weight:700;flex-shrink:0;"></div>
      <div>
        <div class="list-btn-title"></div>
        <div class="list-btn-sub"></div>
      </div>
    </button>`).join('');
  document.querySelectorAll('.emp-btn').forEach((btn, i) => {
    const e = visibleEmps[i];
    const name = e.business_name || [e.owner_first_name, e.owner_last_name].filter(Boolean).join(' ') || 'Mitarbeiter';
    const teile = name.trim().split(/\s+/).filter(Boolean);
    btn.dataset.id = e.id;
    btn.dataset.name = name;
    btn.querySelector('.emp-avatar').textContent = teile.length > 1 ? (teile[0][0] + teile[teile.length - 1][0]).toUpperCase() : name.slice(0, 2).toUpperCase();
    btn.querySelector('.list-btn-title').textContent = name;
    btn.querySelector('.list-btn-sub').textContent = e.role === 'owner' ? 'Geschäftsführung' : 'Mitarbeiter';
  });

  document.querySelectorAll('.emp-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.emp-btn').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      state.employeeId = btn.dataset.id;
      state.employeeName = btn.dataset.name;
      updateSidebar();
      loadServices(btn.dataset.id);
    });
  });
}

async function loadServices(empId) {
  document.getElementById('srvList').innerHTML = '<div class="slots-empty">Laden…</div>';
  goStep('services');

  // Preis wird in der Patientenansicht nicht gezeigt und deshalb gar nicht erst geladen.
  // duration_minutes bleibt — sie steuert die Slot-Berechnung, nicht die Anzeige.
  const { data } = await supabase.from('employee_services')
    .select('services(id,title,duration_minutes)').eq('employee_id', empId);
  if (!data || !data.length) {
    document.getElementById('srvList').innerHTML = '<div class="slots-empty">Keine Dienstleistungen verfügbar.</div>';
    return;
  }

  const filtered = (serviceFilter
    ? data.filter(d => d.services?.title?.toLowerCase().includes(serviceFilter))
    : data).filter(d => d.services);

  if (!filtered.length) {
    document.getElementById('srvList').innerHTML = '<div class="slots-empty">Keine Dienstleistungen verfügbar.</div>';
    return;
  }

  // Beta-Rueckmeldung 31.08.2026: Preis und Behandlungsdauer gehoeren nicht in die
  // Patientenansicht. Die Dauer kommt weiter aus der Leistung (data-dur) und steuert
  // im Hintergrund die Slot-Berechnung — der Patient waehlt sie nicht mehr aus.
  document.getElementById('srvList').innerHTML = filtered.map(() =>
    `<button class="list-btn srv-btn">
      <div class="list-btn-title"></div>
    </button>`).join('');
  document.querySelectorAll('.srv-btn').forEach((btn, i) => {
    const s = filtered[i].services;
    btn.dataset.id = s.id;
    btn.dataset.title = s.title || '';
    btn.dataset.dur = s.duration_minutes || 30;
    btn.querySelector('.list-btn-title').textContent = s.title || '';
  });

  document.querySelectorAll('.srv-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.srv-btn').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');

      state.serviceId = btn.dataset.id;
      state.serviceTitle = btn.dataset.title;
      state.durationMinutes = parseInt(btn.dataset.dur) || 30;
      state.selectedDate = null;
      state.selectedTime = null;

      updateSidebar();
      mountBookingCalendar();
      goStep('datetime');
    });
  });
}

let bkScheduleDate = new Date();

async function loadBookingSlots(date) {
  bkScheduleDate = date;
  const labelEl = document.getElementById('bkDateLabel');
  const listEl = document.getElementById('bkSlotsList');
  const wtKurz = ['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa'][date.getDay()];
  labelEl.innerHTML = `${wtKurz} <span>${date.getDate()}</span>`;
  listEl.innerHTML = '<div class="slots-empty">Laden…</div>';

  const tz = 'Europe/Berlin';
  const dStr = date.toLocaleDateString('sv-SE', { timeZone: tz });
  state.selectedDate = dStr;
  state.selectedTime = null;
  updateSidebar();

  // S-64: anon liest custom_days nicht mehr roh, nur über public_sondertage (ohne note)
  const { data: cdRows } = await supabase.rpc('public_sondertage', { p_owner: state.ownerId, p_von: dStr, p_bis: dStr });
  const customDay = (cdRows && cdRows[0]) || null;

  const isFullDay = customDay && !customDay.start_time && !customDay.end_time;
  if (isFullDay && (customDay.type === 'closed' || customDay.type === 'holiday')) {
    listEl.innerHTML = `<div class="slots-empty">Geschlossen</div>`;
    return;
  }

  try {
    const res = await fetch(`${API}/booking/get-slots`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        userId: state.employeeId,
        businessId: state.businessId || null,
        date: dStr,
        duration: state.durationMinutes
      })
    });
    if (!res.ok) {
      listEl.innerHTML = '<div class="slots-empty">Termine konnten nicht geladen werden. Bitte versuchen Sie es erneut.</div>';
      return;
    }
    const data = await res.json().catch(() => ({}));
    let slots = data.slots || [];
    const tz = 'Europe/Berlin';
    const now = new Date();
    const todayStr = now.toLocaleDateString('sv-SE', { timeZone: tz });
    const nowTimeStr = now.toLocaleTimeString('sv-SE', { timeZone: tz, hour12: false });
    const [nh, nm] = nowTimeStr.split(':').map(Number);
    const minTotalMin = nh * 60 + nm + 30;
    slots = slots.filter(slot => {
      if (dStr !== todayStr) return true;
      const [sh, sm] = slot.split(':').map(Number);
      return sh * 60 + sm >= minTotalMin;
    });
    if (!slots.length) {
      listEl.innerHTML = '<div class="slots-empty">Keine Termine verfügbar.</div>';
      return;
    }
    listEl.innerHTML = slots.map((slot) => {
      return `<button class="gap-card" type="button" data-time="${slot}">
        <span class="gap-card-time">${slot}</span>
      </button>`;
    }).join('');
    listEl.querySelectorAll('.gap-card').forEach(btn => {
      btn.addEventListener('click', () => {
        listEl.querySelectorAll('.gap-card').forEach(b => b.classList.remove('picked'));
        btn.classList.add('picked');
        state.selectedTime = btn.dataset.time;
        updateSidebar();
        setTimeout(() => goStep('form'), 200);
      });
    });
  } catch (e) {
    listEl.innerHTML = '<div class="slots-empty">Fehler beim Laden.</div>';
  }
}

let calYear = new Date().getFullYear();
let calMonth = new Date().getMonth();

async function renderBookingCalendar(year, month) {
  const grid = document.getElementById('bkCalGrid');
  const label = document.getElementById('calMonthLabel');
  if (!grid || !label) return;

  const monthNames = ['Januar', 'Februar', 'März', 'April', 'Mai', 'Juni', 'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember'];
  label.innerHTML = `${monthNames[month]} <em>${year}</em>`;

  const firstDay = new Date(year, month, 1);
  const startOffset = (firstDay.getDay() + 6) % 7;
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const tz = 'Europe/Berlin';
  const todayStr = new Date().toLocaleDateString('sv-SE', { timeZone: tz });
  const todayParts = todayStr.split('-').map(Number);
  const todayY = todayParts[0], todayM = todayParts[1], todayD = todayParts[2];

  const userId = state.employeeId;

  let openDow = new Set([1, 2, 3, 4, 5]);
  let closedDates = new Set();
  let businessClosedDow = new Set();

  if (userId) {
    const [{ data: wh }, { data: cd }, { data: biz }] = await Promise.all([
      supabase.from('working_hours').select('day_of_week,is_active').eq('user_id', userId),
      supabase.rpc('public_sondertage', { p_owner: state.ownerId, p_von: `${year}-${String(month + 1).padStart(2, '0')}-01`, p_bis: `${year}-${String(month + 1).padStart(2, '0')}-${daysInMonth}` }),
      // Kein bookings-Lesen mehr (09.10.2026): anon darf bookings nicht lesen (keine Policy) — die
      // „belegt"-Markierung war immer leer und würde sonst Auslastung öffentlich machen. Freie
      // Zeiten kommen aus /booking/get-slots.
      // İş günleri: explicit businessId varsa onu, yoksa owner default business
      state.businessId
        ? supabase.from('businesses').select('closed_days').eq('id', state.businessId).maybeSingle()
        : supabase.from('businesses').select('closed_days').eq('owner_id', state.ownerId).eq('is_default', true).maybeSingle()
    ]);
    let whRows = wh || [];
    if (whRows.length === 0 && userId !== state.ownerId) {
      const { data: ownerWh } = await supabase
        .from('working_hours')
        .select('day_of_week,is_active')
        .eq('user_id', state.ownerId);
      whRows = ownerWh || [];
    }
    openDow = new Set(whRows.filter(w => w.is_active).map(w => w.day_of_week));
    (cd || []).forEach(c => {
      if (!c.start_time && !c.end_time && (c.type === 'closed' || c.type === 'holiday')) closedDates.add(c.date);
    });
    businessClosedDow = new Set((biz?.closed_days || []).map(Number));
  }

  let html = '';
  for (let i = 0; i < startOffset; i++) html += '<div class="cal-cell empty"></div>';

  for (let d = 1; d <= daysInMonth; d++) {
    const dateObj = new Date(year, month, d);
    const dStr = dateObj.toLocaleDateString('sv-SE', { timeZone: tz });
    const isPast = dStr < todayStr;
    const isToday = dStr === todayStr;
    const isSelected = bkScheduleDate && dateObj.toDateString() === new Date(bkScheduleDate.getFullYear(), bkScheduleDate.getMonth(), bkScheduleDate.getDate()).toDateString();
    const dow = dateObj.getDay();
    const isClosedDow = !openDow.has(dow);
    const isClosedDate = closedDates.has(dStr);
    const isBizClosed = businessClosedDow.has(dow);

    let cls = 'cal-cell';
    if (isPast) cls += ' past';
    else if (isClosedDow || isClosedDate || isBizClosed) cls += ' unavailable';
    else cls += ' avail';
    if (isToday) cls += ' today';
    if (isSelected) cls += ' selected';

    html += `<button class="${cls}" data-day="${d}" type="button">${d}</button>`;
  }
  grid.innerHTML = html;

  grid.querySelectorAll('.cal-cell.avail, .cal-cell.today, .cal-cell.booked').forEach(btn => {
    btn.addEventListener('click', () => {
      const day = parseInt(btn.dataset.day);
      const selected = new Date(year, month, day);
      grid.querySelectorAll('.cal-cell').forEach(b => b.classList.remove('selected'));
      btn.classList.add('selected');
      loadBookingSlots(selected);
    });
  });
}

document.getElementById('calPrevMonth').addEventListener('click', async () => {
  calMonth--;
  if (calMonth < 0) { calMonth = 11; calYear--; }
  await renderBookingCalendar(calYear, calMonth);
  await ersterFreierTagImMonat();
});
document.getElementById('calNextMonth').addEventListener('click', async () => {
  calMonth++;
  if (calMonth > 11) { calMonth = 0; calYear++; }
  await renderBookingCalendar(calYear, calMonth);
  await ersterFreierTagImMonat();
});

// Fund 5 (QA 17.11.2026): nach dem Monatswechsel stand rechts weiter „Heute, …" mit den Zeiten
// von heute. Jetzt wird der erste buchbare Tag des angezeigten Monats gewählt; gibt es keinen,
// sagt die rechte Spalte das für den Monat.
async function ersterFreierTagImMonat() {
  const grid = document.getElementById('bkCalGrid');
  const erster = grid?.querySelector('.cal-cell.avail');
  if (erster) { erster.click(); return; }
  const monat = new Intl.DateTimeFormat('de-DE', { month: 'long', year: 'numeric' }).format(new Date(calYear, calMonth, 1));
  document.getElementById('bkDateLabel').textContent = monat;
  document.getElementById('bkSlotsList').innerHTML = '<div class="slots-empty">In diesem Monat sind keine Online-Termine frei.</div>';
  state.selectedDate = null; state.selectedTime = null; updateSidebar();
}

async function mountBookingCalendar() {
  bkScheduleDate = new Date();
  calYear = bkScheduleDate.getFullYear();
  calMonth = bkScheduleDate.getMonth();
  await renderBookingCalendar(calYear, calMonth);
  await loadBookingSlots(bkScheduleDate);
}

document.getElementById('backToEmp').addEventListener('click', () => goStep('employees'));
document.getElementById('backToSrv').addEventListener('click', () => goStep('services'));
document.getElementById('backToCal').addEventListener('click', () => goStep('datetime'));

document.getElementById('bookingForm').addEventListener('submit', async e => {
  e.preventDefault();

  // Guard: ensure all required selections are made
  if (!state.selectedTime || !state.selectedDate || !state.serviceId) {
    alert('Bitte wählen Sie einen Termin aus.');
    return;
  }
  if (!state.employeeId) {
    alert('Kein Anbieter ausgewählt. Bitte starten Sie die Buchung neu.');
    return;
  }

  // Guard: validate email format
  const emailVal = document.getElementById('custEmail')?.value || '';
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emailVal)) {
    alert('Bitte geben Sie eine gültige E-Mail-Adresse ein.');
    return;
  }

  const btn = e.target.querySelector('button[type="submit"]');
  btn.disabled = true; btn.textContent = 'Wird gebucht…';
  try {
    const tz = 'Europe/Berlin';
    const now = new Date();
    const todayStr = now.toLocaleDateString('sv-SE', { timeZone: tz });
    const nowTimeStr = now.toLocaleTimeString('sv-SE', { timeZone: tz, hour12: false });
    const [nh, nm] = nowTimeStr.split(':').map(Number);
    const minTotalMin = nh * 60 + nm + 30;
    const [sh, sm] = state.selectedTime.split(':').map(Number);
    if (state.selectedDate === todayStr && sh * 60 + sm < minTotalMin) {
      alert('Bitte wählen Sie einen Termin mindestens 30 Minuten in der Zukunft.');
      btn.disabled = false; btn.textContent = 'Termin verbindlich buchen';
      return;
    }
    const res = await fetch(`${API}/booking/create`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        ownerId: state.ownerId,
        userId: state.employeeId,
        businessId: state.businessId || null,
        serviceId: state.serviceId,
        date: state.selectedDate,
        time: state.selectedTime,
        customerName: document.getElementById('custName').value,
        customerEmail: document.getElementById('custEmail').value,
        customerPhone: document.getElementById('custPhone').value,
        website: document.getElementById('bookingWebsite')?.value || ''
      })
    });
    if (!res.ok) throw new Error(await apiFehlertext(res, 'Buchung fehlgeschlagen. Bitte versuchen Sie es erneut.'));
    const data = await res.json().catch(() => null);
    if (data?.booking?.id) {
      document.querySelector('.success-title').textContent = 'Termin bestätigt!';
      document.querySelector('.success-sub').textContent = `${data.booking.room_name ? `Bitte kommen Sie in Raum „${data.booking.room_name}“. ` : ''}Wir freuen uns auf Sie. Eine Bestätigung wird in Kürze gesendet.`;
      goStep('success');
    } else {
      const title = document.querySelector('.success-title');
      const sub = document.querySelector('.success-sub');
      if (title) title.textContent = 'Anfrage verarbeitet';
      if (sub) sub.textContent = 'Vielen Dank.';
      goStep('success');
    }
  } catch (err) {
    const meldung = err instanceof TypeError
      ? 'Verbindung zum Server fehlgeschlagen. Bitte versuchen Sie es erneut.'
      : (err?.message || 'Buchung fehlgeschlagen. Bitte versuchen Sie es erneut.');
    alert('Fehler: ' + meldung);
    btn.disabled = false; btn.textContent = 'Termin verbindlich buchen';
  }
});

init();
