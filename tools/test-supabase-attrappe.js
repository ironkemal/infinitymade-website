/**
 * Kleine Datenbank im Speicher für Tests: dieselben Aufrufketten wie supabase-js, aber mit echten Zeilen und Filtern.
 *
 * Warum: Eine Attrappe, die nur vorbereitete Antworten gibt, merkt nicht, ob `.is('booking_id', null)` fehlt oder ob nach
 * einem Abbruch ein halber Stand stehen bleibt. Zuerst benutzt: module/logo-termin.test.js. Nur für Tests, keine echten Daten.
 */

/** @typedef {Record<string, any>} Zeile */

/**
 * @param {Record<string, Zeile[]>} tabellen  werden verändert, damit der Test den Endstand lesen kann
 * @param {{ fehler?: (vorgang: { tabelle: string, art: string, nr: number, werte?: any }) => string | null | undefined }} [opt]
 */
export function datenbank(tabellen, { fehler } = {}) {
  /** @type {{ tabelle: string, art: string, nr: number, werte?: any }[]} */
  const vorgaenge = [];
  let neueId = 0;
  const finde = (/** @type {string} */ t, /** @type {any} */ id) => (tabellen[t] || []).find((z) => z.id === id) || null;
  /** @param {string} tabelle @param {Zeile} z */
  const mitVerweisen = (tabelle, z) => {
    if (tabelle === 'prescription_sessions') return { ...z, bookings: finde('bookings', z.booking_id), prescriptions: finde('prescriptions', z.prescription_id) };
    if (tabelle === 'bookings') return { ...z, services: finde('services', z.service_id) };
    if (tabelle === 'prescriptions') return { ...z, prescription_sessions: (tabellen.prescription_sessions || []).filter((s) => s.prescription_id === z.id) };
    return { ...z };
  };
  return {
    tabellen,
    vorgaenge,
    /** @param {string} tabelle @returns {any} */
    from(tabelle) {
      const liste = (tabellen[tabelle] ||= []);
      /** @type {((z: Zeile) => boolean)[]} */
      const filter = [];
      let art = 'select', einzeln = '', grenze = Infinity;
      /** @type {any} */ let werte;
      /** @type {any} */ let opt = {};
      /** @type {{ spalte: string, auf: boolean } | null} */ let ordnung = null;
      const fuehreAus = () => {
        const vorgang = { tabelle, art, nr: vorgaenge.filter((v) => v.tabelle === tabelle && v.art === art).length + 1, werte };
        vorgaenge.push(vorgang);
        const meldung = fehler?.(vorgang);
        if (meldung) return { data: null, count: null, error: { message: meldung } };
        let treffer = liste.filter((z) => filter.every((f) => f(z)));
        if (art === 'insert') {
          treffer = (Array.isArray(werte) ? werte : [werte]).map((w) => ({ id: `${tabelle}-neu-${++neueId}`, ...w }));
          liste.push(...treffer);
        } else if (art === 'update') treffer.forEach((z) => Object.assign(z, werte));
        else if (art === 'upsert') {
          const schluessel = String(opt.onConflict || 'id').split(',');
          treffer = (Array.isArray(werte) ? werte : [werte]).map((w) => {
            const alt = liste.find((z) => schluessel.every((k) => z[k] === w[k]));
            if (alt) return opt.ignoreDuplicates ? alt : Object.assign(alt, w);
            const neu = { id: `${tabelle}-neu-${++neueId}`, booking_id: null, ...w };
            liste.push(neu);
            return neu;
          });
        }
        const o = ordnung;
        if (o) treffer = [...treffer].sort((a, b) => (a[o.spalte] > b[o.spalte] ? 1 : a[o.spalte] < b[o.spalte] ? -1 : 0) * (o.auf ? 1 : -1));
        const data = treffer.slice(0, grenze).map((z) => mitVerweisen(tabelle, z));
        if (einzeln) {
          if (einzeln === 'single' && data.length !== 1) return { data: null, error: { message: `${data.length} Zeilen` } };
          return { data: data[0] || null, error: null };
        }
        return { data: opt.head ? null : data, count: treffer.length, error: null };
      };
      const wert = (/** @type {Zeile} */ z, /** @type {string} */ s) => z[s] ?? null;
      const abfrage = /** @type {any} */ ({
        select(/** @type {string} */ _s, /** @type {any} */ o) { if (art === 'select') opt = o || {}; return abfrage; },
        insert(/** @type {any} */ w) { art = 'insert'; werte = w; return abfrage; },
        update(/** @type {any} */ w) { art = 'update'; werte = w; return abfrage; },
        upsert(/** @type {any} */ w, /** @type {any} */ o) { art = 'upsert'; werte = w; opt = o || {}; return abfrage; },
        eq(/** @type {string} */ s, /** @type {any} */ w) { filter.push((z) => wert(z, s) === w); return abfrage; },
        is(/** @type {string} */ s, /** @type {any} */ w) { filter.push((z) => wert(z, s) === w); return abfrage; },
        in(/** @type {string} */ s, /** @type {any[]} */ w) { filter.push((z) => w.includes(wert(z, s))); return abfrage; },
        not(/** @type {string} */ s, /** @type {string} */ op, /** @type {any} */ w) {
          if (op !== 'is') throw new Error(`Attrappe kennt not.${op} nicht`);
          filter.push((z) => wert(z, s) !== w);
          return abfrage;
        },
        order(/** @type {string} */ spalte, /** @type {any} */ o) { ordnung = { spalte, auf: o?.ascending !== false }; return abfrage; },
        limit(/** @type {number} */ n) { grenze = n; return abfrage; },
        single() { einzeln = 'single'; return abfrage; },
        maybeSingle() { einzeln = 'maybe'; return abfrage; },
        then(/** @type {any} */ gut, /** @type {any} */ schlecht) { return Promise.resolve().then(fuehreAus).then(gut, schlecht); },
      });
      return abfrage;
    },
  };
}
