// RELEASE-STANDARD.md §5.4/1 — "10 Zaehler" (Faz 2.2 dilim 2b).
//
// Zaehlt strukturelle DB-Objekte und vergleicht sie gegen erwartete-zaehler.json.
// Laeuft NUR in migrate.js, auf der bereits offenen `pg`-Verbindung, direkt nach
// den Migrationen und VOR dem advisory-unlock (onprem-Konsultation 12.09.2026):
// der Router (PostgREST/service_role) kann pg_catalog/auth/storage.buckets/
// pg_publication_tables gar nicht sehen, migrate.js schon.
//
// Zaehlt STRUKTUR, keine Daten — Zeilenzahlen einzelner Tabellen gehoeren in die
// jeweilige Seed-Migration (Beispiel: icd10_titles, 0013), nicht hierher.

import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const SORGULAR = {
  public_tablo: `SELECT count(*)::int AS n FROM information_schema.tables
                 WHERE table_schema='public' AND table_type='BASE TABLE'`,
  rls_policy: `SELECT count(*)::int AS n FROM pg_policies WHERE schemaname='public'`,
  fonksiyon: `SELECT count(*)::int AS n FROM pg_proc p
              JOIN pg_namespace n ON n.oid = p.pronamespace
              WHERE n.nspname = 'public'
              AND NOT EXISTS (SELECT 1 FROM pg_depend d WHERE d.objid = p.oid AND d.deptype = 'e')`,
  trigger: `SELECT count(*)::int AS n FROM pg_trigger t
            JOIN pg_class c ON c.oid = t.tgrelid
            JOIN pg_namespace n ON n.oid = c.relnamespace
            WHERE n.nspname = 'public' AND NOT t.tgisinternal`,
  index: `SELECT count(*)::int AS n FROM pg_indexes WHERE schemaname='public'`,
  auth_trigger: `SELECT count(*)::int AS n FROM pg_trigger t
                 JOIN pg_class c ON c.oid = t.tgrelid
                 JOIN pg_namespace n ON n.oid = c.relnamespace
                 WHERE n.nspname = 'auth' AND NOT t.tgisinternal`,
  storage_bucket: `SELECT count(*)::int AS n FROM storage.buckets`,
  // Ohne Schema `realtime`: der Realtime-Dienst legt selbst eine Publikation fuer
  // `realtime.messages` an, deren Tagespartitionen hier einzeln auftauchen und mit der
  // Laufzeit wachsen (Testbox 15.12.2026: 8 statt 1). Gezaehlt werden nur unsere Tabellen.
  publication_uye_tablo: `SELECT count(*)::int AS n FROM pg_publication_tables WHERE schemaname <> 'realtime'`,
  extension: `SELECT count(*)::int AS n FROM pg_extension`,
  // S-56 / O-181 b (09.10.2026): anon darf profiles nur SPALTENWEISE lesen (0072).
  // has_column_privilege zählt auch ein Tabellenrecht mit — kehrt S-56 zurück,
  // springt die Zahl von 11 auf ~88. information_schema.column_privileges taugt
  // dafür nicht (zeigt nur Rechte, die die verbundene Rolle sieht).
  anon_profiles_tablo_hakki: `SELECT has_table_privilege('anon','public.profiles','SELECT,INSERT,UPDATE,DELETE') AS n`,
  anon_profiles_kolon: `SELECT count(*)::int AS n FROM pg_attribute a
                        WHERE a.attrelid='public.profiles'::regclass AND a.attnum>0 AND NOT a.attisdropped
                        AND has_column_privilege('anon', a.attrelid, a.attnum, 'SELECT')`,
  // S-57 / 0074 (09.10.2026): dasselbe für businesses — erwartet false und 6 Spalten.
  anon_businesses_tablo_hakki: `SELECT has_table_privilege('anon','public.businesses','SELECT,INSERT,UPDATE,DELETE') AS n`,
  anon_businesses_kolon: `SELECT count(*)::int AS n FROM pg_attribute a
                          WHERE a.attrelid='public.businesses'::regclass AND a.attnum>0 AND NOT a.attisdropped
                          AND has_column_privilege('anon', a.attrelid, a.attnum, 'SELECT')`,
};

