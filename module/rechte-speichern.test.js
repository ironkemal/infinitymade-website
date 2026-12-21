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
      zeigeRechteFormular: () => { gezeigt++; }, istAusfallFreigeschaltet: () => false });
    vm.runInContext(quelle, c);
    await c.renderEmpPermGrid('e', 'g');
    assert.equal(el.empPermSaveBtn.disabled, gesperrt);
    assert.equal(gezeigt, gesperrt ? 0 : 1);
  });
}
