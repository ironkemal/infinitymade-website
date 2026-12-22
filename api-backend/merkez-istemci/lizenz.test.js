import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  leseSchluessel, pruefeUmschlag, modusBerechnen, hinweisFuer, erzeugeLizenzDienst, starteLizenzJob, schreibeDatei, leseDatei, TAG,
  hoechsteZahlJePraxis, PAKET_VORLAEUFIG, HINWEIS_OHNE_LIZENZ,
} from './lizenz.js';
import { publicKeyAlsBase64url } from './signatur.js';
import { LIZENZ_SCHLUESSEL } from './lizenz-schluessel.js';

const JETZT = 1_800_000_000; // Sekunden
const BOX = 'a'.repeat(32);

function schluesselPaar() {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
  return { publicKey, privateKey, text: `k1=${publicKeyAlsBase64url(publicKey)}` };
}
function umschlag(privateKey, felder = {}, kid = 'k1') {
  const l = { v: 1, box_id: BOX, paket: 'praxis', max_behandler: 3, stand: 'aktiv', gueltig_bis: JETZT + 300 * TAG, ausgestellt: JETZT - TAG, pruefen_bis: JETZT + 29 * TAG, lizenz_nr: 7, ...felder };
  const bytes = Buffer.from(JSON.stringify(l), 'utf8');
  return { lizenz: bytes.toString('base64url'), sig: crypto.sign(null, bytes, privateKey).toString('base64url'), kid };
}
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'lizenz-'));

function fakeDb(zeile = null) {
  const state = { zeile, upserts: [] };
  return {
    state,
    from() {
      return {
        select() { return { eq() { return { maybeSingle: async () => ({ data: state.zeile, error: null }) }; } }; },
        upsert: async (z) => { state.upserts.push(z); state.zeile = z; return { error: null }; },
      };
    },
  };
}

function dienstMit({ text, dir, db = fakeDb(), zeit = { t: JETZT }, fetchImpl, sperrenScharf = false, env = {} }) {
  return erzeugeLizenzDienst({
    supabase: db,
    env: { LIZENZ_DIR: dir, MERKEZ_URL: 'https://merkez.example', ...env },
    jetzt: () => zeit.t * 1000,
    merkezFetchImpl: fetchImpl || (async () => { throw new Error('kein Netz'); }),
    kimlikLader: () => ({ boxId: BOX }),
    log: { log() {}, warn() {} },
    schluesselText: text,
    sperrenScharf,
  });
}

test('leseSchluessel: kid=base64url, ungültige Einträge werden übersprungen', () => {
  const k = schluesselPaar();
  assert.equal(leseSchluessel(k.text).length, 1);
  assert.equal(leseSchluessel(`${k.text},muell`).length, 1);
  assert.equal(leseSchluessel('').length, 0);
  assert.equal(leseSchluessel(undefined).length, 0);
});

test('pruefeUmschlag: gültige Lizenz, falscher Schlüssel, manipulierter Inhalt, fremde Box', () => {
  const k = schluesselPaar(); const fremd = schluesselPaar();
  const s = leseSchluessel(k.text);
  assert.equal(pruefeUmschlag(umschlag(k.privateKey), { schluessel: s, boxId: BOX }).ok, true);
  assert.equal(pruefeUmschlag(umschlag(fremd.privateKey), { schluessel: s, boxId: BOX }).grund, 'signatur');
  const u = umschlag(k.privateKey);
  const kaputt = { ...u, lizenz: Buffer.from(JSON.stringify({ v: 1, paket: 'team', max_behandler: 99 })).toString('base64url') };
  assert.equal(pruefeUmschlag(kaputt, { schluessel: s, boxId: BOX }).grund, 'signatur');
  assert.equal(pruefeUmschlag(umschlag(k.privateKey), { schluessel: s, boxId: 'b'.repeat(32) }).grund, 'andere_box');
  assert.equal(pruefeUmschlag(null, { schluessel: s, boxId: BOX }).grund, 'format');
  assert.equal(pruefeUmschlag(umschlag(k.privateKey), { schluessel: [], boxId: BOX }).grund, 'kein_schluessel');
});

