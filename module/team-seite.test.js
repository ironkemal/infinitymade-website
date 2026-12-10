import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { anzeigeName, pruefeArbeitszeiten } from './team-ansicht.js';
import { tagesStatus, zeileHtml, verlaufHtml, heuteBerlin, minutenZwischen, nettoMinuten, summenJePerson, berichtCsv, vorhandenHinweis, berichtStandortText } from './team-anwesenheit.js';
import { felderNachWechsel, teilzeitAnspruch } from './anstellung.js';

test('anzeigeName: Inhaber:in zeigt die Person, nicht den Praxisnamen', () => {
  assert.equal(anzeigeName({ role: 'owner', owner_first_name: 'Kim', owner_last_name: 'Muster', business_name: 'Praxis X' }), 'Kim Muster');
  assert.equal(anzeigeName({ role: 'employee', business_name: 'Alex Muster', email: 'a@x.de' }), 'Alex Muster');
  assert.equal(anzeigeName({ role: 'employee', email: 'a@x.de' }), 'a');
});

test('Arbeitszeiten: Ende muss nach Beginn liegen, freie Tage zählen nicht', () => {
  const namen = ['So', 'Mo'];
  const tag = (von, bis, aktiv = true) => [{ day_of_week: 1, start_time: `${von}:00`, end_time: `${bis}:00`, is_active: aktiv }];
  assert.match(pruefeArbeitszeiten(tag('08:00', '07:00'), namen), /^Mo: Das Ende/);
  assert.match(pruefeArbeitszeiten(tag('', '17:00'), namen), /eintragen/);
  assert.equal(pruefeArbeitszeiten(tag('08:00', '17:00'), namen), null);
  assert.equal(pruefeArbeitszeiten(tag('08:00', '07:00', false), namen), null);
});

test('Tagesstatus: ein Knopf, der Start → Ende → Weiter (nach Pause) wechselt', () => {
  assert.equal(tagesStatus(null).aktion, 'check-in');
  assert.equal(tagesStatus({ check_in_at: '2026-12-09T07:00:00Z' }).aktion, 'check-out');
  assert.equal(tagesStatus({ check_in_at: '2026-12-09T07:00:00Z', check_out_at: '2026-12-09T15:00:00Z' }).aktion, 'check-in');
  assert.equal(tagesStatus({ check_in_at: '2026-12-09T07:00:00Z', check_out_at: '2026-12-09T15:00:00Z', pause_minuten: 45 }).zeiten, '08:00 – 16:00 · Pause 45 Min.');
  const weiter = zeileHtml({ eintrag: { check_in_at: '2026-12-09T07:00:00Z', check_out_at: '2026-12-09T15:00:00Z' }, empId: 'x', name: 'A' });
  assert.match(weiter, /data-weiter="1"/);
  assert.match(weiter, />Weiter</);
  assert.match(weiter, /aria-label="Weiterarbeiten für A"/);
  assert.deepEqual([tagesStatus({ status: 'absent' }).aktion, tagesStatus({ status: 'absent' }).text], [null, 'Abwesend']);
  assert.equal(tagesStatus({ check_in_at: '2026-12-09T07:00:00Z' }).zeiten, 'seit 08:00');
});

test('Zeile: Name wird maskiert, Knopf ist beschriftet', () => {
  const html = zeileHtml({ eintrag: null, empId: 'x', name: '<b>"A' });
  assert.ok(!html.includes('<b>'));
  assert.match(html, /aria-label="Arbeitsbeginn für &lt;b&gt;&quot;A"/);
});

test('Zeile: ohne Freigabe des Servers nur Status, kein Knopf', () => {
  const html = zeileHtml({ eintrag: null, empId: 'x', name: 'A', bedienbar: false });
  assert.match(html, /Nicht gestartet/);
  assert.ok(!html.includes('<button'));
});

