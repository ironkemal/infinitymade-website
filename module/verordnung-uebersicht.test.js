import { bereitePlanungsListeAuf, verplantText } from './kalender-rezepte.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  ladeAktiveVerordnungen, physioZaehler, podoZaehler,
} from './verordnung-uebersicht.js';
import { mitFehlerMelder } from './kopf-dokumente.js';

// Warum es diese Datei gibt:
// Der Anlass war Beta-1 (Beta-Podologe, 08.08.2026): Nagelspange (UI2)
// und Komplexbehandlung (DF/NF/QF) laufen beim selben Patienten gleichzeitig,
// und weil die Akte sie nicht nebeneinander zeigte, legte die Praxis für einen
// Patienten zwei Akten an. Der Test, der das festnagelt, ist der letzte hier:
// zwei parallele Verordnungen, zwei getrennte Zähler, keine Vermischung.
//
// Seit 04.09.2026 EIN Verordnungstopf (`prescriptions`): Physio- und
// Podologie-Zeilen liegen in derselben Fixture-Tabelle, unterschieden durch
// `therapie_bereich`. Die Fixtures unten stehen deshalb in den nativen
// `prescriptions`-Feldnamen (patient_id, anzahl_einheiten, abrechnung_status,
// icd10 + icd10_2) — `ladeAktiveVerordnungen()` übersetzt den podologischen
// Zweig selbst über `verordnung-topf.js` (`ausTopf`), genau wie live.

/**
 * Minimaler, aber FILTERNDER Supabase-Ersatz.
 *
 * Seit der Zusammenlegung der Verordnungstöpfe fragen `rxQ` und `voQ` beide
 * `.from('prescriptions')` ab — nur noch `.eq('therapie_bereich', 'podo')`
 * bzw. der gegenteilige `.or(...)`-Ausschluss trennt sie. Ein Mock, der
 * `.eq()`/`.or()`/`.not()` ignoriert (wie vor dieser Datei), gäbe beiden
 * Abfragen dieselben Zeilen zurück — das genau ist die Doppelzählung, die die
 * echten Filter verhindern sollen. Der Mock muss sie deshalb ausführen.
 */
function fakeSb(tabellen, { onQuery, fehlerBei } = {}) {
  const kette = (tabelle) => {
    const zeilen = tabellen[tabelle] || [];
    let bedingungen = [];
    let sortierung = null;
    let begrenzung = null;
    const meta = { tabelle, inGroessen: [], gtWerte: [] };

    const passt = (row) => bedingungen.every(b => b(row));
    const ergebnis = () => {
      if (onQuery) onQuery(meta);
      if (fehlerBei && fehlerBei(meta)) {
        return { data: null, error: { message: 'Simulierter Abfragefehler' } };
      }
      let out = zeilen.filter(passt);
      if (sortierung) {
        const { col, ascending } = sortierung;
        out = [...out].sort((a, b) => {
          const cmp = String(a[col] ?? '').localeCompare(String(b[col] ?? ''));
          return ascending ? cmp : -cmp;
        });
      }
      if (begrenzung != null) out = out.slice(0, begrenzung);
      return { data: out, error: null };
    };

    const selbst = {
      select: () => selbst,
      // `owner_id` bewusst NICHT scharf geschaltet: das ist ein reiner
      // Durchreich-Parameter, keine Logik dieses Moduls — die Fixtures unten
      // tragen ihn nicht. Was hier wirklich geprüft wird (therapie_bereich,
      // patient_id, Status), bleibt real gefiltert.
      eq: (col, val) => {
        if (col === 'owner_id') return selbst;
        bedingungen.push(row => row[col] === val);
        return selbst;
      },
      gt: (col, val) => {
        meta.gtWerte.push([col, val]);
        bedingungen.push(row => String(row[col] ?? '') > String(val));
        return selbst;
      },
      in: (col, arr) => {
        meta.inGroessen.push([col, arr.length]);
        bedingungen.push(row => arr.includes(row[col]));
        return selbst;
      },
      // `.is(col, null)` — seit Migration 0026 filtert der Lesepfad
      // `.is('storniert_am', null)`. Echt gefiltert statt durchgereicht:
      // die Fixtures tragen das Feld nicht, `undefined == null` ist wahr.
      is: (col, wert) => { bedingungen.push(row => (wert === null ? row[col] == null : row[col] === wert)); return selbst; },
      // `.not(col, 'in', '("a","b")')` — NULL zählt (wie in Postgres) als
      // nicht-getroffen und fällt damit aus der Ausschlussliste heraus.
      not: (col, _op, pgListe) => {
        const werte = String(pgListe).replace(/^\(|\)$/g, '').split(',')
          .map(s => s.trim().replace(/^"|"$/g, ''));
        bedingungen.push(row => row[col] != null && !werte.includes(row[col]));
        return selbst;
      },
      // `.or('col.is.null,col.in.(a,b)')` / `.or('col.is.null,col.neq.val')`
      // Nicht blind auf `,` splitten: `col.in.(a,b,c)` traegt selbst Kommas.
      or: (ausdruck) => {
        const teile = ausdruck.match(/[a-z_]+\.(is\.null|neq\.[^,]+|in\.\([^)]*\))/g) || [];
        const klauseln = teile.map(teil => {
          const nullM = teil.match(/^([a-z_]+)\.is\.null$/);
          if (nullM) return row => row[nullM[1]] == null;
          const inM = teil.match(/^([a-z_]+)\.in\.\(([^)]*)\)$/);
          if (inM) return row => inM[2].split(',').includes(row[inM[1]]);
          const neqM = teil.match(/^([a-z_]+)\.neq\.(.+)$/);
          if (neqM) return row => row[neqM[1]] !== neqM[2];
          throw new Error('fakeSb: unbekannte or()-Klausel: ' + teil);
        });
        bedingungen.push(row => klauseln.some(k => k(row)));
        return selbst;
      },
      limit: (n) => { begrenzung = n; return selbst; },
      order: (col, opts = {}) => { sortierung = { col, ascending: opts.ascending !== false }; return selbst; },
      maybeSingle: () => {
        const res = ergebnis();
        return Promise.resolve({ data: res.data?.[0] || null, error: res.error });
      },
      then: (res, rej) => Promise.resolve(ergebnis()).then(res, rej),
    };
    return selbst;
  };
  return { from: kette };
}

