/** Ergo-Anamnese E4a: Formularart Kind/Erwachsen, alte Bögen, Warnzeichen, Mandant, KI-Wege, Maskierung. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import * as F from './anamnese-formulare.js';
import { formHtml, rohAusRow, berechneAnamneseFortschritt, merkeAntworten } from './anamnese.js';
import { vorlageFuerNeu, kurzZeilen, vergleicheFassungen, vergleichHtml, alleHtml, mitPraxisWerten } from './anamnese-verlauf.js';
import { ladeFuerTerminkarte, alleZeilen } from './anamnese-beschwerden.js';
import { ladeAlleAktuellen, ladeVersionen, markiereGeprueft, ladeAltrisiken, hatAktuelle } from './anamnese-daten.js';
import { zeichneAnamnese } from './termin-panel.js';
import { validateTaskPayload } from '../api-backend/ai/ki-schema.js';

const ergo = F.FORMULARE.ergo;
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const ids = (art, opt = {}) => F.sichtbareFelder(ergo, { formularart: art }, opt).map((f) => f.id);
const TAG = '2026-12-25';

// ── Formularart ─────────────────────────────────────────────────────────────

test('Alter 6 zeigt Kinderfelder, Alter 70 nicht', () => {
  const kind = F.vorschlagFormularart('2020-05-01', TAG); const alt = F.vorschlagFormularart('1956-05-01', TAG);
  assert.deepEqual([kind, alt], ['kind', 'erwachsen']);
  for (const id of ['sicht_kind', 'einrichtung', 'selbststaendigkeit', 'foerderung', 'familiensprache']) {
    assert.ok(ids(kind).includes(id), id); assert.ok(!ids(alt).includes(id), id);
  }
  for (const id of ['pflegegrad', 'wohnen', 'beruf', 'adl', 'hilfsmittel']) {
    assert.ok(ids(alt).includes(id), id); assert.ok(!ids(kind).includes(id), id);
  }
  assert.equal(F.sichtbareFelder(ergo, { formularart: 'kind' }).find((f) => f.id === 'hauptanliegen').label, 'Anliegen der Eltern');
});

test('18. Geburtstag: am Tag davor Kind, am Tag selbst und danach erwachsen; 29. Februar', () => {
  assert.equal(F.vorschlagFormularart('2008-12-26', TAG), 'kind');
  assert.equal(F.vorschlagFormularart('2008-12-25', TAG), 'erwachsen');
  assert.equal(F.vorschlagFormularart('2008-12-24', TAG), 'erwachsen');
  assert.equal(F.vorschlagFormularart('2008-02-29', '2026-02-28'), 'kind');
  assert.equal(F.vorschlagFormularart('2008-02-29', '2026-03-01'), 'erwachsen');
});

test('Ohne brauchbares Geburtsdatum wird nicht geraten: Auswahl nötig, Speichern gesperrt', () => {
  for (const g of [null, undefined, '', 'unbekannt', '2030-01-01']) assert.equal(F.vorschlagFormularart(g, TAG), null, String(g));
  const { felder } = F.antwortAusForm(ergo, { hauptanliegen: 'x', warnhinweise: ['keine'] });
  const fehler = F.validiere(ergo, felder);
  assert.equal(fehler[0].id, 'formularart');
  const html = formHtml(ergo, { art: null });
  assert.match(html, /name="anf_formularart" value="kind"/); assert.match(html, /Kein Geburtsdatum/);
  assert.doesNotMatch(html, /checked/); assert.doesNotMatch(html, /data-anf-feld="hauptanliegen"/);
});

test('Die gewählte Art wird mitgespeichert; unbekannte Werte nicht', () => {
  for (const art of ['kind', 'erwachsen']) {
    const { felder } = F.antwortAusForm(ergo, { formularart: art, hauptanliegen: 'x', warnhinweise: ['keine'], pflegegrad: '3', sicht_kind: 'y' });
    assert.equal(felder.formularart, art);
    assert.equal('pflegegrad' in felder, art === 'erwachsen'); assert.equal('sicht_kind' in felder, art === 'kind');
    assert.equal(F.baueInsert({ def: ergo, felder, spalten: {} }).form_version, 2);
  }
  assert.equal('formularart' in F.antwortAusForm(ergo, { formularart: 'katze' }).felder, false);
  assert.equal('formularart' in F.antwortAusForm(F.FORMULARE.logo.frueher, { formularart: 'kind' }).felder, false);
});

test('Umschalten der Art: eine Antwort, die es im anderen Bogen nicht gibt, kommt beim Zurückwechseln wieder', () => {
  const kind = F.fuerArt(F.FORMULARE.ergo, 'kind'); const erwachsen = F.fuerArt(F.FORMULARE.ergo, 'erwachsen');
  assert.equal(merkeAntworten(kind, { haendigkeit: null }, { haendigkeit: 'beide' }).haendigkeit, 'beide');
  assert.equal(merkeAntworten(erwachsen, { haendigkeit: null }, { haendigkeit: 'unklar' }).haendigkeit, 'unklar');
  assert.equal(merkeAntworten(kind, { haendigkeit: 'links' }, { haendigkeit: 'beide' }).haendigkeit, 'links', 'neue Antwort gilt');
  assert.equal(merkeAntworten(kind, { haendigkeit: null }, { haendigkeit: 'links' }).haendigkeit, null, 'im Bogen angeboten und geleert');
  assert.deepEqual(merkeAntworten(kind, { sicht_kind: 'neu' }, { sicht_kind: 'alt', therapien: 'bleibt' }), { sicht_kind: 'neu', therapien: 'bleibt' });
});

test('Alter Bogen bleibt in seiner Form: Kinderbogen auch nach dem 18. Geburtstag', () => {
  const row = { form_version: 2, felder: { formularart: 'kind', hauptanliegen: 'Schere', sicht_kind: 'will malen', warnhinweise: ['keine'] } };
  const zeilen = F.anzeigeZeilen(ergo, row);
  assert.ok(zeilen.some((z) => z.label === 'Anliegen der Eltern' && z.text === 'Schere'));
  assert.ok(zeilen.some((z) => z.label === 'Sicht des Kindes')); assert.ok(zeilen.some((z) => z.label === 'Bogen' && z.text === 'Kind'));
  assert.ok(!zeilen.some((z) => z.label === 'Hauptanliegen'));
  // Bestätigung kopiert Art und Fassung unverändert
  const kopie = F.bestaetigungsKopie({ id: 'a', ...row }, { heute: '2040-01-01' });
  assert.equal(kopie.felder.formularart, 'kind'); assert.equal(kopie.form_version, 2);
});

const V1 = { id: 'v1', form_version: 1, version: 1, felder: { hauptanliegen: 'Greifen', vorerkrankungen: 'Rheuma', medikamente: 'MTX', allergien: 'Latex', einschraenkungen: 'Treppe', adl: ['waschen'], hilfsmittel: ['orthese'], hilfsmittel_text: 'Daumen', kognition: 'leicht', bemerkungen: 'ruhig' }, arzt_name: 'Dr. A' };

test('Fassung 1 bleibt vollständig lesbar', () => {
  const texte = Object.fromEntries(F.anzeigeZeilen(ergo, V1).map((z) => [z.label, z.text]));
  assert.deepEqual(texte, { Hauptanliegen: 'Greifen', Vorerkrankungen: 'Rheuma', Medikamente: 'MTX', Allergien: 'Latex', 'Körperliche Einschränkungen': 'Treppe',
    'Alltagsaktivitäten (ADL) mit Einschränkung': 'Waschen / Körperpflege', Hilfsmittel: 'Orthese / Schiene, Daumen', 'Kognition / Orientierung': 'leicht eingeschränkt', Hausarzt: 'Dr. A', Bemerkungen: 'ruhig' });
  assert.deepEqual(alleZeilen(ergo, V1, null), F.anzeigeZeilen(ergo, V1));
  assert.equal(F.defFuerRow(ergo, V1).version, 1); assert.equal(F.defFuerRow(ergo, V1).entwurf, true);
  assert.ok(kurzZeilen(ergo, V1).some((z) => z.label === 'Medikamente' && z.text === 'MTX'));
});

test('Neue Anamnese aus Fassung 1: Gesundheit und Einschränkungen gehen nicht verloren, Anliegen ist leer', () => {
  const kopie = JSON.stringify(V1); const neu = vorlageFuerNeu(ergo, V1);
  assert.equal(neu.felder.hauptanliegen, undefined);
  assert.match(neu.felder.gesundheit, /Rheuma[\s\S]*Medikamente: MTX[\s\S]*Allergien: Latex/);
  assert.match(neu.felder.bemerkungen, /ruhig[\s\S]*Einschränkungen: Treppe/);
  assert.deepEqual(neu.felder.adl, ['waschen']); assert.equal(neu.arzt_name, 'Dr. A');
  assert.equal(JSON.stringify(V1), kopie);
  for (const art of ['kind', 'erwachsen']) assert.match(rohAusRow(F.fuerArt(ergo, art), neu).gesundheit, /Latex/);
});

test('Vergleich alter und neuer Bogen zeigt beide Seiten mit eigenen Beschriftungen', () => {
  const neu = { form_version: 2, version: 2, felder: { formularart: 'erwachsen', hauptanliegen: 'Greifen', gesundheit: 'Rheuma', warnhinweise: ['sturz'] } };
  const d = vergleicheFassungen(ergo, V1, neu);
  assert.ok(d.some((x) => x.label === 'Medikamente' && x.alt === 'MTX' && x.neu === 'nicht erfasst'));
  assert.ok(d.some((x) => x.id === 'gesundheit' && x.neu === 'Rheuma')); assert.ok(!d.some((x) => x.id === 'hauptanliegen'));
});

test('Ergo ist kein Entwurf mehr; Physio, Podologie und die alte Logo-Fassung bleiben in Fassung 1 ohne Formularart', () => {
  assert.equal(ergo.entwurf, false); assert.equal(ergo.version, 2);
  for (const def of [F.FORMULARE.logo.frueher, F.FORMULARE.physio, F.FORMULARE.podo]) { assert.equal(def.version, 1); assert.equal(def.arten, undefined); }
  assert.doesNotMatch(formHtml(F.FORMULARE.logo.frueher), /formularart/);
});

// ── Pflicht, Kontaktdaten, Kiosk ────────────────────────────────────────────

test('Pflicht sind nur Anliegen und Warnhinweise; „Sonstiges" verlangt einen Text', () => {
  for (const art of ['kind', 'erwachsen']) {
    assert.deepEqual(F.validiere(ergo, { formularart: art }).map((f) => f.id), ['hauptanliegen', 'warnhinweise']);
    assert.deepEqual(F.validiere(ergo, { formularart: art, hauptanliegen: 'x', warnhinweise: ['sonstiges'] }).map((f) => f.id), ['warnhinweis_sonstiges']);
  }
});

test('Kontaktdaten und Sorge stehen in keinem Feld (legal-de: nicht in anamnese.felder)', () => {
  const text = JSON.stringify([...ergo.felder].map((f) => [f.id, f.label, f.optionen]));
  assert.doesNotMatch(text, /sorge|telefon|e-?mail|abhol|ansprechperson|vormund|betreuer|krisenkontakt|schweigepflicht/i);
  const alles = ['kind', 'erwachsen'].map((art) => formHtml(ergo, { art })).join('');
  assert.doesNotMatch(alles, /Sorgerecht geprüft|Einwilligung wirksam|eine Unterschrift reicht/i);
  assert.match(formHtml(ergo, { art: 'kind' }), /gemeinsamer Sorge/);
  assert.doesNotMatch(formHtml(ergo, { art: 'erwachsen' }), /gemeinsamer Sorge/);
  assert.doesNotMatch(formHtml(ergo, { art: 'kind', kiosk: true }), /gemeinsamer Sorge/);
});

test('Kinderbogen: freiwillige Abschnitte sind eingeklappt', () => {
  const html = formHtml(ergo, { art: 'kind' });
  assert.equal((html.match(/<details open /g) || []).length, 1);
  assert.match(html, /<details open [^>]*data-gruppe="A"/);
});

test('Kiosk: keine Krisenfrage, keine Infektion, keine Praxisfelder', () => {
  for (const art of ['kind', 'erwachsen']) {
    const html = formHtml(ergo, { art, kiosk: true });
    assert.doesNotMatch(html, /krise|Krisen|infektion|Infektion|Nur für die Praxis/);
    assert.ok(!ids(art, { kiosk: true }).some((id) => ['krise', 'infektion'].includes(id)));
    const { felder } = F.antwortAusForm(ergo, { formularart: art, krise: 'ja', infektion: 'andere' }, { kiosk: true });
    assert.equal('krise' in felder || 'infektion' in felder, false);
  }
  const mit = mitPraxisWerten(ergo, { formularart: 'kind' }, { form_version: 2, felder: { krise: 'ja', infektion: 'andere' } });
  assert.deepEqual([mit.krise, mit.infektion], ['ja', 'andere'], 'gespeicherte Praxiswerte überleben den Kiosk');
});

test('Ohne Behandlerrecht steht die Krisenfrage nicht im Bogen, der gespeicherte Wert bleibt', () => {
  assert.doesNotMatch(formHtml(ergo, { art: 'erwachsen', behandler: false }), /anf_krise/);
  assert.match(formHtml(ergo, { art: 'erwachsen' }), /anf_krise/);
  const mit = mitPraxisWerten(ergo, { formularart: 'kind', infektion: 'nein' }, { form_version: 2, felder: { krise: 'ja', infektion: 'andere' } }, (f) => f.nurBehandler);
  assert.deepEqual([mit.krise, mit.infektion], ['ja', 'nein']);
});

test('Fortschritt zählt nur Felder der gewählten Art', () => {
  const kind = berechneAnamneseFortschritt(ergo, { formularart: 'kind' }, { kiosk: true });
  assert.equal(kind.gesamt, ids('kind', { kiosk: true }).length); assert.equal(kind.pflichtGesamt, 2);
});

// ── Warnzeichen ─────────────────────────────────────────────────────────────

const WARN = { form_version: 2, version: 3, aufnahmedatum: TAG, created_at: `${TAG}T08:00:00Z`, felder: { formularart: 'erwachsen', hauptanliegen: 'x', warnhinweise: ['sturz', 'anfaelle', 'schlucken', 'herz', 'sonstiges'], warnhinweis_sonstiges: 'Stoma', infektion: 'andere', krise: 'ja' } };

test('Akte, Alle Angaben, Vergleich und Druck: Krise nur „Hinweis beachten", Infektion nur „Hygiene"', () => {
  const ohne = { ...WARN, version: 2, felder: { ...WARN.felder, krise: 'unbekannt', infektion: 'nein' } };
  const html = [alleHtml(ergo, WARN, esc), vergleichHtml(ergo, ohne, WARN, esc), ...alleZeilen(ergo, WARN, null).map((z) => `${z.label}: ${z.text}`)].join('\n');
  assert.match(html, /Hinweis beachten/); assert.match(html, /Hygiene/); assert.match(html, /Sturzgefahr/);
  assert.doesNotMatch(html, /krisen|infektion/i);
  assert.equal(F.hatKrisenhinweis(WARN), true); assert.equal(F.hatKrisenhinweis(ohne), false);
  assert.equal(F.hatKrisenhinweis({ felder: { krise: 'ja' } }), true);
});

test('Übersicht nennt keine Warnzeichen', () => {
  for (const art of ['kind', 'erwachsen']) {
    const z = kurzZeilen(ergo, { ...WARN, felder: { ...WARN.felder, formularart: art } });
    assert.ok(z.length <= 7);
    assert.doesNotMatch(JSON.stringify(z), /Sturz|Anf[aä]ll|Schluck|Herz|Stoma|Hygiene|Hinweis|Krise/i);
  }
});

test('Feste Spalten tragen keine Warnzeichen (sie erreichen auch den Empfang)', () => {
  const { spalten } = F.antwortAusForm(ergo, WARN.felder);
  assert.doesNotMatch(JSON.stringify(spalten), /Sturz|Anfall|Stoma|Hygiene|Krise/i);
});

test('Warnzeichen der Karte: Klartext nur für die drei freigegebenen, Rest neutral, keine Wertung', () => {
  assert.deepEqual(F.warnzeichenFuerKarte(WARN.felder), ['Anfälle', 'Sturzgefahr', 'Schluckstörung', 'Hygiene', 'Hinweis beachten', 'Weitere Hinweise in der Akte']);
  assert.deepEqual(F.warnzeichenFuerKarte({ warnhinweise: ['keine'], infektion: 'nein', krise: 'nein' }), []);
  assert.deepEqual(F.warnzeichenFuerKarte(null), []);
});

function karteSb(data) {
  const log = [];
  const k = { select: (s) => { log.push(['select', s]); return k; }, eq: (c, v) => { log.push(['eq', c, v]); return k; }, order: () => k, limit: () => k,
    maybeSingle: async () => {
      // Wie PostgREST: nur die angeforderten Spalten kommen zurück.
      const spalten = log.find((x) => x[0] === 'select')[1].split(',').map((s) => s.trim());
      return { data: Object.fromEntries(spalten.map((s) => { const [alias, weg] = s.includes(':') ? s.split(':') : [s, s]; const j = weg.match(/^felder->>?(\w+)$/); return [alias, (j ? data.felder[j[1]] : data[weg]) ?? null]; })), error: null };
    } };
  return { from: (t) => { log.push(['from', t]); return k; }, log };
}
const ZEILE = { ...WARN, owner_id: 'O1', hauptbeschwerde: 'Greifen', vorerkrankungen: 'Epilepsie', notizen: 'intern', arzt_name: 'Dr. A', geprueft_am: null };

test('Terminkarte: Empfang ohne ist_behandler bekommt weder Warnzeichen noch Klinisches — schon in der Abfrage', async () => {
  const sb = karteSb(ZEILE);
  const { data } = await ladeFuerTerminkarte(sb, 'P1', 'ergo', { ownerId: 'O1', behandler: false });
  const wahl = sb.log.find((x) => x[0] === 'select')[1];
  assert.doesNotMatch(wahl, /felder|vorerkrankungen|hauptbeschwerde|medikamente|notizen/);
  assert.doesNotMatch(JSON.stringify(data), /sturz|anf|epilepsie|krise|hygiene|warn/i);
  assert.equal(data.arzt_name, 'Dr. A');
  assert.ok(sb.log.some((x) => x[1] === 'owner_id' && x[2] === 'O1'));
  const ohneArzt = await ladeFuerTerminkarte(karteSb({ ...ZEILE, arzt_name: null }), 'P1', 'ergo', { ownerId: 'O1' });
  assert.equal(ohneArzt.data, null, 'ohne Angabe keine leere Karte; ohne Angabe zum Recht gilt „nein"');
});

test('Terminkarte: Behandelnde bekommen Warnzeichen, aber nie den Krisen-Klartext oder das Freitextfeld', async () => {
  const sb = karteSb(ZEILE);
  const { data } = await ladeFuerTerminkarte(sb, 'P1', 'ergo', { ownerId: 'O1', behandler: true });
  assert.ok(data.warnzeichen.includes('Hinweis beachten') && data.warnzeichen.includes('Sturzgefahr'));
  assert.equal(data.warnzeichenUngeprueft, true);
  assert.equal('krise' in data || 'infektion' in data || 'warnhinweise' in data, false);
  assert.doesNotMatch(sb.log.find((x) => x[0] === 'select')[1], /sonstiges|select \*/);
  assert.equal(data.hauptbeschwerde, 'Greifen');
});

