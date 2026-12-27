// Ergotherapie über der Höchstmenge (E6e, Korrektur 2): Wer den Plan aus dem Browser genau einhält, bekommt eine Kassendatei
// und das volle Soll. Geprüft wird mit den echten Browser-Modulen gegen Server und Dateisperre. Erfundene Daten, Beträge von
// Hand gerechnet (Zuzahlung je Einheit: 54102 5,93 €, 54103 7,90 €, dazu 10 € je Verordnung).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { isDeepStrictEqual } from 'node:util';
import { runInNewContext } from 'node:vm';
import '../../tools/test-browser-config.mjs';
import { itemsMitDeckel, mengenDeckel } from './mengendeckel.js';
import { teileLeistungen, verordneteLeistungszeilen } from '../billing/codes/physio-leistungszeilen.js';
import { haltBeiHoechstmengeErgo } from '../billing/codes/ergo-hoechstmenge.js';
import { mitAltsystemSitzungen } from '../billing/zuzahlung/altsystem-sitzungen.js';
import { ermittleZuzahlungSoll } from '../billing/zuzahlung/verordnung-soll.js';

process.env.SUPABASE_URL ||= 'http://localhost';
process.env.SUPABASE_SERVICE_ROLE_KEY ||= 'nur-fuer-den-test';
const { leistungsstand } = await import('../billing/api/extern-abgerechnet.routes.js');

const modul = (/** @type {string} */ name) => import(new URL(`../../module/${name}`, import.meta.url).href);
const abgleich = await modul('sitzung-abgleich.js');
const { gesamtMenge, gleicheSitzungenAb, mengeVeraltet, planbareSitzungen, restEinheitSatz, terminZielToplam, zaehlerMenge, zeilenTermine } = abgleich;

const MFB = { code: '54102', bezeichnung: 'Motorisch-funktionelle Behandlung' };
const SPB = { code: '54103', bezeichnung: 'Sensomotorisch-perzeptive Behandlung' };
const HLT = { code: '54104', bezeichnung: 'Hirnleistungstraining' };
const D = { doppelbehandlung: true };
const HEUTE = '2026-12-27';
const RX = { id: '00000000-0000-4000-8000-000000000001', owner_id: 't', status: 'confirmed', therapie_bereich: 'ergo', rezeptart: 'kassen', diagnosegruppe: 'SB1', icd10: 'M19.04',
  frequenz: '1x wöchentlich', heilmittel: MFB.bezeichnung, heilmittel_position: MFB.code, ausstellungsdatum: '2026-12-01', behandlungsbeginn: '2026-12-02', hinweise: '',
  heilmittel_items: null, prescription_sessions: [], leads: { geburtsdatum: '1970-05-05' } };

/** Verordnung, wie der Server sie speichert. @param {[any, number, any?][]} z @param {any} [mehr] */
function gespeichert(z, mehr = {}) {
  const rx = { ...RX, anzahl_einheiten: z.reduce((a, [, n]) => a + n, 0), heilmittel: z[0][0].bezeichnung, heilmittel_position: z[0][0].code, ...mehr,
    ...(z.length > 1 ? { heilmittel_items: z.map(([hm, einheiten, extra]) => ({ ...hm, einheiten, doppelbehandlung: false, ...extra })) } : { doppelbehandlung: !!z[0][2]?.doppelbehandlung }) };
  return { ...rx, heilmittel_items: itemsMitDeckel(rx, 'ergo') };
}
const vermerk = (/** @type {string} */ was) => `Aus Altsystem übernommen am 20.12.2026 (VO-Nr. 17). Teilweise im Altsystem erbracht: ${was}, zuletzt am 04.12.2026.`;

/** Was der Browser für diese Verordnung anlegt. @param {any} rx */
async function plane(rx) {
  /** @type {any[]} */
  let zeilen = [];
  const from = (/** @type {string} */ tabelle) => ({
    select: () => ({ eq: async () => ({ data: tabelle === 'prescriptions' ? [rx] : rx.prescription_sessions, error: null }) }),
    upsert: async (/** @type {any[]} */ z) => { zeilen = z; return { error: null }; },
  });
  const r = await gleicheSitzungenAb({ supabase: { from }, prescriptionId: rx.id, anzahlEinheiten: rx.anzahl_einheiten, items: rx.heilmittel_items, doppelbehandlung: !!rx.doppelbehandlung });
  return { zeilen, fehler: r.fehler };
}
/** Alle geplanten Termine erbracht. @param {any} rx @param {any[]} zeilen */
const behandelt = (rx, zeilen) => ({ ...rx, prescription_sessions: zeilen.map((z, i) => ({ id: `s${i + 1}`, session_number: z.session_number, heilmittel_index: z.heilmittel_index, status: 'done',
  done_at: new Date(Date.UTC(2026, 11, 5, 9, i * 20)).toISOString(), bookings: { hausbesuch: false } })) });
const jeZeile = (/** @type {any[]} */ zeilen, n = 1) => Array.from({ length: n }, (_, i) => zeilen.filter((z) => z.heilmittel_index === i).length);
const mitAlt = (/** @type {any} */ rx) => mitAltsystemSitzungen(rx, HEUTE);
/** @param {any} rx */
const pruefeDatei = (rx) => { const r = mitAlt(rx); haltBeiHoechstmengeErgo({ rx: r, zeilen: verordneteLeistungszeilen(r, r.prescription_sessions, 'ergo'), geburtsdatum: '1970-05-05' }); };
/** @param {any} rx */
const einheiten = (rx) => { const r = mitAlt(rx); return teileLeistungen(r, r.prescription_sessions, 'ergo').zeilen.filter((z) => z.art === 'vorrangig').reduce((a, z) => a + z.anzahl, 0); };

