import test from 'node:test';
import assert from 'node:assert/strict';
import { ERGO_125A_POSITIONS_2026 } from '../api-backend/billing/codes/ergo-125a.js';
import { bindeBlankoAnTermin } from './sitzung-bindung.js';
import { renderBlankoHinweis } from './blanko-hinweis.js';
import { istFertigBehandelt, pruefeVerordnungsfortschritt } from './sitzungsfortschritt.js';
import { gleicheSitzungenAb } from './sitzung-abgleich.js';
import {
  ERGO_125A_BROWSER_POSITIONEN,
  berechneBlankoAmpel,
  blankoPositionenFuerDg,
  formatiereBlankoSumme,
  istBeratungCode,
  pruefeBlankoTerminLeistungen,
  renderBlankoAmpelHtml, beendenFelder, analyseErinnerung
} from './ergo-blanko-behandlung.js';

test('Browser-Liste der § 125a-Positionen stimmt exakt mit ergo-125a.js überein (nichts abgetippt)', () => {
  const byHpnr = new Map(ERGO_125A_POSITIONS_2026.map((p) => [p.hpnr, p]));
  assert.ok(ERGO_125A_BROWSER_POSITIONEN.length > 0);
  for (const p of ERGO_125A_BROWSER_POSITIONEN) {
    const quelle = byHpnr.get(p.hpnr);
    assert.ok(quelle, `Code ${p.hpnr} fehlt in ergo-125a.js`);
    assert.equal(p.label, quelle.label, p.hpnr);
    assert.equal(p.heilmittel, quelle.heilmittel, p.hpnr);
    assert.equal(p.dauer, quelle.dauer, p.hpnr);
    assert.equal(p.kat, quelle.kat, p.hpnr);
    assert.equal(quelle.telemed, false, `Telemedizin ${p.hpnr} gehört nicht in die Auswahl`);
  }
  // SB1 enthält MFB + Thermo + Schiene, kein SPB/PFB/HLT; PS3/PS4 enthalten PFB/HLT, kein MFB/Thermo
  const sb1 = blankoPositionenFuerDg('SB1').map((p) => p.hpnr);
  assert.ok(sb1.includes('54142') && sb1.includes('54147') && sb1.includes('54341'));
  assert.ok(!sb1.includes('54145') && !sb1.includes('54144') && !sb1.includes('54103'));
  const ps3 = blankoPositionenFuerDg('PS3').map((p) => p.hpnr);
  assert.ok(ps3.includes('54145') && ps3.includes('54144') && ps3.includes('54149') && ps3.includes('54152'));
  assert.ok(!ps3.includes('54142') && !ps3.includes('54341'));
});

test('Ampel-Anzeige (renderBlankoHinweis + renderBlankoAmpelHtml): Balken mit Zahl UND Wort, Grenzfälle SB1 & PS3/PS4, LHB/BVB ausgenommen', () => {
  const rxSb1 = (/** @type {number} */ zi, /** @type {any} */ mehr = {}) => ({
    therapie_bereich: 'ergo', is_blanko: true, rezept_typ: 'blanko', diagnosegruppe: 'SB1',
    ausstellungsdatum: '2026-03-02', gueltig_bis: '2026-06-22',
    prescription_sessions: zi ? [{ status: 'done', leistungen: [{ heilmittel_index: 0, intervalle: zi, vor_nachbereitung: false }] }] : [],
    ...mehr,
  });

  // 128 grün
  const h128 = renderBlankoHinweis(rxSb1(128), 1);
  assert.match(h128, /128/);
  assert.match(h128, /Grün/);
  assert.match(h128, /blanko-ampel-bar/);

  // 129 gelb
  const h129 = renderBlankoHinweis(rxSb1(129), 1);
  assert.match(h129, /129/);
  assert.match(h129, /Gelb/);
  assert.match(h129, /Krankenkasse.*informier/i);

  // 176 gelb, 177 rot
  assert.match(renderBlankoHinweis(rxSb1(176), 1), /Gelb/);
  const h177 = renderBlankoHinweis(rxSb1(177), 1);
  assert.match(h177, /177/);
  assert.match(h177, /Rot/);
  assert.match(h177, /9\s*%/);
  assert.doesNotMatch(h177, /€|EUR/);

  // PS3/PS4: 176 grün, 177 gelb, 200 gelb, 201 rot
  const ps = (/** @type {string} */ dg, /** @type {number} */ zi) => berechneBlankoAmpel({
    diagnosegruppe: dg,
    sitzungen: [{ status: 'done', leistungen: [{ heilmittel_index: 0, intervalle: zi, vor_nachbereitung: false }] }],
  });
  assert.equal(ps('PS3', 176).phase, 'gruen');
  assert.equal(ps('PS3', 177).phase, 'gelb');
  assert.equal(ps('PS4', 200).phase, 'gelb');
  assert.equal(ps('PS4', 201).phase, 'rot');

  // LHB/BVB: keine Ampel
  const lhbHtml = renderBlankoHinweis(rxSb1(220, { is_lhb_bvb: true }), 1);
  assert.match(lhbHtml, /LHB\/BVB.*Ampel gilt nicht/i);
  assert.doesNotMatch(lhbHtml, /blanko-ampel-bar/);

  // Physio Blanko bleibt unverändert
  const physio = renderBlankoHinweis({ is_blanko: true, therapie_bereich: 'physio', diagnosegruppe: 'EX' }, 0);
  assert.match(physio, /Vergütungszone nicht geprüft/);
});