test('Terminkarte: Logo und Podologie fragen dieselben Spalten wie bisher ab', async () => {
  for (const fb of ['logo', 'podo']) {
    const sb = karteSb(ZEILE); await ladeFuerTerminkarte(sb, 'P1', fb, { ownerId: 'O1', behandler: true });
    assert.equal(sb.log.find((x) => x[0] === 'select')[1], 'owner_id,hauptbeschwerde,diagnose,schmerz_skala,schmerz_art,medikamente,allergien,vorerkrankungen,arzt_name,besondere_wuensche,notizen,created_at');
  }
});

test('darfWarnzeichen: Inhaber und ist_behandler=true, sonst niemand', () => {
  assert.equal(F.darfWarnzeichen({ role: 'owner', ist_behandler: false }), true);
  assert.equal(F.darfWarnzeichen({ role: 'employee', ist_behandler: true }), true);
  for (const p of [{ role: 'employee', ist_behandler: false }, { role: 'employee' }, { role: 'employee', ist_behandler: null }, null, undefined]) assert.equal(F.darfWarnzeichen(p), false);
});

test('Terminkarte zeichnet Warnzeichen maskiert und ohne Tooltip', () => {
  const karte = { hidden: true }; const inhalt = { innerHTML: '' };
  zeichneAnamnese(karte, inhalt, null, { warnzeichen: ['Sturzgefahr', '<img src=x>'], warnzeichenUngeprueft: true, created_at: WARN.created_at });
  assert.equal(karte.hidden, false);
  assert.match(inhalt.innerHTML, /Warnzeichen[\s\S]*Sturzgefahr/); assert.match(inhalt.innerHTML, /ungeprüft/);
  assert.doesNotMatch(inhalt.innerHTML, /title=|<img/);
  zeichneAnamnese(karte, inhalt, null, { hauptbeschwerde: 'x', created_at: WARN.created_at });
  assert.doesNotMatch(inhalt.innerHTML, /Warnzeichen/);
});

