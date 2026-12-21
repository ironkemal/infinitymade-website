import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  AUSFALL_TEXTE,
  renderAusfallAnruflisteHtml,
  renderPruefHinweisBannerHtml,
  merkeAusfallFreigeschaltet,
  istAusfallFreigeschaltet,
} from './ausfall-melden.js';
import { RBAC_MODULES, renderRbacModulZeilen, berechneScopeOverrides } from './mitarbeiter-rechte.js';

test('RBAC_MODULES: enthält ausfall_melden als reine Einzelfreigabe (standardmäßig aus)', () => {
  const eintrag = RBAC_MODULES.find((m) => m.id === 'ausfall_melden');
  assert.ok(eintrag, 'ausfall_melden fehlt in RBAC_MODULES');
  assert.equal(eintrag.einzelfreigabe, true);
});

test('RBAC Speichertest: Einzelfreigabe ausfall_melden bleibt erhalten und ignoriert Gruppen-Default', () => {
  const overrides = berechneScopeOverrides({
    checkedMap: { dashboard: true, calendar: true, ausfall_melden: true },
    groupAccess: { dashboard: true, calendar: true, ausfall_melden: true },
    employeeId: 'emp-1',
    businessId: 'biz-1',
  });
  assert.deepEqual(overrides, [
    { employee_id: 'emp-1', business_id: 'biz-1', module: 'ausfall_melden', has_access: true },
  ]);

  // Wenn nicht angehakt, wird auch bei manipuliertem groupAccess.ausfall_melden=true KEIN Zugriff gewährt
  const ohne = berechneScopeOverrides({
    checkedMap: { dashboard: true, calendar: true, ausfall_melden: false },
    groupAccess: { dashboard: true, calendar: true, ausfall_melden: true },
    employeeId: 'emp-1',
    businessId: 'biz-1',
  });
  assert.deepEqual(ohne, []);

  // Grid-Rendering zeigt Checkbox für ausfall_melden bei Gruppen-Default=true NICHT angehakt
  const html = renderRbacModulZeilen({}, { ausfall_melden: true, calendar: true });
  assert.match(html, /data-perm="calendar" checked/);
  assert.doesNotMatch(html, /data-perm="ausfall_melden" checked/);
});

test('Wortlaut-Audit (legal-de §7 & §9) und Handwerk-Regel 4 (keine Emojis)', () => {
  const src = fs.readFileSync(new URL('./ausfall-melden.js', import.meta.url), 'utf8');
  assert.equal(/\p{Extended_Pictographic}/u.test(src), false, 'Keine Emojis in ausfall-melden.js');
  assert.equal(AUSFALL_TEXTE.titel, 'Abwesenheit eintragen');
  assert.equal(AUSFALL_TEXTE.gesperrt, 'Für Termine gesperrt');
  assert.equal(AUSFALL_TEXTE.pflichtHinweis, 'Ersetzt keine Krankmeldung. Bitte keine Gründe erfassen.');
  assert.equal(AUSFALL_TEXTE.pruefTitel, 'Abwesenheit prüfen');
  assert.equal(AUSFALL_TEXTE.pruefButton, 'Als geprüft markieren');

  const texte = Object.values(AUSFALL_TEXTE).join(' ');
  for (const verboten of ['krankgemeldet', 'Ausfallquote', 'unentschuldigt', 'Fehlzeit', 'genehmigt']) {
    assert.doesNotMatch(texte, new RegExp(verboten, 'i'), `Verbotener Begriff gefunden: ${verboten}`);
  }
});

test('renderAusfallAnruflisteHtml: markiert laufende Termine, escaped XSS, ohne Absage-/Vertretungsbuttons', () => {
  const html = renderAusfallAnruflisteHtml([
    {
      id: 'b1',
      start_time: '2026-12-01T08:00:00Z',
      end_time: '2026-12-01T08:30:00Z',
      patientName: '<script>x</script>Anna',
      telefon: '030 123456',
      leistung: 'KG',
      laufend: true,
    },
  ], { zielName: 'Therapeut <b>1</b>', datum: '2026-12-01' });

  assert.match(html, /Für Termine gesperrt/);
  assert.match(html, /Läuft gerade/);
  assert.match(html, /&lt;script&gt;x&lt;\/script&gt;Anna/);
  assert.match(html, /tel:030123456/);
  assert.doesNotMatch(html, /data-abw-move|data-abw-cancel|Absagen|Übertragen/);
});

test('renderPruefHinweisBannerHtml: zeigt Person, Tag, Melder, Uhrzeit und Prüfknopf (nicht genehmigt)', () => {
  const html = renderPruefHinweisBannerHtml([
    {
      id: 'to-1',
      personName: 'Anna <Test>',
      melderName: 'Empfang 1',
      datum: '2026-12-01',
      gemeldet_am: '2026-12-01T07:35:00Z',
    },
  ]);
  assert.match(html, /Abwesenheit prüfen \(1\)/);
  assert.match(html, /Anna &lt;Test&gt;/);
  assert.match(html, /01\.12\.2026/);
  assert.match(html, /Empfang 1/);
  assert.match(html, /Als geprüft markieren/);
  assert.doesNotMatch(html, /genehmigt/i);
});

test('Rechte-Tab: Einzelrecht ausfall_melden erst anbieten, wenn der Server freigeschaltet meldet', () => {
  merkeAusfallFreigeschaltet(false);
  assert.doesNotMatch(renderRbacModulZeilen({}, {}, { ausfallFrei: istAusfallFreigeschaltet() }), /data-perm="ausfall_melden"/, 'aus: nicht vergebbar');
  // schon vergebenes Recht bleibt sichtbar, damit der Inhaber es entziehen kann
  assert.match(renderRbacModulZeilen({ ausfall_melden: true }, {}), /data-perm="ausfall_melden" checked/);
  merkeAusfallFreigeschaltet('true'); // nur echtes true zählt
  assert.doesNotMatch(renderRbacModulZeilen({}, {}, { ausfallFrei: istAusfallFreigeschaltet() }), /data-perm="ausfall_melden"/);
  merkeAusfallFreigeschaltet(true);
  assert.match(renderRbacModulZeilen({}, {}, { ausfallFrei: istAusfallFreigeschaltet() }), /data-perm="ausfall_melden"/);
  merkeAusfallFreigeschaltet(false);
});

test('Anrufliste nicht ladbar (null): Hinweis statt „keine Termine“, kein Druckknopf', () => {
  const html = renderAusfallAnruflisteHtml(null, { zielName: 'Anna', datum: '2026-12-01' });
  assert.match(html, /konnten nicht geladen werden/);
  assert.match(html, /role="alert"/);
  assert.doesNotMatch(html, /Keine offenen Termine/);
  assert.doesNotMatch(html, /_ausfallPrintBtn/);
  assert.match(renderAusfallAnruflisteHtml([], {}), /Keine offenen Termine/);
});