// Isim listesi olarak, sayı olarak DEĞİL (onprem-Audit, 12.09.2026): bu tek
// sayaç bir güvenlik kontrolü. Sayı olarak tutulsaydı, bir migration X
// tablosunun RLS'ini kapatıp Y'ninkini açsaydı sayaç yine "1" derdi ve yeşil
// kalırdı — tam yakalaması gereken şeyi kaçırırdı. Küme farkı bunu yakalar.
const RLS_KAPALI_TABLO_SQL = `SELECT t.tablename AS n FROM pg_tables t
  JOIN pg_class c ON c.relname = t.tablename AND c.relnamespace = t.schemaname::regnamespace
  WHERE t.schemaname='public' AND NOT c.relrowsecurity ORDER BY t.tablename`;

/**
 * Liest erwartete-zaehler.json. Rein, kein DB-Zugriff — testbar ohne Postgres.
 * @param {string} verzeichnis
 * @returns {{ bis_version: string, zaehler: Record<string, any> }}
 */
export function erwarteteZaehlerLesen(verzeichnis) {
  const pfad = join(verzeichnis, 'erwartete-zaehler.json');
  return JSON.parse(readFileSync(pfad, 'utf8'));
}

/**
 * Fuehrt alle Zaehl-Abfragen auf der uebergebenen (bereits verbundenen) `pg`-Client
 * aus und vergleicht gegen die erwarteten Werte.
 *
 * @param {{ query: (sql: string) => Promise<{ rows: any[] }> }} client
 * @param {{ bis_version: string, zaehler: Record<string, any> }} erwartet   Rueckgabe von erwarteteZaehlerLesen()
 * @param {string} [aktuelleVersion]  hoechste angewandte Migrationsversion (Buch) —
 *                                    ist sie NEUER als erwartet.bis_version, ist die
 *                                    Erwartung veraltet, nicht die Box: Ergebnis "grau"
 *                                    statt rot (onprem-Konsultation, Punkt (b)).
 */
export async function zaehlerPruefen(client, erwartet, aktuelleVersion) {
  /** @type {Record<string, any>} */
  const gemessen = {};
  for (const [name, sql] of Object.entries(SORGULAR)) {
    const { rows } = await client.query(sql);
    gemessen[name] = rows[0].n;
  }
  const { rows: rlsKapaliRows } = await client.query(RLS_KAPALI_TABLO_SQL);
  const rlsKapaliTablolar = rlsKapaliRows.map((/** @type {any} */ r) => r.n);
  gemessen.rls_kapali_tablolar = rlsKapaliTablolar;

  const erwartungVeraltet = !!aktuelleVersion && aktuelleVersion > erwartet.bis_version;

  const abweichungen = [];
  for (const name of Object.keys(SORGULAR)) {
    const soll = erwartet.zaehler[name];
    const ist = gemessen[name];
    if (soll !== ist) abweichungen.push({ name, soll, ist });
  }

  const erwarteteRlsKapali = erwartet.zaehler.rls_kapali_tablolar || [];
  const rlsKapaliFarki = rlsKapaliTablolar.length !== erwarteteRlsKapali.length
    || rlsKapaliTablolar.some((/** @type {string} */ t) => !erwarteteRlsKapali.includes(t));
  if (rlsKapaliFarki) {
    abweichungen.push({ name: 'rls_kapali_tablolar', soll: erwarteteRlsKapali, ist: rlsKapaliTablolar });
  }

  return {
    status: abweichungen.length === 0 ? 'ok' : (erwartungVeraltet ? 'veraltet' : 'abweichung'),
    gemessen,
    abweichungen,
    bis_version: erwartet.bis_version,
    aktuelleVersion: aktuelleVersion || null,
  };
}
