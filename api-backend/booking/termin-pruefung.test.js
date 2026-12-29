import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { abwesendAm, terminPruefen, terminAlternativen } from './termin-pruefung.js';

const start = Date.parse('2026-11-23T09:00Z'); // Montag, 10 Uhr.
const termin = { empId: 'Chrome1911 A', roomId: 'R1', start, dauer: 25 };
function stand() {
  return { ownerId: 'Chrome1911 Praxis', jetzt: start - 86400000, bis: start + 36*3600000,
    team: [{id: termin.empId}, {id:'Chrome1911 B'}],
    bookings: [], raeume: ['R1','R2'].map(id => ({ id, name:id, plaetze:1, ausstattung:['Liege'] })),
    leistungen: [{raum_ausstattung:['Liege'],required_certificate:'MT'}],
    zertifikate: [termin.empId,'Chrome1911 B'].map(profile_id => ({profile_id,certificate:'MT'})),
    tage: [], abwesenheiten: [], pausen: [], zuordnung: [], plan: [], geschlossen: [],
    zeiten: [1,2].map(day_of_week => ({ user_id:'Chrome1911 Praxis',day_of_week,is_active:true,start_time:'09:00',end_time:'17:00' })) };
}
const buchung = (user_id, room_id) => ({ id:'Chrome1911 Termin', user_id, room_id, status:'confirmed',start_time:new Date(start).toISOString(),end_time:new Date(start+25*60000).toISOString() });
for (const [name, aendern, art] of [
  ['Raum', d=>d.bookings.push(buchung('andere Person','R1')),'roomId'],
  ['Therapeut', d=>d.bookings.push(buchung(termin.empId,'R2')),'empId'],
  ['Urlaub', d=>d.abwesenheiten.push({employee_id:termin.empId,start_date:'2026-11-23',end_date:'2026-11-23'}),'empId'],
  ['Geschlossen', d=>d.tage.push({date:'2026-11-23',type:'closed'}),'startIso'],
  ['Arbeitszeit', d=>d.zeiten[0].start_time='11:00','startIso'],
  ['Qualifikation', d=>d.zertifikate.shift(),'empId'],
]) test('Chrome1911 '+name+': Vorschlag übernehmen und erneut prüfen', () => {
  const d=stand(); aendern(d);
  const { konflikte,vorschlaege }=terminAlternativen(d,termin);
  assert.ok(konflikte.length); assert.ok(vorschlaege.length<=3);
  const v=vorschlaege.find(v=>v[art]); assert.ok(v);
  for(const w of vorschlaege) assert.deepEqual(terminPruefen(d,{...termin,...w,start:w.startIso?Date.parse(w.startIso):start}),[]);
});
test('Chrome1911 eigener Termin, Anschluss und Einzelbelegung im Gruppenraum',()=>{
  const d=stand(), b=buchung(termin.empId,'R1');d.bookings=[b];
  assert.deepEqual(terminPruefen(d,{...termin,id:b.id}),[]);
  assert.deepEqual(terminPruefen(d,{...termin,start:Date.parse(b.end_time)}),[]);
  d.raeume[0].plaetze=2;
  const t={...termin,empId:'Chrome1911 B'};
  assert.ok(terminPruefen(d,t).some(k=>k.sperre));
  d.raeume[0].ausstattung.push('Gruppenraum');
  assert.ok(terminPruefen(d,t).some(k=>k.sperre));
  d.bookings.push({...b,id:'Chrome1911 Teilnehmer',group_parent_id:b.id});
  assert.deepEqual(terminPruefen(d,{...termin,id:b.id}),[]);
});

test('Unveränderte manuelle Altbelegung warnt, neue oder geänderte Raumbelegung sperrt', () => {
  const daten = stand();
  daten.serviceIds = ['haupt', 'zusatz'];
  const alt = { ...buchung(termin.empId, 'R1'), service_id: 'haupt', raum_service_ids: ['zusatz'], room_automatisch: false };
  daten.bookings = [alt, { ...buchung('andere Person', 'R1'), id: 'parallel-r1' }, { ...buchung('andere Person', 'R2'), id: 'parallel-r2' }];
  const edit = { ...termin, id: alt.id };
  const raumKonflikt = (planung, slot) => terminPruefen(planung, slot).find(k => k.grund.startsWith('Raum „'));
  assert.equal(raumKonflikt(daten, edit)?.sperre, false);

  for (const aenderung of [{ id: null }, { empId: 'Chrome1911 B' }, { roomId: 'R2' }, { start: start + 60000 }, { dauer: 30 }]) {
    assert.equal(raumKonflikt(daten, { ...edit, ...aenderung })?.sperre, true);
  }
  for (const serviceIds of [['andere-hauptleistung', 'zusatz'], ['haupt', 'andere-zusatzleistung'], ['haupt']]) {
    assert.equal(raumKonflikt({ ...daten, serviceIds }, edit)?.sperre, true);
  }
  for (const aenderung of [{ room_automatisch: true }, { raum_service_ids: null }, { status: 'cancelled' }]) {
    assert.equal(raumKonflikt({ ...daten, bookings: [{ ...alt, ...aenderung }, ...daten.bookings.slice(1)] }, edit)?.sperre, true);
  }
});