test('pruefeUmschlag: Inhaltsregeln (Version, Paket, Zahlen) und Schlüsselwechsel ohne passende kid', () => {
  const k = schluesselPaar();
  const s = leseSchluessel(k.text);
  const p = (felder, kid) => pruefeUmschlag(umschlag(k.privateKey, felder, kid), { schluessel: s, boxId: BOX });
  assert.equal(p({ v: 2 }).grund, 'version');
  assert.equal(p({ paket: 'gratis' }).grund, 'inhalt');
  assert.equal(p({ max_behandler: 0 }).grund, 'inhalt');
  assert.equal(p({ max_behandler: 2.5 }).grund, 'inhalt');
  assert.equal(p({ stand: 'x' }).grund, 'inhalt');
  assert.equal(p({ max_standorte: 0 }).grund, 'inhalt');
  assert.equal(p({ max_standorte: 3 }).ok, true);
  assert.equal(p({}, 'andere-kid').ok, true, 'ohne passende kid werden alle Schlüssel versucht');
  assert.equal(p({ unbekanntes_feld: 1 }).ok, true, 'unbekannte Felder werden ignoriert');
});

test('modusBerechnen nach Vertrag §4', () => {
  const l = { stand: 'aktiv', gueltig_bis: JETZT + 100 * TAG, pruefen_bis: JETZT + 5 * TAG };
  assert.deepEqual(modusBerechnen(l, JETZT), { modus: 'voll', grund: null });
  assert.deepEqual(modusBerechnen(l, JETZT + 6 * TAG), { modus: 'voll', grund: 'pruefung_ueberfaellig' });
  assert.deepEqual(modusBerechnen(l, JETZT + 5 * TAG + 14 * TAG + 1), { modus: 'ohne_neue', grund: 'nicht_geprueft' });
  assert.deepEqual(modusBerechnen({ ...l, stand: 'mahnung' }, JETZT), { modus: 'ohne_neue', grund: 'mahnung' });
  assert.deepEqual(modusBerechnen({ ...l, stand: 'beendet' }, JETZT), { modus: 'nur_lesen', grund: 'beendet' });
  // Nur die Box-Uhr sagt "abgelaufen" → nur Hinzufügen gesperrt; Merkez bestätigt (ausgestellt > gueltig_bis) → Lesemodus
  assert.deepEqual(modusBerechnen(l, JETZT + 101 * TAG), { modus: 'ohne_neue', grund: 'abgelaufen' });
  assert.deepEqual(modusBerechnen({ ...l, ausgestellt: l.gueltig_bis + 1 }, l.gueltig_bis + 2), { modus: 'nur_lesen', grund: 'abgelaufen' });
});

test('hinweisFuer: ohne scharfe Sperre keine angekündigten Folgen', () => {
  assert.equal(hinweisFuer({ modus: 'voll', grund: null }, false), null);
  assert.equal(hinweisFuer({ modus: 'voll', grund: 'pruefung_ueberfaellig' }, false).stufe, 'gelb');
  const weich = hinweisFuer({ modus: 'ohne_neue', grund: 'mahnung' }, false);
  assert.equal(weich.stufe, 'gelb');
  assert.ok(!/nicht angelegt/.test(weich.text));
  assert.equal(hinweisFuer({ modus: 'ohne_neue', grund: 'mahnung' }, true).stufe, 'rot');
  assert.match(hinweisFuer({ modus: 'nur_lesen', grund: 'abgelaufen' }, true).text, /exportierbar/);
});

test('annehmen: schreibt Datei (0600) und DB-Zeile; Modus bleibt ohne scharfe Sperre voll', async () => {
  const k = schluesselPaar(); const dir = tmp(); const db = fakeDb();
  const d = dienstMit({ text: k.text, dir, db });
  const r = await d.annehmen(umschlag(k.privateKey, { stand: 'mahnung', max_standorte: 2 }));
  assert.equal(r.ok, true);
  assert.equal(db.state.upserts.length, 1);
  assert.deepEqual(
    { paket: db.state.zeile.paket, max: db.state.zeile.max_behandler, std: db.state.zeile.max_standorte, modus: db.state.zeile.modus, nr: db.state.zeile.lizenz_nr, id: db.state.zeile.id },
    { paket: 'praxis', max: 3, std: 2, modus: 'voll', nr: 7, id: true },
  );
  assert.equal(r.zustand.grund, 'mahnung');
  assert.equal(r.zustand.hinweis.stufe, 'gelb');
  const stat = fs.statSync(path.join(dir, 'lizenz.json'));
  assert.equal(stat.mode & 0o777, 0o600);
});