const leereDb = { from: () => { /** @type {any} */ const q = { then: (/** @type {any} */ ok) => Promise.resolve({ data: [], error: null }).then(ok) }; for (const m of ['select', 'eq', 'in', 'or', 'order', 'limit', 'gte', 'lte', 'range']) q[m] = () => q; return q; } };
const sollVon = (/** @type {any} */ rx) => ermittleZuzahlungSoll({ supabase: /** @type {any} */ (leereDb), rx, tenantId: 't', sector: 'ergotherapy', heute: HEUTE });

// ── Muss 1 ──────────────────────────────────────────────────────────────────
test('6 doppelt + 6 bei 5 + 5: zwei Doppeltermine und fünf einzelne, neun Einheiten', async () => {
  const rx = gespeichert([[MFB, 6, D], [SPB, 6]]);
  assert.deepEqual(rx.heilmittel_items.map((/** @type {any} */ it) => it.einheiten_zulaessig), [5, 5]);
  const { zeilen, fehler } = await plane(rx);
  assert.equal(fehler, null);
  assert.deepEqual(jeZeile(zeilen, 2), [2, 5]);
  assert.equal(terminZielToplam(rx), 7);
  const fertig = behandelt(rx, zeilen);
  assert.doesNotThrow(() => pruefeDatei(fertig));
  assert.equal(einheiten(fertig), 9);
  assert.equal(restEinheitSatz(rx), '1 Einheit bleibt übrig, sie ergibt keinen ganzen Doppeltermin.');
});

test('12 doppelt, 3 im alten System: drei Doppeltermine, auch wenn der Aufrufer die Verordnung nicht mitgibt', async () => {
  const rx = gespeichert([[MFB, 12, D]], { hinweise: vermerk('3 Einheit(en)') });
  const { zeilen } = await plane(rx);
  assert.equal(zeilen.length, 3);
  assert.equal(terminZielToplam(rx), 3);
  assert.doesNotThrow(() => pruefeDatei(behandelt(rx, zeilen)));
  assert.equal(einheiten(behandelt(rx, zeilen)), 9);
  assert.equal(restEinheitSatz(rx), '1 Einheit bleibt übrig, sie ergibt keinen ganzen Doppeltermin.');
});

test('Beide Heilmittel doppelt: je eines bleibt übrig', () => {
  const rx = gespeichert([[MFB, 6, D], [SPB, 6, D]]);
  assert.equal(terminZielToplam(rx), 4);
  assert.equal(restEinheitSatz(rx), '2 Einheiten bleiben übrig, je Heilmittel eine. Sie ergeben keinen ganzen Doppeltermin.');
  assert.equal(restEinheitSatz(gespeichert([[MFB, 12, D]])), '', '10 sind fünf ganze Doppeltermine');
  assert.equal(restEinheitSatz(gespeichert([[MFB, 7, D]])), '', 'ohne Überschreitung ist der letzte Termin einfach');
});

test('Zähler und Soll warten nicht auf die zehnte Einheit und kassieren keine', async () => {
  const rx = gespeichert([[MFB, 6, D], [SPB, 6]]);
  const { zeilen } = await plane(rx);
  assert.equal(zaehlerMenge(rx), 7, 'Termine, denn gezählt werden Sitzungen');
  const vorher = await sollVon(rx), halb = await sollVon(behandelt(rx, zeilen.slice(0, 3))), fertig = behandelt(rx, zeilen), nachher = await sollVon(fertig);
  for (const s of [vorher, halb, nachher]) assert.deepEqual([s.einheiten, s.soll, s.quelle], [9, 73.22, 'verordnet']);
  assert.equal(leistungsstand(fertig, [], HEUTE).offen, false, 'neun sind vollständig');
  const beendet = await sollVon({ ...fertig, abrechnung_status: 'bereit', abrechnung_status_manuell_am: '2026-12-20T09:00:00Z' });
  assert.deepEqual([beendet.einheiten, beendet.soll], [9, 73.22]);
});

test('Mit alten Einheiten zählt der Zähler alte Einheiten und neue Termine', async () => {
  const rx = gespeichert([[MFB, 12, D]], { hinweise: vermerk('3 Einheit(en)') });
  const { zeilen } = await plane(rx);
  assert.deepEqual([zaehlerMenge(rx), gesamtMenge(rx)], [3, 6]);
  assert.equal(leistungsstand(behandelt(rx, zeilen), [], HEUTE).offen, false);
  assert.equal((await sollVon(rx)).einheiten, 9);
});

test('Schon mehr Doppeltermine erbracht als planbar: Halt bleibt, das Soll rechnet die zulässigen fünf', async () => {
  const rx = gespeichert([[MFB, 6, D], [SPB, 6]]);
  const { zeilen } = await plane(rx);
  const zuViel = behandelt(rx, [...zeilen, { session_number: 8, heilmittel_index: 0 }]);
  assert.throws(() => pruefeDatei(zuViel), { status: 422, code: 'ERGO_UEBER_HOECHSTMENGE' });
  const s = await sollVon(zuViel);
  assert.deepEqual([s.einheiten, s.soll], [10, 79.15], '5 × 5,93 + 5 × 7,90 + 10');
  assert.equal(restEinheitSatz(zuViel), '', 'nichts bleibt übrig');
});

test('Eine gebuchte dritte Doppelsitzung aus der Zeit davor bleibt, freie Zeilen darüber verschwinden', () => {
  const rx = gespeichert([[MFB, 6, D], [SPB, 6]]);
  const s = (/** @type {number} */ n, /** @type {any} */ mehr = {}) => ({ session_number: n, heilmittel_index: 0, status: 'planned', booking_id: null, ...mehr });
  assert.deepEqual(planbareSitzungen(rx, [s(1), s(2), s(3)]).map((/** @type {any} */ x) => x.session_number), [1, 2]);
  assert.deepEqual(planbareSitzungen(rx, [s(1), s(2, { booking_id: 'b' }), s(3, { booking_id: 'c' })]).map((/** @type {any} */ x) => x.session_number), [2, 3]);
});