const OPTS = { ownerId: 'o1', leadId: 'p1' };

/* ── Zähler ───────────────────────────────────────────────────────────────── */

test('Physio: erbracht zählt nur erledigte Sitzungen, nicht die Platzhalter', () => {
  // `saveRezept` legt alle Einheiten sofort als Zeilen ohne Termin an. Zählte
  // man Zeilen statt Status, stünde am ersten Tag „6 / 6".
  const rx = {
    anzahl_einheiten: 6,
    prescription_sessions: [
      { status: 'done' }, { status: 'done' },
      { status: 'planned' }, { status: 'planned' },
      { status: 'cancelled' }, { status: 'no_show' },
    ],
  };
  assert.deepEqual(physioZaehler(rx), { erbracht: 2, verordnet: 6 });
});

test('Physio: verordnet kommt aus anzahl_einheiten, nicht aus der Zeilenzahl', () => {
  // Eine gelöschte Sitzungszeile darf den Nenner nicht verkleinern — sonst
  // sieht eine unvollständige Verordnung vollständig aus.
  const rx = { anzahl_einheiten: 10, prescription_sessions: [{ status: 'done' }] };
  assert.deepEqual(physioZaehler(rx), { erbracht: 1, verordnet: 10 });
});

test('Podologie: erbracht ist die Zahl der dokumentierten Behandlungen', () => {
  // Hier gibt es keine Platzhalter — eine Zeile entsteht erst beim Behandeln.
  assert.deepEqual(
    podoZaehler({ behandlungseinheiten: 4 }, [{ id: 'b1' }, { id: 'b2' }]),
    { erbracht: 2, verordnet: 4 },
  );
  assert.deepEqual(podoZaehler({ behandlungseinheiten: 4 }, []), { erbracht: 0, verordnet: 4 });
  assert.deepEqual(podoZaehler({ behandlungseinheiten: 4 }, undefined), { erbracht: 0, verordnet: 4 });
});

/* ── Laden ────────────────────────────────────────────────────────────────── */

test('ohne owner wird gar nicht erst abgefragt', async () => {
  // `leadId` ist seit dem Umbau der Seite „Verordnungen" (31.08.2026) optional:
  // ohne ihn wird praxisweit geladen. Ohne `ownerId` dagegen fehlt die
  // Mandantengrenze — dann wird nicht gefragt, nicht „alles" geliefert.
  assert.deepEqual(await ladeAktiveVerordnungen(fakeSb({}), {}), []);
  assert.deepEqual(await ladeAktiveVerordnungen(null, OPTS), []);
});