test('annehmen: mit scharfer Sperre wird der Modus in die DB geschrieben', async () => {
  const k = schluesselPaar(); const db = fakeDb();
  const d = dienstMit({ text: k.text, dir: tmp(), db, sperrenScharf: true });
  await d.annehmen(umschlag(k.privateKey, { stand: 'mahnung' }));
  assert.equal(db.state.zeile.modus, 'ohne_neue');
  assert.equal(d.fuerEntitlements().stand, 'mahnung');
});

test('annehmen: ältere lizenz_nr wird abgelehnt (Datei und DB), gleiche und neuere werden angenommen', async () => {
  const k = schluesselPaar(); const dir = tmp();
  const d = dienstMit({ text: k.text, dir });
  assert.equal((await d.annehmen(umschlag(k.privateKey, { lizenz_nr: 7 }))).ok, true);
  const alt = await d.annehmen(umschlag(k.privateKey, { lizenz_nr: 6, max_behandler: 99 }));
  assert.deepEqual({ ok: alt.ok, grund: alt.grund }, { ok: false, grund: 'zu_alt' });
  assert.equal(d.zustand().max_behandler, 3);
  assert.equal((await d.annehmen(umschlag(k.privateKey, { lizenz_nr: 7 }))).ok, true);
  assert.equal((await d.annehmen(umschlag(k.privateKey, { lizenz_nr: 8, max_behandler: 5 }))).ok, true);
  assert.equal(d.zustand().max_behandler, 5);
  // Frischer Dienst, Datei fehlt, DB-Zeile (Nr 8) verhindert Zurückspielen von Nr 7
  const d2 = dienstMit({ text: k.text, dir: tmp(), db: fakeDb({ lizenz_nr: 8 }) });
  assert.equal((await d2.annehmen(umschlag(k.privateKey, { lizenz_nr: 7 }))).grund, 'zu_alt');
});

test('annehmen: ungültiger Umschlag lässt Datei und DB unverändert', async () => {
  const k = schluesselPaar(); const fremd = schluesselPaar(); const dir = tmp(); const db = fakeDb();
  const d = dienstMit({ text: k.text, dir, db });
  await d.annehmen(umschlag(k.privateKey));
  const vorher = fs.readFileSync(path.join(dir, 'lizenz.json'), 'utf8');
  const r = await d.annehmen(umschlag(fremd.privateKey, { max_behandler: 50, lizenz_nr: 99 }));
  assert.equal(r.grund, 'signatur');
  assert.equal(fs.readFileSync(path.join(dir, 'lizenz.json'), 'utf8'), vorher);
  assert.equal(db.state.upserts.length, 1);
});

test('Uhr zurückgedreht verlängert die Lizenz nicht (Hochwasserstand)', async () => {
  const k = schluesselPaar(); const dir = tmp(); const zeit = { t: JETZT };
  const d = dienstMit({ text: k.text, dir, zeit, sperrenScharf: true });
  await d.annehmen(umschlag(k.privateKey, { gueltig_bis: JETZT + 10 * TAG, pruefen_bis: JETZT + 5 * TAG }));
  zeit.t = JETZT + 20 * TAG; await d.pruefen();                 // abgelaufen nur nach Box-Uhr → ohne_neue (0189-Begleitfix)
  assert.equal(d.zustand().modus, 'ohne_neue');
  zeit.t = JETZT;                                               // Uhr zurück
  const z = await d.pruefen();
  assert.equal(z.uhr_unplausibel, true);
  assert.equal(z.modus, 'ohne_neue', 'Rücksprung rettet die Lizenz nicht');
});

test('Manipulierte Datei: wird nicht übernommen, DB-Stand bleibt, nichts wird gelöscht', async () => {
  const k = schluesselPaar(); const dir = tmp(); const db = fakeDb();
  const d = dienstMit({ text: k.text, dir, db });
  await d.annehmen(umschlag(k.privateKey));
  const pfad = path.join(dir, 'lizenz.json');
  const datei = leseDatei(pfad);
  datei.umschlag.lizenz = Buffer.from(JSON.stringify({ v: 1, box_id: BOX, paket: 'team', max_behandler: 99, stand: 'aktiv', gueltig_bis: JETZT + 999 * TAG, ausgestellt: JETZT, pruefen_bis: JETZT + 999 * TAG, lizenz_nr: 100 })).toString('base64url');
  schreibeDatei(pfad, datei);
  const d2 = dienstMit({ text: k.text, dir, db });
  const z = await d2.pruefen();
  assert.equal(z.vorhanden, false);
  assert.equal(db.state.zeile.max_behandler, 3, 'DB-Zeile bleibt unangetastet');
  assert.equal(d2.fuerEntitlements(), null);
});