test('Termin-Summe und Prüfregeln im Browser: 29/30/180/195 Min, V/N, 3. Beratung abgelehnt', () => {
  assert.equal(formatiereBlankoSumme({ therapieMin: 60, vorNachbereitung: true }), '60 Minuten + 15 Minuten Vor- und Nachbereitung');
  assert.equal(formatiereBlankoSumme({ therapieMin: 60, vorNachbereitung: false }), '60 Minuten (ohne Vor- und Nachbereitung)');
  assert.equal(formatiereBlankoSumme({ therapieMin: 0, vorNachbereitung: true }), '0 Minuten');

  const items = [{ code: '54142' }, { code: '54147' }, { code: '54341' }];
  assert.equal(istBeratungCode('54147'), true);
  assert.equal(istBeratungCode('54142'), false);

  assert.equal(pruefeBlankoTerminLeistungen([{ heilmittel_index: 0, intervalle: 1, vor_nachbereitung: true }], { heilmittelItems: items }).ok, false);
  assert.equal(pruefeBlankoTerminLeistungen([{ heilmittel_index: 0, intervalle: 2, vor_nachbereitung: true }], { heilmittelItems: items }).ok, true);
  assert.equal(pruefeBlankoTerminLeistungen([{ heilmittel_index: 0, intervalle: 12, vor_nachbereitung: true }], { heilmittelItems: items }).ok, true);
  assert.equal(pruefeBlankoTerminLeistungen([{ heilmittel_index: 0, intervalle: 13, vor_nachbereitung: false }], { heilmittelItems: items }).ok, false);

  // 3. Beratung im Umfeld abgelehnt
  const b3 = pruefeBlankoTerminLeistungen(
    [{ heilmittel_index: 1, intervalle: 4, vor_nachbereitung: true }],
    { heilmittelItems: items, bisherigeBeratungsTermine: 2 },
  );
  assert.equal(b3.ok, false);
  assert.match(b3.error || '', /zwei/i);
});

test('Blanko plant keine feste Terminzahl und wird nie von selbst fertig (Physio/§125 unverändert)', async () => {
  // istFertigBehandelt: Ergo Blanko wird nie automatisch fertig
  assert.equal(istFertigBehandelt({ offen: 0, erbracht: 5, einheiten: null, istErgoBlanko: true }), false);
  // Bestehendes Verhalten ohne istErgoBlanko unverändert
  assert.equal(istFertigBehandelt({ offen: 0, erbracht: 6, einheiten: 6 }), true);

  // pruefeVerordnungsfortschritt: setzt Ergo-Blanko nicht auf completed / bereit
  /** @type {any[]} */
  const updates = [];
  const sb = {
    from(/** @type {string} */ t) {
      return {
        select() { return this; },
        eq() { return this; },
        not() { return this; },
        in() { return this; },
        is() { return this; },
        neq() { return this; },
        update(/** @type {any} */ v) { updates.push([t, v]); return this; },
        async maybeSingle() {
          return { data: { anzahl_einheiten: null, therapie_bereich: 'ergo', status: 'in_therapy', is_blanko: true, rezept_typ: 'blanko' }, error: null };
        },
        then(/** @type {any} */ ok) { return Promise.resolve({ count: 0, error: null }).then(ok); },
      };
    },
  };
  const fortschritt = await pruefeVerordnungsfortschritt(sb, 'rx-blanko-1');
  assert.equal(fortschritt?.fertig, false);
  assert.ok(!updates.some(([, v]) => v.status === 'completed' || v.abrechnung_status === 'bereit'));

  // gleicheSitzungenAb: legt für Ergo-Blanko keine Platzhalter-Sitzungen an
  const abgleich = await gleicheSitzungenAb({
    supabase: /** @type {any} */ ({ from() { throw new Error('darf keine Sitzungen planen'); } }),
    prescriptionId: 'rx-blanko-1',
    anzahlEinheiten: 10,
    status: 'confirmed',
    rx: { therapie_bereich: 'ergo', is_blanko: true },
  });
  assert.deepEqual(abgleich, { ergaenzt: 0, fehler: null });
});

test('Ampel nie falsch grün: Ohne geladene Leistungen steht „nicht ermittelbar“ statt 0', () => {
  const rx = { id: 'r1', therapie_bereich: 'ergo', is_blanko: true, diagnosegruppe: 'SB1' };
  for (const sitzungen of [[{ status: 'done' }], [{ status: 'done', leistungen: null }]]) {
    const h = renderBlankoAmpelHtml(rx, sitzungen);
    assert.match(h, /nicht ermittelbar/); assert.doesNotMatch(h, /Grün/);
  }
  assert.match(renderBlankoAmpelHtml(rx, [{ status: 'planned' }]), /Grün/);
  assert.match(renderBlankoHinweis({ ...rx, prescription_sessions: [{ status: 'done' }] }, 1), /data-blanko-ampel-rx="r1"[^]*nicht ermittelbar/);
});