test('praxisweit: ohne leadId kommen die Zeilen mit Nach- und Vorname', async () => {
  // Die obere Hälfte der neuen Seite zeigt Nachname und Vorname in getrennten
  // Spalten (Kemal, 31.08.2026) — beide müssen aus dem Verbund kommen.
  const liste = await ladeAktiveVerordnungen(fakeSb({
    prescriptions: [{
      id: 'rx1', patient_id: 'p1', ausstellungsdatum: '2026-08-01', anzahl_einheiten: 6,
      status: 'in_therapy', verordnungsnummer: 3,
      leads: { first_name: 'Anna', last_name: 'Berger', patientennummer: 12 },
    }],
  }), { ownerId: 'o1' });

  assert.equal(liste.length, 1);
  assert.equal(liste[0].nachname, 'Berger');
  assert.equal(liste[0].vorname, 'Anna');
  assert.equal(liste[0].leadId, 'p1');
  assert.equal(liste[0].nummerText, '12-3');
});

test('Podologie ohne Patientenakte: Name aus dem Freitextfeld, Nummer bleibt leer', async () => {
  // Altbestand: `patient_id` ist NULL (Zeilen, die vor der Kartei-Pflicht
  // angelegt wurden). Dann vergibt der Trigger keine Verordnungsnummer — die
  // Belegnummer muss LEER bleiben und darf nichts erfinden.
  const [v] = await ladeAktiveVerordnungen(fakeSb({
    prescriptions: [{
      id: 'v1', patient_id: null, patient_name: 'Werner Müller · 1955-12-19',
      therapie_bereich: 'podo',
      ausstellungsdatum: '2026-08-02', anzahl_einheiten: 4, diagnosegruppe: 'DF2',
      verordnungsnummer: null, belegnummer: null,
    }],
  }), { ownerId: 'o1' });

  assert.equal(v.nachname, 'Müller');
  assert.equal(v.vorname, 'Werner');
  assert.equal(v.nummerText, '');
  assert.equal(v.leadId, null);
});

test('nurAktive:false lädt auch Abgerechnetes — sonst sieht es wie Datenverlust aus', async () => {
  const liste = await ladeAktiveVerordnungen(fakeSb({
    prescriptions: [
      { id: 'rx1', ausstellungsdatum: '2026-07-01', status: 'billed', anzahl_einheiten: 6 },
      { id: 'v1', therapie_bereich: 'podo', ausstellungsdatum: '2026-07-02', abrechnung_status: 'gesendet', anzahl_einheiten: 4 },
    ],
  }), { ownerId: 'o1', nurAktive: false });

  assert.equal(liste.length, 2);
});

test('beide Zweige kommen in EINE Liste, neueste zuerst', async () => {
  // Eine interdisziplinäre Praxis führt denselben Patienten in beiden Zweigen.
  // Nach `sector` zu filtern würde hier eine der beiden Verordnungen verstecken.
  const liste = await ladeAktiveVerordnungen(fakeSb({
    prescriptions: [
      {
        id: 'rx1', patient_id: 'p1', ausstellungsdatum: '2026-08-01', heilmittel: 'KG',
        anzahl_einheiten: 6, status: 'in_therapy',
        prescription_sessions: [{ status: 'done' }],
      },
      {
        id: 'v1', therapie_bereich: 'podo', patient_id: 'p1', ausstellungsdatum: '2026-08-20', diagnosegruppe: 'DF2',
        anzahl_einheiten: 4, icd10: 'E11.40',
      },
    ],
    podologie_behandlungen: [{ id: 'b1', verordnung_id: 'v1' }],
    leads: [{ patientennummer: 12 }],
  }), OPTS);

  assert.equal(liste.length, 2);
  assert.equal(liste[0].id, 'v1');        // 20.08. vor 01.08.
  assert.equal(liste[0].quelle, 'podologie');
  assert.equal(liste[1].quelle, 'physio');
});

