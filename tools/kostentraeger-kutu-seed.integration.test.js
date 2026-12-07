// tools/kostentraeger-kutu-seed.integration.test.js
// Entegrasyon testleri: DATABASE_URL tanımlıysa Postgres ikizi üzerinde koşar.
// DATABASE_URL yoksa atlanır (test.skip).

import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  ladePg,
  kur,
  dokum,
  dogrula,
  seedDosyasi,
  ozKontrolHesapla,
  berechneStats,
  sha256Hesapla,
} from './kostentraeger-kutu-seed.mjs';
import {
  synchronisiere,
  sqlClient,
  ladeAusgaben,
  ECHT_DIR,
} from './kostentraeger-annahmestellen-laden.mjs';
import { waehleAusgaben } from '../api-backend/billing/kostentraeger/lade-plan.js';

const HIER = dirname(fileURLToPath(import.meta.url));
const MIG_DIR = join(HIER, '..', 'api-backend', 'db', 'migrations');
const DATABASE_URL = process.env.DATABASE_URL;

// Historische Ausgabenliste zum Stichtag 18.11.2026 (Stand von 0132, vor AO05Q426_KE3).
// Entkoppelt die historische 0132-Regression von künftigen Lieferungen in kostentraeger-ausgaben.json.
const AUSGABEN_STAND_0132 = [
  { datei: 'AO05Q326_KE3.txt', gueltigAb: '2026-07-27' },
  { datei: 'BK05Q326_KE1.txt', gueltigAb: '2026-07-01' },
  { datei: 'IK05Q326_KE1.txt', gueltigAb: '2026-07-01' },
  { datei: 'EK05Q226_KE0.txt', gueltigAb: '2026-04-01' },
  { datei: 'AO05Q426_KE0.txt', gueltigAb: '2026-10-01' },
  { datei: 'BK05Q426_KE0.txt', gueltigAb: '2026-10-01' },
  { datei: 'IK05Q426_KE0.txt', gueltigAb: '2026-10-01' },
  { datei: 'EK05Q426_KE1.txt', gueltigAb: '2026-10-01' },
  { datei: 'EK05Q426_KE2.txt', gueltigAb: '2026-10-01' },
  { datei: 'AO05Q426_KE2.txt', gueltigAb: '2026-11-01' },
  { datei: 'EK05Q426_KE3.txt', gueltigAb: '2026-12-01' },
  { datei: 'BN050526_KE0.txt', gueltigAb: '2026-05-01' },
  { datei: 'LK05Q226_KE0.txt', gueltigAb: '2025-08-26' },
];

/** Alle *_seed_kostentraeger*.sql ab einer vierstelligen Migrationsnummer. */
function seedsAb(minNr) {
  return new Set(
    readdirSync(MIG_DIR).filter(
      f => f.endsWith('.sql') && f.includes('_seed_kostentraeger') && Number(f.slice(0, 4)) >= minNr,
    ),
  );
}