test('Chrome1911 geschlossener Berliner Kalendertag: Bestand bleibt änderbar, neue Zeit gesperrt', () => {
  const d = stand(), b = buchung(termin.empId, 'R1'); d.bookings.push(b);
  d.tage.push({date:'2026-11-23',type:'closed'});
  assert.equal(terminPruefen(d,{...termin,id:b.id}).find(k => k.grund.includes('geschlossen')).sperre, false);
  assert.equal(terminPruefen(d,{...termin,id:b.id,start:start+60000}).find(k => k.grund.includes('geschlossen')).sperre, true);
});

// Pflichtpunkt „Praxis geschlossen" (23.11.2026): Konsistenz aller Quellen, bevor ein Fix geraten wird.
// Quellen: businesses.closed_days (daten.geschlossen, nur mit Standort), custom_days closed/holiday,
// custom_days mit Uhrzeit (Teilschließung). Montag 23.11.2026 = Wochentag 1.
const geschlossenGrund = (/** @type {any} */ d, /** @type {any} */ t = termin) => terminPruefen(d, t).find(k => k.grund === 'Praxis geschlossen.');
test('geschlossen: Wochentag aus closed_days sperrt neue Termine, andere Wochentage nicht', () => {
  const d = stand(); d.geschlossen = [1];
  assert.equal(geschlossenGrund(d)?.sperre, true);
  d.geschlossen = [0, 6];
  assert.equal(geschlossenGrund(d), undefined);
});
test('geschlossen: Feiertag (holiday) wirkt wie closed', () => {
  const d = stand(); d.tage.push({ date: '2026-11-23', type: 'holiday' });
  assert.equal(geschlossenGrund(d)?.sperre, true);
});
test('geschlossen: Teilschließung mit Uhrzeit trifft nur überlappende Termine', () => {
  const d = stand(); d.tage.push({ date: '2026-11-23', type: 'closed', start_time: '09:30:00', end_time: '11:00:00' });
  assert.equal(geschlossenGrund(d)?.sperre, true, '10:00–10:25 liegt in 09:30–11:00');
  assert.equal(geschlossenGrund(d, { ...termin, start: Date.parse('2026-11-23T10:30Z') }), undefined, '11:30 liegt danach');
});
test('geschlossen: ohne Standort (Einzelpraxis) liefert die Planung keine Schließtage — closed_days greift dann nicht', () => {
  const d = stand(); d.geschlossen = [];
  assert.equal(geschlossenGrund(d), undefined);
});

test('abwesendAm: eintägiger Ausfall als ISO-Zeitstempel (Winter/Sommer) und ungültige Werte', () => {
  const winter = [{ employee_id: 'e1', start_date: '2026-12-01T00:00:00Z', end_date: '2026-12-01T00:00:00Z' }];
  assert.equal(abwesendAm(winter, '2026-12-01'), true);
  assert.equal(abwesendAm(winter, '2026-11-30'), false);
  assert.equal(abwesendAm(winter, '2026-12-02'), false);

  const sommer = [{ employee_id: 'e1', start_date: '2026-07-15T00:00:00Z', end_date: '2026-07-15T23:59:59+02:00' }];
  assert.equal(abwesendAm(sommer, '2026-07-15'), true);
  assert.equal(abwesendAm(sommer, '2026-07-14'), false);
  assert.equal(abwesendAm(sommer, '2026-07-16'), false);

  const defekt = [{ employee_id: 'e1', start_date: 'ungueltig', end_date: '2026-12-01T00:00:00Z' }];
  assert.equal(abwesendAm(defekt, '2026-12-01'), false);
});

test('Serienvorschlag in server.js prüft time_offs ausschließlich über abwesendAm() (kein roher Stringvergleich)', () => {
  const serverSrc = fs.readFileSync(new URL('../server.js', import.meta.url), 'utf8');
  assert.match(serverSrc, /abwesendAm\(timeOffsByEmp\.get\(emp\.id\)/);
  assert.doesNotMatch(serverSrc, /t\.start_date\s*<=\s*dateStr/);
});

// Befund B4 (01.12.2026): Der Ersatztermin erschien als „2026-12-01 · 09:00“. Anzeige deutsch,
// der übernommene Wert (startIso) bleibt ISO/UTC unverändert.
test('B4 Zeitvorschlag: Beschriftung im deutschen Datumsformat, startIso unverändert', () => {
  const d = stand(); d.zeiten[0].start_time = '11:00';
  const v = terminAlternativen(d, termin).vorschlaege.find((x) => x.startIso);
  assert.ok(v);
  assert.match(v.label, /^\d{2}\.\d{2}\.\d{4} · \d{2}:\d{2}$/);
  assert.equal(v.label, '23.11.2026 · 11:00');
  assert.equal(v.startIso, '2026-11-23T10:00:00.000Z');
});

test('Reservierter Termin belegt die Person wie ein zugesagter, erledigte und abgesagte nicht', () => {
  const belegt = status => {
    const d = stand(); d.bookings.push({ ...buchung(termin.empId, 'R2'), status });
    return terminPruefen(d, termin).some(k => k.sperre && k.grund.startsWith('Therapeut:in ist um'));
  };
  assert.deepEqual(['confirmed', 'pending', 'cancelled', 'no_show'].map(belegt), [true, true, false, false]);
});

test('Serienvorschläge laden zugesagte und reservierte Termine als belegt', () => {
  const quelle = fs.readFileSync(new URL('../server.js', import.meta.url), 'utf8');
  assert.match(quelle, /from\('bookings'\)\.select\('user_id,start_time,end_time'\)\.in\('user_id', allowedIds\)\.in\('status', \['confirmed', 'pending'\]\)/);
});
