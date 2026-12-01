import test from 'node:test';
import assert from 'node:assert/strict';
import {
  bewerteItsgZertifikat,
  bewerteKostentraegerStand,
  bewerteTrustAnker,
  sammleAbrechnungStand,
} from './abrechnung-stand.js';

const JETZT = new Date('2026-12-01T12:00:00Z');

test('bewerteItsgZertifikat: fehlt, ok (>60T), bald_ablaufend (<=60T), abgelaufen, ungueltig', () => {
  assert.equal(bewerteItsgZertifikat(null, { jetzt: JETZT }).status, 'fehlt');

  const ok = bewerteItsgZertifikat(
    { cert_subject: 'CN=Praxis', cert_valid_to: '2027-06-01' },
    { jetzt: JETZT }
  );
  assert.equal(ok.status, 'ok');
  assert.equal(ok.vorhanden, true);
  assert.ok((ok.daysLeft ?? 0) > 60);

  const bald = bewerteItsgZertifikat(
    { cert_subject: 'CN=Praxis', cert_valid_to: '2027-01-15' },
    { jetzt: JETZT }
  );
  assert.equal(bald.status, 'bald_ablaufend');
  assert.equal(bald.daysLeft, 45);

  const abgelaufen = bewerteItsgZertifikat(
    { cert_subject: 'CN=Praxis', cert_valid_to: '2026-11-20' },
    { jetzt: JETZT }
  );
  assert.equal(abgelaufen.status, 'abgelaufen');
  assert.ok((abgelaufen.daysLeft ?? 0) <= 0);

  const kaputt = bewerteItsgZertifikat(
    { cert_subject: 'CN=Praxis', cert_valid_to: 'kein-datum' },
    { jetzt: JETZT }
  );
  assert.equal(kaputt.status, 'ungueltig');
});

test('bewerteKostentraegerStand: wählt das neuere quelle_stand aus beiden Tabellen', () => {
  const r1 = bewerteKostentraegerStand(
    { quelle: 'EK05Q426_KE2.txt', quelle_stand: '2026-10-01' },
    { quelle: 'AO05Q426_KE2.txt', quelle_stand: '2026-11-01' }
  );
  assert.equal(r1.stand, '2026-11-01');
  assert.equal(r1.quelle, 'AO05Q426_KE2.txt');

  const r2 = bewerteKostentraegerStand(
    { quelle: 'EK05Q426_KE3.txt', quelle_stand: '2026-12-01' },
    null
  );
  assert.equal(r2.stand, '2026-12-01');
  assert.equal(r2.quelle, 'EK05Q426_KE3.txt');

  const r3 = bewerteKostentraegerStand(null, null);
  assert.equal(r3.stand, null);
  assert.equal(r3.quelle, null);
});

test('bewerteTrustAnker: ok, warnung und abgelaufen ohne Exception', () => {
  const ok = bewerteTrustAnker({
    ladeAnchors: () => ({ anchors: [Buffer.from('a')], meta: { zertifikate: [{ notAfter: '2028-12-31T00:00:00Z' }] } }),
    pruefeFrische: () => ({
      ok: true,
      warnung: null,
      ankerGueltigBis: new Date('2028-12-31T00:00:00Z'),
      fruehesterAblauf: new Date('2028-12-31T00:00:00Z'),
    }),
    jetzt: JETZT,
  });
  assert.equal(ok.status, 'ok');
  assert.equal(ok.anzahl, 1);

  const warn = bewerteTrustAnker({
    ladeAnchors: () => ({ anchors: [Buffer.from('a')], meta: { zertifikate: [{ notAfter: '2027-01-10T00:00:00Z' }] } }),
    pruefeFrische: () => ({
      ok: true,
      warnung: 'läuft in 40 Tagen ab',
      ankerGueltigBis: new Date('2028-12-31T00:00:00Z'),
      fruehesterAblauf: new Date('2027-01-10T00:00:00Z'),
    }),
    jetzt: JETZT,
  });
  assert.equal(warn.status, 'warnung');
  assert.match(warn.warnung || '', /40 Tagen/);

  const abg = bewerteTrustAnker({
    ladeAnchors: () => ({ anchors: [Buffer.from('a')], meta: { zertifikate: [{ notAfter: '2025-01-01T00:00:00Z' }] } }),
    pruefeFrische: () => { throw new Error('ITSG-Trust-Anchor-Store ist vollständig abgelaufen'); },
    jetzt: JETZT,
  });
  assert.equal(abg.status, 'abgelaufen');
});

