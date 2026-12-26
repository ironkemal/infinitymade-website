// Termine aus einer bestätigten Terminanfrage anlegen.
//
// Liegt bewusst ausserhalb von server.js: server.js laesst sich nicht importieren
// (es startet beim Import den Server und braucht echte Env-Variablen), deshalb waere
// diese Logik dort nicht testbar — und genau hier steckte der Fehler, dass in
// bookings die Spalte employee_id beschrieben wurde, die es gar nicht gibt.
//
// Wichtig fuer alle Aenderungen hier:
//   * Der Therapeut steht in bookings.user_id (NOT NULL). Eine Spalte employee_id
//     gibt es in bookings nicht — die liegt nur in booking_requests.
//   * Die Doppelbuchungs-Sperre der Datenbank lautet
//     EXCLUDE USING gist (user_id WITH =, tstzrange(start_time,end_time) WITH &&)
//     WHERE (status = 'confirmed' AND group_parent_id IS NULL)
//     Sie greift also ausschliesslich ueber user_id. Ohne user_id waere jeder
//     Termin unsichtbar fuer die Sperre.

import { sitzungszahlGueltig } from './public-guards.js';

/**
 * @param {{
 *   supabase: any,
 *   berlinLocalToUTC: (dateStr: string, timeStr: string) => Date,
 *   generateRecurringDates: (startDate: string, recurrence: string, count: number) => string[],
 *   getAvailableSlots: (...args: any[]) => Promise<any>,
 *   konfliktePruefen?: (ownerId: string, empId: string, dateStr: string, timeStr: string, duration: number, serviceId: string | null, businessId?: string | null) => Promise<{ grund: string, sperre: boolean }[]>,
 * }} deps
 */
