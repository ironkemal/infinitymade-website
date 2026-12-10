import { createClient } from './vendor/supabase-js.js?v=20260813';
import { SUPABASE_URL, SUPABASE_ANON_KEY, API_BASE } from '/supabase-config.js'; // O-01, 11.09.2026
import { standorteFuerNutzer } from './module/standort-zuordnung.js?v=20261123sz1';

const BERLIN_TZ = 'Europe/Berlin';

const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

// ---- DOM refs ----
const $ = (id) => document.getElementById(id);
const loadingEl   = $('loading');
const appEl       = $('app');
const attDate     = $('attDate');
const attGreeting = $('attGreeting');
const attBadge    = $('attBadge');
const attBadgeIcon= $('attBadgeIcon');
const attBadgeText= $('attBadgeText');
const attTimes    = $('attTimes');
const attCheckIn  = $('attCheckIn');
const attCheckOut = $('attCheckOut');
const attDuration = $('attDuration');
const attMsg      = $('attMsg');
const btnCheckIn  = $('btnCheckIn');
const btnCheckOut = $('btnCheckOut');
const spinIn      = $('spinIn');
const spinOut     = $('spinOut');
const btnCheckInLabel  = $('btnCheckInLabel');
const btnCheckOutLabel = $('btnCheckOutLabel');
const bizSelect   = $('bizSelect');
const bizHint     = $('bizHint');
const historyCard = $('historyCard');
const historyList = $('historyList');

let currentUser = null;
let selectedBizId = null;
let todayRecord;
let standortAuswahlNoetig = false;

// ---- Yardımcılar ----
function formatTime(isoStr) {
  if (!isoStr) return '—';
  return new Intl.DateTimeFormat('de-DE', { timeZone: BERLIN_TZ, hour: '2-digit', minute: '2-digit' }).format(new Date(isoStr));
}

function formatDate(isoDate) {
  return new Intl.DateTimeFormat('de-DE', { timeZone: BERLIN_TZ, weekday: 'long', day: 'numeric', month: 'long' }).format(new Date(isoDate + 'T12:00:00Z'));
}

function formatShortDate(isoDate) {
  return new Intl.DateTimeFormat('de-DE', { timeZone: BERLIN_TZ, weekday: 'short', day: 'numeric', month: 'short' }).format(new Date(isoDate + 'T12:00:00Z'));
}

// Pausen (Weiterarbeiten nach dem Auschecken, Korrektur der Praxisleitung) zählen nicht als Arbeitszeit.
function formatDuration(checkIn, checkOut, pauseMinuten = 0) {
  if (!checkIn || !checkOut) return '';
  const diffMs = Math.max(0, new Date(checkOut) - new Date(checkIn) - (pauseMinuten || 0) * 60000);
  const h = Math.floor(diffMs / 3600000);
  const m = Math.floor((diffMs % 3600000) / 60000);
  return `${h}h ${m}m gearbeitet${pauseMinuten > 0 ? ` · Pause ${pauseMinuten} Min.` : ''}`;
}

// Einchecken geht ohne Eintrag oder nach dem Auschecken (dann Weiterarbeiten nach einer Pause).
function eincheckenMoeglich() {
  return todayRecord === null || !!(todayRecord?.check_in_at && todayRecord?.check_out_at);
}
function einLabel() {
  return todayRecord?.check_out_at ? '↓ Weiterarbeiten' : '↓ Einchecken';
}

function greeting() {
  const h = parseInt(new Intl.DateTimeFormat('en-US', { timeZone: BERLIN_TZ, hour: 'numeric', hour12: false }).format(new Date()), 10);
  if (h < 12) return 'Guten Morgen';
  if (h < 18) return 'Guten Tag';
  return 'Guten Abend';
}

function showMsg(text, type = 'success') {
  attMsg.textContent = text;
  attMsg.className = `att-msg ${type}`;
  setTimeout(() => { attMsg.className = 'att-msg'; }, 4000);
}

function setLoading(btn, spin, label, text, isLoading) {
  btn.disabled = isLoading || (btn === btnCheckIn && (
    !eincheckenMoeglich() || bizSelect.disabled || (standortAuswahlNoetig && !selectedBizId)
  ));
  // T14: sagen, warum „Einchecken“ gesperrt ist, statt den Knopf stumm grau zu lassen.
  if (btn === btnCheckIn) bizHint.hidden = !(standortAuswahlNoetig && !selectedBizId && eincheckenMoeglich());
  spin.style.display = isLoading ? 'block' : 'none';
  label.textContent = isLoading ? '…' : text;
}

