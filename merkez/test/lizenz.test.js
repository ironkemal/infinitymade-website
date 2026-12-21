// O-33 Lizenz: Merkez-Ausstellung gegen den ECHTEN Prüfer der Box (api-backend/merkez-istemci/lizenz.js).
// Damit ist der Schnittstellenvertrag (LIZENZ-VERTRAG.md §2/§3/§8) von beiden Seiten in einem Test belegt.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { starte } from './helper.js';
import { formatSetupCode, FORMAT_KUTU } from '../../api-backend/routes/mitarbeiter-zugang-code.js';
import { ladeKimlik } from '../../api-backend/merkez-istemci/kimlik.js';
import { merkezFetch } from '../../api-backend/merkez-istemci/merkez-fetch.js';
import { kayitAusfuehren } from '../../api-backend/merkez-istemci/kayit.js';
import { leseSchluessel, pruefeUmschlag } from '../../api-backend/merkez-istemci/lizenz.js';
import { oeffneDb } from '../db.js';
import { adminBefehl } from '../admin.js';
import {
  schluesselErzeugen, ladeLizenzSchluessel, tagesEndeBerlin, lizenzEingabePruefen, lizenzDokument, PRUEF_INTERVALL_SEK,
} from '../lizenz.js';

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'merkez-lizenz-'));

function neuerSchluessel() {
  const k = schluesselErzeugen();
  const datei = path.join(tmp(), 'lizenz.pem');
  fs.writeFileSync(datei, k.privatePem, { mode: 0o600 });
  return { ...ladeLizenzSchluessel(datei), datei, boxEintrag: k.eintrag };
}

async function registriere(s) {
  const kimlikDir = tmp();
  const erg = await kayitAusfuehren({
    code: formatSetupCode(s.neuerCode(), FORMAT_KUTU), auto: true, kimlikDir, acmednsDir: tmp(), baseUrl: s.basis,
  });
  return { kimlik: ladeKimlik({ dir: kimlikDir }), ...erg };
}

const erneuern = (s, kimlik, body = { lizenz_nr: 0 }) =>
  merkezFetch('/v1/lizenz/erneuern', { kimlik, baseUrl: s.basis, body });

const admin = (s, argv) => adminBefehl({ db: s.db, boxDomain: 'box.example.org', jetzt: () => s.uhr.ms, akteur: 'test' }, argv);

test('Ende-zu-Ende: lizenz-setzen → /v1/lizenz/erneuern → Box-Prüfer nimmt an', async () => {
  const k = neuerSchluessel();
  const s = await starte({ lizenzSchluessel: k });
  try {
    const box = await registriere(s);
    await admin(s, ['lizenz-setzen', box.name, '--paket=praxis', '--bis=2027-12-31']);
    const res = await erneuern(s, box.kimlik);
    assert.equal(res.status, 200);
    assert.equal(res.json.kid, k.kid);

    const g = pruefeUmschlag(res.json, { schluessel: leseSchluessel(k.boxEintrag), boxId: box.kimlik.boxId ?? box.box_id });
    assert.equal(g.ok, true, g.grund);
    const sek = Math.floor(s.uhr.ms / 1000);
    assert.equal(g.lizenz.paket, 'praxis');
    assert.equal(g.lizenz.max_behandler, 5);         // Paketstandard aus lib/pakete.js
    assert.equal(g.lizenz.max_standorte, 1);
    assert.equal(g.lizenz.stand, 'aktiv');
    assert.equal(g.lizenz.lizenz_nr, 1);
    assert.equal(g.lizenz.ausgestellt, sek);
    assert.equal(g.lizenz.pruefen_bis, sek + PRUEF_INTERVALL_SEK);
    assert.equal(g.lizenz.gueltig_bis, tagesEndeBerlin('2027-12-31'));
    assert.ok(s.db.boxNachName(box.name).lizenz_abgerufen_am === sek);
  } finally { await s.stop(); }
});

test('lizenz_nr steigt bei jeder Änderung; Paketwechsel setzt Standard, eigene Grenze bleibt sonst', async () => {
  const s = await starte({ lizenzSchluessel: neuerSchluessel() });
  try {
    const box = await registriere(s);
    await admin(s, ['lizenz-setzen', box.name, '--paket=solo', '--bis=2027-06-30']);
    await admin(s, ['lizenz-setzen', box.name, '--behandler=2']);
    let b = s.db.boxNachName(box.name);
    assert.equal(b.lizenz_nr, 2);
    assert.equal(b.max_behandler, 2);
    await admin(s, ['lizenz-setzen', box.name, '--stand=mahnung']);
    b = s.db.boxNachName(box.name);
    assert.equal(b.lizenz_nr, 3);
    assert.equal(b.max_behandler, 2);                // unverändert
    assert.equal(b.lizenz_stand, 'mahnung');
    await admin(s, ['lizenz-setzen', box.name, '--paket=team']);
    b = s.db.boxNachName(box.name);
    assert.equal(b.max_behandler, 10);
    assert.equal(b.lizenz_nr, 4);
    const log = s.db.adminLogLesen().filter((z) => z.aktion === 'lizenz-setzen');
    assert.equal(log.length, 4);
  } finally { await s.stop(); }
});