test('sammleAbrechnungStand: strikt mandantenbezogen, rein lesend und tolerant gegen fehlende Zaehlertabelle', async () => {
  /** @type {Array<{ table: string, filters: Array<[string, unknown]> }>} */
  const protokolle = [];
  let schreibAufrufe = 0;

  /** @param {boolean} zaehlerFehlt */
  function fakeSupabase(zaehlerFehlt) {
    return {
      from(/** @type {string} */ table) {
        /** @type {Array<[string, unknown]>} */
        const filters = [];
        const q = {
          select() { return q; },
          eq(/** @type {string} */ c, /** @type {unknown} */ v) { filters.push([c, v]); return q; },
          not() { return q; },
          order() { return q; },
          limit() { return q; },
          insert() { schreibAufrufe++; return q; },
          update() { schreibAufrufe++; return q; },
          delete() { schreibAufrufe++; return q; },
          async maybeSingle() {
            protokolle.push({ table, filters });
            if (table === 'terapeut_zertifikat') {
              return { data: { ik_nummer: '460123456', cert_subject: 'CN=Praxis Test', cert_valid_to: '2027-01-20' }, error: null };
            }
            return { data: null, error: null };
          },
          then(/** @type {any} */ res, /** @type {any} */ rej) {
            protokolle.push({ table, filters });
            if (table === 'kostentraeger') {
              return Promise.resolve({ data: [{ quelle: 'AO05Q426_KE2.txt', quelle_stand: '2026-11-01' }], error: null }).then(res, rej);
            }
            if (table === 'kostentraeger_annahmestellen') {
              return Promise.resolve({ data: [{ quelle: 'EK05Q426_KE2.txt', quelle_stand: '2026-10-01' }], error: null }).then(res, rej);
            }
            if (table === 'datenaustausch_zaehler') {
              if (zaehlerFehlt) return Promise.resolve({ data: null, error: { code: '42P01', message: 'relation does not exist' } }).then(res, rej);
              const ownerFilter = filters.find(([c]) => c === 'owner_id')?.[1];
              const zeilen = [
                { owner_id: 'owner-1', absender_ik: '460123456', empfaenger_ik: '101575519', letzte_referenz: 7, letzte_transfernummer: 3, aktualisiert_am: '2026-11-28T09:00:00Z' },
                { owner_id: 'owner-2', absender_ik: '460999999', empfaenger_ik: '100295017', letzte_referenz: 99, letzte_transfernummer: 12, aktualisiert_am: '2026-11-29T09:00:00Z' },
              ].filter((z) => z.owner_id === ownerFilter);
              return Promise.resolve({ data: zeilen, error: null }).then(res, rej);
            }
            return Promise.resolve({ data: [], error: null }).then(res, rej);
          },
        };
        return q;
      },
    };
  }

  const res = await sammleAbrechnungStand({
    supabase: fakeSupabase(false),
    tenantId: 'owner-1',
    jetzt: JETZT,
    ladeAnchors: () => ({ anchors: [Buffer.from('x')], meta: { zertifikate: [{ notAfter: '2027-12-31T00:00:00Z' }] } }),
    pruefeFrische: () => ({ ok: true, warnung: null, ankerGueltigBis: new Date('2027-12-31T00:00:00Z'), fruehesterAblauf: new Date('2027-12-31T00:00:00Z') }),
  });

  assert.equal(schreibAufrufe, 0);
  assert.equal(res.kostentraeger.stand, '2026-11-01');
  assert.equal(res.kostentraeger.quelle, 'AO05Q426_KE2.txt');
  assert.equal(res.itsgZertifikat.status, 'bald_ablaufend');
  assert.equal(res.datenaustauschZaehler.length, 1);
  assert.equal(res.datenaustauschZaehler[0].absender_ik, '460123456');
  assert.equal(res.datenaustauschZaehler[0].letzte_referenz, 7);

  const resOhneTabelle = await sammleAbrechnungStand({
    supabase: fakeSupabase(true),
    tenantId: 'owner-1',
    jetzt: JETZT,
    ladeAnchors: () => ({ anchors: [], meta: null }),
  });
  assert.deepEqual(resOhneTabelle.datenaustauschZaehler, []);
  assert.equal(resOhneTabelle.empfaengerAnker.status, 'fehlt');
});
