import { test } from 'node:test';
import assert from 'node:assert/strict';
import { paketAboModell, paketAboHtml, lizenzBanner, datumDe, datumZeitDe, aktualisierenMeldung, mountPaketAbo, KUNDENBEREICH_URL } from './paket-abo.js';

const lizenz = (o = {}) => ({ vorhanden: true, paket: 'praxis', max_behandler: 3, max_standorte: 1, gueltig_bis: 1_830_000_000, pruefen_bis: 1_800_000_000, geprueft_am: 1_799_000_000, modus: 'voll', hinweis: null, uhr_unplausibel: false, ...o });
const ent = (o = {}) => ({ quelle: 'lizenz', paket: 'praxis', modus: 'voll', nutzung: { mitarbeiter: 2, behandler: 2, standorte: 1 }, lizenz: lizenz(), ...o });

test('datum: deutsches Format in Berliner Zeit, ungültig -> Strich/noch nie', () => {
  assert.equal(datumDe(1_830_000_000), '28.12.2027');
  assert.equal(datumDe(0), '—');
  assert.equal(datumDe(null), '—');
  assert.match(datumZeitDe(1_799_000_000), /\d{2}\.\d{2}\.\d{4}, \d{2}:\d{2} Uhr|\d{2}\.\d{2}\.\d{4} \d{2}:\d{2} Uhr/);
  assert.equal(datumZeitDe(null), 'noch nie');
});

test('Modell: Paketname, x von y, voll', () => {
  const m = paketAboModell(ent());
  assert.equal(m.paket, 'Praxis');
  assert.deepEqual(m.behandler, { genutzt: 2, max: 3 });
  assert.equal(m.voll, false);
  assert.equal(paketAboModell(ent({ nutzung: { behandler: 3, standorte: 1 } })).voll, true);
  assert.equal(paketAboModell(ent({ nutzung: { behandler: 5, standorte: 1 } })).voll, true, 'ueber der Grenze (Bestand) bleibt voll');
});

test('Modell: SaaS-Antwort zeigt nichts; Box ohne Lizenz zeigt Hinweis ohne Begrenzung', () => {
  assert.equal(paketAboModell({ quelle: 'plan', nutzung: {} }).zeigen, false);
  assert.equal(paketAboHtml(paketAboModell({ quelle: 'plan', nutzung: {} }), { istInhaber: true }), '');
  const keine = paketAboModell({ quelle: 'ohne_lizenz', nutzung: { behandler: 2 }, lizenz: null });
  assert.equal(keine.lizenzVorhanden, false);
  const html = paketAboHtml(keine, { istInhaber: true });
  assert.match(html, /keine Lizenz hinterlegt/);
  assert.match(html, /ohne Begrenzung/);
  assert.ok(!html.includes('lizenzAktualisierenBtn'), 'ohne Pruefer kein Knopf');
});

test('HTML: Werte, Fortschrittsbalken, Knopf nur für Inhaber:in', () => {
  const m = paketAboModell(ent());
  const inhaber = paketAboHtml(m, { istInhaber: true });
  assert.match(inhaber, /Praxis/);
  assert.match(inhaber, /2 von 3/);
  assert.match(inhaber, /1 von 1/);
  assert.match(inhaber, /28\.12\.2027/);
  assert.match(inhaber, /width:67%/);
  assert.match(inhaber, /lizenzAktualisierenBtn/);
  assert.ok(!paketAboHtml(m, { istInhaber: false }).includes('lizenzAktualisierenBtn'));
  assert.match(inhaber, /Empfang und Verwaltung zählen nicht/);
  assert.match(inhaber, /les- und exportierbar/);
});

test('HTML: Lizenz vorhanden, Pruefer ohne Datei -> Knopf trotzdem moeglich', () => {
  const m = paketAboModell(ent({ quelle: 'ohne_lizenz', lizenz: { vorhanden: false } }));
  assert.equal(m.lizenzVorhanden, false);
  assert.ok(paketAboHtml(m, { istInhaber: true }).includes('lizenzAktualisierenBtn'));
});