/** Plan ausführen, dann müssen Datei, Zähler, Leistungsstand und Soll zusammenpassen. @param {any} rx @param {string} wo */
async function planHaelt(rx, wo) {
  const { zeilen, fehler } = await plane(rx);
  assert.equal(fehler, null, wo);
  assert.equal(zeilen.length, terminZielToplam(rx), `${wo}: Ziel`);
  const fertig = behandelt(rx, zeilen);
  assert.doesNotThrow(() => pruefeDatei(fertig), wo);
  assert.equal(leistungsstand(fertig, [], HEUTE).offen, false, `${wo}: vollständig`);
  // Mehr als eine Einheit je gekürzter Doppelzeile bleibt nie übrig.
  const r = mitAlt(rx), max = mengenDeckel(r, 'ergo')?.max ?? rx.anzahl_einheiten;
  const doppelte = (rx.heilmittel_items || []).filter((/** @type {any} */ it) => it.doppelbehandlung && it.einheiten_zulaessig < it.einheiten).length;
  assert.ok(einheiten(fertig) >= max - doppelte && einheiten(fertig) <= max, `${wo}: ${einheiten(fertig)} von ${max}`);
}

test('Wer den Plan genau einhält, bekommt eine Kassendatei: 1 bis 3 Heilmittel, 1 bis 14 Einheiten, einfach und doppelt', async () => {
  const hm = [MFB, SPB, HLT], n14 = Array.from({ length: 14 }, (_, i) => i + 1), beide = [false, true];
  let n = 0;
  for (const a of n14) for (const da of beide) {
    await planHaelt(gespeichert([[hm[0], a, { doppelbehandlung: da }]]), `${a}${da ? 'd' : ''}`); n++;
    for (const b of n14) for (const db of beide) {
      await planHaelt(gespeichert([[hm[0], a, { doppelbehandlung: da }], [hm[1], b, { doppelbehandlung: db }]]), `${a}${da ? 'd' : ''}+${b}${db ? 'd' : ''}`); n++;
      for (const c of n14) for (const dc of beide) {
        await planHaelt(gespeichert([[hm[0], a, { doppelbehandlung: da }], [hm[1], b, { doppelbehandlung: db }], [hm[2], c, { doppelbehandlung: dc }]]),
          `${a}${da ? 'd' : ''}+${b}${db ? 'd' : ''}+${c}${dc ? 'd' : ''}`); n++;
      }
    }
  }
  assert.equal(n, 28 + 28 ** 2 + 28 ** 3);
});

test('Dasselbe mit Einheiten aus dem alten System', async () => {
  for (const d of [false, true]) for (let a = 1; a <= 14; a++) for (let alt = 1; alt <= Math.min(a, 10); alt++) {
    await planHaelt(gespeichert([[MFB, a, { doppelbehandlung: d }]], { hinweise: vermerk(`${alt} Einheit(en)`) }), `${a}${d ? 'd' : ''}, alt ${alt}`);
  }
  for (const d of [false, true]) for (let x = 0; x <= 5; x++) for (let y = 0; y <= 5; y++) if (x + y) {
    await planHaelt(gespeichert([[MFB, 6, { doppelbehandlung: d }], [SPB, 6]], { hinweise: vermerk(`${x + y} Einheit(en) (Zeile 1: ${x}, Zeile 2: ${y})`) }), `6${d ? 'd' : ''}+6, alt ${x}+${y}`);
  }
});

// ── Muss 2 ──────────────────────────────────────────────────────────────────
// Die Datenbankfunktion `einheiten_korrigieren` senkt nur `einheiten` und die Summe; `einheiten_zulaessig` bleibt stehen.
/** @type {{ von: [number, number], zeile: number, neu: number }[]} */
const KORREKTUREN = /** @type {[number, number][]} */ ([[6, 6], [6, 5], [8, 3], [8, 4]]).flatMap(([a, b]) => [
  ...Array.from({ length: a - 1 }, (_, i) => ({ von: /** @type {[number, number]} */ ([a, b]), zeile: 0, neu: i + 1 })),
  ...Array.from({ length: b - 1 }, (_, i) => ({ von: /** @type {[number, number]} */ ([a, b]), zeile: 1, neu: i + 1 })),
]);
const zulaessig = (/** @type {any} */ it) => it.einheiten_zulaessig;
/** @param {any} rx @param {number} zeile @param {number} neu */
const korrigiert = (rx, zeile, neu) => {
  const items = rx.heilmittel_items.map((/** @type {any} */ it, /** @type {number} */ i) => (i === zeile ? { ...it, einheiten: neu } : it));
  return { ...rx, heilmittel_items: items, anzahl_einheiten: items.reduce((/** @type {number} */ a, /** @type {any} */ it) => a + it.einheiten, 0) };
};

