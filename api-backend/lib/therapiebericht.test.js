import { test } from 'node:test';
import assert from 'node:assert/strict';
import PDFDocument from 'pdfkit';
import { baueSnapshot, erzeugePasswort, erzeugeBerichtPdf, berichtDateiname, datumDE, istSchemaFehler, ladeSnapshot } from './therapiebericht.js';

const rxPodo = {
  therapie_bereich: 'podo', ausstellungsdatum: '2026-09-01', diagnosegruppe: 'DF',
  icd10: 'E11.74', icd10_2: null, diagnose_freitext: '', heilmittel: 'Podologische Komplexbehandlung', anzahl_einheiten: 6,
};

test('Passwort: Länge, nur eindeutige Zeichen, zufällig', () => {
  const a = erzeugePasswort();
  assert.equal(a.length, 10);
  assert.ok(!/[0O1lI]/.test(a), a);
  assert.notEqual(a, erzeugePasswort());
});

test('Snapshot Podologie: Behandlungen sortiert, HPNR als Klartext, Befund erster/letzter, keine Preise', () => {
  const s = baueSnapshot({
    profil: { business_name: 'Praxis X', street: 'Hauptstr.', house_number: '1', zip: '53721', city: 'Siegburg', phone: '02241' },
    rx: rxPodo,
    lead: { first_name: 'Erika', last_name: 'Muster', geburtsdatum: '1950-02-03' },
    arzt: { arzt_name: 'Dr. A', fax: '0221 1', email: 'a@b.de' },
    behandlungen: [
      { behandlungsdatum: '2026-09-20', hpnr_codes: ['78010'] },
      { behandlungsdatum: '2026-09-06', hpnr_codes: ['78040', '78010'], lokalisation: 'li. Großzehe' },
    ],
    befunde: [
      { erstellt_am: '2026-09-20T10:00:00Z', wagner_grad: 0, notiz: 'reizlos', ist_aktuell: true },
      { erstellt_am: '2026-09-06T10:00:00Z', wagner_grad: 1, notiz: 'Rhagade', ist_aktuell: true },
    ],
  });
  assert.equal(s.praxis.plzOrt, '53721 Siegburg');
  assert.equal(s.patient.name, 'Erika Muster');
  assert.deepEqual(s.behandlungen.map(b => b.datum), ['2026-09-06', '2026-09-20']);
  assert.ok(s.behandlungen[0].massnahmen.includes('Eingangsbefundung'));
  assert.ok(s.befund && 'erster' in s.befund && s.befund.erster && s.befund.letzter);
  assert.equal(s.befund.erster.wagner_grad, 1);
  assert.equal(s.befund.letzter.notiz, 'reizlos');
  assert.ok(!JSON.stringify(s).includes('preis'));
});

test('Snapshot Physio: Sitzungen ohne Befund', () => {
  const s = baueSnapshot({ rx: { therapie_bereich: 'physio' }, behandlungen: [{ done_at: '2026-10-01T09:00:00Z' }, { done_at: null }] });
  assert.equal(s.behandlungen.length, 1);
  assert.equal(s.befund, null);
});

test('Snapshot Physio: mit Befunden und Messreihen', () => {
  const physioBefunde = [
    {
      id: 'bef-1',
      befundart: 'erst',
      befund_datum: '2026-09-01',
      ist_aktuell: true,
      created_at: '2026-09-01T08:00:00Z',
      daten: {
        bericht: {
          regionen: ['HWS'],
          positive_tests: [{ region: 'HWS', test: 'Spurling', seite: 'rechts' }],
          adl: ['Sitzen'],
          massnahmen: ['Krankengymnastik'],
          ziele: [{ text: 'Schmerzfreiheit', erreicht: /** @type {string | undefined} */ (/** @type {unknown} */ (null)) }],
          empfehlung: { folge_vo: 'ja', eigentraining: true },
        },
      },
    },
    {
      id: 'bef-2',
      befundart: 'abschluss',
      befund_datum: '2026-10-01',
      ist_aktuell: true,
      created_at: '2026-10-01T08:00:00Z',
      daten: {
        bericht: {
          regionen: ['HWS'],
          positive_tests: [],
          adl: ['Sitzen schmerzfrei'],
          massnahmen: ['Krankengymnastik', 'MT'],
          ziele: [{ text: 'Schmerzfreiheit', erreicht: 'ja' }],
          verlauf: 'besser',
          empfehlung: { folge_vo: 'nein', eigentraining: true },
        },
      },
    },
  ];
  const physioMessungen = [
    { befund_id: 'bef-1', typ: 'VAS', koerperteil: 'HWS', wert: 8 },
    { befund_id: 'bef-2', typ: 'VAS', koerperteil: 'HWS', wert: 2 },
  ];

  const s = baueSnapshot({
    rx: { therapie_bereich: 'physio' },
    lead: { first_name: 'Max', last_name: 'Mustermann' },
    behandlungen: [{ done_at: '2026-09-05T10:00:00Z' }],
    physioBefunde,
    physioMessungen,
  });

  assert.ok(s.befund && 'erst' in s.befund && s.befund.erst);
  assert.equal(s.befund.erst.datum, '2026-09-01');
  assert.equal(s.befund.erst.nrs.HWS, 8);
  assert.ok(s.befund.aktuell);
  assert.equal(s.befund.aktuell.datum, '2026-10-01');
  assert.equal(s.befund.aktuell.nrs.HWS, 2);
  assert.equal(s.befund.verlauf, 'besser');
  assert.equal(s.befund.veraenderungen.length, 1);
  assert.deepEqual(s.befund.veraenderungen[0], {
    art: 'nrs',
    label: 'HWS',
    seite: null,
    vorher: 8,
    jetzt: 2,
  });
});

