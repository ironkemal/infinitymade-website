// Rechte-Reiter: scheitert das Laden, darf „Speichern“ bestehende Sperren nicht überschreiben (guvenlik 21.12.2026).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const s = readFileSync(new URL('../dashboard.js', import.meta.url), 'utf8');
const quelle = s.slice(s.indexOf('async function renderEmpPermGrid'), s.indexOf('async function saveEmpPermissions'));

for (const [name, fehlerIn, gesperrt] of /** @type {[string, string, boolean][]} */ ([['Gruppe', 'group_scopes', true], ['Einzelrechte', 'employee_scope_overrides', true], ['kein Fehler', '', false]])) {
  test(`Ladefehler ${name}: Speichern gesperrt = ${gesperrt}`, async () => {
    /** @type {Record<string, any>} */
    const el = { empPermGrid: { textContent: '' }, empPermSaveBtn: { disabled: false } };
    let gezeigt = 0;
    const from = (/** @type {string} */ t) => { const p = /** @type {any} */ (Promise.resolve(t === fehlerIn ? { data: null, error: { message: 'x' } } : { data: [], error: null })); p.select = () => p; p.eq = () => p; return p; };
    const c = vm.createContext({ document: { getElementById: (/** @type {string} */ id) => el[id] }, supabase: { from }, currentBusiness: { id: 'b' },
      zeigeRechteFormular: () => { gezeigt++; }, istAusfallFreigeschaltet: () => false, getSector: () => 'physiotherapy' });
    vm.runInContext(quelle, c);
    await c.renderEmpPermGrid('e', 'g');
    assert.equal(el.empPermSaveBtn.disabled, gesperrt);
    assert.equal(gezeigt, gesperrt ? 0 : 1);
  });
}

test('Ladefehler der Gruppenzuordnung: Speichern gesperrt, kein Formular „Individuell“', async () => {
  /** @type {Record<string, any>} */
  const el = { empPermGrid: { textContent: '' }, empPermSaveBtn: { disabled: false } };
  let gezeigt = 0;
  const p = /** @type {any} */ (Promise.resolve({ data: [], error: null })); p.select = () => p; p.eq = () => p;
  const c = vm.createContext({ document: { getElementById: (/** @type {string} */ id) => el[id] }, supabase: { from: () => p }, currentBusiness: { id: 'b' },
    zeigeRechteFormular: () => { gezeigt++; }, istAusfallFreigeschaltet: () => false });
  vm.runInContext(quelle, c);
  await c.renderEmpPermGrid('e', null, { message: 'x' });
  assert.equal(el.empPermSaveBtn.disabled, true);
  assert.equal(gezeigt, 0);
  assert.match(s, /renderEmpPermGrid\(empId, assignment\?\.group_id, grpErr \|\| zuErr\)/);
});

test('Speichern: scheitert das Laden der Gruppenrechte, wird nichts geschrieben oder gelöscht', async () => {
  const ab = s.indexOf('async function saveEmpPermissions');
  const speichern = s.slice(ab, s.indexOf('\n}\n', ab) + 2);
  let schreiben = 0; const meldungen = [];
  const from = (/** @type {string} */ t) => {
    const p = /** @type {any} */ (Promise.resolve(t === 'group_scopes' ? { data: null, error: { message: 'x' } } : { data: [], error: null }));
    p.select = () => p; p.eq = () => p; for (const m of ['upsert', 'insert', 'delete']) p[m] = () => { schreiben++; return p; };
    return p;
  };
  const c = vm.createContext({ console: { error() {} }, t: () => 'Fehler', showToast: (/** @type {string} */ m) => meldungen.push(m), supabase: { from }, currentBusiness: { id: 'b' },
    document: { getElementById: () => ({ value: 'g' }), querySelectorAll: () => [] }, berechneScopeOverrides: () => [] });
  vm.runInContext(speichern, c);
  await c.saveEmpPermissions('e');
  assert.equal(schreiben, 0);
  assert.equal(meldungen.length, 1);
});
