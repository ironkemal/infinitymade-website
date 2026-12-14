// Gemischter Testbestand für „Offene Posten“ (nur Tests und tools/browser-probe/offene-posten-probe.mjs, keine echten Daten).

/** @param {number} n */
export const ID = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

/** Kleine Datenbank-Attrappe mit echten Filtern: ein vergessenes `.eq('owner_id')` fällt auf. @param {Record<string, any[]>} tabellen @param {string[]} [kaputt] */
export function db(tabellen, kaputt = []) {
  /** @type {string[]} */
  const ohneMandant = [];
  /** @param {any} z @param {string} pfad */
  const wert = (z, pfad) => pfad.split('.').reduce((w, k) => w?.[k], z);
  return {
    ohneMandant,
    from(/** @type {string} */ tabelle) {
      let zeilen = [...(tabellen[tabelle] || [])];
      let mandant = tabelle === 'profiles';
      /** @type {any} */
      const q = {
        select: () => q, order: () => q,
        eq: (/** @type {string} */ f, /** @type {any} */ v) => { if (f === 'owner_id') mandant = true; zeilen = zeilen.filter((z) => wert(z, f) === v); return q; },
        is: (/** @type {string} */ f) => { zeilen = zeilen.filter((z) => wert(z, f) == null); return q; },
        in: (/** @type {string} */ f, /** @type {any[]} */ v) => { zeilen = zeilen.filter((z) => v.includes(wert(z, f))); return q; },
        or: () => { zeilen = zeilen.filter((z) => [undefined, null, 'kassen'].includes(z.rezeptart)); return q; },
        range: (/** @type {number} */ a, /** @type {number} */ b) => { zeilen = zeilen.slice(a, b + 1); return q; },
        maybeSingle: async () => (kaputt.includes(tabelle) ? { data: null, error: { code: 'XX000' } } : { data: zeilen[0] || null, error: null }),
        then: (/** @type {any} */ ok, /** @type {any} */ nein) => {
          if (!mandant) ohneMandant.push(tabelle);
          return Promise.resolve(kaputt.includes(tabelle) ? { data: null, error: { code: 'XX000', message: 'weg' } } : { data: zeilen, error: null }).then(ok, nein);
        },
      };
      return q;
    },
  };
}

export const sitzung = (/** @type {number} */ n, /** @type {string} */ tag) => ({ id: ID(900 + n), status: 'done', done_at: `${tag}T09:00:00Z`, heilmittel_index: 0, bookings: { hausbesuch: false, start_time: `${tag}T09:00:00Z`, status: 'completed' } });
// 3 × KG (X0501) = 18,88 € Zuzahlung bei Physio ab dem ersten Termin.
export const kg = (/** @type {number} */ n, extra = {}) => ({
  id: ID(n), owner_id: 'o', business_id: 'b1', patient_id: ID(800 + n), name: { first_name: 'Test', last_name: `Nr${n}` }, therapie_bereich: 'physio', rezeptart: 'kassen',
  heilmittel_position: 'X0501', anzahl_einheiten: 3, ausstellungsdatum: '2026-12-01', zuzahlung_befreit: false, zuzahlung_kassiert_am: null,
  leads: { geburtsdatum: '1980-01-01' }, prescription_sessions: /** @type {any[]} */ ([sitzung(n, '2026-12-07')]), ...extra,
});
const rechnung = (/** @type {number} */ n, extra = {}) => ({
  id: ID(n), owner_id: 'o', business_id: 'b1', invoice_number: `RE-${n}`, invoice_type: 'privat', issued_at: '2026-11-20', total_patient: 100, status: 'sent', payment_status: 'pending',
  storno_von: null, patient_name: 'Test Privat', lead_id: ID(700), prescription_id: null, verordnung_id: null, ...extra,
});
const INHABER = { id: 'o', sector: 'physiotherapy', kassenabrechnung_extern: false, zuzahlung_kasse: 'praxura' };

