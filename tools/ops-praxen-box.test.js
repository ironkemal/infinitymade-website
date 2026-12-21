// Box-Praxen im Ops-Tab „Praxen“: Behandler-Plätze je Box freigeben (Melih 10.12.2026, O-33).
// Reine Logik wird direkt geprüft; Browser-Teile (app.js, i18n.js, Supabase) werden nur als Text geprüft.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { BOX_PAKETE } from '../api-backend/lib/pakete.js';

const lies = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const quelle = lies('ops/praxen-box.js');
const praxen = lies('ops/praxen.js');

// Reine Funktionen ohne Browser-Importe laden: Importzeilen entfernen, Rest als Modul auswerten.
const ohneImporte = quelle.replace(/^import .*$/gm, '')
  .replace(/^extendDict\(.*$/m, '')
  .replace(/^const darfLesen = .*$/m, 'const darfLesen = () => false;');
const mod = await import(`data:text/javascript;base64,${Buffer.from(ohneImporte).toString('base64')}`);

test('Standardplätze je Paket laufen mit api-backend/lib/pakete.js gleich', () => {
  for (const [id, p] of Object.entries(BOX_PAKETE)) assert.equal(mod.BOX_PAKET_PLAETZE[id], p.max_behandler, id);
  assert.deepEqual(Object.keys(mod.BOX_PAKET_PLAETZE).sort(), Object.keys(BOX_PAKETE).sort());
});

test('lizenzBody prüft wie Merkez und sendet nur bekannte Felder', () => {
  const gut = mod.lizenzBody({ paket: 'team', plaetze: '10', standorte: '1', bis: '2027-12-31' });
  assert.deepEqual(gut, { ok: true, body: { paket: 'team', max_behandler: 10, max_standorte: 1, gueltig_bis: '2027-12-31' } });
  assert.equal(mod.lizenzBody({ paket: 'team', plaetze: '11', standorte: '1', bis: '2027-12-31' }).body.max_behandler, 11);
  const fall = (f) => mod.lizenzBody({ paket: 'team', plaetze: '10', standorte: '1', bis: '2027-12-31', ...f }).fehler;
  assert.equal(fall({ paket: '' }), 'pbx.bad.paket');
  assert.equal(fall({ paket: 'individuell' }), 'pbx.bad.paket');
  for (const p of ['0', '-1', '2.5', '501', '', 'zehn']) assert.equal(fall({ plaetze: p }), 'pbx.bad.plaetze', p);
  for (const s of ['0', '51', '1.5']) assert.equal(fall({ standorte: s }), 'pbx.bad.standorte', s);
  assert.equal(fall({ bis: '31.12.2027' }), 'pbx.bad.bis');
  assert.equal(fall({ bis: '' }), 'pbx.bad.bis');
  // Vergangenheit abgelehnt, heute erlaubt (onprem O-282 Auflage 3)
  const am = (bis) => mod.lizenzBody({ paket: 'team', plaetze: '10', standorte: '1', bis }, '2026-12-10');
  assert.equal(am('2026-12-09').fehler, 'pbx.bad.bis');
  assert.equal(am('2026-12-10').ok, true);
});

test('Dialog sendet keinen Stand und keinen Grund (Merkez-Whitelist, O-282 Auflagen 1 und 3)', () => {
  assert.doesNotMatch(quelle, /stand:/);
  assert.doesNotMatch(quelle, /grund/i);
  assert.match(quelle, /Vertretungskonten und abgelaufene Azubi-Konten/);
});

test('datumBerlin gibt das Tagesende-Datum aus Merkez als Berliner Kalendertag zurück', () => {
  // 2027-12-31 23:59:59 Europe/Berlin (Winter, UTC+1) = 22:59:59Z
  assert.equal(mod.datumBerlin(Math.floor(Date.UTC(2027, 11, 31, 22, 59, 59) / 1000)), '2027-12-31');
  // 2027-07-31 23:59:59 Europe/Berlin (Sommer, UTC+2) = 21:59:59Z
  assert.equal(mod.datumBerlin(Math.floor(Date.UTC(2027, 6, 31, 21, 59, 59) / 1000)), '2027-07-31');
  assert.equal(mod.datumBerlin(0), '');
  assert.equal(mod.datumBerlin(null), '');
});

test('boxPraxenZeilen: Praxisname über box_name, gekündigte Boxen zuletzt', () => {
  const kunden = new Map([['tal-see-3', 'Praxis Alpha']]);
  const z = mod.boxPraxenZeilen([
    { name: 'berg-weg-1', status: 'iptal', lizenz: null },
    { name: 'tal-see-3', status: 'aktiv', lizenz: { max_behandler: 10 } },
    { name: 'wald-ufer-2', status: 'aktiv', lizenz: null },
  ], kunden);
  assert.deepEqual(z.map((x) => x.name), ['tal-see-3', 'wald-ufer-2', 'berg-weg-1']);
  assert.equal(z[0].praxis, 'Praxis Alpha');
  assert.equal(z[1].praxis, '');
  assert.deepEqual(mod.boxPraxenZeilen(null, kunden), []);
});

test('Gekündigte Boxen standardmäßig ausgeblendet, Schalter blendet ein; Hinweis bei fehlendem Praxisnamen', () => {
  assert.match(quelle, /let zeigeGekuendigte = false;/);
  assert.match(quelle, /const zeilen = zeigeGekuendigte \? alle : alle\.filter\(\(z\) => z\.status !== 'iptal'\);/);
  assert.match(quelle, /\$\('#pbxIptalToggle', root\)\?\.addEventListener\('click'/);
  for (const k of ['pbx.zeigeIptal', 'pbx.verbergeIptal', 'pbx.ohnePraxis']) {
    assert.equal((quelle.match(new RegExp(`'${k.replace(/\./g, '\\.')}':`, 'g')) || []).length, 3, k);   // de + en + tr
  }
});

test('Schreiben nur als founder über die Cockpit-Lizenzroute, Lesen nur founder/tech', () => {
  assert.equal((quelle.match(/method:\s*'POST'/g) || []).length, 2); // Plätze freigeben + Vertragsende, beide über dieselbe Lizenzroute
  assert.match(quelle, /\/api\/cockpit\/merkez\/boxes\/\$\{encodeURIComponent\(name\)\}\/lizenz`, \{ method: 'POST'/);
  assert.match(quelle, /if \(myRole\(\) !== 'founder' \|\| !boxState\.res\?\.ok\) return;/);
  assert.match(quelle, /const darfLesen = \(\) => \['founder', 'tech'\]\.includes\(myRole\(\)\);/);
  assert.doesNotMatch(quelle, /\.(insert|update|upsert|delete)\(/, 'keine Ops-Tabelle schreiben: Grenze gehört nach Merkez');
  // Prüfung vor dem Senden (keine vermeidbare 400)
  const speichern = quelle.slice(quelle.indexOf("label: t('pbx.save')"));
  assert.ok(speichern.indexOf('lizenzBody(') < speichern.indexOf('cockpitFetch('));
});

test('praxen.js bindet den Abschnitt ein und lädt parallel; Ausnahme-Dialog hat +1', () => {
  assert.match(praxen, /from '\.\/praxen-box\.js\?v=20261221a'/);
  assert.match(praxen, /\$\{renderBoxPraxen\(state\.q\)\}/);
  assert.match(praxen, /bindBoxPraxen\(root, render\)/);
  assert.match(praxen, /Promise\.all\(\[cockpitFetch\('\/api\/cockpit\/praxen'\), ladeBoxPraxen\(\)\]\)/);
  assert.match(praxen, /id="prxXPlus"/);
  // Unbegrenzt + leeres Feld: +1 gesperrt (sonst würde aus „unbegrenzt“ eine Grenze von 1); Basis mindestens die Nutzung.
  assert.match(praxen, /plus\.disabled = grenze == null && feld\.value\.trim\(\) === ''/);
  assert.match(praxen, /if \(!Number\.isFinite\(jetzt\) && grenze == null\) return;/);
  assert.match(praxen, /Math\.max\(grenze, genutzt\)/);
  assert.equal((praxen.match(/'prx\.ex\.plusUnl':/g) || []).length, 3);
  // Lizenzstand ≠ aktiv sichtbar in der Box-Tabelle
  assert.match(quelle, /l\.stand !== 'aktiv'/);
  for (const k of ['pbx.title', 'pbx.edit', 'pbx.ok', 'pbx.weniger', 'pbx.bad.plaetze']) {
    assert.equal((quelle.match(new RegExp(`'${k.replace(/\./g, '\\.')}':`, 'g')) || []).length >= 2, true, k);
  }
});

test('Vertrag beenden: Vorschlag = Ende des nächsten Monats, Body nur gueltig_bis, Vergangenheit abgelehnt', () => {
  assert.equal(mod.vertragsendeVorschlag('2026-12-21'), '2027-01-31');
  assert.equal(mod.vertragsendeVorschlag('2027-01-31'), '2027-02-28');
  assert.equal(mod.vertragsendeVorschlag('2028-01-15'), '2028-02-29');
  assert.deepEqual(mod.vertragsendeBody('2027-01-31', '2026-12-21'), { ok: true, body: { gueltig_bis: '2027-01-31' } });
  assert.equal(mod.vertragsendeBody('2026-12-20', '2026-12-21').fehler, 'pbx.bad.bis');
  assert.equal(mod.vertragsendeBody('', '2026-12-21').fehler, 'pbx.bad.bis');
});

test('Sperren (Missbrauch): Box-Name von Hand, Merkez bekommt weiter IPTAL-<name>', () => {
  const boxes = lies('ops/boxes.js');
  assert.match(boxes, /const expectedPhrase = name;/);
  assert.match(boxes, /merkezIptalBox\(name, `IPTAL-\$\{name\}`\)/);
  const i18n = lies('ops/i18n.js');
  assert.equal((i18n.match(/'box\.btn\.iptal': '(Sperren \(Missbrauch\)|Kilitle \(Kötüye kullanım\)|Block \(abuse\))'/g) || []).length, 3);
});