test('Einheiten korrigiert: Vor dem Neurechnen wird nie falsch geplant, danach ist Plan = Server = Datei', async () => {
  assert.ok(KORREKTUREN.length >= 38);
  const { rechneMengeNeu } = await import('./mengen-klaerung.js');
  let falsch = 0;
  for (const doppelbehandlung of [false, true]) for (const { von: [a, b], zeile, neu } of KORREKTUREN) {
    const wo = `${a}+${b}${doppelbehandlung ? ' doppelt' : ''}, Zeile ${zeile + 1} auf ${neu}`;
    const rx = korrigiert(gespeichert([[MFB, a, { doppelbehandlung }], [SPB, b]]), zeile, neu);
    // Was die Kassendatei aus dem gespeicherten Stand rechnet. Eine noch erlaubte Aufteilung bleibt dabei stehen (8 + 4 → 7 + 4: weiter 7 + 3).
    const server = mengenDeckel(rx, 'ergo');
    if (!isDeepStrictEqual(rx.heilmittel_items.map(zulaessig), server?.zeilen)) {
      falsch++;
      assert.equal(mengeVeraltet(rx), true, `${wo}: nicht erkannt`);
      const { zeilen, fehler } = await plane(rx);
      assert.deepEqual([zeilen.length, /noch nicht neu berechnet/.test(String(fehler))], [0, true], wo);
    }
    /** @type {any} */
    let geschrieben = null;
    const r = await rechneMengeNeu({ from: (/** @type {string} */ tabelle) => {
      /** @type {any} */
      const q = { then: (/** @type {any} */ ok) => Promise.resolve({ error: null, data: tabelle !== 'prescriptions' ? [] : geschrieben ? [{ id: rx.id }] : { ...rx, updated_at: 'x', warnings: [] } }).then(ok) };
      for (const m of ['select', 'eq', 'in', 'not', 'order', 'limit', 'maybeSingle']) q[m] = () => q;
      q.update = (/** @type {any} */ v) => { geschrieben = v; return q; };
      return q;
    } }, { tenantId: 't', id: rx.id });
    assert.equal(r.status, 200, `${wo}: ${JSON.stringify(r.body)}`);
    const neuRx = { ...rx, heilmittel_items: geschrieben ? geschrieben.heilmittel_items : rx.heilmittel_items };
    assert.deepEqual(neuRx.heilmittel_items.map(zulaessig), server?.ueber ? server.zeilen : [undefined, undefined], wo);
    assert.equal(neuRx.heilmittel_items.reduce((/** @type {number} */ n, /** @type {any} */ it) => n + (it.einheiten_zulaessig ?? it.einheiten), 0), Math.min(10, rx.anzahl_einheiten), wo);
    assert.equal(mengeVeraltet(neuRx), false, `${wo}: danach aktuell`);
    await planHaelt(neuRx, wo);
  }
  assert.ok(falsch > 0, 'die Schleife trifft den Fehler');
});

test('Vom Server gerechnete Mengen gelten nie als veraltet', () => {
  const ANALYSE = { code: 'X4002', bezeichnung: 'Analyse des ergotherapeutischen Bedarfs' };
  for (let a = 1; a <= 20; a++) for (let b = 1; b <= 20; b++) {
    for (const z of /** @type {[any, number, any?][][]} */ ([[[MFB, a], [SPB, b]], [[MFB, a, D], [SPB, b]], [[MFB, a], [SPB, b], [ANALYSE, 1]], [[MFB, a], [SPB, 3], [HLT, b]]])) {
      const rx = gespeichert(z);
      assert.equal(mengeVeraltet(rx), false, JSON.stringify(rx.heilmittel_items));
    }
  }
  assert.equal(mengeVeraltet(gespeichert([[MFB, 12]])), false);
  assert.equal(mengeVeraltet(korrigiert(gespeichert([[MFB, 12]]), 0, 11)), false, 'ein Heilmittel allein plant auch danach richtig');
});

// ── Logopädie: derselbe Fehler besteht dort nicht, deshalb unverändert ─────────
test('Logopädie: Der letzte Doppeltermin zählt einfach, 3 + 5 Termine sind genau zehn Einheiten', async () => {
  const roh = { ...RX, therapie_bereich: 'stimme', diagnosegruppe: 'SP1', icd10: 'R47.8', leads: { geburtsdatum: '2018-01-01' }, anzahl_einheiten: 12, heilmittel: 'Sprachtherapie 45 Min.', heilmittel_position: '33103',
    heilmittel_items: [{ code: '33103', bezeichnung: 'Sprachtherapie 45 Min.', einheiten: 6, doppelbehandlung: true }, { code: '33102', bezeichnung: 'Sprachtherapie 30 Min.', einheiten: 6, doppelbehandlung: false }] };
  const rx = { ...roh, heilmittel_items: itemsMitDeckel(roh, 'logo') };
  assert.equal(terminZielToplam(rx), 8);
  assert.equal(restEinheitSatz(rx), '');
  const { zeilen } = await plane(rx);
  assert.deepEqual(jeZeile(zeilen, 2), [3, 5]);
  const r = teileLeistungen(rx, behandelt(rx, zeilen).prescription_sessions, 'logo');
  assert.equal(r.zeilen.filter((z) => z.art === 'vorrangig').reduce((a, z) => a + z.anzahl, 0), 10);
});

// ── Korrektur 3: Terminserie, Altbestand vor dem Deckel, Korrektur mitten in der Behandlung ──────
const SCHIENE = { code: '54405', bezeichnung: 'Schiene' };