test('kostentraeger-kutu-seed entegrasyon testleri', {
  skip: !DATABASE_URL ? 'DATABASE_URL yok, entegrasyon testi atlandı' : false,
  timeout: 300000,
}, async (t) => {
  const pg = await ladePg();
  const client = new pg.Client({ connectionString: DATABASE_URL });
  await client.connect();
  const query = async (sql, params = []) => (params.length ? client.query(sql, params) : client.query(sql));

  try {
    await t.test('(a) 0132 regresyonu: ikiz zinciri 0132+ HARİÇ kur + synchronisiere === 0132 durumu (updated_at/dfu_email hariç)', async () => {
      // 1. İkiz zincirini 0132 ve sonrası seed'ler HARİÇ kur (0135 kolonu mevcut kalır)
      await kur(query, {
        haricDosyalar: seedsAb(132),
        dropSchema: true,
      });

      // 2. 18.11.2026 Stichtag ile senkronize et (0132'nin ürettiği gün)
      await synchronisiere({
        db: sqlClient(query),
        stichtag: '2026-11-18',
        heute: '2026-11-18',
        write: true,
        ausgaben: AUSGABEN_STAND_0132,
        log: () => {},
      });

      const dokumSync = await dokum(query);

      // 3. İkinci adım: Temiz şemaya 0132 DAHİL, 0133+ seed'ler HARİÇ zinciri kur
      await kur(query, {
        haricDosyalar: seedsAb(133),
        dropSchema: true,
      });
      const dokum0132 = await dokum(query);

      // 4. Birebir eşitlik kontrolü (0132 tarihî olarak 0135'ten önce olduğu için updated_at + dfu_email hariç)
      assert.equal(dokumSync.kostentraeger.length, dokum0132.kostentraeger.length, 'kostentraeger satır sayısı tutmalı');
      assert.equal(dokumSync.kostentraeger_annahmestellen.length, dokum0132.kostentraeger_annahmestellen.length, 'annahmestellen satır sayısı tutmalı');
      assert.equal(dokumSync.kostentraeger_anschriften.length, dokum0132.kostentraeger_anschriften.length, 'anschriften satır sayısı tutmalı');

      for (let i = 0; i < dokumSync.kostentraeger.length; i++) {
        const s = { ...dokumSync.kostentraeger[i], updated_at: null, dfu_email: null };
        const o = { ...dokum0132.kostentraeger[i], updated_at: null, dfu_email: null };
        assert.deepEqual(s, o, `kostentraeger satır ${i} (${s.ik}) updated_at/dfu_email dışında birebir uyuşmalı`);
      }

      assert.deepEqual(dokumSync.kostentraeger_annahmestellen, dokum0132.kostentraeger_annahmestellen, 'annahmestellen birebir uyuşmalı');
      assert.deepEqual(dokumSync.kostentraeger_anschriften, dokum0132.kostentraeger_anschriften, 'anschriften birebir uyuşmalı');
    });

    await t.test('(b) üretilen dosya dogrula\'dan geçer (idempotent ve tam döküm eşleşmesi)', async () => {
      // 1. 0132 öncesi ikizi kur
      await kur(query, {
        haricDosyalar: seedsAb(132),
        dropSchema: true,
      });
      const vorher = await dokum(query);

      const stichtag = '2026-11-18';
      await synchronisiere({
        db: sqlClient(query),
        stichtag,
        heute: '2026-11-18',
        write: true,
        ausgaben: AUSGABEN_STAND_0132,
        log: () => {},
      });
      const nachher = await dokum(query);

      const { stats } = berechneStats(vorher, nachher);
      const ozKontrol = await ozKontrolHesapla(query);

      const { aktiv: aktivMeta, kommend: kommendMeta } = waehleAusgaben(AUSGABEN_STAND_0132, stichtag);
      const aktivMitSha = aktivMeta.map(a => ({
        datei: a.datei,
        gueltigAb: a.gueltigAb,
        sha256: sha256Hesapla(join(ECHT_DIR, a.datei)),
      }));
      const kommendMitSha = kommendMeta.map(k => ({
        datei: k.datei,
        gueltigAb: k.gueltigAb,
        sha256: sha256Hesapla(join(ECHT_DIR, k.datei)),
      }));

      const metin = seedDosyasi({
        version: '0132',
        stichtag,
        aktiv: aktivMitSha,
        kommend: kommendMitSha,
        tablolar: nachher,
        ozKontrol,
        stats,
      });

      // dogrula: boş şemaya kur + uygula + ikinci kez uygula + nachher ile döküm karşılaştır
      const dogrulaSonuc = await dogrula(query, metin, {
        nachher,
        kurFn: async (q) => kur(q, {
          haricDosyalar: seedsAb(132),
          dropSchema: true,
        }),
      });

      assert.equal(dogrulaSonuc.ok, true);
    });

    await t.test('(c) değişiklik yokken degisiklik:false', async () => {
      // Senkronize olmuş mevcut durum üzerinde tekrar synchronisiere çalıştırılır
      const vorher = await dokum(query);
      await synchronisiere({
        db: sqlClient(query),
        stichtag: '2026-11-18',
        heute: '2026-11-18',
        write: true,
        ausgaben: AUSGABEN_STAND_0132,
        log: () => {},
      });
      const nachher = await dokum(query);

      const { degisiklik } = berechneStats(vorher, nachher);
      assert.equal(degisiklik, false, 'Aynı stichtag ve çıktılarda değişiklik false dönmeli');
    });

    await t.test('(d) güncel tam zincir (0135 + AO05Q426_KE3 + EK05Q426_KE3): 37/37 dfu_email, Podologie VKG 09 ve aktif updated_at trigger uyumu', async () => {
      // Stand 0132 + 0135 (ohne spätere Seeds >= 0133), damit der Übergang dauerhaft testbar bleibt
      await kur(query, { haricDosyalar: seedsAb(133), dropSchema: true });
      const vorher = await dokum(query);
      const ausgaben = ladeAusgaben();
      const stichtag = '2026-12-07';

      await synchronisiere({
        db: sqlClient(query),
        stichtag,
        heute: stichtag,
        write: true,
        ausgaben,
        log: () => {},
      });
      const nachher = await dokum(query);

      // 37 aktive DFU-070-E-Mails inkl. Knappschaft & BITMARCK/SVLFG sowie Schutz von 661430046
      const mitMail = nachher.kostentraeger.filter(r => r.dfu_email);
      const byIk = new Map(mitMail.map(r => [r.ik, r.dfu_email]));
      assert.equal(mitMail.length, 37);
      assert.equal(byIk.get('661430046'), 'da302@iqvia-hss.de');
      assert.equal(byIk.get('661430035'), 'edi302@iqvia-hss.de');
      assert.equal(byIk.get('661420011'), 'datenservice@gfs-web.de');
      assert.equal(byIk.get('109905003'), 'le@bitmarck-daten.de');
      assert.equal(byIk.get('102109128'), 'le@bitmarck-daten.de');

      // AOK BW Podologie VKG 09 (AO05Q426_KE3): 108018007 -> 661400222 ergänzt Codes 71–74 (vorher nicht vorhanden)
      const aokBwPodoVorher = vorher.kostentraeger_annahmestellen
        .filter(r => r.kostentraeger_ik === '108018007' && r.verknuepfungsart === '09' && r.partner_ik === '661400222' && ['71', '72', '73', '74'].includes(r.abrechnungscode));
      assert.equal(aokBwPodoVorher.length, 0, 'Codes 71–74 fehlten vor AO05Q426_KE3');
      const aokBwPodoNachher = nachher.kostentraeger_annahmestellen
        .filter(r => r.kostentraeger_ik === '108018007' && r.verknuepfungsart === '09' && r.partner_ik === '661400222' && !r.valid_to && ['71', '72', '73', '74'].includes(r.abrechnungscode));
      assert.deepEqual(aokBwPodoNachher.map(r => r.abrechnungscode).sort(), ['71', '72', '73', '74']);

      // Seed erzeugen + dogrula() (2x idempotent)
      const { stats } = berechneStats(vorher, nachher, stichtag);
      const ozKontrol = await ozKontrolHesapla(query);
      const { aktiv: aktivMeta, kommend: kommendMeta } = waehleAusgaben(ausgaben, stichtag);
      const metin = seedDosyasi({
        version: '9999',
        stichtag,
        aktiv: aktivMeta.map(a => ({ datei: a.datei, gueltigAb: a.gueltigAb, sha256: sha256Hesapla(join(ECHT_DIR, a.datei)) })),
        kommend: kommendMeta.map(k => ({ datei: k.datei, gueltigAb: k.gueltigAb, sha256: sha256Hesapla(join(ECHT_DIR, k.datei)) })),
        tablolar: nachher,
        ozKontrol,
        stats,
      });

      const dogrulaSonuc = await dogrula(query, metin, {
        nachher,
        kurFn: async (q) => kur(q, { haricDosyalar: seedsAb(133), dropSchema: true }),
      });
      assert.equal(dogrulaSonuc.ok, true);

      // Echte Box-Simulation: BEFORE UPDATE Trigger setzt updated_at auf clock_timestamp() -> DO-MD5 bleibt grün
      await query(`
        CREATE OR REPLACE FUNCTION public.test_touch_kt_updated_at() RETURNS trigger LANGUAGE plpgsql AS $$
        BEGIN NEW.updated_at := clock_timestamp(); RETURN NEW; END; $$;
        DROP TRIGGER IF EXISTS trg_test_kt_updated_at ON public.kostentraeger;
        CREATE TRIGGER trg_test_kt_updated_at BEFORE UPDATE ON public.kostentraeger
          FOR EACH ROW EXECUTE FUNCTION public.test_touch_kt_updated_at();
      `);
      await query(metin);
      await query(metin);

      // Zweiter Sync auf aktuellem Stand meldet degisiklik: false
      const vorZweitem = await dokum(query);
      await synchronisiere({
        db: sqlClient(query),
        stichtag,
        heute: stichtag,
        write: true,
        ausgaben,
        log: () => {},
      });
      const nachZweitem = await dokum(query);
      assert.equal(berechneStats(vorZweitem, nachZweitem, stichtag).degisiklik, false);
    });

    await t.test('(e) volle Seed-Kette (inkl. aktuellem Box-Seed) ist am Stichtag 2026-12-07 ruhig (degisiklik: false)', async () => {
      await kur(query, { dropSchema: true });
      const vorher = await dokum(query);
      const ausgaben = ladeAusgaben();
      const stichtag = '2026-12-07';
      await synchronisiere({
        db: sqlClient(query),
        stichtag,
        heute: stichtag,
        write: true,
        ausgaben,
        log: () => {},
      });
      const nachher = await dokum(query);
      assert.equal(berechneStats(vorher, nachher, stichtag).degisiklik, false);
      assert.equal(nachher.kostentraeger.filter(r => r.dfu_email).length, 37);
      const kubus = nachher.kostentraeger.find(r => r.ik === '106198626');
      assert.equal(kubus?.valid_to, '2026-12-31', 'AO05Q127_KE0 Enddatum 2026-12-31 vorab gesetzt');
    });
  } finally {
    await client.end();
  }
});