test('Inaktiv ohne eingebauten Schlüssel: kein Zustand, keine DB-Schreibung, keine Anfrage', async () => {
  const k = schluesselPaar(); const db = fakeDb(); let aufrufe = 0;
  const d = dienstMit({ text: '', dir: tmp(), db, fetchImpl: async () => { aufrufe++; return { ok: true, status: 200, json: umschlag(k.privateKey) }; } });
  assert.equal(d.aktiv, false);
  assert.equal((await d.erneuern()).grund, 'inaktiv');
  assert.equal((await d.annehmen(umschlag(k.privateKey))).grund, 'inaktiv');
  await d.pruefen();
  assert.equal(aufrufe, 0);
  assert.equal(db.state.upserts.length, 0);
  assert.equal(d.fuerEntitlements(), null);
});

test('erneuern: Merkez-Antworten 200/401/404/503/Netzfehler', async () => {
  const k = schluesselPaar(); const dir = tmp(); const aufrufe = [];
  const antworten = [
    { ok: true, status: 200, json: umschlag(k.privateKey, { lizenz_nr: 9 }) },
    { ok: false, status: 401, json: null },
    { ok: false, status: 404, json: null },
    { ok: false, status: 503, json: null },
    'netz',
  ];
  const d = dienstMit({
    text: k.text, dir,
    fetchImpl: async (pfad, opt) => { aufrufe.push({ pfad, body: opt.body }); const a = antworten.shift(); if (a === 'netz') throw new Error('x'); return a; },
  });
  const r1 = await d.erneuern();
  assert.equal(r1.ok, true);
  assert.deepEqual(aufrufe[0], { pfad: '/v1/lizenz/erneuern', body: { lizenz_nr: 0 } });
  assert.equal((await d.erneuern()).grund, 'signatur_abgelehnt');
  assert.equal((await d.erneuern()).grund, 'unbekannt');
  assert.equal((await d.erneuern()).grund, 'merkez_fehler');
  assert.equal((await d.erneuern()).grund, 'netz');
  assert.equal(aufrufe[1].body.lizenz_nr, 9, 'sendet die zuletzt bekannte Nummer, sonst nichts');
  assert.equal(d.zustand().lizenz_nr, 9, 'Fehler lassen die Lizenz stehen');
});

test('erneuern ohne MERKEZ_URL: nur Abruf aus, gültige Lizenz bleibt in Kraft', async () => {
  const k = schluesselPaar(); const dir = tmp();
  const d1 = dienstMit({ text: k.text, dir });
  await d1.annehmen(umschlag(k.privateKey));
  const d2 = dienstMit({ text: k.text, dir, env: { MERKEZ_URL: '' } });
  assert.equal((await d2.erneuern()).grund, 'keine_merkez_url');
  assert.equal((await d2.pruefen()).vorhanden, true);
});

test('fuerEntitlements: Paket, Grenzen, Standort-Default 1', async () => {
  const k = schluesselPaar();
  const d = dienstMit({ text: k.text, dir: tmp() });
  await d.annehmen(umschlag(k.privateKey));
  assert.deepEqual(d.fuerEntitlements(), { paket: 'praxis', max_behandler: 3, max_standorte: 1, stand: 'aktiv' });
});