/** Tabellen im Speicher mit Filtern, wie Browser und Server sie abfragen. @param {any} rx */
function datenbank(rx) {
  /** @type {Record<string, any[]>} */
  const tabellen = { prescriptions: [{ warnings: [], updated_at: 'x', ...rx }], prescription_sessions: [] };
  const from = (/** @type {string} */ name) => {
    /** @type {((z: any) => boolean)[]} */ const filter = [];
    /** @type {any} */ let aendern = null, neu = null, sortiere = '', grenze = Infinity, zaehlen = false, eine = false, absteigend = false;
    const laufe = () => {
      if (neu) { tabellen[name].push(...neu); return { data: neu, error: null }; }
      let data = tabellen[name].filter((z) => filter.every((f) => f(z)));
      if (aendern) for (const z of data) Object.assign(z, aendern);
      if (zaehlen) return { count: data.length, error: null };
      if (sortiere) data = [...data].sort((a, b) => (a[sortiere] - b[sortiere]) * (absteigend ? -1 : 1));
      data = data.slice(0, grenze).map((z) => ({ ...z }));
      return { data: eine ? data[0] || null : data, error: null };
    };
    const zeilen = (/** @type {any[]} */ z) => z.map((e, i) => ({ id: `s${tabellen[name].length + i + 1}`, booking_id: null, heilmittel_index: 0, ...e }));
    /** @type {any} */
    const q = {
      select: (/** @type {any} */ _f, /** @type {any} */ o) => { zaehlen ||= !!o?.head; return q; },
      eq: (/** @type {string} */ k, /** @type {any} */ v) => { filter.push((z) => z[k] === v); return q; },
      is: (/** @type {string} */ k, /** @type {any} */ v) => { filter.push((z) => (z[k] ?? null) === v); return q; },
      not: (/** @type {string} */ k, /** @type {string} */ _op, /** @type {any} */ v) => { filter.push((z) => (z[k] ?? null) !== v); return q; },
      in: (/** @type {string} */ k, /** @type {any[]} */ v) => { filter.push((z) => v.includes(z[k])); return q; },
      order: (/** @type {string} */ k, /** @type {any} */ o) => { sortiere = k; absteigend = o?.ascending === false; return q; },
      limit: (/** @type {number} */ n) => { grenze = n; return q; }, maybeSingle: () => { eine = true; return q; },
      update: (/** @type {any} */ v) => { aendern = v; return q; }, insert: (/** @type {any[]} */ z) => { neu = zeilen(z); return q; }, upsert: (/** @type {any[]} */ z) => { neu = zeilen(z); return q; },
      then: (/** @type {any} */ ok, /** @type {any} */ nok) => Promise.resolve().then(laufe).then(ok, nok),
    };
    return q;
  };
  return { from, tabellen, sitzungen: () => tabellen.prescription_sessions, stand: () => ({ ...tabellen.prescriptions[0], prescription_sessions: tabellen.prescription_sessions }) };
}

/** @type {string[]} */
const meldungen = [];
let rueckfragen = 0;
/** Die echte Terminserie aus dashboard.js. */
const bindeSerie = await (async () => {
  const quelle = readFileSync(new URL('../../dashboard.js', import.meta.url), 'utf8');
  const start = quelle.indexOf('async function linkBookingsToPrescriptionSessions(');
  const text = quelle.slice(start, quelle.indexOf('\n}\n', start) + 2);
  return (/** @type {any} */ db, /** @type {string[]} */ termine) => runInNewContext(`${text}\nlinkBookingsToPrescriptionSessions`, { ...abgleich, supabase: db, console, emit: () => {}, getOwnerId: () => 't',
    meldePodoSerienBindung: async () => false, heilmittelText: String, showConfirmModal: async () => { rueckfragen++; return false; }, showToast: (/** @type {string} */ m) => meldungen.push(m) })(RX.id, termine);
})();
const termine = (/** @type {number} */ n, ab = 1) => Array.from({ length: n }, (_, i) => `t${ab + i}`);
/** Sitzungen, wie sie vor dem Deckel angelegt wurden: für die ganze verordnete Menge. @param {any} rx */
const vorDemDeckel = (rx) => (rx.heilmittel_items || [{ einheiten: rx.anzahl_einheiten, doppelbehandlung: rx.doppelbehandlung }])
  .flatMap((/** @type {any} */ it, /** @type {number} */ i) => Array.from({ length: Math.ceil(it.einheiten / (it.doppelbehandlung ? 2 : 1)) }, () => i))
  .map((/** @type {number} */ heilmittel_index, /** @type {number} */ i) => ({ id: `s${i + 1}`, prescription_id: rx.id, session_number: i + 1, heilmittel_index, status: 'planned', booking_id: null }));
/** Alle gebundenen Termine erbracht. @param {any} db */
const erbringe = (db, bis = Infinity) => {
  db.sitzungen().filter((/** @type {any} */ s) => s.booking_id && s.status === 'planned').slice(0, bis).forEach((/** @type {any} */ s) => {
    Object.assign(s, { status: 'done', done_at: new Date(Date.UTC(2026, 11, 5, 9, s.session_number * 20)).toISOString(), bookings: { hausbesuch: false } });
  });
};
const fertigeZeilen = (/** @type {any} */ db) => ({ ...db.stand(), prescription_sessions: db.sitzungen().filter((/** @type {any} */ s) => s.status === 'done') });
const gebunden = (/** @type {any} */ db, n = 2) => Array.from({ length: n }, (_, i) => db.sitzungen().filter((/** @type {any} */ s) => s.booking_id && s.heilmittel_index === i).length);
/** Wie `einheiten_korrigieren`: Einheiten senken, freie Sitzungen darüber absagen. @param {any} db @param {number} zeile @param {number} neu */
function korrigiereInDb(db, zeile, neu) {
  const it = db.stand().heilmittel_items[zeile], ziel = it.doppelbehandlung ? Math.ceil(neu / 2) : neu;
  const aktiv = db.sitzungen().filter((/** @type {any} */ s) => s.heilmittel_index === zeile && s.status !== 'cancelled');
  if (neu >= it.einheiten || ziel < aktiv.filter((/** @type {any} */ s) => s.status === 'done').length) return false;
  aktiv.filter((/** @type {any} */ s) => s.status === 'planned' && !s.booking_id).reverse().slice(0, Math.max(0, aktiv.length - ziel)).forEach((/** @type {any} */ s) => { s.status = 'cancelled'; });
  const { prescription_sessions: _s, ...rx } = korrigiert(db.stand(), zeile, neu);
  db.tabellen.prescriptions[0] = rx;
  return true;
}
const { rechneMengeNeu: neuRechnen } = await import('./mengen-klaerung.js');
const rechne = async (/** @type {any} */ db) => { const r = await neuRechnen(db, { tenantId: 't', id: RX.id }); assert.equal(r.status, 200, JSON.stringify(r.body)); return r.body; };