test('Snapshot Physio: bevorzugte VO-Zuordnung (prescription_id === rx.id)', () => {
  const bVo1 = {
    id: 'bef-1',
    prescription_id: 'rx-123',
    befundart: 'erst',
    befund_datum: '2026-09-01',
    ist_aktuell: true,
    daten: { bericht: { regionen: ['HWS'] } },
  };
  const bFremd = {
    id: 'bef-2',
    prescription_id: 'rx-999',
    befundart: 'erst',
    befund_datum: '2026-08-01',
    ist_aktuell: true,
    daten: { bericht: { regionen: ['LWS'] } },
  };

  const s = baueSnapshot({
    rx: { id: 'rx-123', therapie_bereich: 'physio' },
    physioBefunde: [bVo1, bFremd],
  });

  assert.ok(s.befund && 'erst' in s.befund);
  assert.deepEqual(s.befund.erst.regionen, ['HWS']);
});

test('PDF-Smoke-Test: erzeugeBerichtPdf fuer Physio mit Befund erzeugt valides PDF', async () => {
  const snapshot = baueSnapshot({
    profil: { business_name: 'Physio Praxis Vital', owner_first_name: 'Anna', owner_last_name: 'Schmidt' },
    rx: { therapie_bereich: 'physio', diagnose_freitext: 'Zervikobrachialsyndrom', heilmittel: 'Krankengymnastik' },
    lead: { first_name: 'Max', last_name: 'Mustermann' },
    physioBefunde: [
      {
        id: 'b-1',
        befundart: 'erst',
        befund_datum: '2026-09-01',
        ist_aktuell: true,
        daten: {
          bericht: {
            regionen: ['HWS'],
            positive_tests: [{ region: 'HWS', test: 'Spurling', seite: 'rechts' }],
            adl: ['Schlafen', 'Arbeiten'],
            massnahmen: ['KG', 'MT'],
            ziele: [{ text: 'Schmerzlinderung', erreicht: 'teilweise' }],
            verlauf: 'besser',
            empfehlung: { folge_vo: 'ja', eigentraining: true },
          },
        },
      },
    ],
    physioMessungen: [
      { befund_id: 'b-1', typ: 'VAS', koerperteil: 'HWS', wert: 6 },
    ],
  });

  assert.ok(snapshot.befund && 'erst' in snapshot.befund && snapshot.befund.erst);
  const pdfBuffer = await erzeugeBerichtPdf({ snapshot, verlauf: 'Patient macht gute Fortschritte' });
  assert.ok(Buffer.isBuffer(pdfBuffer));
  assert.ok(pdfBuffer.length > 0);
  const pdfStr = pdfBuffer.toString('latin1');
  assert.ok(pdfStr.startsWith('%PDF'));
});

test('PDF mit Passwort ist AES-256-verschlüsselt, ohne Passwort offen', async () => {
  const snapshot = baueSnapshot({ rx: rxPodo, lead: { first_name: 'Erika', last_name: 'Muster' } });
  const zu = (await erzeugeBerichtPdf({ snapshot, verlauf: 'gut', empfehlung_code: 'fortsetzung' }, { passwort: 'Abcdefgh23' })).toString('latin1');
  assert.ok(zu.startsWith('%PDF-1.7'));
  assert.match(zu, /\/Filter \/Standard/);
  assert.match(zu, /\/V 5/);
  const offen = (await erzeugeBerichtPdf({ snapshot })).toString('latin1');
  assert.ok(offen.startsWith('%PDF'));
  assert.ok(!/\/Encrypt/.test(offen));
});