test('Nachtjob: nur Worker 0 und nur mit Schlüssel; Zufallsminute 01–05; einmal täglich', async () => {
  const k = schluesselPaar();
  const aktiv = dienstMit({ text: k.text, dir: tmp() });
  const inaktiv = dienstMit({ text: '', dir: tmp() });
  const timer = { setTimeout: () => ({ unref() {} }), setInterval: () => ({ unref() {} }) };
  assert.equal(starteLizenzJob({ dienst: inaktiv, env: {}, timer }), null);
  assert.equal(starteLizenzJob({ dienst: aktiv, env: { NODE_APP_INSTANCE: '1' }, timer }), null);

  let erneuert = 0; let lokal = 0;
  const dienst = { aktiv: true, pruefen: async () => { lokal++; }, erneuern: async () => { erneuert++; return { ok: true }; } };
  const bei = (z) => starteLizenzJob({ dienst, env: {}, zufall: () => z, timer, log: { log() {} }, jetzt: () => zeit.t });
  // 12.12.2026 02:10 Berlin (= 01:10 UTC)
  const zeit = { t: Date.UTC(2026, 11, 12, 1, 10) };
  const job = bei(0.5);                         // 60 + 120 = Minute 180 = 03:00
  assert.equal(job.slotMinute, 180);
  assert.ok(job.slotMinute >= 60 && job.slotMinute < 300);
  await job.tick();
  assert.equal(erneuert, 0, 'vor der Slotminute noch kein Abruf');
  assert.equal(lokal, 1, 'lokale Prüfung läuft sofort');
  zeit.t = Date.UTC(2026, 11, 12, 2, 5);        // 03:05 Berlin
  await job.tick();
  assert.equal(erneuert, 1);
  zeit.t = Date.UTC(2026, 11, 12, 3, 5);
  await job.tick();
  assert.equal(erneuert, 1, 'am selben Tag nicht noch einmal');
  zeit.t = Date.UTC(2026, 11, 13, 2, 5);
  await job.tick();
  assert.equal(erneuert, 2, 'nächster Tag');
});

test('Nachtjob: Fehlschlag wird frühestens nach 30 Minuten wiederholt', async () => {
  const timer = { setTimeout: () => ({ unref() {} }), setInterval: () => ({ unref() {} }) };
  let n = 0;
  const dienst = { aktiv: true, pruefen: async () => {}, erneuern: async () => { n++; return { ok: false, grund: 'netz' }; } };
  const zeit = { t: Date.UTC(2026, 11, 12, 4, 0) };   // 05:00 Berlin, nach jedem Slot
  const job = starteLizenzJob({ dienst, env: {}, zufall: () => 0, timer, log: { log() {} }, jetzt: () => zeit.t });
  await job.tick(); await job.tick();
  assert.equal(n, 1);
  zeit.t += 31 * 60_000; await job.tick();
  assert.equal(n, 2);
});

test('Vorgestellte Uhr: eine frische Merkez-Lizenz setzt den Hochwasserstand auf die signierte Zeit zurück', async () => {
  const k = schluesselPaar(); const dir = tmp(); const zeit = { t: JETZT };
  const d = dienstMit({ text: k.text, dir, zeit, sperrenScharf: true });
  await d.annehmen(umschlag(k.privateKey, { gueltig_bis: JETZT + 30 * TAG, pruefen_bis: JETZT + 29 * TAG }));
  zeit.t = JETZT + 400 * TAG; await d.pruefen();                    // Uhr springt weit nach vorn → abgelaufen, Hochwasser hoch
  assert.equal(d.zustand().modus, 'ohne_neue', 'nur Box-Uhr: Daten bleiben schreibbar, nur Hinzufügen gesperrt');
  zeit.t = JETZT + 1 * TAG;                                         // Uhr korrigiert
  const r = await d.annehmen(umschlag(k.privateKey, { lizenz_nr: 8, ausgestellt: JETZT + 1 * TAG, gueltig_bis: JETZT + 300 * TAG, pruefen_bis: JETZT + 30 * TAG }));
  assert.equal(r.ok, true);
  assert.equal(r.zustand.modus, 'voll', 'frische Lizenz hebt die Sperre durch falsche Uhr auf');
});

test('Stündlicher Lauf fasst lizenz.json nie an und schreibt die DB nie rückwärts', async () => {
  const k = schluesselPaar(); const dir = tmp(); const db = fakeDb();
  const d = dienstMit({ text: k.text, dir, db });
  await d.annehmen(umschlag(k.privateKey, { lizenz_nr: 7 }));
  const vorher = fs.readFileSync(path.join(dir, 'lizenz.json'), 'utf8');
  const zeit2 = { t: JETZT + TAG };
  const d2 = dienstMit({ text: k.text, dir, db, zeit: zeit2 });
  await d2.pruefen();
  assert.equal(fs.readFileSync(path.join(dir, 'lizenz.json'), 'utf8'), vorher, 'Lizenzdatei unverändert');
  assert.ok(fs.existsSync(path.join(dir, 'zeit.json')));
  // DB hat inzwischen eine neuere Nummer (anderer Worker): der Lauf mit alter Datei überschreibt sie nicht
  db.state.zeile = { ...db.state.zeile, lizenz_nr: 9, max_behandler: 5 };
  const n = db.state.upserts.length;
  await d2.pruefen();
  assert.equal(db.state.upserts.length, n);
  assert.equal(db.state.zeile.lizenz_nr, 9);
});