test('180 Minuten gelten je Tag: 120 + 60 geht, 120 + 75 nicht', () => {
  const pruefe = (/** @type {number} */ intervalle) => pruefeBlankoTerminLeistungen([{ heilmittel_index: 0, intervalle, vor_nachbereitung: true }],
    { heilmittelItems: [{ code: '54142' }], intervalleAmSelbenTag: 8 });
  assert.equal(pruefe(4).ok, true);
  assert.match(pruefe(5).error, /An einem Tag sind höchstens 180 Minuten/);
});

test('Termin einer Blankoverordnung bekommt beim Speichern seine Einheit, aber nie zwei', async () => {
  const lauf = async (/** @type {any} */ stand) => {
    /** @type {any[]} */ const neu = [];
    let konflikte = stand.konflikte || 0;
    const sb = { from: (/** @type {string} */ t) => {
      /** @type {any} */ const k = { select: () => k, eq: () => k, order: () => k,
        limit: () => Promise.resolve({ data: stand.hoechste ? [{ session_number: stand.hoechste }] : [], error: null }),
        maybeSingle: () => Promise.resolve({ data: t === 'bookings' ? { start_time: '2026-12-30T09:00:00Z' } : { id: 'r1', status: 'confirmed', ausstellungsdatum: '2026-12-01', ...stand.rx }, error: null }),
        insert: (/** @type {any} */ z) => ({ select: () => { if (konflikte-- > 0) return Promise.resolve({ data: null, error: { code: '23505' } }); neu.push(z); return Promise.resolve({ data: [{ id: 'neu' }], error: null }); } }),
        then: (/** @type {any} */ ok) => Promise.resolve({ data: stand.da || [], error: null }).then(ok) };
      return k;
    } };
    return { neu, r: await bindeBlankoAnTermin(sb, 'b1', 'r1') };
  };
  const erst = await lauf({ hoechste: 3 });
  assert.deepEqual([erst.r.ok, erst.neu], [true, [{ prescription_id: 'r1', booking_id: 'b1', session_number: 4, status: 'planned' }]]);
  assert.equal((await lauf({ hoechste: 3, konflikte: 1 })).neu.length, 1);
  const schon = await lauf({ da: [{ id: 's', status: 'planned', prescription_id: 'r1' }] });
  assert.deepEqual([schon.r.ok, schon.neu], [true, []]);
  const fremd = await lauf({ da: [{ id: 's', status: 'planned', prescription_id: 'andere' }] });
  assert.deepEqual([fremd.r.ok, fremd.neu], [false, []]);
  assert.match(fremd.r.meldung, /andere Verordnung/);
  for (const rx of [{ status: 'completed' }, { status: 'parsed' }, { ausstellungsdatum: '2026-12-31' }]) {
    const x = await lauf({ rx });
    assert.deepEqual([x.r.ok, x.neu], [false, []], JSON.stringify(rx)); assert.match(x.r.meldung, /NICHT zugeordnet/);
  }
});

test('Behandlung beenden: mit erbrachten Terminen abrechnungsbereit, ohne oder nach Handentscheidung nicht', () => {
  const erbracht = [{ status: 'done' }];
  assert.deepEqual(beendenFelder({ abrechnung_status: null }, erbracht), { status: 'completed', abrechnung_status: 'bereit' });
  assert.deepEqual(beendenFelder({ abrechnung_status: null }, [{ status: 'planned' }]), { status: 'completed' });
  assert.deepEqual(beendenFelder({ abrechnung_status: null }, null), { status: 'completed' });
  assert.deepEqual(beendenFelder({ abrechnung_status: null, abrechnung_status_manuell_am: '2026-12-01T10:00:00Z' }, erbracht), { status: 'completed' });
  assert.deepEqual(beendenFelder({ abrechnung_status: 'abgerechnet' }, erbracht), { status: 'completed' });
});

test('Behandlung beenden erinnert an eine geplante, aber nicht eingetragene Analyse', async () => {
  const db = (/** @type {any} */ plan, /** @type {any} */ analyse) => ({ from: (/** @type {string} */ t) => {
    /** @type {any} */ const k = new Proxy({}, { get: (_, n) => (n === 'then' ? (/** @type {any} */ ok) => Promise.resolve(t === 'prescriptions' ? plan : analyse).then(ok) : () => k) }); return k; } });
  const plan = (/** @type {any} */ analyse) => ({ data: { therapieplan: { analyse } }, error: null });
  assert.match(await analyseErinnerung(db(plan(true), { data: [], error: null }), 'r'), /geplant, an keinem Termin/);
  assert.equal(await analyseErinnerung(db(plan(true), { data: [{ id: 'a' }], error: null }), 'r'), '');
  assert.equal(await analyseErinnerung(db(plan(false), { data: [], error: null }), 'r'), '');
  assert.match(await analyseErinnerung(db(plan(true), { data: null, error: { code: 'X' } }), 'r'), /konnte nicht geprüft/);
});