export function createBookingsFromRequestFactory({
  supabase,
  berlinLocalToUTC,
  generateRecurringDates,
  getAvailableSlots,
  konfliktePruefen,
}) {
  // Ist die Wunschzeit an diesem Tag beim Therapeuten wirklich frei?
  // Die DB-Sperre allein reicht nicht: ein laut Sperre "freier" Slot kann trotzdem
  // ein Feiertag, ein Urlaubstag oder ausserhalb der Arbeitszeiten liegen.
  /**
   * @param {string} empId
   * @param {string} dateStr
   * @param {string} timeStr
   * @param {number} duration
   * @param {string | null} [serviceId]
   */
  async function slotIstFrei(empId, dateStr, timeStr, duration, serviceId) {
    // `undefined` = Standard-Raster aus getAvailableSlots (SLOT_STEP_MINUTES).
    // Mit dem alten festen 30er-Raster galt eine Wunschzeit wie 09:45 faelschlich als belegt.
    const avail = await getAvailableSlots(empId, dateStr, duration, null, 0, undefined, serviceId || null);
    if (avail.reason) return false;
    const slotTimes = (avail.slots || []).map((/** @type {any} */ s) => (typeof s === 'string' ? s : s.time || s.start || '').substring(0, 5));
    return slotTimes.includes(timeStr.substring(0, 5));
  }

  // Manuelles Bestätigen durch den Inhaber: Er entscheidet, nicht der Slot-Filter.
  // getAvailableSlots blendet jeden Konflikt aus — auch reine Hinweise wie fehlender
  // Zertifikatsnachweis, Urlaub oder Pause. Folge: jede MLD-Anfrage lieferte
  // „Wunschtermin inzwischen belegt", obwohl nur ein Zertifikat fehlte (Live 06.12.2026).
  // Harte Konflikte (sperre) blockieren weiter, mit dem echten Grund; weiche werden Warnung.
  /**
   * @param {string} ownerId
   * @param {string} empId
   * @param {string} dateStr
   * @param {string} timeStr
   * @param {number} duration
   * @param {string | null} [serviceId]
   * @param {string | null} [businessId]
   * @returns {Promise<{ frei: boolean, grund?: string, warnungen: string[] }>}
   */
  async function wunschPruefen(ownerId, empId, dateStr, timeStr, duration, serviceId, businessId = null) {
    if (await slotIstFrei(empId, dateStr, timeStr, duration, serviceId)) return { frei: true, warnungen: [] };
    if (!konfliktePruefen) return { frei: false, warnungen: [] };
    const konflikte = await konfliktePruefen(ownerId, empId, dateStr, timeStr, duration, serviceId || null, businessId);
    const hart = konflikte.find(k => k.sperre);
    if (hart) return { frei: false, grund: hart.grund, warnungen: [] };
    if (!konflikte.length) {
      return { frei: false, grund: 'Der Wunschtermin liegt nicht im Terminraster oder ist im verbundenen Google-Kalender belegt.', warnungen: [] };
    }
    return { frei: true, warnungen: konflikte.map(k => k.grund) };
  }

  /**
   * @param {any} bookReq
   * @param {string} ownerId
   * @param {string} empId
   * @param {string} patName
   * @param {{ leadId?: string | null, dauer?: number, commit?: (rows: any[], result: any) => Promise<any> }} [options]
   */
  return async function createBookingsFromRequest(bookReq, ownerId, empId, patName, options = {}) {
    // Bestätigung (approve) und Gegenangebot (accept-offer) übergeben commit
    // (anfrage-commit.js): vor dem RPC werden keine Termine geschrieben. Nur das
    // automatische Annehmen schreibt weiterhin direkt.
    /** @type {any[]} */
    const plannedRows = [];
    // Patientenakte (lead-aus-anfrage.js) an jeden Termin — ohne sie fehlte der
    // Patient unter „Patienten" (canli-test 21.10.2026). NULL bleibt erlaubt.
    // Standort der Leistung: Ohne business_id legt der DB-Trigger den Termin auf den Standort des
    // Therapeuten bzw. den Standard-Standort. Gehört die Leistung zu einem anderen Standort, lehnt
    // 23514 den Termin ab („Leistung gehört nicht zum Standort“ — Live 06.12.2026, Standort Nord).
    // Nur ohne Leistungsteilung (data_sharing_settings.services): mit Teilung gilt weiter der
    // Standort des Therapeuten (db-ustasi 06.12.2026).
    /** @type {string | null} */
    let leistungStandort = null;
    const mitAkte = (/** @type {any} */ row) => {
      const mitLead = options.leadId ? { ...row, lead_id: options.leadId } : row;
      return leistungStandort && !mitLead.business_id ? { ...mitLead, business_id: leistungStandort } : mitLead;
    };
    const insertBooking = async (/** @type {any} */ zeile) => {
      const row = mitAkte(zeile);
      if (options.commit) {
        plannedRows.push(row);
        return { data: { id: `planned-${plannedRows.length}` }, error: null };
      }
      return supabase.from('bookings').insert(row).select('id').single();
    };
    let duration = 30;
    if (bookReq.service_id) {
      const { data: svc, error: serviceError } = await supabase.from('services')
        .select('duration_minutes, business_id').eq('id', bookReq.service_id).maybeSingle();
      if (options.commit && (serviceError || !svc)) throw serviceError || new Error('Leistung nicht gefunden');
      if (svc?.duration_minutes) duration = svc.duration_minutes;
      if (svc?.business_id) {
        const { data: teilung } = await supabase.from('data_sharing_settings')
          .select('services').eq('owner_id', ownerId).maybeSingle();
        if (teilung?.services !== true) leistungStandort = svc.business_id;
      }
    }

    if (options.dauer) duration = options.dauer;

    const hatWunschzeit = Boolean(bookReq.preferred_date && bookReq.preferred_time);

    // Der Wunschtermin kann zwischen Anfrage und Bestaetigung an jemand anderen
    // vergeben worden sein. Vorher pruefen, damit der Praxisinhaber eine klare
    // Meldung bekommt statt eines Datenbankfehlers.
    /** @type {string[]} */
    const warnungen = [];
    if (hatWunschzeit) {
      if (options.commit) {
        const pruefung = await wunschPruefen(ownerId, empId, bookReq.preferred_date, bookReq.preferred_time, duration, bookReq.service_id, leistungStandort);
        if (!pruefung.frei) return pruefung.grund ? { conflict: true, reason: pruefung.grund } : { conflict: true };
        warnungen.push(...pruefung.warnungen);
      } else {
        const frei = await slotIstFrei(empId, bookReq.preferred_date, bookReq.preferred_time, duration, bookReq.service_id);
        if (!frei) return { conflict: true };
      }
    }

    const startTime = hatWunschzeit
      ? berlinLocalToUTC(bookReq.preferred_date, bookReq.preferred_time).toISOString()
      : new Date().toISOString();
    const endUTC = new Date(new Date(startTime).getTime() + duration * 60000).toISOString();

    const { data: booking, error: bookErr } = await insertBooking({
      user_id: empId, owner_id: ownerId, service_id: bookReq.service_id || null,
      customer_name: patName, start_time: startTime, end_time: endUTC, status: 'confirmed',
    });
    // 23P01 = no_overlapping_bookings. Zwischen Pruefung und Insert kann jemand
    // schneller gewesen sein — die DB-Sperre bleibt der letzte, verlaessliche Schutz.
    if (bookErr?.code === '23P01') return { conflict: true };
    if (bookErr) throw bookErr;

    // Alle entstandenen Termine mitfuehren: booking_id allein reicht beim Stornieren
    // nicht, sonst blieben die Folgetermine einer Serie als Geistertermine stehen.
    const alleIds = [booking.id];

    // Auto-schedule remaining sessions for unambiguous frequencies (deterministic, no AI).
    // "2x/Woche" etc. need a second/third weekday we were never told, so we don't guess —
    // the owner books those manually via the existing series tool.
    let extraCreated = 0;
    let extraConflicts = 0;
    // Vor der Serienberechnung prüfen, auch für ältere Einträge: Bei ungültiger Zahl
    // entsteht nur der erste Termin, die Serie plant die Praxis selbst.
    const zahlGueltig = sitzungszahlGueltig(bookReq.verordnung_sitzungen);
    const sessionsTotal = zahlGueltig ? Number(bookReq.verordnung_sitzungen) || 1 : 1;
    let needsManualScheduling = !zahlGueltig;
    /** @type {{ date: string, time: string, grund: string }[]} */
    const folgeKonflikte = [];
    // Ausdrückliche Folgetermine aus der Bestätigungsmaske (Vorschlag aus den Wunschtagen, von der
    // Praxis angepasst). Gilt statt der Frequenz-Automatik — auch eine leere Liste: dann nur der erste Termin.
    const explizit = Boolean(options.commit) && Array.isArray(bookReq.folgetermine);
    if (explizit) {
      const geplant = [[Date.parse(startTime), Date.parse(endUTC)]];
      for (const f of bookReq.folgetermine) {
        try {
          const von = berlinLocalToUTC(f.date, f.time).getTime();
          const bis = von + duration * 60000;
          if (geplant.some(([a, b]) => von < b && bis > a)) {
            extraConflicts++; folgeKonflikte.push({ date: f.date, time: f.time, grund: 'Überschneidet sich mit einem anderen Termin dieser Serie.' });
            continue;
          }
          const pruefung = await wunschPruefen(ownerId, empId, f.date, f.time, duration, bookReq.service_id, leistungStandort);
          if (!pruefung.frei) {
            extraConflicts++; folgeKonflikte.push({ date: f.date, time: f.time, grund: pruefung.grund || 'Termin ist nicht frei.' });
            continue;
          }
          for (const w of pruefung.warnungen) if (!warnungen.includes(w)) warnungen.push(w);
          const st = new Date(von).toISOString();
          const { data: extra, error: extraErr } = await insertBooking({
            user_id: empId, owner_id: ownerId, service_id: bookReq.service_id || null,
            customer_name: patName, start_time: st, end_time: new Date(bis).toISOString(), status: 'confirmed',
          });
          if (extraErr) { extraConflicts++; folgeKonflikte.push({ date: f.date, time: f.time, grund: 'Termin konnte nicht angelegt werden.' }); continue; }
          extraCreated++; alleIds.push(extra.id); geplant.push([von, bis]);
        } catch {
          extraConflicts++; folgeKonflikte.push({ date: f.date, time: f.time, grund: 'Termin konnte nicht geprüft werden.' });
        }
      }
    } else if (sessionsTotal > 1 && bookReq.preferred_date && bookReq.preferred_time) {
      // Das Anfrageformular speichert die Frequenz aus FREQUENZ_OPTIONS („1x pro Woche"),
      // ältere Anfragen „1x/Woche" — beide meinen dasselbe. Vorher wurde aus
      // „1x pro Woche" mit 6 Sitzungen nur 1 Termin (canli-test 21.10.2026).
      const freq = String(bookReq.frequenz || '').trim();
      const taeglich = /^t(ä|ae|a)glich$/i.test(freq);
      const woechentlich = /^1\s*x\s*(\/|pro)\s*woche$/i.test(freq);
      if (taeglich || woechentlich) {
        const recurrence = taeglich ? 'daily' : 'weekly';
        const remainingDates = generateRecurringDates(bookReq.preferred_date, recurrence, sessionsTotal).slice(1);
        for (const dateStr of remainingDates) {
          try {
            if (options.commit) {
              const folge = await wunschPruefen(ownerId, empId, dateStr, bookReq.preferred_time, duration, bookReq.service_id, leistungStandort);
              if (!folge.frei) { extraConflicts++; continue; }
            } else if (!await slotIstFrei(empId, dateStr, bookReq.preferred_time, duration, bookReq.service_id)) {
              extraConflicts++;
              continue;
            }
            const st = berlinLocalToUTC(dateStr, bookReq.preferred_time).toISOString();
            const et = new Date(new Date(st).getTime() + duration * 60000).toISOString();
            const { data: extra, error: extraErr } = await insertBooking({
              user_id: empId, owner_id: ownerId, service_id: bookReq.service_id || null,
              customer_name: patName, start_time: st, end_time: et, status: 'confirmed',
            });
            if (extraErr) { extraConflicts++; } else { extraCreated++; alleIds.push(extra.id); }
          } catch {
            extraConflicts++;
          }
        }
      } else {
        needsManualScheduling = true;
      }
    }

    const result = {
      booking_id: booking.id,
      booking_ids: alleIds,
      sessions_total: sessionsTotal,
      sessions_created: 1 + extraCreated,
      sessions_conflicts: extraConflicts,
      needs_manual_scheduling: needsManualScheduling,
      ...(warnungen.length ? { warnungen } : {}),
      ...(folgeKonflikte.length ? { folge_konflikte: folgeKonflikte } : {}),
      ...(explizit ? { serie_ausdruecklich: true } : {}),
    };
    return options.commit ? options.commit(plannedRows, result) : result;
  };
}