test('12 + 6 auf 8 + 6 korrigiert, Serie über 10 Termine: gebunden 6 + 4, die Datei läuft', async () => {
  const rx = gespeichert([[MFB, 12], [SPB, 6]]), db = datenbank(rx);
  db.tabellen.prescription_sessions = (await plane(rx)).zeilen.map((/** @type {any} */ z, /** @type {number} */ i) => ({ id: `s${i + 1}`, booking_id: null, ...z }));
  korrigiereInDb(db, 0, 8);
  await rechne(db);
  assert.deepEqual(db.stand().heilmittel_items.map(zulaessig), [6, 4]);
  await bindeSerie(db, termine(10));
  assert.deepEqual(gebunden(db), [6, 4]);
  erbringe(db);
  assert.doesNotThrow(() => pruefeDatei(fertigeZeilen(db)));
});

test('Sitzungen von vor dem Deckel: Die Serie bindet nur planbare, der Rest bleibt ohne Verordnung und das steht da', async () => {
  const rx = gespeichert([[MFB, 12], [SPB, 6]]), db = datenbank(rx);
  db.tabellen.prescription_sessions = vorDemDeckel(rx);
  meldungen.length = 0;
  await bindeSerie(db, termine(12));
  assert.deepEqual(gebunden(db), [7, 3]);
  assert.deepEqual(meldungen, ['2 Termine ohne Verordnung: Mit der Kasse sind höchstens 10 Termine abrechenbar.']);
  assert.equal(db.sitzungen().length, 18, 'keine neue Zeile ohne Heilmittel');
});

test('10 + 10 + 3 Schienen: Die gespeicherte Menge gilt, geplant wird 5 + 5 + 3', async () => {
  const rx = gespeichert([[MFB, 10], [SPB, 10], [SCHIENE, 3]]);
  assert.deepEqual(rx.heilmittel_items.map(zulaessig), [5, 5, 3]);
  assert.equal(mengeVeraltet(rx), false);
  const db = datenbank(rx);
  await bindeSerie(db, termine(13));
  assert.deepEqual(gebunden(db, 3), [5, 5, 3]);
});

test('Veraltet im Browser genau dann, wenn der Server die gespeicherte Aufteilung verwirft, auch mit Schienen und Bedarfsanalyse', () => {
  const ANALYSE = { code: 'X4002', bezeichnung: 'Analyse des ergotherapeutischen Bedarfs' };
  let n = 0, gilt = 0;
  for (let a = 1; a <= 27; a++) for (let b = 1; b <= 14; b++) for (const extra of /** @type {[any, number][][]} */ ([[], [[SCHIENE, 3]], [[ANALYSE, 1]]])) {
    const rx = gespeichert([[MFB, a], [SPB, b], ...extra]);
    if (a + b <= 10) continue;
    assert.equal(mengeVeraltet(rx), false, `${a} + ${b} + ${extra[0]?.[1] ?? 0}`);
    for (let x = 0; x <= 10; x++) for (const s of extra.length ? [0, extra[0][1]] : [0]) {
      const wunsch = [x, 10 - x, ...(extra.length ? [s] : [])];
      const stand = { ...rx, heilmittel_items: rx.heilmittel_items.map((/** @type {any} */ it, /** @type {number} */ i) => ({ ...it, einheiten_zulaessig: wunsch[i] })) };
      const server = isDeepStrictEqual(mengenDeckel(stand, 'ergo')?.zeilen, wunsch);
      assert.equal(mengeVeraltet(stand), !server, `${a} + ${b}, gespeichert ${wunsch}`);
      n++; if (server) gilt++;
    }
  }
  assert.ok(n > 5000 && gilt > 900, `${n} Fälle, ${gilt} gültig`);
});

test('Mitten in der Behandlung: 4 + 12 auf 2 + 12 bei zwei erbrachten ergibt 2 + 8 statt 1 + 9', async () => {
  const db = datenbank(gespeichert([[MFB, 4], [SPB, 12]]));
  await bindeSerie(db, termine(2));
  erbringe(db);
  assert.equal(korrigiereInDb(db, 0, 2), true);
  const r = await rechne(db);
  assert.deepEqual([db.stand().heilmittel_items.map(zulaessig), r.hinweis], [[2, 8], '']);
  await bindeSerie(db, termine(12, 3));
  assert.deepEqual(gebunden(db), [2, 8]);
  erbringe(db);
  assert.doesNotThrow(() => pruefeDatei(fertigeZeilen(db)));
});

test('4 + 12 auf 3 + 12 bei drei erbrachten: keine Aufteilung passt, der Hinweis kommt sofort, Erbrachtes bleibt erbracht', async () => {
  const db = datenbank(gespeichert([[MFB, 4], [SPB, 12]]));
  await bindeSerie(db, termine(3));
  erbringe(db);
  assert.equal(korrigiereInDb(db, 0, 3), true);
  const r = await rechne(db);
  assert.deepEqual(db.stand().heilmittel_items.map(zulaessig), [2, 8]);
  assert.equal(r.hinweis, 'Von „Motorisch-funktionelle Behandlung“ sind 3 Einheiten erbracht und höchstens 2 abrechenbar: Die Kassendatei wird anhalten, bitte mit der Arztpraxis oder der Krankenkasse klären.');
  assert.equal(db.sitzungen().filter((/** @type {any} */ s) => s.status === 'done').length, 3);
  assert.throws(() => pruefeDatei(fertigeZeilen(db)), { code: 'ERGO_ANTEIL_UEBERSCHRITTEN' });
});

