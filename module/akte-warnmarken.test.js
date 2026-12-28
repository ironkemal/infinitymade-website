import test from 'node:test';
import assert from 'node:assert/strict';
import { warnmarkenAusAnamnese, warnmarkenHtml, setzeWarnmarken } from './akte-warnmarken.js';

const row = (felder, mehr = {}) => ({ id: 'A', fachbereich: 'logo', form_version: 2, geprueft_am: 'x', felder: { formularart: 'erwachsen', ...felder }, ...mehr });
const texte = (r) => warnmarkenAusAnamnese(r).map((m) => m.text);

test('Vier Marken aus festen Auswahlfeldern', () => {
  assert.deepEqual(texte(row({ hoerstatus: 'eingeschraenkt', hoerhilfe: 'hoergeraet', schlucken_auffaellig: 'ja' })), ['Hören eingeschränkt', 'Hörhilfe: Hörgerät', 'Schlucken auffällig']);
  assert.deepEqual(texte(row({ formularart: 'kind', hoerhilfe: 'ci', dolmetscher: 'ja' })), ['Hörhilfe: Cochlea-Implantat', 'Dolmetscher nötig']);
});

test('Unauffällig, verneint, unbekannt und leer ergeben keine Marke', () => {
  for (const f of [{}, { hoerstatus: 'unauffaellig', hoerhilfe: 'keine', schlucken_auffaellig: 'nein' }, { hoerstatus: 'unbekannt' }, { formularart: 'kind', dolmetscher: 'nein' }]) assert.deepEqual(texte(row(f)), []);
  assert.deepEqual(warnmarkenAusAnamnese(null), []);
});

test('Freitext und Notizen ergeben nie eine Marke (Abnahmefall 12)', () => {
  const t = 'Aspirationsgefahr, Schlucken auffällig, Hörgerät, Dolmetscher nötig, ja, eingeschraenkt';
  assert.deepEqual(texte(row({ hauptanliegen: t, bemerkungen: t, vorerkrankungen: t, fruehere_therapie_text: t, muttersprache: t }, { notizen: t, hauptbeschwerde: t })), []);
});

test('Ein Feld der anderen Formularart zählt nicht', () => {
  assert.deepEqual(texte(row({ dolmetscher: 'ja' })), []);
  assert.deepEqual(texte(row({ formularart: 'kind', schlucken_auffaellig: 'ja' })), []);
});

test('Fassung 1 der Logo-Anamnese warnt ebenso; andere Fachbereiche nie', () => {
  const alt = { hoerstatus: 'eingeschraenkt', hoergeraet: 'ja', bereiche: ['stimme', 'schlucken'] };
  assert.deepEqual(texte({ fachbereich: 'logo', form_version: 1, felder: alt }), ['Hören eingeschränkt', 'Hörhilfe: Hörgerät', 'Schlucken auffällig']);
  for (const fachbereich of ['ergo', 'podo', 'physio', undefined]) assert.deepEqual(texte({ fachbereich, felder: { ...alt, formularart: 'erwachsen', schlucken_auffaellig: 'ja' } }), []);
});

test('Die Leiste zeigt Text und Farbe, nennt nie „Aspirationsgefahr" und maskiert HTML', () => {
  const h = warnmarkenHtml({ anamnese: { marken: warnmarkenAusAnamnese(row({ schlucken_auffaellig: 'ja' })) } });
  assert.match(h, /aria-label="Warnhinweise"/); assert.match(h, /class="anam-rozet anam-rozet--orange"[^>]*>Schlucken auffällig</);
  assert.doesNotMatch(h, /Aspiration/i);
  assert.match(warnmarkenHtml({ anamnese: { marken: [{ text: '<b>', stufe: 'orange' }] } }), /&lt;b&gt;/);
  assert.equal(warnmarkenHtml({ anamnese: { marken: [] } }), ''); assert.equal(warnmarkenHtml({}), '');
});

test('Ladefehler ist sichtbar, auch neben Marken einer anderen Quelle', () => {
  const h = warnmarkenHtml({ anamnese: { fehler: true }, befund: { marken: [{ text: 'Befundmarke', stufe: 'rot' }] } });
  assert.match(h, /Warnhinweise konnten nicht geladen werden/); assert.match(h, /anam-rozet--rot[^>]*>Befundmarke/);
});

test('Noch nicht bestätigte Angaben vom Tablet sind gekennzeichnet', () => {
  const h = (geprueft_am) => { const host = { innerHTML: '' }; const r = row({ hoerhilfe: 'ci' }, { geprueft_am }); setzeWarnmarken(host, 'P', 'anamnese', { marken: warnmarkenAusAnamnese(r), ungeprueft: geprueft_am ? null : r.id }); return host.innerHTML; };
  assert.match(h(null), /data-anamnese-pruefen="A"[^>]*>ungeprüft/); assert.doesNotMatch(h('2026-10-01'), /ungeprüft/);
});

test('Mehrere Quellen teilen sich eine Leiste; ein anderer Patient beginnt leer', () => {
  const host = { innerHTML: '' }; const m = (text) => ({ marken: [{ text, stufe: 'orange' }] });
  setzeWarnmarken(host, 'P1', 'befund', m('B')); setzeWarnmarken(host, 'P1', 'anamnese', m('A'));
  assert.ok(host.innerHTML.indexOf('>A<') < host.innerHTML.indexOf('>B<'), 'feste Reihenfolge');
  setzeWarnmarken(host, 'P1', 'anamnese', null); assert.match(host.innerHTML, />B</); assert.doesNotMatch(host.innerHTML, />A</);
  setzeWarnmarken(host, 'P2', 'anamnese', m('C')); assert.doesNotMatch(host.innerHTML, />B</); assert.match(host.innerHTML, />C</);
  assert.doesNotThrow(() => setzeWarnmarken(null, 'P2', 'anamnese', m('C')));
});