test('keine Lizenz gesetzt → 404; kein Schlüssel → 503; Box behält dann ihre alte', async () => {
  const s1 = await starte({ lizenzSchluessel: neuerSchluessel() });
  try {
    const box = await registriere(s1);
    const r = await erneuern(s1, box.kimlik);
    assert.equal(r.status, 404);
    assert.deepEqual(r.json, { fehler: 'keine_lizenz' });
  } finally { await s1.stop(); }

  const s2 = await starte();
  try {
    const box = await registriere(s2);
    await admin(s2, ['lizenz-setzen', box.name, '--paket=solo', '--bis=2027-06-30']);
    const r = await erneuern(s2, box.kimlik);
    assert.equal(r.status, 503);
    assert.deepEqual(r.json, { fehler: 'lizenz_aus' });
  } finally { await s2.stop(); }
});

test('stornierte Box (iptal) → 401, ungültiger Body → 400', async () => {
  const s = await starte({ lizenzSchluessel: neuerSchluessel() });
  try {
    const box = await registriere(s);
    await admin(s, ['lizenz-setzen', box.name, '--paket=solo', '--bis=2027-06-30']);
    const r400 = await erneuern(s, box.kimlik, { lizenz_nr: -1 });
    assert.equal(r400.status, 400);
    s.db.boxIptal(box.name, Math.floor(s.uhr.ms / 1000));
    const r401 = await erneuern(s, box.kimlik);
    assert.equal(r401.status, 401);
  } finally { await s.stop(); }
});

test('Box kennt höhere Nummer als Merkez → trotzdem 200 + ALARM im Log', async () => {
  const s = await starte({ lizenzSchluessel: neuerSchluessel() });
  try {
    const box = await registriere(s);
    await admin(s, ['lizenz-setzen', box.name, '--paket=solo', '--bis=2027-06-30']);
    const r = await erneuern(s, box.kimlik, { lizenz_nr: 9 });
    assert.equal(r.status, 200);
    assert.ok(s.fehlerLog.some((z) => z.includes('[ALARM] lizenz')));
  } finally { await s.stop(); }
});

test('fremder Schlüssel → Box-Prüfer lehnt ab (Signatur)', async () => {
  const s = await starte({ lizenzSchluessel: neuerSchluessel() });
  try {
    const box = await registriere(s);
    await admin(s, ['lizenz-setzen', box.name, '--paket=solo', '--bis=2027-06-30']);
    const res = await erneuern(s, box.kimlik);
    const anderer = schluesselErzeugen().eintrag;
    const g = pruefeUmschlag(res.json, { schluessel: leseSchluessel(anderer), boxId: box.kimlik.boxId ?? box.box_id });
    assert.equal(g.ok, false);
    assert.equal(g.grund, 'signatur');
  } finally { await s.stop(); }
});

test('Eingabeprüfung: erstes Setzen braucht paket + bis; Grenzen', () => {
  assert.throws(() => lizenzEingabePruefen(null, { gueltig_bis: 1 }), /paket/);
  assert.throws(() => lizenzEingabePruefen(null, { paket: 'solo' }), /gueltig_bis/);
  assert.throws(() => lizenzEingabePruefen(null, { paket: 'gold', gueltig_bis: 1 }), /paket/);
  assert.throws(() => lizenzEingabePruefen(null, { paket: 'solo', gueltig_bis: 1, max_behandler: 0 }), /max_behandler/);
  assert.throws(() => lizenzEingabePruefen(null, { paket: 'solo', gueltig_bis: 1, stand: 'x' }), /stand/);
  const l = lizenzEingabePruefen(null, { paket: 'team', gueltig_bis: 5 });
  assert.deepEqual(l, { paket: 'team', max_behandler: 10, max_standorte: 1, gueltig_bis: 5, stand: 'aktiv' });
});