/** Gemischter Bestand. Offen sein müssen genau: 60 + 45 + 80 + 35 + 18,88 + 8,88 + 12,96 = 260,72 € */
export const bestand = () => ({
  profiles: [{ ...INHABER }],
  businesses: [{ id: 'b1', owner_id: 'o' }, { id: 'b2', owner_id: 'o' }],
  invoices: [
    rechnung(1, { payment_status: 'partial' }),                                    // 100 − 40 = 60
    rechnung(2, { invoice_type: 'selbstzahler', total_patient: 45, business_id: 'b2' }),
    rechnung(3, { invoice_type: 'bg', total_patient: 80 }),
    rechnung(4, { status: 'draft' }), rechnung(5, { status: 'cancelled' }), rechnung(6, { storno_von: ID(5), total_patient: -100 }),
    rechnung(7, { payment_status: 'paid' }), rechnung(8, { status: 'paid', payment_status: 'paid' }),   // Altfall ohne Zahlungszeile
    rechnung(9, { invoice_type: 'zuzahlung', invoice_number: 'ZU-2026-0001', total_patient: 18.88, prescription_id: ID(101) }),   // dieselbe Forderung wie 101
    rechnung(10, { owner_id: 'fremd', total_patient: 999 }),
  ],
  rechnung_zahlungen: [
    { id: 'z1', owner_id: 'o', invoice_id: ID(1), betrag_eur: 50 }, { id: 'z2', owner_id: 'o', invoice_id: ID(1), betrag_eur: -10 },   // Teilstorno
  ],
  ausfallrechnungen: [
    { id: ID(21), owner_id: 'o', business_id: 'b1', rechnung_nr: 3, amount_eur: 35, status: 'offen', created_at: '2025-01-10T10:00:00Z', patient_id: ID(701), leads: { first_name: 'Alt', last_name: 'Ausfall' } },
    { id: ID(22), owner_id: 'o', business_id: 'b1', rechnung_nr: 4, amount_eur: 35, status: 'bezahlt', created_at: '2026-12-01T10:00:00Z' },
  ],
  prescriptions: [
    kg(101), kg(102, { zuzahlung_kassiert_am: '2026-12-07T09:30:00Z' }),          // 18,88 offen · 10 gezahlt, 8,88 Rest
    kg(103),                                                                       // voll gezahlt
    kg(104, { prescription_sessions: [] }),                                        // noch keine Behandlung → nicht fällig
    kg(105, { zuzahlung_befreit: true }), kg(106, { rezeptart: 'privat' }),
    kg(107, { zuzahlung_kassiert_am: '2026-07-01T10:00:00Z' }),                    // Altbestand: Vermerk ohne Beleg = bezahlt
    kg(108, { heilmittel_position: 'X9999' }),                                     // nicht im Katalog → ungeklärt
    kg(109), kg(110),                                                              // 109 liegt bei der Kasse (VKZ 03), 110 hat Korrektur 12,96
  ],
  belegliste: [
    { id: 'k1', owner_id: 'o', type: 'zuzahlung', prescription_id: ID(102), amount_eur: 10 }, { id: 'k2', owner_id: 'o', type: 'zuzahlung', prescription_id: ID(103), amount_eur: 18.88 },
  ],
  zuzahlung_korrekturen: [{ id: 'c1', owner_id: 'o', prescription_id: ID(110), alt_betrag_eur: 18.88, neu_betrag_eur: 12.96, grund_code: 'abbruch', erfasst_am: '2026-12-08T10:00:00Z' }],
  abrechnung_zeile: [{ id: 'a1', owner_id: 'o', prescription_id: ID(109), zuzahlung_eur: 0, created_at: '2026-12-10T10:00:00Z', abrechnung: { verarbeitungskennzeichen: '03', status: 'gesendet', betriebsart: 'echt', total_eur: 18.88 } }],
});