test('eingebauter Lizenzschlüssel: genau ein Ed25519-Schlüssel, kid passt zum Schlüssel', () => {
  const liste = leseSchluessel(LIZENZ_SCHLUESSEL);
  assert.equal(liste.length, 1);
  assert.equal(liste[0].key.asymmetricKeyType, 'ed25519');
  const der = liste[0].key.export({ type: 'spki', format: 'der' });
  assert.equal(liste[0].kid, 'l' + crypto.createHash('sha256').update(der).digest('base64url').slice(0, 11));
});

// ───────── Vorläufige Grenze ohne Lizenz (O-33 Schritt 3e, Umgehung "Datei + Zeile löschen") ─────────

/** Fake mit Tabellen: box_lizenz_status (eine Zeile), profiles, businesses. */
function fakeDbTabellen({ zeile = null, profile = [], standorte = [], fehler = {} } = {}) {
  const state = { zeile, upserts: [], optionen: [] };
  return {
    state,
    from(t) {
      if (t === 'box_lizenz_status') {
        return {
          select() { return { eq() { return { maybeSingle: async () => (fehler.lesen ? { data: null, error: { message: 'x' } } : { data: state.zeile, error: null }) }; } }; },
          upsert: async (z, opt) => {
            state.upserts.push(z); state.optionen.push(opt);
            if (!(opt?.ignoreDuplicates && state.zeile)) state.zeile = z;
            return { error: null };
          },
        };
      }
      if (t === 'profiles') return { select() { return { eq: async (spalte, wert) => (fehler.profile ? { data: null, error: { message: 'x' } } : { data: profile.filter((p) => p[spalte] === wert), error: null }) }; } };
      if (t === 'businesses') return { select: async () => ({ data: standorte, error: null }) };
      throw new Error('unerwartete Tabelle ' + t);
    },
  };
}
const boxDienst = (o) => erzeugeLizenzDienst({
  supabase: o.db, env: { LIZENZ_DIR: o.dir || tmp(), MERKEZ_URL: 'https://merkez.example' }, jetzt: () => JETZT * 1000,
  merkezFetchImpl: async () => { throw new Error('kein Netz'); }, kimlikLader: () => ({ boxId: BOX }), log: { log() {}, warn() {} },
  schluesselText: o.text, sperrenScharf: false, istBox: () => o.box !== false,
});

test('hoechsteZahlJePraxis: je Inhaber:in gezählt, inaktive ausgenommen, mindestens 1', () => {
  const g = (z) => z.owner_id || z.id;
  assert.equal(hoechsteZahlJePraxis([], g), 1);
  assert.equal(hoechsteZahlJePraxis([{ id: 'o' }, { id: 'a', owner_id: 'o' }, { id: 'b', owner_id: 'o', is_active: false }, { id: 'c', owner_id: 'o', is_active: null }], g), 3);
  assert.equal(hoechsteZahlJePraxis([{ id: 'o1' }, { id: 'o2' }, { id: 'x', owner_id: 'o2' }], g), 2, 'höchste Praxis zählt');
});