test('Sprungziel je Topf — sonst landet der Klick im falschen Panel', async () => {
  const liste = await ladeAktiveVerordnungen(fakeSb({
    prescriptions: [
      // status ist bei prescriptions NOT NULL (DEFAULT 'parsed') — eine echte
      // Zeile ohne Wert gibt es nicht.
      { id: 'rx1', patient_id: 'p1', ausstellungsdatum: '2026-08-01', anzahl_einheiten: 6, status: 'confirmed' },
      { id: 'v1', therapie_bereich: 'podo', patient_id: 'p1', ausstellungsdatum: '2026-08-02', anzahl_einheiten: 4, diagnosegruppe: 'UI2' },
    ],
  }), OPTS);
  assert.equal(liste.find(v => v.quelle === 'physio').ziel, 'verordnungen');
  assert.equal(liste.find(v => v.quelle === 'podologie').ziel, 'podologie');
});

test('Podologie-icd10 ist zusammengesetzt aus icd10 + icd10_2 — es darf nicht als "[object Object]" landen', async () => {
  const [v] = await ladeAktiveVerordnungen(fakeSb({
    prescriptions: [{
      id: 'v1', therapie_bereich: 'podo', patient_id: 'p1', ausstellungsdatum: '2026-08-02', anzahl_einheiten: 4,
      diagnosegruppe: 'DF2', icd10: 'E11.40', icd10_2: 'E11.74',
    }],
  }), OPTS);
  assert.equal(v.diagnose, 'E11.40, E11.74 · DF2');
});

test('Entwürfe bleiben auffindbar und tragen unabhängige Entwurfsmarkierung', async () => {
  const liste=await ladeAktiveVerordnungen(fakeSb({prescriptions:[
    {id:'draft-physio',patient_id:'p1',status:'parsed'},
    {id:'draft-podo',patient_id:'p1',therapie_bereich:'podo',status:'parsed',abrechnung_status:null},
    {id:'confirmed-podo',patient_id:'p1',therapie_bereich:'podo',status:'confirmed',abrechnung_status:null},
  ]}),OPTS);
  assert.equal(liste.find(v=>v.id==='draft-physio').entwurf,true);
  assert.equal(liste.find(v=>v.id==='draft-podo').entwurf,true);
  assert.equal(liste.find(v=>v.id==='confirmed-podo').entwurf,false);
});

// Der eigentliche Anlass, Fragen-Antworten-Katalog Podologie Nr. 33:
// parallele Verordnungen sind zulässig, und die Akte muss sie getrennt zählen.
test('Nagelspange (UI2) und Komplexbehandlung (DF) parallel, getrennte Zähler', async () => {
  const liste = await ladeAktiveVerordnungen(fakeSb({
    prescriptions: [
      { id: 'ui2', therapie_bereich: 'podo', patient_id: 'p1', ausstellungsdatum: '2026-08-10', diagnosegruppe: 'UI2', anzahl_einheiten: 3 },
      { id: 'df2', therapie_bereich: 'podo', patient_id: 'p1', ausstellungsdatum: '2026-08-05', diagnosegruppe: 'DF2', anzahl_einheiten: 6 },
    ],
    podologie_behandlungen: [
      { id: 'b1', verordnung_id: 'ui2' },
      { id: 'b2', verordnung_id: 'df2' }, { id: 'b3', verordnung_id: 'df2' }, { id: 'b4', verordnung_id: 'df2' },
    ],
  }), OPTS);

  const ui2 = liste.find(v => v.id === 'ui2');
  const df2 = liste.find(v => v.id === 'df2');

  assert.deepEqual([ui2.erbracht, ui2.verordnet], [1, 3]);
  assert.deepEqual([df2.erbracht, df2.verordnet], [3, 6]);
  // Die Überschrift ist das, worüber in der Praxis gesprochen wird.
  assert.equal(ui2.titel, 'UI2 · Nagelspange');
  assert.match(df2.titel, /^DF2/);
});

test('eine podologische Zeile erscheint nur einmal, nicht doppelt', () => {
  // Regression zur Zusammenlegung der Verordnungstöpfe (04.09.2026): rxQ und
  // voQ treffen jetzt dieselbe Tabelle. Ohne den therapie_bereich-Filter auf
  // BEIDEN Seiten stünde diese eine Zeile zweimal in der Liste — einmal aus
  // jeder Abfrage.
  return ladeAktiveVerordnungen(fakeSb({
    prescriptions: [
      { id: 'v1', therapie_bereich: 'podo', patient_id: 'p1', ausstellungsdatum: '2026-08-20', anzahl_einheiten: 4 },
    ],
  }), OPTS).then(liste => {
    assert.equal(liste.length, 1);
    assert.equal(liste[0].quelle, 'podologie');
  });
});

