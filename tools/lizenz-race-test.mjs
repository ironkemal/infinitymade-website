#!/usr/bin/env node
// Race-Test der Lizenz-Grenzen (O-33): laufen die DB-Trigger aus 0147 (Behandler) und 0149 (Standorte)
// auch unter GLEICHZEITIGEN Anfragen richtig? Das lässt sich weder mit Unit-Tests noch gefahrlos auf der
// Live-Datenbank prüfen (eine echte Lizenzzeile würde dort für alle Mandanten gelten).
//
// Darum: wegwerf-Postgres 17 in Docker, die ECHTEN Trigger-Funktionen aus den Migrationsdateien, ein
// Minimal-Schema nur mit den Spalten, die die Trigger lesen. Jede Sitzung hält ihre Transaktion absichtlich
// offen (pg_sleep), damit sich die Zähl-Abfragen überlappen würden, wenn der Advisory-Lock fehlte.
// Negativkontrolle: dieselbe Funktion OHNE Lock muss die Grenze überschreiten — sonst misst der Test nichts.
//
// Aufruf: node tools/lizenz-race-test.mjs   (braucht laufendes Docker; Image postgres:17.11 oder 17)
import { spawn, spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const WURZEL = join(dirname(fileURLToPath(import.meta.url)), '..');
const mig = (n) => readFileSync(join(WURZEL, 'api-backend/db/migrations', n), 'utf8');
const NAME = `lizenz-race-${process.pid}`;
const IMAGE = process.env.RACE_IMAGE || 'postgres:17.11';
let fehler = 0;
const ok = (name, bedingung, detail = '') => { if (!bedingung) fehler++; console.log(`  ${bedingung ? 'ok  ' : 'FAIL'} ${name}${detail ? '  — ' + detail : ''}`); };

const docker = (...a) => spawnSync('docker', a, { encoding: 'utf8' });
function sql(text, { quiet = true } = {}) {
  const r = spawnSync('docker', ['exec', '-i', NAME, 'psql', '-U', 'postgres', '-v', 'ON_ERROR_STOP=1', '-q', '-A', '-t'], { input: text, encoding: 'utf8' });
  if (r.status !== 0 && !quiet) throw new Error(r.stderr);
  return { status: r.status, out: (r.stdout || '').trim(), err: (r.stderr || '').trim() };
}
/** Eine Sitzung in einem eigenen Prozess; Ergebnis 'OK' oder der Fehlertext. */
function sitzung(befehle, haltMs = 600) {
  return new Promise((resolve) => {
    const p = spawn('docker', ['exec', '-i', NAME, 'psql', '-U', 'postgres', '-q', '-A', '-t'], { stdio: ['pipe', 'pipe', 'pipe'] });
    let err = '';
    p.stderr.on('data', (d) => { err += d; });
    p.on('close', () => resolve(/PLAN_LIMIT|LIZENZ_GESPERRT|STANDORT_LIMIT/.exec(err)?.[0] || (err.trim() ? 'FEHLER: ' + err.trim().slice(0, 120) : 'OK')));
    p.stdin.end(`BEGIN;\n${befehle};\nSELECT pg_sleep(${haltMs / 1000});\nCOMMIT;\n`);
  });
}
const zaehle = (liste, wert) => liste.filter((x) => x === wert).length;

function aufbau() {
  sql(`
    CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
    CREATE SCHEMA IF NOT EXISTS public;
    CREATE TABLE public.profiles (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), owner_id uuid, role text NOT NULL DEFAULT 'employee',
      is_active boolean DEFAULT true, ist_behandler boolean NOT NULL DEFAULT true);
    CREATE TABLE public.businesses (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), owner_id uuid NOT NULL);
  `, { quiet: false });
  // 0147: nur Tabelle + Trigger-Funktion + Trigger (alles bis zur neuen mitarbeiter_zuordnen-Fassung)
  const m147 = mig('0147_behandler_grenze.sql');
  const teil = m147.slice(m147.indexOf('CREATE TABLE IF NOT EXISTS public.box_lizenz_status'), m147.indexOf('-- Neue Fassung mit Behandler-Angabe'));
  sql(teil, { quiet: false });
  sql(mig('0149_standort_grenze.sql'), { quiet: false });
}

const OWNER = '00000000-0000-0000-0000-0000000000a1';
function zuruecksetzen({ maxBehandler = 3, maxStandorte = 1, modus = 'voll' } = {}) {
  sql(`
    ALTER TABLE public.profiles DISABLE TRIGGER USER;  ALTER TABLE public.businesses DISABLE TRIGGER USER;
    TRUNCATE public.profiles, public.businesses, public.box_lizenz_status;
    INSERT INTO public.profiles (id, role, ist_behandler) VALUES ('${OWNER}', 'owner', true);
    INSERT INTO public.box_lizenz_status (paket, max_behandler, max_standorte, modus) VALUES ('praxis', ${maxBehandler}, ${maxStandorte}, '${modus}');
    ALTER TABLE public.profiles ENABLE TRIGGER USER;   ALTER TABLE public.businesses ENABLE TRIGGER USER;
  `, { quiet: false });
}
const zaehlBehandler = () => Number(sql(`SELECT count(*) FROM public.profiles WHERE (id='${OWNER}' OR owner_id='${OWNER}') AND ist_behandler AND is_active IS NOT FALSE`).out);

console.log(`Race-Test Lizenz-Grenzen (${IMAGE})`);
const start = docker('run', '-d', '--rm', '--name', NAME, '-e', 'POSTGRES_PASSWORD=x', IMAGE);
if (start.status !== 0) { console.log('Docker/Image nicht verfügbar: ' + start.stderr.trim().slice(0, 200)); process.exit(2); }
try {
  for (let i = 0; i < 60 && sql('SELECT 1').status !== 0; i++) await new Promise((r) => setTimeout(r, 500));
  aufbau();

  console.log('A) Neue Behandler:innen parallel anlegen (Grenze 3, Inhaber:in zählt → Platz für 2)');
  zuruecksetzen({ maxBehandler: 3 });
  let r = await Promise.all(Array.from({ length: 8 }, () => sitzung(`INSERT INTO public.profiles (owner_id, role, ist_behandler) VALUES ('${OWNER}', 'employee', true)`)));
  ok('genau 2 erfolgreich, 6 PLAN_LIMIT', zaehle(r, 'OK') === 2 && zaehle(r, 'PLAN_LIMIT') === 6, r.join(','));
  ok('Endstand 3 zählende Behandler:innen', zaehlBehandler() === 3);

  console.log('B) Reaktivieren parallel (4 inaktive, Platz für 1)');
  zuruecksetzen({ maxBehandler: 2 });
  sql(`ALTER TABLE public.profiles DISABLE TRIGGER USER; INSERT INTO public.profiles (id, owner_id, role, is_active) SELECT gen_random_uuid(), '${OWNER}', 'employee', false FROM generate_series(1,4); ALTER TABLE public.profiles ENABLE TRIGGER USER;`, { quiet: false });
  const ids = sql(`SELECT id FROM public.profiles WHERE is_active = false`).out.split('\n');
  r = await Promise.all(ids.map((id) => sitzung(`UPDATE public.profiles SET is_active = true WHERE id = '${id}'`)));
  ok('genau 1 reaktiviert', zaehle(r, 'OK') === 1 && zaehle(r, 'PLAN_LIMIT') === 3, r.join(','));
  ok('Endstand 2', zaehlBehandler() === 2);

  console.log('C) Rollenwechsel Empfang → Behandler:in parallel (4 Konten, Platz für 1)');
  zuruecksetzen({ maxBehandler: 2 });
  sql(`ALTER TABLE public.profiles DISABLE TRIGGER USER; INSERT INTO public.profiles (id, owner_id, role, ist_behandler) SELECT gen_random_uuid(), '${OWNER}', 'employee', false FROM generate_series(1,4); ALTER TABLE public.profiles ENABLE TRIGGER USER;`, { quiet: false });
  const emp = sql(`SELECT id FROM public.profiles WHERE ist_behandler = false`).out.split('\n');
  r = await Promise.all(emp.map((id) => sitzung(`UPDATE public.profiles SET ist_behandler = true WHERE id = '${id}'`)));
  ok('genau 1 umgestellt', zaehle(r, 'OK') === 1 && zaehle(r, 'PLAN_LIMIT') === 3, r.join(','));

  console.log('D) Standorte parallel anlegen (max 2, einer vorhanden → Platz für 1)');
  zuruecksetzen({ maxStandorte: 2 });
  sql(`ALTER TABLE public.businesses DISABLE TRIGGER USER; INSERT INTO public.businesses (owner_id) VALUES ('${OWNER}'); ALTER TABLE public.businesses ENABLE TRIGGER USER;`, { quiet: false });
  r = await Promise.all(Array.from({ length: 5 }, () => sitzung(`INSERT INTO public.businesses (owner_id) VALUES ('${OWNER}')`)));
  ok('genau 1 erfolgreich, 4 STANDORT_LIMIT', zaehle(r, 'OK') === 1 && zaehle(r, 'STANDORT_LIMIT') === 4, r.join(','));

  console.log('E) Zwei verschiedene Praxen blockieren sich nicht gegenseitig');
  zuruecksetzen({ maxBehandler: 3 });
  const OWNER2 = '00000000-0000-0000-0000-0000000000b2';
  sql(`ALTER TABLE public.profiles DISABLE TRIGGER USER; INSERT INTO public.profiles (id, role) VALUES ('${OWNER2}', 'owner'); ALTER TABLE public.profiles ENABLE TRIGGER USER;`, { quiet: false });
  const t0 = Date.now();
  r = await Promise.all([OWNER, OWNER2].map((o) => sitzung(`INSERT INTO public.profiles (owner_id, role) VALUES ('${o}', 'employee')`, 1500)));
  const dauer = Date.now() - t0;
  ok('beide erfolgreich', zaehle(r, 'OK') === 2, r.join(','));
  ok('laufen parallel (nicht nacheinander)', dauer < 2900, `${dauer} ms bei je 1500 ms Haltezeit`);

  console.log('F) Sperrmodus ohne_neue: keine neuen Behandler:innen, bestehende bleiben änderbar');
  zuruecksetzen({ maxBehandler: 9, modus: 'ohne_neue' });
  r = await Promise.all(Array.from({ length: 3 }, () => sitzung(`INSERT INTO public.profiles (owner_id, role) VALUES ('${OWNER}', 'employee')`, 100)));
  ok('alle abgelehnt (LIZENZ_GESPERRT)', zaehle(r, 'LIZENZ_GESPERRT') === 3, r.join(','));
  ok('Namensänderung der Inhaber:in bleibt möglich', (await sitzung(`UPDATE public.profiles SET role = 'owner' WHERE id = '${OWNER}'`, 100)) === 'OK');

  console.log('H) Daten nie gesperrt: im Modus nur_lesen bleiben Lesen, Entfernen und Nicht-Behandler-Änderungen möglich');
  zuruecksetzen({ maxBehandler: 1, modus: 'nur_lesen' });
  const E1 = '00000000-0000-0000-0000-0000000000c3';
  sql(`ALTER TABLE public.profiles DISABLE TRIGGER USER; INSERT INTO public.profiles (id, owner_id, role, ist_behandler) VALUES ('${E1}', '${OWNER}', 'employee', false); ALTER TABLE public.profiles ENABLE TRIGGER USER;`, { quiet: false });
  ok('Lesen (SELECT) funktioniert', Number(sql(`SELECT count(*) FROM public.profiles`).out) === 2);
  ok('Empfang (ist_behandler=false) anlegen bleibt möglich', (await sitzung(`INSERT INTO public.profiles (owner_id, role, ist_behandler) VALUES ('${OWNER}', 'employee', false)`, 100)) === 'OK');
  ok('Konto deaktivieren bleibt möglich', (await sitzung(`UPDATE public.profiles SET is_active = false WHERE id = '${E1}'`, 100)) === 'OK');
  ok('Konto löschen bleibt möglich', (await sitzung(`DELETE FROM public.profiles WHERE id = '${E1}'`, 100)) === 'OK');

  console.log('G) Negativkontrolle: gleiche Funktion OHNE Advisory-Lock überschreitet die Grenze');
  const funktion = sql(`SELECT pg_get_functiondef('public.profiles_behandler_grenze'::regproc)`).out;
  const ohneLock = funktion.replace(/PERFORM pg_advisory_xact_lock\([^;]*\);/, '-- Lock entfernt (Negativkontrolle)');
  ok('Lock-Zeile in der Funktion gefunden und entfernt', ohneLock !== funktion);
  sql(ohneLock, { quiet: false });
  zuruecksetzen({ maxBehandler: 3 });
  r = await Promise.all(Array.from({ length: 8 }, () => sitzung(`INSERT INTO public.profiles (owner_id, role, ist_behandler) VALUES ('${OWNER}', 'employee', true)`)));
  ok('ohne Lock: mehr als 2 erfolgreich (Race tritt auf → Test ist aussagekräftig)', zaehle(r, 'OK') > 2, `${zaehle(r, 'OK')} erfolgreich`);
} catch (e) {
  fehler++;
  console.log('  FAIL ' + e.message);
} finally {
  docker('rm', '-f', NAME);
}
console.log(fehler ? `\n${fehler} FEHLER` : '\nALLE RACE-PRÜFUNGEN OK');
process.exit(fehler ? 1 : 0);
