/**
 * mitarbeiter-tagesplan.js — Tagesplan einer Person (Team → Person → Kalender).
 *
 * Aus dashboard.js (`loadEmpDaySchedule`) herausgezogen. Zwei Gründe:
 * - Die alte Fassung las `time_offs` mit `select('*')` und zeigte Kollegen den Krankheitsgrund.
 * - Alle Werte aus der Datenbank werden als Text ausgegeben, nie als HTML.
 * Ein Ladefehler ist nie „Keine Termine“: Wer plant, hielte die Person sonst für frei.
 */
import { ladeAbwesenheitenMitStatus, istAbwesend, abwesenheitsGrund, ABWESENHEIT_AUSFALL } from './abwesenheit.js?v=20261129ab1';

/** @param {unknown} wert */
const sicher = wert => String(wert ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;')
  .replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
/** Nur echte Farbwerte in style="…"; alles andere fällt auf die Markenfarbe zurück. @param {unknown} wert */
const sichereFarbe = wert => (/^#[0-9a-f]{3,8}$/i.test(String(wert ?? '')) ? String(wert) : 'var(--primary)');
/** @param {string} text */
const leer = text => `<div class="emp-day-empty">${sicher(text)}</div>`;

let generation = 0;

/**
 * @param {{ supabase: any, liste: any, empId: string, datum: string, darfBearbeiten: boolean,
 *   fmtTime: (iso: string) => string, oeffneTermin: (termin: any) => void }} deps
 */
export async function zeigeMitarbeiterTag({ supabase, liste, empId, datum, darfBearbeiten, fmtTime, oeffneTermin }) {
  if (!liste) return;
  // Schnelles Blättern: Eine späte Antwort darf nicht den Plan eines anderen Tages oder Kollegen zeigen.
  const lauf = ++generation;
  liste.innerHTML = leer('Lädt…');
  const vonISO = new Date(datum + 'T00:00:00').toISOString();
  const bisISO = new Date(datum + 'T23:59:59').toISOString();

  /** @type {any[]} */
  let termine;
  /** @type {{ zeilen: any[], unvollstaendig: boolean }} */
  let abwesend;
  try {
    const [terminAntwort, abwesenheiten] = await Promise.all([
      supabase.from('bookings').select('*,services(title,color,code)')
        .eq('user_id', empId)
        .gte('start_time', vonISO)
        .lte('start_time', bisISO)
        .neq('status', 'cancelled').order('start_time'),
      ladeAbwesenheitenMitStatus(supabase, { empIds: [empId], vonISO, bisISO }),
    ]);
    if (terminAntwort.error) throw terminAntwort.error;
    termine = terminAntwort.data || [];
    abwesend = abwesenheiten;
  } catch {
    if (lauf === generation) liste.innerHTML = leer('Tagesplan konnte nicht geladen werden. Bitte erneut öffnen.');
    return;
  }
  if (lauf !== generation) return;

  const teile = [];
  if (abwesend.unvollstaendig) teile.push(leer(ABWESENHEIT_AUSFALL));
  // `note` enthält nur die automatische Tageszahl („5 Arbeitstage“) und ist hier kein Grund.
  for (const zeile of abwesend.zeilen.map(z => ({ ...z, note: null })).filter(z => istAbwesend([z], empId, datum))) {
    teile.push(`<div class="emp-slot emp-slot-leave">
      <span class="emp-slot-time">Ganztags</span>
      <div class="emp-slot-info">
        <div class="emp-slot-customer">${sicher(abwesenheitsGrund([zeile], empId, datum) || 'Abwesend')}</div>
      </div>
    </div>`);
  }
  for (const b of termine) {
    const code = b.services?.code
      ? `<span style="font-size:10px;color:var(--text-muted);margin-left:4px;background:var(--bg-elevated);padding:1px 4px;border-radius:3px;">${sicher(b.services.code)}</span>` : '';
    teile.push(`<div class="emp-slot" data-bk-id="${sicher(b.id)}" style="border-left:3px solid ${sichereFarbe(b.services?.color)};">
      <span class="emp-slot-time">${sicher(fmtTime(b.start_time))}${b.end_time ? ' – ' + sicher(fmtTime(b.end_time)) : ''}</span>
      <div class="emp-slot-info">
        <div class="emp-slot-customer">${sicher(b.customer_name || '—')}</div>
        <div class="emp-slot-service">${sicher(b.services?.title || '—')} ${code}</div>
      </div>
      ${darfBearbeiten ? '<span class="btn-icon" style="opacity:.5;font-size:12px;">✏️</span>' : ''}
    </div>`);
  }
  liste.innerHTML = teile.length ? teile.join('') : leer('Keine Termine');

  if (!darfBearbeiten) return;
  liste.querySelectorAll('[data-bk-id]').forEach((/** @type {any} */ el) => {
    el.addEventListener('click', () => {
      const termin = termine.find(b => b.id === el.dataset.bkId);
      if (termin) oeffneTermin(termin);
    });
  });
}