test('Ohne Lizenz und ohne DB-Zeile: vorläufige Grenze = heutiger Stand, Modus voll, nur einfügen', async () => {
  const k = schluesselPaar();
  const db = fakeDbTabellen({
    profile: [
      { id: 'o', owner_id: null, is_active: null, ist_behandler: true },
      { id: 'a', owner_id: 'o', is_active: true, ist_behandler: true },
      { id: 'alt', owner_id: 'o', is_active: false, ist_behandler: true },
      { id: 'empfang', owner_id: 'o', is_active: true, ist_behandler: false },
    ],
    standorte: [{ owner_id: 'o' }, { owner_id: 'o' }],
  });
  const d = boxDienst({ text: k.text, db });
  await d.pruefen();
  assert.equal(db.state.upserts.length, 1);
  const z = db.state.upserts[0];
  assert.equal(z.paket, PAKET_VORLAEUFIG);
  assert.equal(z.max_behandler, 2, 'Inhaberin + aktive Behandlerin; Empfang und ausgeschiedene zählen nicht');
  assert.equal(z.max_standorte, 2);
  assert.equal(z.modus, 'voll', 'nie Lesesperre');
  assert.equal(z.lizenz_nr, 0, 'jede echte Lizenz ist neuer');
  assert.equal(db.state.optionen[0].ignoreDuplicates, true, 'vorhandene Zeile wird nie überschrieben');
  assert.deepEqual(d.zustand().hinweis, { ...HINWEIS_OHNE_LIZENZ });
});

test('Vorhandene DB-Zeile (z. B. alte Lizenz, Datei gelöscht) bleibt unangetastet', async () => {
  const k = schluesselPaar();
  const db = fakeDbTabellen({ zeile: { lizenz_nr: 7 } });
  await boxDienst({ text: k.text, db }).pruefen();
  assert.equal(db.state.upserts.length, 0);
});

test('Vorläufige Grenze: nie im SaaS, nie ohne Schlüssel, nie bei Lesefehler', async () => {
  const k = schluesselPaar();
  const saas = fakeDbTabellen({ profile: [{ id: 'o', ist_behandler: true }] });
  const dSaas = boxDienst({ text: k.text, db: saas, box: false });
  await dSaas.pruefen();
  assert.equal(saas.state.upserts.length, 0, 'SaaS: eine Zeile gälte für alle Praxen');
  assert.equal(dSaas.zustand().hinweis, null, 'SaaS zeigt keinen Lizenzhinweis');

  const ohne = fakeDbTabellen({ profile: [{ id: 'o', ist_behandler: true }] });
  await boxDienst({ text: '', db: ohne }).pruefen();
  assert.equal(ohne.state.upserts.length, 0, 'ohne eingebauten Schlüssel inaktiv');

  for (const fehler of [{ lesen: true }, { profile: true }]) {
    const db = fakeDbTabellen({ profile: [{ id: 'o', ist_behandler: true }], fehler });
    await boxDienst({ text: k.text, db }).pruefen();
    assert.equal(db.state.upserts.length, 0, 'bei Fehler nichts schreiben: ' + JSON.stringify(fehler));
  }
});

test('Echte Lizenz ersetzt die vorläufige Zeile', async () => {
  const k = schluesselPaar(); const dir = tmp();
  const db = fakeDbTabellen({ profile: [{ id: 'o', ist_behandler: true }] });
  const d = boxDienst({ text: k.text, db, dir });
  await d.pruefen();
  assert.equal(db.state.zeile.paket, PAKET_VORLAEUFIG);
  const r = await d.annehmen(umschlag(k.privateKey, { max_behandler: 5 }));
  assert.equal(r.ok, true);
  assert.equal(db.state.zeile.paket, 'praxis');
  assert.equal(db.state.zeile.max_behandler, 5);
  assert.equal(d.zustand().hinweis, null);
  await d.pruefen();
  assert.equal(db.state.zeile.paket, 'praxis', 'stündlicher Lauf schreibt keine vorläufige Zeile mehr');
});

test('Nachtjob ohne Lizenz: sofort abrufen statt im Nachtfenster, Wiederholung frühestens nach 30 Minuten', async () => {
  const timer = { setTimeout: () => ({ unref() {} }), setInterval: () => ({ unref() {} }) };
  const st = { vorhanden: false }; let n = 0;
  const dienst = { aktiv: true, aufBox: true, pruefen: async () => {}, zustand: () => st, erneuern: async () => { n++; if (n >= 2) { st.vorhanden = true; return { ok: true }; } return { ok: false, grund: 'netz' }; } };
  const zeit = { t: Date.UTC(2026, 11, 12, 13, 0) };   // 14:00 Berlin, weit vor dem Slot des nächsten Tages
  const job = starteLizenzJob({ dienst, env: {}, zufall: () => 0.99, timer, log: { log() {} }, jetzt: () => zeit.t });
  await job.tick();
  assert.equal(n, 1, 'Erststart: sofort');
  zeit.t += 10 * 60_000; await job.tick();
  assert.equal(n, 1, 'nicht öfter als alle 30 Minuten');
  zeit.t += 25 * 60_000; await job.tick();
  assert.equal(n, 2, 'zweiter Versuch gelingt');
  zeit.t += 60 * 60_000; await job.tick();
  assert.equal(n, 2, 'Lizenz da und heute erneuert → kein weiterer Abruf');
});