// ── Mandant, KI, Maskierung, Grenzen ────────────────────────────────────────

test('Mandant: jede Abfrage filtert owner_id', async () => {
  const lauf = async (fn) => {
    const log = []; const antwort = { data: [], error: null };
    const k = new Proxy({}, { get: (_, p) => (p === 'then' ? (ok) => ok(antwort) : p === 'maybeSingle' ? async () => ({ data: null, error: null }) : (...a) => { log.push([p, ...a]); return k; }) });
    await fn({ from: () => k }); return log.some((x) => x[0] === 'eq' && x[1] === 'owner_id' && x[2] === 'O1');
  };
  assert.ok(await lauf((sb) => ladeAlleAktuellen(sb, 'P', 'O1')), 'ladeAlleAktuellen');
  assert.ok(await lauf((sb) => ladeVersionen(sb, 'P', 'ergo', 'O1')), 'ladeVersionen');
  assert.ok(await lauf((sb) => hatAktuelle(sb, 'P', 'ergo', 'O1')), 'hatAktuelle');
  assert.ok(await lauf((sb) => markiereGeprueft(sb, 'A', 'U', 'O1')), 'markiereGeprueft');
  assert.ok(await lauf((sb) => ladeAltrisiken(sb, 'P', 'O1')), 'ladeAltrisiken');
  const quelle = readFileSync(new URL('./anamnese.js', import.meta.url), 'utf8');
  for (const [name, args] of [['ladeAlleAktuellen', 3], ['ladeVersionen', 4], ['markiereGeprueft', 4], ['ladeAltrisiken', 3], ['ladeAktuelle', 4]]) {
    const rufe = [...quelle.matchAll(new RegExp(`${name}\\(d\\.supabase, ([^\\n]*)`, 'g'))];
    assert.ok(rufe.length, name);
    for (const r of rufe) assert.match(r[1], /getOwnerId\(\)|ownerId|owner_id/, `${name}/${args}`);
  }
  assert.match(readFileSync(new URL('../dashboard.js', import.meta.url), 'utf8'), /ladeFuerTerminkarte\(supabase, leadId, [^\n]*ownerId[^\n]*darfWarnzeichen\(currentProfile\)/);
});

test('KI: kein Weg zur KI liest Anamnese oder Krisenfeld, das Schema lehnt sie ab', () => {
  const lies = (dir) => readdirSync(new URL(dir, import.meta.url), { recursive: true }).map(String)
    .filter((n) => !n.includes('node_modules') && /\.m?js$/.test(n) && !/\.test\.m?js$/.test(n)).map((n) => [n, readFileSync(new URL(dir + n, import.meta.url), 'utf8')]);
  const backend = lies('../api-backend/ai/'); assert.ok(backend.length > 10);
  for (const [n, t] of backend) assert.doesNotMatch(t, /anamnese|krise\b|warnhinweis/i, `api-backend/ai/${n}`);
  const kiModule = lies('./').filter(([, t]) => /ki-client\.js|\/ai\/|ki-gateway/.test(t));
  assert.ok(kiModule.length > 5, 'Suche muss die KI-Module finden');
  for (const [n, t] of kiModule) assert.doesNotMatch(t, /from\('anamnese'\)|anamnese-(daten|formulare|verlauf|beschwerden)\.js|felder\.krise|warnzeichen/i, `module/${n}`);
  const server = lies('../api-backend/').filter(([, t]) => /ki-gateway/.test(t));
  assert.ok(server.length > 1);
  for (const [n, t] of server) assert.doesNotMatch(t, /anamnese|\bkrise\b|warnhinweis/i, `api-backend/${n}`);

  const frei = { mode: 'pilot', allowFreeText: true };
  const gueltig = { aktion: 'schreiben', anweisung: 'Termin bestätigen' };
  assert.equal(validateTaskPayload('mail-assist', gueltig, frei), true, 'ohne Anamnesefeld geht der Auftrag durch');
  for (const task of ['b2c-draft', 'b2b-draft', 'mail-assist', 'appointment-confirm-draft', 'series-scheduler', 'rezept-normalize', 'transkribieren']) {
    for (const feld of ['krise', 'warnhinweise', 'felder', 'anamnese']) {
      assert.throws(() => validateTaskPayload(task, { ...(task === 'mail-assist' ? gueltig : {}), [feld]: 'ja' }, frei), new RegExp(`Unbekannte Eigenschaft im Payload: ${feld}`), `${task}/${feld}`);
    }
  }
});

test('Alle Freitexte sind maskiert', () => {
  const boese = '"><img src=x onerror=alert(1)>';
  for (const art of ['kind', 'erwachsen']) {
    const felder = { formularart: art, warnhinweise: ['sonstiges'] };
    for (const f of F.fuerArt(ergo, art).felder) { if (['text', 'langtext'].includes(f.typ)) felder[f.id] = boese; if (f.text) { felder[f.id] = ['x']; felder[`${f.id}_text`] = boese; } }
    const row = { ...WARN, felder, arzt_name: boese, arzt_nummer: boese };
    assert.doesNotMatch([alleHtml(ergo, row, esc), vergleichHtml(ergo, row, { ...WARN, version: 9 }, esc)].join(''), /<img/);
    const kiosk = F.antwortAusForm(ergo, felder, { kiosk: true });
    assert.equal(kiosk.felder.warnhinweis_sonstiges, boese, 'Text bleibt unverändert, maskiert wird bei der Ausgabe');
  }
});

test('Keine Einstufung, keine Testinhalte in den Feldern', () => {
  assert.doesNotMatch(JSON.stringify(ergo.felder), /score|punkte|risikostufe|empfehlung|therapievorschlag/i);
});

test('Ergo-Bogen: jedes Eingabefeld ist beschriftet', () => {
  for (const art of ['kind', 'erwachsen']) {
    const html = formHtml(ergo, { art });
    for (const [, id] of html.matchAll(/<(?:input type="(?:text|date|number)"|textarea|select)[^>]*? id="(anf_[a-z_]+)"/g)) {
      assert.ok(html.includes(`for="${id}"`) || new RegExp(`id="${id}"[^>]*aria-label=`).test(html), id);
    }
    assert.match(html, /role="group" aria-labelledby="anf_warnhinweise_titel"/);
  }
});