test('Alte Einheiten zählen beim Neurechnen wie erbrachte', async () => {
  const rx = gespeichert([[MFB, 4], [SPB, 12]], { hinweise: vermerk('2 Einheit(en) (Zeile 1: 2)') }), db = datenbank(rx);
  korrigiereInDb(db, 0, 2);
  const r = await rechne(db);
  assert.deepEqual([db.stand().heilmittel_items.map(zulaessig), r.hinweis], [[2, 8], '']);
  await planHaelt(db.stand(), '2 + 12, zwei alte');
});

test('Erbracht ohne Terminbindung: Die Serie bindet nur die acht freien Einheiten und legt keine Zeile dazu an', async () => {
  const rx = gespeichert([[MFB, 12], [SPB, 6]]), db = datenbank(rx);
  db.tabellen.prescription_sessions = vorDemDeckel(rx).map((/** @type {any} */ s, /** @type {number} */ i) => (i < 2 ? { ...s, status: 'done' } : s));
  meldungen.length = 0;
  await bindeSerie(db, termine(10));
  assert.deepEqual([gebunden(db), db.sitzungen().length], [[5, 3], 18]);
  assert.match(meldungen.join('|'), /^2 Termine ohne Verordnung: /);
});

test('Neurechnen: Gebuchtes zählt mit, Erbrachtes geht vor, ein Lesefehler speichert nichts', async () => {
  const zeilen = (/** @type {[number, string, number][]} */ was) => was.flatMap(([i, status, n]) => Array.from({ length: n }, () => ({ heilmittel_index: i, status })))
    .map((z, i) => ({ ...z, id: `s${i + 1}`, prescription_id: RX.id, session_number: i + 1, booking_id: `t${i + 1}` }));
  const neu = async (/** @type {[number, string, number][]} */ was) => {
    const db = datenbank(korrigiert(gespeichert([[MFB, 4], [SPB, 12]]), 0, 2));
    db.tabellen.prescription_sessions = zeilen(was);
    const { hinweis } = await rechne(db);
    return [db.stand().heilmittel_items.map(zulaessig), hinweis];
  };
  assert.deepEqual(await neu([[0, 'planned', 2]]), [[2, 8], ''], 'zwei gebuchte');
  const [menge, hinweis] = await neu([[0, 'done', 2], [1, 'planned', 9]]);
  assert.deepEqual(menge, [2, 8], 'zwei erbracht, neun gebucht: Absagen lässt sich nur Gebuchtes');
  assert.match(String(hinweis), /^Von „Sensomotorisch-perzeptive Behandlung“ sind 9 Einheiten gebucht oder erbracht und höchstens 8 abrechenbar: Bitte überzählige Termine absagen/);

  const db = datenbank(korrigiert(gespeichert([[MFB, 4], [SPB, 12]]), 0, 2)), vorher = structuredClone(db.tabellen);
  /** @type {any} */
  const kaputt = { then: (/** @type {any} */ ok) => Promise.resolve({ data: null, error: { message: 'x' } }).then(ok) };
  for (const m of ['select', 'eq', 'in', 'not', 'order', 'limit']) kaputt[m] = () => kaputt;
  await assert.rejects(neuRechnen({ from: (n) => (n === 'prescription_sessions' ? kaputt : db.from(n)) }, { tenantId: 't', id: RX.id }), /konnten nicht gelesen werden/);
  assert.deepEqual(db.tabellen, vorher);
});

test('Wer den Plan einhält, bekommt eine Kassendatei: auch über die Terminserie, neu und mit Sitzungen von vor dem Deckel', async () => {
  let n = 0;
  const pruefe = async (/** @type {any} */ rx, /** @type {string} */ wo) => {
    for (const alt of [false, true]) {
      const db = datenbank(rx);
      if (alt) db.tabellen.prescription_sessions = vorDemDeckel(rx);
      // Ohne Deckel genau der Plan, mit Deckel absichtlich zu viele: Die Serie muss selbst begrenzen.
      await bindeSerie(db, termine(abgleich.istGedeckelt(rx) ? rx.anzahl_einheiten : terminZielToplam(rx)));
      erbringe(db);
      const fertig = fertigeZeilen(db);
      assert.equal(fertig.prescription_sessions.length, terminZielToplam(rx), `${wo}${alt ? ', Altbestand' : ''}: Ziel`);
      assert.doesNotThrow(() => pruefeDatei(fertig), `${wo}${alt ? ', Altbestand' : ''}`);
      n++;
    }
  };
  for (let a = 1; a <= 14; a++) for (const da of [false, true]) {
    await pruefe(gespeichert([[MFB, a, { doppelbehandlung: da }]]), `${a}${da ? 'd' : ''}`);
    for (let b = 1; b <= 14; b++) for (const db of [false, true]) {
      await pruefe(gespeichert([[MFB, a, { doppelbehandlung: da }], [SPB, b, { doppelbehandlung: db }]]), `${a}${da ? 'd' : ''}+${b}${db ? 'd' : ''}`);
      if (a % 3 === 0 && b % 3 === 0) for (const c of [2, 7, 13]) await pruefe(gespeichert([[MFB, a, { doppelbehandlung: da }], [SPB, b, { doppelbehandlung: db }], [HLT, c]]), `${a}${da ? 'd' : ''}+${b}${db ? 'd' : ''}+${c}`);
    }
  }
  assert.ok(n > 1600, String(n));
});