test('dashboard.html: Teamseite schließt nicht mehr div, als sie öffnet', () => {
  // Ein übriges </div> schloss <main> und schob 19 andere Seiten aus dem Hauptbereich.
  const html = readFileSync(new URL('../dashboard.html', import.meta.url), 'utf8');
  const von = html.indexOf('<section class="panel" id="panel-team">');
  const teil = html.slice(von, html.indexOf('</section>', von)).replace(/<!--[\s\S]*?-->/g, '');
  assert.ok(von > 0);
  assert.equal((teil.match(/<div\b/g) || []).length, (teil.match(/<\/div>/g) || []).length);
});

test('Verlauf: Summe nur aus abgeschlossenen Tagen, Pausen abgezogen, Berliner Tag', () => {
  const html = verlaufHtml([
    { date: '2026-12-09', check_in_at: '2026-12-09T07:00:00Z', check_out_at: '2026-12-09T15:30:00Z', status: 'present', pause_minuten: 30 },
    { date: '2026-12-08', check_in_at: '2026-12-08T07:00:00Z', status: 'incomplete' },
  ]);
  assert.match(html, /2 Einträge · 8 Std\. 00 Min\. Arbeitszeit/);
  assert.match(html, /30 Min\./);
  assert.ok(!html.includes('Korrigieren'));
  assert.match(verlaufHtml([{ date: '2026-12-09', status: 'present', note: '[Korrektur 10.12.2026: vorher …; Grund: <x>]' }], { korrigierbar: true }), /data-datum="2026-12-09">Korrigieren<.*korrigiert|korrigiert[\s\S]*Korrigieren/);
  assert.ok(!verlaufHtml([{ date: '2026-12-09', status: 'present', note: 'Grund: <x>' }]).includes('<x>'));
  assert.match(verlaufHtml([]), /Keine Einträge/);
  assert.equal(heuteBerlin(new Date('2026-12-09T23:30:00Z')), '2026-12-10');
  assert.equal(minutenZwischen(null, null), 0);
});

test('Anstellung: Vollzeit setzt Vorgaben, zurück stellt den gespeicherten Stand her', () => {
  const alt = { beschaeftigung: 'teilzeit', wochenstunden: '20', urlaub: '18' };
  assert.deepEqual(felderNachWechsel('vollzeit', alt, { wochenstunden: '20', urlaub: '18' }), { wochenstunden: '40', urlaub: '30' });
  assert.deepEqual(felderNachWechsel('teilzeit', alt, { wochenstunden: '40', urlaub: '30' }), { wochenstunden: '20', urlaub: '18' });
  assert.deepEqual(felderNachWechsel('teilzeit', { ...alt, beschaeftigung: 'vollzeit' }, { wochenstunden: '40', urlaub: '30' }), { wochenstunden: '40', urlaub: '30' });
  assert.equal(teilzeitAnspruch(3), 18);
  assert.equal(teilzeitAnspruch(6), 30);
});

test('Teambericht: Summe je Person und CSV mit Pause und Formelschutz', () => {
  const zeilen = [
    { name: 'Anna', date: '2026-12-09', check_in_at: '2026-12-09T07:00:00Z', check_out_at: '2026-12-09T15:00:00Z', pause_minuten: 60, status: 'present' },
    { name: 'Anna', date: '2026-12-08', check_in_at: '2026-12-08T07:00:00Z', check_out_at: null, status: 'incomplete' },
    { name: '=Bert', date: '2026-12-09', check_in_at: '2026-12-09T08:00:00Z', check_out_at: '2026-12-09T12:00:00Z', status: 'late' },
  ];
  assert.equal(nettoMinuten(zeilen[0]), 420);
  assert.deepEqual(summenJePerson(zeilen), [{ name: '=Bert', tage: 1, minuten: 240 }, { name: 'Anna', tage: 2, minuten: 420 }]);
  const csv = berichtCsv(zeilen).split('\r\n');
  assert.equal(csv[0], '"Person";"Datum";"Beginn";"Ende";"Pause (Min.)";"Arbeitszeit (Min.)";"Status"');
  assert.equal(csv[1], '"Anna";"2026-12-09";"08:00";"16:00";"60";"420";"Anwesend"');
  assert.equal(csv[3].split(';')[0], `"'=Bert"`);
});