test('gesendete Podologie-Verordnung erscheint auch bei nurAktive:true — sonst verschwindet die Behandlung aus der Akte', async () => {
  const liste = await ladeAktiveVerordnungen(fakeSb({
    prescriptions: [
      { id: 'v1', therapie_bereich: 'podo', patient_id: 'p1', ausstellungsdatum: '2026-09-01', abrechnung_status: 'gesendet', anzahl_einheiten: 4 },
    ],
  }), OPTS); // nurAktive Standard = true

  assert.equal(liste.length, 1);
  assert.equal(liste[0].id, 'v1');
});

/* ── Pagination & Chunking (21.11.2026) ──────────────────────────────────── */

test('praxisweit: Keyset-Pagination lädt >200 Physio- und >200 Podo-Verordnungen vollständig ohne Duplikate', async () => {
  const prescriptions = [];
  const podologie_behandlungen = [];
  for (let i = 1; i <= 245; i++) {
    const nr = String(i).padStart(4, '0');
    const tag = String((i % 28) + 1).padStart(2, '0');
    const monat = String((i % 9) + 1).padStart(2, '0');
    prescriptions.push({
      id: `physio-${nr}`,
      patient_id: `p-${nr}`,
      ausstellungsdatum: `2026-${monat}-${tag}`,
      status: 'in_therapy',
      anzahl_einheiten: 6,
      prescription_sessions: [{ status: 'done' }],
    });
  }
  for (let i = 1; i <= 230; i++) {
    const nr = String(i).padStart(4, '0');
    prescriptions.push({
      id: `podo-${nr}`,
      therapie_bereich: 'podo',
      patient_id: `pp-${nr}`,
      ausstellungsdatum: i === 230 ? '2026-12-31' : '2026-06-01',
      diagnosegruppe: 'DF2',
      anzahl_einheiten: 4,
    });
    podologie_behandlungen.push({ id: `beh-${nr}-a`, verordnung_id: `podo-${nr}` });
    podologie_behandlungen.push({ id: `beh-${nr}-b`, verordnung_id: `podo-${nr}` });
  }

  const queries = [];
  const liste = await ladeAktiveVerordnungen(
    fakeSb({ prescriptions, podologie_behandlungen }, { onQuery: m => queries.push(m) }),
    { ownerId: 'o1', nurAktive: false },
  );

  assert.equal(liste.length, 475);
  assert.equal(new Set(liste.map(v => v.id)).size, 475, 'keine Duplikate über Seitengrenzen');
  assert.equal(liste[0].id, 'podo-0230', 'Endsortierung bleibt ausstellungsdatum DESC');
  assert.equal(liste.find(v => v.id === 'podo-0230').erbracht, 2, 'Behandlungen über alle Chunks gezählt');
  assert.equal(liste.find(v => v.id === 'podo-0001').erbracht, 2);

  const rxQueries = queries.filter(q => q.tabelle === 'prescriptions');
  assert.ok(rxQueries.length >= 4, `erwartet >=4 paginierte prescriptions-Abfragen, bekam ${rxQueries.length}`);
  assert.ok(rxQueries.some(q => q.gtWerte.length > 0), 'Folgeseiten nutzen .gt(id, cursor)');

  const behQueries = queries.filter(q => q.tabelle === 'podologie_behandlungen');
  assert.equal(behQueries.length, 3, '230 Podo-IDs in 100/100/30-Blöcke aufgeteilt');
  for (const q of behQueries) {
    assert.ok(q.inGroessen.every(([, len]) => len <= 100), 'kein .in()-Block größer als 100 UUIDs');
  }
});