test('Dateiname ohne Patientennamen', () => {
  const n = berichtDateiname({ patient: { name: 'Erika Muster' } }, new Date('2026-10-22T12:00:00Z'));
  assert.equal(n, 'Therapiebericht_2026-10-22.pdf');
});

test('datumDE', () => {
  assert.equal(datumDE('2026-01-05'), '05.01.2026');
  assert.equal(datumDE(''), '');
});

test('PDF mit faxDeckblatt: erzeugt offenes PDF mit TELEFAX auf Seite 1', async () => {
  const snapshot = baueSnapshot({
    profil: { business_name: 'Praxis X', street: 'Hauptstr.', house_number: '1', zip: '53721', city: 'Siegburg', phone: '02241 123', fax: '02241 999' },
    rx: rxPodo,
    lead: { first_name: 'Erika', last_name: 'Muster', geburtsdatum: '1950-02-03' },
    arzt: { arzt_name: 'Dr. Med. Test', fax: '0221 444', telefon: '0221 555' },
  });
  assert.equal(snapshot.praxis.fax, '02241 999');
  const mitDeckblatt = (await erzeugeBerichtPdf({ snapshot }, { faxDeckblatt: true })).toString('latin1');
  assert.ok(mitDeckblatt.startsWith('%PDF'));
  assert.ok(!/\/Encrypt/.test(mitDeckblatt));
  // Seiteninhalt ist komprimiert: das Deckblatt zeigt sich als zusätzliche Seite.
  const ohne = (await erzeugeBerichtPdf({ snapshot })).toString('latin1');
  /** @param {string} t */
  const seiten = (t) => Number(/\/Count (\d+)/.exec(t)?.[1] ?? 0);
  assert.equal(seiten(mitDeckblatt), seiten(ohne) + 1);
});

test('istSchemaFehler: fängt fehlende Tabellen (42P01, PGRST205) und Spalten (42703, PGRST204) ab', () => {
  assert.equal(istSchemaFehler({ code: '42P01' }), true);
  assert.equal(istSchemaFehler({ code: 'PGRST205' }), true);
  assert.equal(istSchemaFehler({ code: '42703' }), true);
  assert.equal(istSchemaFehler({ code: 'PGRST204' }), true);
  assert.equal(istSchemaFehler({ code: '23505' }), false);
  assert.equal(istSchemaFehler(null), false);
});

/**
 * Attrappe mit echten eq-Filtern: was die Abfrage nicht ausschließt, kommt zurück.
 * @param {Record<string, any[]>} tabellen
 * @param {Record<string, { code: string, message: string }>} [fehler]
 */
function filterMock(tabellen, fehler = {}) {
  /** @type {Array<{ table: string, filter: Array<[string, unknown]> }>} */
  const abfragen = [];
  const supabase = {
    /** @param {string} table */
    from(table) {
      /** @type {Array<[string, unknown]>} */
      const filter = [];
      abfragen.push({ table, filter });
      const treffer = () => (tabellen[table] || []).filter((z) => filter.every(([k, v]) => !(k in z) || z[k] === v));
      /** @type {any} */
      const q = {
        select: () => q, order: () => q, in: () => q, is: () => q,
        eq: (/** @type {string} */ k, /** @type {unknown} */ v) => { filter.push([k, v]); return q; },
        maybeSingle: async () => ({ data: treffer()[0] || null, error: null }),
        then: (/** @type {(v: unknown) => unknown} */ ok, /** @type {(e: unknown) => unknown} */ nein) =>
          Promise.resolve(fehler[table] ? { data: null, error: fehler[table] } : { data: treffer(), error: null }).then(ok, nein),
      };
      return q;
    },
  };
  return { supabase: /** @type {Parameters<typeof ladeSnapshot>[0]} */ (/** @type {unknown} */ (supabase)), abfragen };
}

/** @param {string} bereich @param {string} [sector] */
const tabellenFuer = (bereich, sector = 'praxis') => ({
  prescriptions: [{ id: 'rx-1', owner_id: 'tenant-1', patient_id: 'pat-1', therapie_bereich: bereich }],
  profiles: [{ id: 'tenant-1', business_name: 'Test Praxis', sector }],
  leads: [{ id: 'pat-1', owner_id: 'tenant-1', first_name: 'Max', last_name: 'Mustermann' }],
  physio_befunde: ['physio', 'ergo'].map((f) => ({
    id: `b-${f}`, owner_id: 'tenant-1', lead_id: 'pat-1', fachbereich: f, befundart: 'erst', befund_datum: '2026-10-01',
    ist_aktuell: true, prescription_id: null, daten: { bericht: { ziele: [`Ziel ${f}`] } },
  })),
});