test('Teambericht: gleiche Namen zweier Personen werden nicht zusammengezählt', () => {
  const tag = { date: '2026-12-09', check_in_at: '2026-12-09T07:00:00Z', check_out_at: '2026-12-09T09:00:00Z', status: 'present' };
  const summen = summenJePerson([{ ...tag, name: 'Anna', employee_id: 'a1' }, { ...tag, name: 'Anna', employee_id: 'a2' }, { ...tag, name: 'Anna', employee_id: 'a1' }]);
  assert.deepEqual(summen.map((s) => [s.name, s.tage, s.minuten]).sort((x, y) => x[1] - y[1]), [['Anna', 1, 120], ['Anna', 2, 240]]);
});

test('Teambericht: Standortsatz sagt, ob nur der gewählte Standort oder alle zählen', () => {
  assert.equal(berichtStandortText('Nord', false), 'Nur Standort „Nord“, dazu Tage ohne Standort.');
  assert.equal(berichtStandortText(null, false), 'Nur Standort „aktuell gewählt“, dazu Tage ohne Standort.');
  assert.equal(berichtStandortText('Nord', true), 'Alle Standorte.');
});

test('Teambericht: ohne Häkchen wie bisher mit business_id, mit Häkchen ohne (Quelltext)', () => {
  const quelle = readFileSync(new URL('./team-anwesenheit.js', import.meta.url), 'utf8');
  assert.match(quelle, /if \(biz && !alle\) p\.append\('business_id', biz\)/);
  assert.match(quelle, /standort\.anzahl > 1 && !!deps\.getBusinessId\(\)/);
});

test('Tag nachtragen: vorhandener Eintrag wird mit Zeiten und Pause angezeigt statt blind überschrieben', () => {
  assert.equal(vorhandenHinweis(null), '');
  assert.equal(vorhandenHinweis({ check_in_at: null }), '');
  assert.equal(vorhandenHinweis({ check_in_at: '2026-12-07T07:10:00Z', check_out_at: '2026-12-07T14:40:00Z', pause_minuten: 30 }),
    'Für diesen Tag gibt es schon einen Eintrag (08:10–15:40 · Pause 30 Min.). Speichern korrigiert ihn, der bisherige Stand wird vermerkt.');
  assert.match(vorhandenHinweis({ check_in_at: '2026-12-10T07:00:00Z', check_out_at: null }), /\(08:00–offen\)/);
});

test('attendance.html: nach „Weiterarbeiten“ keine Meldung „Erfolgreich eingecheckt“', () => {
  const js = readFileSync(new URL('../attendance.js', import.meta.url), 'utf8');
  assert.match(js, /data\.fortgesetzt \? '✓ Weiterarbeiten gespeichert\./);
});

test('attendance.html: Verlauf nach Berliner Tag und nach dem Einchecken neu geladen', () => {
  const js = readFileSync(new URL('../attendance.js', import.meta.url), 'utf8');
  const verlauf = js.slice(js.indexOf('async function fetchHistory'), js.indexOf('async function fetchBusinesses'));
  assert.doesNotMatch(verlauf, /new Date\(\)\.toISOString\(\)\.slice\(0, 10\)/);
  assert.match(verlauf, /timeZone: BERLIN_TZ/);
  const einchecken = js.slice(js.indexOf("btnCheckIn.addEventListener('click'"), js.indexOf("btnCheckOut.addEventListener('click'"));
  assert.match(einchecken, /renderHistory\(await fetchHistory\(\)\.catch\(\(\) => \[\]\)\)/);
});