test('HTML: volle Belegung; der Hinweis steht nur im Banner, nicht doppelt in der Karte', () => {
  const m = paketAboModell(ent({ nutzung: { behandler: 3, standorte: 1 }, lizenz: lizenz({ hinweis: { stufe: 'rot', text: 'Achtung <b>x</b>' } }) }));
  const html = paketAboHtml(m, { istInhaber: true });
  assert.ok(!html.includes('Achtung'));
  assert.match(html, /Alle Plätze Ihres Pakets sind belegt/);
  assert.match(html, /var\(--warning/);
});

test('Banner: nur Inhaber:in und nur mit Hinweis; gelb/rot Klassen', () => {
  const gelb = ent({ lizenz: lizenz({ hinweis: { stufe: 'gelb', text: 'Bitte prüfen' } }) });
  assert.equal(lizenzBanner(gelb, { istInhaber: false }), null);
  assert.equal(lizenzBanner(ent(), { istInhaber: true }), null);
  assert.equal(lizenzBanner({ quelle: 'plan' }, { istInhaber: true }), null);
  assert.match(lizenzBanner(gelb, { istInhaber: true }).klasse, /trial/);
  const rot = ent({ lizenz: lizenz({ hinweis: { stufe: 'rot', text: '<i>x</i>' } }) });
  const b = lizenzBanner(rot, { istInhaber: true });
  assert.match(b.klasse, /pastdue/);
  assert.ok(!b.html.includes('<i>'));
});

test('aktualisierenMeldung', () => {
  assert.equal(aktualisierenMeldung(null, true), 'Lizenz aktualisiert.');
  assert.equal(aktualisierenMeldung({ error: 'Nicht erreichbar' }, false), 'Nicht erreichbar');
  assert.match(aktualisierenMeldung(null, false), /nicht aktualisiert/);
});

/** Minimales DOM: nur was mountPaketAbo braucht. */
function fakeDoc() {
  const knopf = { disabled: false, handler: null, addEventListener(_t, h) { this.handler = h; } };
  const meldung = { textContent: '' };
  const box = { hidden: true, _html: '', set innerHTML(v) { this._html = v; }, get innerHTML() { return this._html; }, querySelector(sel) { return sel === '#lizenzAktualisierenBtn' && this._html.includes('lizenzAktualisierenBtn') ? knopf : sel === '#lizenzAktualisierenMeldung' ? meldung : null; } };
  const banner = { hidden: true, className: '', innerHTML: '' };
  return { doc: { getElementById: (id) => ({ paketAboLizenz: box, 'lizenz-banner': banner })[id] || null }, box, banner, knopf, meldung };
}

test('mount: SaaS tut nichts; Box zeichnet Ansicht und Banner', () => {
  const f = fakeDoc();
  mountPaketAbo({ istKutu: false, getEnt: () => ent(), istInhaber: () => true, apiBase: '/api', getToken: async () => 't', neuLaden: async () => {}, doc: f.doc });
  assert.equal(f.box.hidden, true);
  const mit = ent({ lizenz: lizenz({ hinweis: { stufe: 'gelb', text: 'Hinweis' } }) });
  mountPaketAbo({ istKutu: true, getEnt: () => mit, istInhaber: () => true, apiBase: '/api', getToken: async () => 't', neuLaden: async () => {}, doc: f.doc });
  assert.equal(f.box.hidden, false);
  assert.match(f.box.innerHTML, /2 von 3/);
  assert.equal(f.banner.hidden, false);
  assert.match(f.banner.className, /trial/);
});

test('mount: Aktualisieren-Knopf ruft den Server, lädt neu und meldet', async () => {
  const f = fakeDoc();
  let neu = 0; const aufrufe = [];
  const fetchImpl = async (url, opt) => { aufrufe.push([url, opt.method, opt.headers.Authorization]); return { ok: true, json: async () => ({ ok: true }) }; };
  mountPaketAbo({ istKutu: true, getEnt: () => ent(), istInhaber: () => true, apiBase: '/api', getToken: async () => 'tok', neuLaden: async () => { neu++; }, doc: f.doc, fetchImpl });
  await f.knopf.handler();
  assert.deepEqual(aufrufe, [['/api/lizenz/aktualisieren', 'POST', 'Bearer tok']]);
  assert.equal(neu, 1);
  assert.equal(f.meldung.textContent, 'Lizenz aktualisiert.');
});

test('mount: Serverfehler zeigt Klartext, kein neu Laden; Netzfehler fängt', async () => {
  const f = fakeDoc(); let neu = 0;
  const fehler = async () => ({ ok: false, json: async () => ({ error: 'Der Lizenzdienst ist derzeit nicht erreichbar.' }) });
  mountPaketAbo({ istKutu: true, getEnt: () => ent(), istInhaber: () => true, apiBase: '/api', getToken: async () => 't', neuLaden: async () => { neu++; }, doc: f.doc, fetchImpl: fehler });
  await f.knopf.handler();
  assert.equal(neu, 0);
  assert.match(f.meldung.textContent, /nicht erreichbar/);
  const f2 = fakeDoc();
  mountPaketAbo({ istKutu: true, getEnt: () => ent(), istInhaber: () => true, apiBase: '/api', getToken: async () => 't', neuLaden: async () => {}, doc: f2.doc, fetchImpl: async () => { throw new Error('x'); } });
  await f2.knopf.handler();
  assert.match(f2.meldung.textContent, /nicht erreichbar/);
  assert.equal(f2.knopf.disabled, false);
});

// 09.12.2026: der Aufruf stand seit cdfbf5bd hinter einem Zeilenkommentar — Ansicht und Banner blieben auf jeder Box leer.
test('dashboard.js ruft mountPaketAbo wirklich auf (nicht auskommentiert)', async () => {
  const { readFile } = await import('node:fs/promises');
  const zeilen = (await readFile(new URL('../dashboard.js', import.meta.url), 'utf8')).split('\n').filter(z => z.includes('mountPaketAbo({'));
  assert.equal(zeilen.length, 1);
  assert.doesNotMatch(zeilen[0].slice(0, zeilen[0].indexOf('mountPaketAbo({')), /\/\//);
});

test('ohne Lizenz mit vorläufiger Grenze: kein „ohne Begrenzung", sondern der Hinweis des Servers', () => {
  const html = paketAboHtml(paketAboModell(ent({ quelle: 'ohne_lizenz', lizenz: lizenz({ vorhanden: false, hinweis: { stufe: 'gelb', text: 'Noch nicht abgerufen. Keine weiteren Behandler:innen.' } }) })), { istInhaber: true });
  assert.match(html, /Noch nicht abgerufen/);
  assert.doesNotMatch(html, /ohne Begrenzung/);
});

test('Vertretung: Knopf nur für Inhaber:in und nur wenn möglich; aktiv zeigt das Ende', () => {
  const v = (o = {}) => ({ aktiv: false, bis: null, genutzt: 0, je_jahr: 2, moeglich: true, ...o });
  const html = (vertretung, istInhaber = true) => paketAboHtml(paketAboModell(ent({ vertretung })), { istInhaber });
  assert.match(html(v()), /id="vertretungBtn"/);
  assert.doesNotMatch(html(v(), false), /id="vertretungBtn"/);
  assert.doesNotMatch(html(v({ moeglich: false, genutzt: 2 })), /id="vertretungBtn"/);
  assert.match(html(v({ aktiv: true, bis: '2027-05-20T10:00:00Z', moeglich: false })), /Aktiv bis 20\.05\.2027/);
  assert.doesNotMatch(html(null), /Vertretung/);
});

test('ohne Lizenz mit vorläufiger Grenze: zeigt die eingefrorene Behandler-Zahl', () => {
  const html = paketAboHtml(paketAboModell(ent({ quelle: 'ohne_lizenz', nutzung: { behandler: 3, standorte: 1 }, lizenz: lizenz({ vorhanden: false, hinweis: { stufe: 'gelb', text: 'x' } }) })), { istInhaber: true });
  assert.match(html, /3 \(vorläufig eingefroren\)/);
});

test('Kundenbereich: Link nur in der Box und nur für Inhaber:in, auch ohne Lizenzblock, ohne Praxisdaten', () => {
  const lauf = (o) => {
    const f = fakeDoc();
    mountPaketAbo({ istKutu: true, getEnt: () => null, istInhaber: () => true, apiBase: '/api', getToken: async () => 't', neuLaden: async () => {}, doc: f.doc, ...o });
    return f.box;
  };
  const inhaber = lauf({});
  assert.ok(inhaber.innerHTML.includes(`href="${KUNDENBEREICH_URL}" target="_blank" rel="noopener noreferrer"`));
  assert.equal(inhaber.hidden, false);
  assert.equal(lauf({ istInhaber: () => false }).innerHTML, '');
  assert.ok(!String(lauf({ istKutu: false }).innerHTML || '').includes('kundenbereich'));
  assert.equal(new URL(KUNDENBEREICH_URL).search, '');
});