test('podologie_behandlungen paginiert auch innerhalb eines Blocks über >500 Zeilen', async () => {
  const prescriptions = Array.from({ length: 10 }, (_, i) => ({
    id: `podo-${String(i + 1).padStart(3, '0')}`,
    therapie_bereich: 'podo',
    patient_id: 'p1',
    ausstellungsdatum: '2026-08-01',
    diagnosegruppe: 'DF2',
    anzahl_einheiten: 60,
  }));
  const podologie_behandlungen = [];
  for (let i = 1; i <= 10; i++) {
    const vid = `podo-${String(i).padStart(3, '0')}`;
    for (let j = 1; j <= 55; j++) {
      podologie_behandlungen.push({
        id: `b-${String(i).padStart(3, '0')}-${String(j).padStart(3, '0')}`,
        verordnung_id: vid,
      });
    }
  }

  const behQueries = [];
  const liste = await ladeAktiveVerordnungen(
    fakeSb({ prescriptions, podologie_behandlungen }, {
      onQuery: m => { if (m.tabelle === 'podologie_behandlungen') behQueries.push(m); },
    }),
    { ownerId: 'o1', nurAktive: false },
  );

  assert.equal(behQueries.length, 2, '550 Behandlungen in 500 + 50 paginiert');
  assert.equal(behQueries[1].gtWerte.length, 1);
  assert.ok(liste.every(v => v.erbracht === 55), 'jede Verordnung zählt alle 55 Behandlungen');
});

test('nicht-monotoner Cursor bricht Pagination sicher ab ohne Endlosschleife oder Duplikate', async () => {
  let aufrufe = 0;
  const kaputterSb = {
    from: (tabelle) => {
      const b = {
        select: () => b, eq: () => b, or: () => b, not: () => b, is: () => b, in: () => b,
        order: () => b, limit: () => b, gt: () => b,
        then: (res) => {
          if (tabelle !== 'prescriptions') return res({ data: [], error: null });
          aufrufe++;
          return res({
            data: [
              { id: 'rx-1', status: 'in_therapy', anzahl_einheiten: 6, ausstellungsdatum: '2026-08-01' },
              { id: 'rx-2', status: 'in_therapy', anzahl_einheiten: 6, ausstellungsdatum: '2026-08-02' },
            ],
            error: null,
          });
        },
      };
      return b;
    },
  };

  const liste = await ladeAktiveVerordnungen(kaputterSb, { ownerId: 'o1', limit: 2, maxSeiten: 10 });
  assert.equal(aufrufe, 4, 'je Topf genau 2 Abrufe (Seite 1 + Abbruch bei Seite 2)');
  assert.equal(liste.filter(v => v.quelle === 'physio').length, 2, 'keine doppelte Aufnahme der wiederholten Seite');
});

test('Abfragefehler liefert sauber ohne Abbruch und bleibt mit mitFehlerMelder kompatibel', async () => {
  const mOk = mitFehlerMelder(fakeSb({
    prescriptions: [
      { id: 'rx-1', status: 'in_therapy', anzahl_einheiten: 6 },
      { id: 'rx-2', status: 'in_therapy', anzahl_einheiten: 6 },
      { id: 'rx-3', status: 'in_therapy', anzahl_einheiten: 6 },
    ],
  }));
  const ok = await ladeAktiveVerordnungen(mOk.client, { ownerId: 'o1', limit: 2 });
  assert.equal(ok.length, 3);
  assert.equal(mOk.fehler(), false);

  const mFail = mitFehlerMelder(fakeSb(
    {
      prescriptions: [
        { id: 'rx-1', status: 'in_therapy', anzahl_einheiten: 6 },
        { id: 'rx-2', status: 'in_therapy', anzahl_einheiten: 6 },
        { id: 'rx-3', status: 'in_therapy', anzahl_einheiten: 6 },
      ],
    },
    { fehlerBei: m => m.gtWerte.length > 0 },
  ));
  const teil = await ladeAktiveVerordnungen(mFail.client, { ownerId: 'o1', limit: 2 });
  assert.equal(teil.length, 2, 'liefert bis zum Seitenfehler ohne Wurf');
  assert.equal(mFail.fehler(), true, 'mitFehlerMelder erkennt Fehler auch auf Folgeseite');
});