test('Vorläufige Grenze: Erststart ohne aktive Behandler:in friert nichts ein', async () => {
  const k = schluesselPaar();
  for (const profile of [[], [{ id: 'x', is_active: false, ist_behandler: true }]]) {
    const db = fakeDbTabellen({ profile });
    await boxDienst({ text: k.text, db }).pruefen();
    assert.equal(db.state.upserts.length, 0, JSON.stringify(profile));
  }
});

test('Nachtjob: Sofortabruf ohne Lizenz nur auf der Box', async () => {
  const timer = { setTimeout: () => ({ unref() {} }), setInterval: () => ({ unref() {} }) };
  let n = 0;
  const dienst = { aktiv: true, aufBox: false, pruefen: async () => {}, zustand: () => ({ vorhanden: false }), erneuern: async () => { n++; return { ok: false }; } };
  // 02:00 Berlin, Slot 04:57 → nur der Sofortabruf könnte jetzt auslösen
  const job = starteLizenzJob({ dienst, env: {}, zufall: () => 0.99, timer, log: { log() {} }, jetzt: () => Date.UTC(2026, 11, 12, 1, 0) });
  await job.tick();
  assert.equal(n, 0);
});

test('Konsey 21.12.2026: optionales ki_aktiv wird geprüft und in zustand() bereitgestellt', async () => {
  const k = schluesselPaar();
  const d = dienstMit({ text: k.text, dir: tmp(), db: fakeDb() });

  // Ohne ki_aktiv (Altformat): Default false
  assert.equal((await d.annehmen(umschlag(k.privateKey, { lizenz_nr: 1 }))).ok, true);
  assert.equal(d.zustand().ki_aktiv, false);

  // Mit ki_aktiv: true -> aktiv
  assert.equal((await d.annehmen(umschlag(k.privateKey, { lizenz_nr: 2, ki_aktiv: true }))).ok, true);
  assert.equal(d.zustand().ki_aktiv, true);

  // Bei beendeter Lizenz -> ki_aktiv wieder false
  assert.equal((await d.annehmen(umschlag(k.privateKey, { lizenz_nr: 3, ki_aktiv: true, stand: 'beendet' }))).ok, true);
  assert.equal(d.zustand().ki_aktiv, false);

  // Ungueltiger Typ fuer ki_aktiv wird abgelehnt
  const bad = await d.annehmen(umschlag(k.privateKey, { lizenz_nr: 4, ki_aktiv: 'ja' }));
  assert.equal(bad.ok, false);
  assert.equal(bad.grund, 'inhalt');
});

test('Cluster-Sync: zweiter Worker sieht neue lizenz.json sofort über mtimeMs (ohne 30s-Verzug)', async () => {
  const k = schluesselPaar();
  const dir = tmp();
  const jetzt = () => 1_800_000_000_000; // feste Uhr: < FRISCH_MS (0 ms verstrichen)
  const w0 = dienstMit({ text: k.text, dir, db: fakeDb(), jetzt });
  const w1 = dienstMit({ text: k.text, dir, db: fakeDb(), jetzt });

  assert.equal((await w0.annehmen(umschlag(k.privateKey, { lizenz_nr: 1, ki_aktiv: false }))).ok, true);
  assert.equal(w1.zustand().ki_aktiv, false);

  // Worker 0 schreibt neue Lizenz auf Disk; mtime explizit +1s versetzen (Dateisystem-Granularitaet)
  assert.equal((await w0.annehmen(umschlag(k.privateKey, { lizenz_nr: 2, ki_aktiv: true }))).ok, true);
  const pfad = path.join(dir, 'lizenz.json');
  const st = fs.statSync(pfad);
  fs.utimesSync(pfad, st.atime, new Date(st.mtimeMs + 1000));

  // Worker 1 sieht ki_aktiv=true sofort, obwohl jetzt() sich nicht bewegt hat
  assert.equal(w1.zustand().ki_aktiv, true);
});