// ---- API çağrıları ----
async function authHeaders() {
  const { data } = await supabase.auth.getSession();
  const token = data?.session?.access_token;
  return { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` };
}

async function fetchToday() {
  const headers = await authHeaders();
  const res = await fetch(`${API_BASE}/attendance/today`, { headers });
  if (!res.ok) throw new Error('Heute-Status konnte nicht geladen werden');
  return res.json();
}

async function fetchHistory() {
  const headers = await authHeaders();
  // Son 7 günün employee-bazlı kaydını doğrudan Supabase'den çek.
  // Berliner Kalendertag statt UTC: zwischen 0 und 1/2 Uhr fehlte sonst der heutige Tag (Nachprüfung 10.12.2026).
  const dateTo = new Intl.DateTimeFormat('en-CA', { timeZone: BERLIN_TZ }).format(new Date());
  const from = new Date(`${dateTo}T12:00:00Z`);
  from.setUTCDate(from.getUTCDate() - 7);
  const dateFrom = from.toISOString().slice(0, 10);

  const { data, error } = await supabase
    .from('attendance')
    .select('date, check_in_at, check_out_at, status, pause_minuten')
    .eq('employee_id', currentUser.id)
    .gte('date', dateFrom)
    .lte('date', dateTo)
    .order('date', { ascending: false });

  if (error) throw error;
  return data || [];
}

async function fetchBusinesses() {
  const { data: profile, error: profilFehler } = await supabase.from('profiles').select('owner_id, role').eq('id', currentUser.id).single();
  if (profilFehler) throw profilFehler;
  const ownerId = profile?.role === 'owner' ? currentUser.id : profile?.owner_id;
  if (!ownerId) return [];
  const { data, error } = await supabase.from('businesses').select('id, business_name, is_default').eq('owner_id', ownerId);
  if (error) throw error;
  // Mitarbeiter nur zugeordnete Standorte (gleiche Regel wie der Standort-Umschalter im Dashboard).
  return standorteFuerNutzer(supabase, currentUser.id, profile?.role, data || []);
}

// ---- UI güncelle ----
function renderStatus(record) {
  todayRecord = record;
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: BERLIN_TZ }).format(new Date());
  attDate.textContent = formatDate(today);
  attGreeting.textContent = greeting();

  attBadge.className = 'att-badge';
  attTimes.style.display = 'none';
  btnCheckIn.style.display = 'block';
  btnCheckOut.style.display = 'none';
  setLoading(btnCheckIn, spinIn, btnCheckInLabel, einLabel(), false);
  btnCheckOut.disabled = false;

  if (!record) {
    attBadge.classList.add('not-in');
    attBadgeIcon.textContent = '○';
    attBadgeText.textContent = 'Noch nicht eingecheckt';
    return;
  }

  attTimes.style.display = 'flex';
  attCheckIn.textContent = formatTime(record.check_in_at);
  attCheckOut.textContent = formatTime(record.check_out_at);
  attDuration.textContent = record.check_out_at
    ? formatDuration(record.check_in_at, record.check_out_at, record.pause_minuten)
    : (record.pause_minuten > 0 ? `Pause bisher ${record.pause_minuten} Min.` : '');

  if (record.check_out_at) {
    attBadge.classList.add('done');
    attBadgeIcon.textContent = '✓';
    attBadgeText.textContent = 'Arbeitstag abgeschlossen';
    // Weiterarbeiten nach einer Pause: gleicher Tag, die Zeit dazwischen zählt als Pause.
    btnCheckIn.style.display = 'block';
    setLoading(btnCheckIn, spinIn, btnCheckInLabel, einLabel(), false);
    btnCheckOut.style.display = 'none';
    return;
  }

  if (record.status === 'late') {
    attBadge.classList.add('late');
    attBadgeIcon.textContent = '⏰';
    attBadgeText.textContent = 'Eingecheckt (verspätet)';
  } else {
    attBadge.classList.add('present');
    attBadgeIcon.textContent = '●';
    attBadgeText.textContent = 'Eingecheckt';
  }

  btnCheckIn.style.display = 'none';
  btnCheckOut.style.display = 'block';
  btnCheckOutLabel.textContent = '↑ Auschecken';
}

function renderHistory(records) {
  if (!records.length) return;
  historyCard.style.display = 'block';
  historyList.innerHTML = records.map((r) => {
    const dotClass = {
      present: 'dot-present',
      late: 'dot-late',
      incomplete: 'dot-incomplete',
      absent: 'dot-absent',
    }[r.status] || 'dot-absent';

    const timeStr = r.check_in_at
      ? `${formatTime(r.check_in_at)} – ${r.check_out_at ? formatTime(r.check_out_at) : '—'}`
      : '—';

    const dur = formatDuration(r.check_in_at, r.check_out_at, r.pause_minuten);

    return `
      <div class="att-history-row">
        <div class="att-history-dot ${dotClass}"></div>
        <div class="att-history-date">${formatShortDate(r.date)}</div>
        <div class="att-history-times">${timeStr}</div>
        <div class="att-history-dur">${dur}</div>
      </div>
    `;
  }).join('');
}

// ---- Check-in ----
btnCheckIn.addEventListener('click', async () => {
  if (btnCheckIn.disabled) return;
  bizSelect.disabled = true;
  setLoading(btnCheckIn, spinIn, btnCheckInLabel, einLabel(), true);

  try {
    const headers = await authHeaders();
    const res = await fetch(`${API_BASE}/attendance/check-in`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ business_id: selectedBizId }),
    });

    const data = await res.json();

    if (res.status === 409) {
      showMsg('Heute bereits eingecheckt.', 'success');
    } else if (!res.ok) {
      throw new Error(data.error || 'Check-in fehlgeschlagen');
    } else {
      showMsg(data.fortgesetzt ? '✓ Weiterarbeiten gespeichert. Die Zeit seit dem Auschecken zählt als Pause.' : '✓ Erfolgreich eingecheckt!', 'success');
    }

    // Durumu yenile
    const { record } = await fetchToday();
    renderStatus(record);
    // Verlauf auch hier: nach „Weiterarbeiten“ stand dort sonst noch das alte Arbeitsende.
    renderHistory(await fetchHistory().catch(() => [])); // Fehler hier überdeckt nicht die Erfolgsmeldung
  } catch (err) {
    showMsg(err.message, 'error');
  } finally {
    bizSelect.disabled = false;
    setLoading(btnCheckIn, spinIn, btnCheckInLabel, einLabel(), false);
  }
});

// ---- Check-out ----
btnCheckOut.addEventListener('click', async () => {
  setLoading(btnCheckOut, spinOut, btnCheckOutLabel, '↑ Auschecken', true);

  try {
    const headers = await authHeaders();
    const res = await fetch(`${API_BASE}/attendance/check-out`, {
      method: 'POST',
      headers,
    });

    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Check-out fehlgeschlagen');

    showMsg('✓ Auf Wiedersehen! Check-out gespeichert.', 'success');
    const { record } = await fetchToday();
    renderStatus(record);

    // Geçmişi yenile
    const hist = await fetchHistory();
    renderHistory(hist);
  } catch (err) {
    showMsg(err.message, 'error');
  } finally {
    setLoading(btnCheckOut, spinOut, btnCheckOutLabel, '↑ Auschecken', false);
  }
});

// ---- İşyeri seçimi ----
bizSelect.addEventListener('change', () => {
  if (bizSelect.disabled) return;
  selectedBizId = bizSelect.value || null;
  setLoading(btnCheckIn, spinIn, btnCheckInLabel, einLabel(), false);
});

// ---- Init ----
async function init() {
  const { data: { session } } = await supabase.auth.getSession();
  if (!session) {
    window.location.href = '/login.html';
    return;
  }
  currentUser = session.user;

  try {
    // İşyerlerini yükle
    const businesses = await fetchBusinesses();
    if (businesses.length > 1) {
      standortAuswahlNoetig = true;
      bizSelect.style.display = 'block';
      // Optionen per DOM statt innerHTML: Standortnamen sind Eingaben der Praxis (Review 23.11.2026, XSS).
      bizSelect.replaceChildren(new Option('— Standort wählen —', ''), ...businesses.map((b) => new Option(b.business_name || 'Standort', b.id)));
    } else if (businesses.length === 1) {
      selectedBizId = businesses[0].id;
    }

    // Bugünkü durum
    const { record } = await fetchToday();
    renderStatus(record);

    // Geçmiş
    const hist = await fetchHistory();
    renderHistory(hist);
  } catch (err) {
    console.error('[attendance init]', err);
    showMsg('Fehler beim Laden. Bitte Seite neu laden.', 'error');
  } finally {
    loadingEl.style.display = 'none';
    appEl.style.display = 'block';
  }
}

init();