/** @param {Awaited<ReturnType<typeof ladeSnapshot>>} r */
const zieleIm = (r) => JSON.stringify(r.snapshot.befund);

test('ladeSnapshot: je Fachbereich nur die eigenen Befunde, jede Abfrage mit Mandant', async () => {
  for (const [bereich, sector, eigen, fremd] of [
    ['physio', 'praxis', 'physio', 'ergo'], ['ergo', 'praxis', 'ergo', 'physio'],
    ['', 'ergotherapie', 'ergo', 'physio'], ['stimme', 'logopaedie', 'physio', 'ergo'],
  ]) {
    const m = filterMock(tabellenFuer(bereich, sector));
    const r = await ladeSnapshot(m.supabase, 'tenant-1', 'rx-1');
    assert.match(zieleIm(r), new RegExp(`Ziel ${eigen}`), `${bereich}/${sector}`);
    assert.doesNotMatch(zieleIm(r), new RegExp(`Ziel ${fremd}`), `${bereich}/${sector}`);
    for (const a of m.abfragen.filter((x) => ['physio_befunde', 'messreihen', 'leads'].includes(x.table))) {
      assert.ok(a.filter.some(([k, v]) => k === 'owner_id' && v === 'tenant-1'), `${a.table} ohne owner_id`);
    }
  }
});

test('ladeSnapshot: ein Abfragefehler beim Befund hält den Bericht an, für alle Fachbereiche', async () => {
  for (const [bereich, table] of [
    ['physio', 'physio_befunde'], ['ergo', 'physio_befunde'], ['stimme', 'physio_befunde'],
    ['physio', 'messreihen'], ['podo', 'pat_fussbefund'],
  ]) {
    for (const code of ['42703', 'PGRST204', '57014']) {
      const m = filterMock(tabellenFuer(bereich), { [table]: { code, message: 'intern' } });
      await assert.rejects(ladeSnapshot(m.supabase, 'tenant-1', 'rx-1'), (/** @type {any} */ e) => {
        assert.equal(e.status, 503, `${bereich}/${table}/${code}`);
        assert.equal(e.code, 'BEFUND_LADEFEHLER');
        assert.match(e.message, /Befund.*nicht erstellt/);
        assert.doesNotMatch(e.message, /intern/);
        return true;
      });
    }
  }
});

test('Ergo, 3 Einheiten im alten System erbracht: der Bericht nennt sie, Physio und Podologie bleiben gleich', async () => {
  const hinweise = 'Aus Altsystem übernommen am 20.10.2026. Teilweise im Altsystem erbracht: 3 Einheit(en), zuletzt am 12.10.2026.';
  /** @param {string} therapie_bereich */
  const bild = (therapie_bereich) => baueSnapshot({
    profil: { business_name: 'Praxis X' },
    rx: { id: 'v', therapie_bereich, anzahl_einheiten: 10, heilmittel: 'MFB', hinweise },
    behandlungen: ['2026-10-26', '2026-11-02'].map((done_at, i) => ({ id: String(i), status: 'done', done_at })),
  });
  assert.equal(bild('ergo').verordnung.einheiten_altsystem, 3);
  assert.equal('einheiten_altsystem' in bild('physio').verordnung, false);
  assert.equal('einheiten_altsystem' in bild('podo').verordnung, false);
  /** @type {string[]} */
  const texte = [];
  const echt = PDFDocument.prototype.text;
  PDFDocument.prototype.text = /** @type {typeof echt} */ (/** @this {any} @param {...any} a */ function (...a) { texte.push(String(a[0])); return echt.apply(this, /** @type {any} */ (a)); });
  try {
    await erzeugeBerichtPdf({ snapshot: bild('ergo') });
    await erzeugeBerichtPdf({ snapshot: bild('physio') });
  } finally { PDFDocument.prototype.text = echt; }
  const mengen = texte.filter((t) => t.includes('verordneten Einheiten')).map((t) => /\((.*)\)/.exec(t)?.[1]);
  assert.deepEqual(mengen, ['2 von 10 verordneten Einheiten, davor 3 erbracht', '2 von 10 verordneten Einheiten']);
});