test('Nach einer Korrektur mitten in der Behandlung: Datei läuft, oder der Hinweis kam sofort und keine erlaubte Aufteilung hätte gepasst', async () => {
  let laeuft = 0, hinweise = 0, umverteilt = 0;
  for (const d of [false, true]) for (const [a, b] of [[4, 12], [12, 4], [12, 6], [6, 6], [8, 4], [10, 10], [5, 14]]) for (const zeile of [0, 1]) for (const erbracht of [0, 1, 2, 3, 4, 6, 8]) for (let neu = 1; neu < [a, b][zeile]; neu++) {
    const wo = `${a}${d ? 'd' : ''}+${b}, ${erbracht} erbracht, Zeile ${zeile + 1} auf ${neu}`;
    const rx = gespeichert([[MFB, a, { doppelbehandlung: d }], [SPB, b]]), db = datenbank(rx);
    db.tabellen.prescription_sessions = vorDemDeckel(rx);
    await bindeSerie(db, termine(rx.anzahl_einheiten));
    // Reihum behandelt, nicht nur das erste Heilmittel.
    const reihe = db.sitzungen().filter((/** @type {any} */ s) => s.booking_id).sort((/** @type {any} */ x, /** @type {any} */ y) => (zeile ? y.heilmittel_index - x.heilmittel_index : x.heilmittel_index - y.heilmittel_index));
    reihe.slice(erbracht).forEach((/** @type {any} */ s) => { s.booking_id = null; });
    erbringe(db);
    if (!korrigiereInDb(db, zeile, neu)) continue;
    const { hinweis } = await rechne(db);
    const stand = db.stand(), mengen = stand.heilmittel_items.map((/** @type {any} */ it) => it.einheiten), zul = stand.heilmittel_items.map((/** @type {any} */ it) => it.einheiten_zulaessig ?? it.einheiten);
    assert.equal(mengeVeraltet(stand), false, wo);
    const fertigJe = [0, 1].map((i) => Math.min(mengen[i], db.sitzungen().filter((/** @type {any} */ s) => s.status === 'done' && s.heilmittel_index === i).length * (i === 0 && d ? 2 : 1)));
    const summe = mengen[0] + mengen[1], max = Math.min(10, summe);
    const moeglich = Array.from({ length: max + 1 }, (_, x) => [x, max - x]).filter((v) => v.every((w, i) => w >= Math.floor(mengen[i] * max / summe) && w <= Math.ceil(mengen[i] * max / summe) && w >= fertigJe[i]));
    assert.equal(!!hinweis, moeglich.length === 0, `${wo}: Hinweis „${hinweis}“, möglich ${JSON.stringify(moeglich)}`);
    if (fertigJe[0] + fertigJe[1] === 0) assert.deepEqual(zul, mengenDeckel(korrigiert(rx, zeile, neu), 'ergo')?.zeilen, `${wo}: ohne Erbrachtes wie bisher`);
    else if (!hinweis && !isDeepStrictEqual(zul, mengenDeckel(korrigiert(rx, zeile, neu), 'ergo')?.zeilen)) umverteilt++;
    // Ohne Deckel genau der Rest, mit Deckel zu viele: Die Serie begrenzt selbst.
    await bindeSerie(db, termine(abgleich.istGedeckelt(stand) ? 20 : Math.max(0, terminZielToplam(stand) - gebunden(db)[0] - gebunden(db)[1]), 50));
    erbringe(db);
    if (hinweis) { hinweise++; assert.throws(() => pruefeDatei(fertigeZeilen(db)), { status: 422 }, wo); continue; }
    laeuft++;
    assert.doesNotThrow(() => pruefeDatei(fertigeZeilen(db)), wo);
    stand.heilmittel_items.forEach((/** @type {any} */ it, /** @type {number} */ i) => assert.ok(gebunden(db)[i] <= Math.max(zeilenTermine(it, 'ergo'), Math.ceil(fertigJe[i] / (i === 0 && d ? 2 : 1))), wo));
  }
  assert.ok(laeuft > 500 && hinweise > 20 && umverteilt > 20, `${laeuft} laufen, ${hinweise} mit Hinweis, ${umverteilt} umverteilt`);
  assert.equal(rueckfragen, 0, 'Der eingehaltene Plan fragt nie nach');
});

test('Korrektur bei schon gebuchter Serie: Passen alle Termine, läuft die Datei; sonst nennt der Hinweis die überzähligen sofort', async () => {
  let laeuft = 0, hinweise = 0;
  for (const d of [false, true]) for (const [a, b] of [[4, 12], [12, 4], [12, 6], [6, 6], [10, 10], [5, 14]]) for (const zeile of [0, 1]) for (const erbracht of [0, 2, 5]) for (let neu = 1; neu < [a, b][zeile]; neu++) {
    const wo = `${a}${d ? 'd' : ''}+${b}, ${erbracht} erbracht, Zeile ${zeile + 1} auf ${neu}`;
    const rx = gespeichert([[MFB, a, { doppelbehandlung: d }], [SPB, b]]), db = datenbank(rx);
    await bindeSerie(db, termine(abgleich.istGedeckelt(rx) ? 20 : terminZielToplam(rx)));
    erbringe(db, erbracht);
    // Mehr gebucht als verordnet: Diese Termine nennt der Dialog „Einheiten korrigieren“ selbst.
    if (gebunden(db)[zeile] > (zeile === 0 && d ? Math.ceil(neu / 2) : neu) || !korrigiereInDb(db, zeile, neu)) continue;
    const { hinweis } = await rechne(db);
    erbringe(db);
    if (!hinweis) { laeuft++; assert.doesNotThrow(() => pruefeDatei(fertigeZeilen(db)), wo); continue; }
    hinweise++;
    assert.match(hinweis, /gebucht oder erbracht und höchstens \d+ abrechenbar: Bitte überzählige Termine absagen|Die Kassendatei wird anhalten/, wo);
    assert.throws(() => pruefeDatei(fertigeZeilen(db)), { status: 422 }, wo);
  }
  assert.ok(laeuft > 100 && hinweise > 10, `${laeuft} laufen, ${hinweise} mit Hinweis`);
});
