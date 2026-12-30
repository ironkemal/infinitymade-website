// @ts-check
/**
 * kalender-status.js — abgesagte Termine im Kalender und die Erklärung der Zeichen (Kemal, 26.12.2026).
 *
 * Bis dahin verschwand ein abgesagter Termin spurlos: Niemand sah, dass dort eine Lücke entstanden ist.
 * Jetzt steht er mit halber Breite und orangefarbener Kante da; die andere Hälfte bleibt frei zum Anklicken.
 *
 * Bewusst eine EIGENE Abfrage und eigene Elemente statt der Terminliste aus Tag und Woche: Dort rechnen Spuren,
 * Rasterstunden, Spaltenplan und Standorthinweis mit jedem Eintrag, und eine Absage würde echte Termine schmaler
 * machen oder verschieben. Eine Absage belegt nichts; deshalb tragen ihre Elemente auch nicht die Terminklassen.
 * In der Monatsansicht fehlt sie absichtlich, dort zählt jede Zeile.
 */
import { STATUS_KANTE, STATUS_NAME } from './kalender-farben.js?v=20261228rv1';
import { termineDesStandorts } from './standort-plan-laden.js?v=20261209sr1';
import { parseNameMitGeburt } from './termin-patient-bezug.js?v=20261228rv1';
import { anzeigeName } from './kalender-block.js?v=20261230pp1';
import { oeffneBlatt } from './mobil-blatt.js?v=20261226tm1';

/** @typedef {{ id: string, user_id: string, start_time: string, end_time: string, customer_name?: string, cancelled_at?: string | null, cancellation_reason?: string | null, services?: { title?: string } | null }} Absage */

const PLUS = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>';
const minuten = (/** @type {string | Date} */ z) => { const d = new Date(z); return d.getHours() * 60 + d.getMinutes(); };
const uhr = (/** @type {string} */ z) => new Date(z).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });
const zwei = (/** @type {number} */ n) => String(n).padStart(2, '0');
const ortszeit = (/** @type {string} */ z) => { const d = new Date(z); return `${d.getFullYear()}-${zwei(d.getMonth() + 1)}-${zwei(d.getDate())}T${zwei(d.getHours())}:${zwei(d.getMinutes())}`; };

/**
 * Reine Hilfe (testbar): Welche Absagen einer Spalte werden gezeigt, und liegt schon ein neuer Termin darauf?
 * Wurde derselbe Platz mehrfach abgesagt, zählt die jüngste Absage.
 * @param {Absage[]} absagen @param {{ start_time: string, end_time: string }[]} termine
 */
export function planeAbsagen(absagen, termine) {
  const trifft = (/** @type {any} */ a, /** @type {any} */ b) => new Date(a.start_time) < new Date(b.end_time) && new Date(b.start_time) < new Date(a.end_time);
  /** @type {{ absage: Absage, belegt: boolean }[]} */ const plan = [];
  for (const a of [...absagen].sort((x, y) => String(y.cancelled_at || '').localeCompare(String(x.cancelled_at || '')))) {
    if (plan.some((p) => trifft(p.absage, a))) continue;
    plan.push({ absage: a, belegt: termine.some((t) => trifft(t, a)) });
  }
  return plan;
}

/**
 * Nach dem Zeichnen von Tag oder Woche aufrufen. Lädt nach und stört das Raster nicht; ein Fehler bleibt still, der Kalender ist ohne vollständig nutzbar.
 * @param {{ supabase: any, ownerId: string, businessId: string | null, empIds: string[], spalten: HTMLElement | null, slotPx: number,
 *   woche?: boolean, moveAktiv?: boolean, onNeu: (o: { timeStr: string, empId: string | null }) => unknown }} o
 */