// Befund C2 (01.12.2026): Die Liste prüfte jede Zeile mit `pruefeVerordnung`, lud aber Felder nicht,
// die `voAusGespeicherterVerordnung` liest — z. B. `diagnose_freitext` (Ausweg bei ICD/DG-Abweichung).
// Folge: ⚠ in der Liste, wo die Detailansicht nichts meldet.
test('C2 Listenabfrage lädt alle Prüffelder des Mappers (beide Töpfe)', async () => {
  /** @type {string[]} */
  const selects = [];
  const kette = (/** @type {string} */ tabelle) => { const q = /** @type {any} */ ({}); for (const m of ['eq', 'gt', 'in', 'not', 'is', 'or', 'order', 'limit', 'range', 'neq']) q[m] = () => q; q.maybeSingle = async () => ({ data: null, error: null });
    q.select = (/** @type {string} */ s) => { if (tabelle === 'prescriptions') selects.push(s); return q; }; q.then = (/** @type {any} */ f) => f({ data: [], error: null }); return q; };
  await ladeAktiveVerordnungen(/** @type {any} */ ({ from: kette }), OPTS);
  assert.ok(selects.length >= 1);
  for (const s of selects) {
    for (const feld of ['diagnose_freitext', 'ergaenzendes_heilmittel', 'ergaenzend_einheiten']) {
      assert.ok(new RegExp(`(^|[ ,])${feld}([ ,]|$)`).test(s), `${feld} fehlt in: ${s.slice(0, 60)}…`);
    }
  }
});

for (const bereich of ['stimme', 'physio', 'ergo', null]) test(`„Zu planen“ (${bereich}): „verplant“ zählt Termine, auch bei Doppelbehandlung und zwei Zeilen mit Mengendeckel`, async () => {
  const lead = { first_name: 'Erika', last_name: 'Probe', patientennummer: 1 };
  const zeile = (/** @type {number} */ n, /** @type {number} */ i, geplant = false) => ({ id: `s${n}`, session_number: n, heilmittel_index: i, status: 'planned',
    booking_id: geplant ? `b${n}` : null, bookings: geplant ? { start_time: '2027-01-11T09:00:00Z', status: 'confirmed' } : null });
  const rx = (/** @type {string} */ id, /** @type {any} */ extra) => ({ id, owner_id: 'o1', patient_id: 'p1', therapie_bereich: bereich, status: 'confirmed', rezeptart: 'kassen',
    ausstellungsdatum: '2026-12-20', anzahl_einheiten: 10, leads: lead, prescription_sessions: [], ...extra });
  const zwei = [{ code: 'X3010', einheiten: 6, einheiten_zulaessig: 6 }, { code: 'X3103', einheiten: 4 }];
  const daten = [
    rx('doppel-leer', { doppelbehandlung: true }),
    rx('doppel-zwei', { doppelbehandlung: true, prescription_sessions: [1, 2, 3, 4, 5].map((n) => zeile(n, 0, n < 3)) }),
    rx('doppel-voll', { doppelbehandlung: true, prescription_sessions: [1, 2, 3, 4, 5].map((n) => zeile(n, 0, true)) }),
    rx('zwei-zeilen', { heilmittel_items: zwei, prescription_sessions: [...Array(10)].map((_, k) => zeile(k + 1, k < 6 ? 0 : 1)) }),
    rx('einfach', { prescription_sessions: [zeile(1, 0, true)] }),
  ];
  let select = '';
  const sb = { from: () => {
    /** @type {any} */ let zeilen = daten;
    const q = /** @type {any} */ ({ select(/** @type {string} */ s) { if (/doppelbehandlung/.test(s)) select = s; return q; }, eq(/** @type {string} */ k, /** @type {any} */ w) { if (k === 'therapie_bereich' && w === 'podo') zeilen = []; return q; },
      then: (/** @type {any} */ ok) => Promise.resolve({ data: zeilen, error: null }).then(ok) });
    for (const m of ['or', 'not', 'is', 'in', 'order', 'range', 'limit', 'gt', 'gte', 'lt', 'neq']) q[m] = (/** @type {string} */ k, /** @type {any} */ v) => { if (m === 'gt' || (m === 'range' && Number(k) > 0) || (m === 'or' && /id\.gt/.test(k))) zeilen = []; return q; };
    return q;
  } };
  const { eintraege } = bereitePlanungsListeAuf(await ladeAktiveVerordnungen(sb, { ownerId: 'o1', mitTerminen: true }), { heute: '2026-12-28' });
  assert.deepEqual(Object.fromEntries(eintraege.map((e) => [e.id, verplantText(e)])), {
    'doppel-leer': '0/5 verplant', 'doppel-zwei': '2/5 verplant', 'zwei-zeilen': '0/10 verplant', einfach: '1/10 verplant',
  });
  assert.match(select, /prescription_sessions\([^)]*heilmittel_index/, 'ohne Zeilenindex zählte der Deckel alle Sitzungen zur ersten Zeile');
});