test('tagesEndeBerlin: Winter +1 h, Sommer +2 h, ungültiges Datum', () => {
  assert.equal(tagesEndeBerlin('2027-01-31'), Date.UTC(2027, 1, 1) / 1000 - 3600 - 1);
  assert.equal(tagesEndeBerlin('2027-07-31'), Date.UTC(2027, 7, 1) / 1000 - 7200 - 1);
  assert.throws(() => tagesEndeBerlin('2027-02-30'));
  assert.throws(() => tagesEndeBerlin('31.12.2027'));
});

test('lizenz-schluessel-neu: schreibt 0600, überschreibt nie, Eintrag passt zum Box-Format', async () => {
  const db = oeffneDb(':memory:');
  const datei = path.join(tmp(), 'k.pem');
  const r = await adminBefehl({ db, akteur: 'test' }, ['lizenz-schluessel-neu', datei]);
  const eintrag = r.text.trim().split('\n').pop();
  assert.match(eintrag, /^l[A-Za-z0-9_-]{11}=[A-Za-z0-9_-]+$/);
  assert.equal(leseSchluessel(eintrag).length, 1);
  assert.equal(ladeLizenzSchluessel(datei).eintrag, eintrag);
  await assert.rejects(() => adminBefehl({ db, akteur: 'test' }, ['lizenz-schluessel-neu', datei]));
  assert.ok(!JSON.stringify(db.adminLogLesen()).includes('PRIVATE'));
  db.close();
});

test('Migration: alte boxes-Tabelle ohne Lizenzspalten wird nachgerüstet', () => {
  const datei = path.join(tmp(), 'alt.sqlite');
  const alt = new DatabaseSync(datei);   // Stand vor O-33 (mit ki_*, ohne Lizenz)
  alt.exec(`CREATE TABLE boxes (id INTEGER PRIMARY KEY AUTOINCREMENT, box_id TEXT NOT NULL UNIQUE, public_key TEXT NOT NULL,
    name TEXT NOT NULL UNIQUE, status TEXT NOT NULL DEFAULT 'aktiv', erstellt INTEGER NOT NULL, iptal_am INTEGER,
    acme_user TEXT, acme_subdomain TEXT, acme_fulldomain TEXT, lan_ip TEXT, ip_am INTEGER, caa_account TEXT,
    ki_status TEXT NOT NULL DEFAULT 'aus', ki_limit INTEGER);
    INSERT INTO boxes (box_id, public_key, name, erstellt) VALUES ('b1', 'k', 'alt-box-1', 1);`);
  alt.close();
  oeffneDb(datei).close();
  const db2 = oeffneDb(datei);   // zweites Öffnen = idempotent
  const spalten = db2.raw.prepare('PRAGMA table_info(boxes)').all().map((c) => c.name);
  for (const n of ['paket', 'max_behandler', 'max_standorte', 'gueltig_bis', 'lizenz_stand', 'lizenz_nr', 'lizenz_abgerufen_am']) {
    assert.ok(spalten.includes(n), n);
  }
  assert.equal(db2.boxNachName('alt-box-1').lizenz_nr, null);   // Altbestand: keine Lizenz, keine Grenze
  db2.close();
});

test('Konsey 21.12.2026: ki_aktiv wird signiert und boxKiSetzen erhoeht lizenz_nr bei Aenderung', () => {
  const db = oeffneDb(':memory:');
  db.raw.exec("INSERT INTO boxes (box_id, public_key, name, erstellt) VALUES ('b-ki', 'pk', 'ki-box-1', 100)");
  db.boxLizenzSetzen('ki-box-1', { paket: 'praxis', max_behandler: 5, max_standorte: 1, gueltig_bis: 9999999999, stand: 'aktiv' });
  const b1 = db.boxNachName('ki-box-1');
  assert.equal(b1.lizenz_nr, 1);
  assert.equal(lizenzDokument(b1, 200).ki_aktiv, false);

  // ki_status -> aktiv erhoeht lizenz_nr auf 2
  assert.equal(db.boxKiSetzen('ki-box-1', 'aktiv'), true);
  const b2 = db.boxNachName('ki-box-1');
  assert.equal(b2.lizenz_nr, 2);
  assert.equal(lizenzDokument(b2, 200).ki_aktiv, true);

  // Wiederholung desselben Status laesst lizenz_nr unveraendert
  assert.equal(db.boxKiSetzen('ki-box-1', 'aktiv'), true);
  assert.equal(db.boxNachName('ki-box-1').lizenz_nr, 2);

  // ki_status -> aus erhoeht lizenz_nr auf 3
  assert.equal(db.boxKiSetzen('ki-box-1', 'aus'), true);
  const b3 = db.boxNachName('ki-box-1');
  assert.equal(b3.lizenz_nr, 3);
  assert.equal(lizenzDokument(b3, 200).ki_aktiv, false);
  db.close();
});