export async function zeigeAbsagen({ supabase, ownerId, businessId, empIds, spalten, slotPx, woche = false, moveAktiv = false, onNeu }) {
  if (!spalten || document.documentElement?.dataset?.design !== 'neu') return;
  const felder = /** @type {HTMLElement[]} */ ([...spalten.querySelectorAll('.dv-col-slots, .wv-col-slots')]);
  const zeiten = felder.map((f) => /** @type {HTMLElement | null} */ (f.querySelector('.dv-slot'))?.dataset.time || '').filter(Boolean).sort();
  if (!zeiten.length || !empIds.length) return;
  const { data, error } = await supabase.from('bookings')
    .select('id,user_id,business_id,start_time,end_time,customer_name,cancelled_at,cancellation_reason,services(title)')
    .eq('owner_id', ownerId).eq('status', 'cancelled').is('group_parent_id', null).in('user_id', empIds)
    .gte('start_time', new Date(`${zeiten[0].slice(0, 10)}T00:00:00`).toISOString())
    .lte('start_time', new Date(`${zeiten[zeiten.length - 1].slice(0, 10)}T23:59:59`).toISOString());
  if (error || !data?.length) return;
  const alle = /** @type {Absage[]} */ (termineDesStandorts(data, businessId));
  for (const feld of felder) {
    const slots = /** @type {NodeListOf<HTMLElement>} */ (feld.querySelectorAll('.dv-slot'));
    const erster = slots[0]?.dataset.time;
    if (!erster || !feld.isConnected) continue;   // inzwischen neu gezeichnet
    const emp = woche ? null : slots[0].dataset.empId || null, tag = erster.slice(0, 10), ab = minuten(erster), bis = ab + slots.length * 30;
    const bloecke = /** @type {(HTMLElement & { _termin?: any })[]} */ ([...feld.querySelectorAll('.dv-booking-block, .wv-booking-block')]);
    const hier = alle.filter((a) => ortszeit(a.start_time).slice(0, 10) === tag && (!emp || a.user_id === emp) && minuten(a.start_time) >= ab && minuten(a.start_time) < bis);
    for (const { absage, belegt } of planeAbsagen(hier, bloecke.map((b) => b._termin).filter(Boolean))) {
      if (belegt && woche) continue;   // Spalte zu schmal für beide; der neue Termin geht vor
      if (belegt) for (const b of bloecke) if (b._termin && planeAbsagen([absage], [b._termin])[0].belegt) b.classList.add('kal-neben-absage');
      const k = document.createElement('button'), name = parseNameMitGeburt(absage.customer_name).name || absage.services?.title || 'Termin';
      k.type = 'button'; k.className = 'kal-absage' + (belegt ? ' kal-absage--belegt' : '');
      k.style.top = `${(minuten(absage.start_time) - ab) / 30 * slotPx}px`;
      k.style.height = `${Math.max((new Date(absage.end_time).getTime() - new Date(absage.start_time).getTime()) / 60000 / 30 * slotPx, 28)}px`;
      if (moveAktiv) k.style.pointerEvents = 'none';
      k.title = `${name}\n${uhr(absage.start_time)} · ${STATUS_NAME.cancelled}`;
      const oben = document.createElement('span'), unten = document.createElement('span');
      oben.className = 'kal-absage-name'; oben.textContent = woche ? name : anzeigeName(name);   // wie der Termin daneben
       unten.className = 'kal-absage-status'; unten.textContent = STATUS_NAME.cancelled;
      k.append(oben, unten);
      k.addEventListener('click', (ev) => { ev.stopPropagation(); zeigeAbsage(absage, name, onNeu); });
      feld.append(k);
    }
  }
}

/** Was war das, wann und warum abgesagt? Dazu der naheliegende nächste Schritt. */
function zeigeAbsage(/** @type {Absage} */ a, /** @type {string} */ name, /** @type {(o: { timeStr: string, empId: string | null }) => unknown} */ onNeu) {
  oeffneBlatt({ titel: name, fuellen: ({ inhalt, gruppe, zeile }) => {
    const tag = new Date(a.start_time).toLocaleDateString('de-DE', { weekday: 'long', day: 'numeric', month: 'long' });
    for (const text of [
      `${tag}, ${uhr(a.start_time)}–${uhr(a.end_time)}${a.services?.title ? ` · ${a.services.title}` : ''}`,
      `${a.cancelled_at ? `Abgesagt am ${new Date(a.cancelled_at).toLocaleDateString('de-DE')}` : 'Abgesagt'} · ${a.cancellation_reason || 'kein Grund angegeben'}`,
    ]) { const p = document.createElement('p'); p.className = 'px-blatt-unter'; p.textContent = text; inhalt.append(p); }
    if (new Date(a.end_time) > new Date()) zeile(gruppe(), { text: `Neuen Termin um ${uhr(a.start_time)} eintragen`, symbol: PLUS, tun: () => onNeu({ timeStr: ortszeit(a.start_time), empId: a.user_id }) });
  } });
}

/** Zeichen für die Legende: ein kleiner Termin mit farbiger Kante; bei der Absage nur halb so breit. */
export function statusZeichen(/** @type {keyof typeof STATUS_NAME} */ art) {
  return `<i class="kv-status${art === 'cancelled' ? ' kv-status--halb' : ''}" style="--kante:${STATUS_KANTE[art]}" aria-hidden="true"></i>`;
}
export const LEGENDE_STATUS = /** @type {(keyof typeof STATUS_NAME)[]} */ (['confirmed', 'pending', 'completed', 'no_show', 'cancelled']);

/** @type {Partial<Record<keyof typeof STATUS_NAME, string>>} */
const ZEICHEN_TEXT = { pending: 'Reserviert, noch nicht verbindlich', cancelled: 'Abgesagt, der Platz daneben ist frei' };

/** Am Handy ist über dem Raster kein Platz: die Erklärung als Blatt. */
export function zeigeZeichenBlatt() {
  oeffneBlatt({ titel: 'Farben und Zeichen', klasse: 'px-blatt--zeichen', fuellen: ({ gruppe }) => {
    const zeile = (/** @type {HTMLElement} */ g, /** @type {string} */ zeichen, /** @type {string} */ text) => {
      const p = document.createElement('p'); p.className = 'px-zeichen'; p.innerHTML = `<span>${zeichen}</span>`; p.append(text); g.append(p);
    };
    const kante = gruppe('Kante links: Stand des Termins');
    for (const art of LEGENDE_STATUS) zeile(kante, statusZeichen(art), ZEICHEN_TEXT[art] || STATUS_NAME[art]);
    const flaeche = gruppe('Fläche');
    zeile(flaeche, '<i class="kv-farben" aria-hidden="true"><b></b><b></b><b></b></i>', 'Farbe der Leistung');
    const raster = gruppe('Raster');
    for (const [art, text] of [['frei', 'Frei'], ['pause', 'Pause'], ['zu', 'Nicht verfügbar']]) zeile(raster, `<i class="kv-muster kv-muster--${art}" aria-hidden="true"></i>`, text);
  } });
}
