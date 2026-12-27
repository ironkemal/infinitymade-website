import test from 'node:test';
import assert from 'node:assert/strict';
import { AKTE_AKTIONEN, akteEintraege, fuehreAkteAktionAus } from './akte-aktionen.js';

function fixture({ role = 'owner', sector = 'podologie' } = {}) {
  const aufrufe = [], fehler = [];
  const kontext = { role, uid: 'U', ownerId: 'O', leadId: 'P', businessId: 'B', sharing: false, sector };
  const rechte = new Set(['calendar', 'verordnungen', 'anamnese', 'notizen', 'fussstatus', 'rechnungen']);
  const reiter = new Set(['notes', 'dokumente', 'rezepte']);
  const deps = { kontext: () => ({ ...kontext }), darfPanel: (r) => rechte.has(r), reiterSichtbar: (r) => reiter.has(r),
    oeffnen: async (...args) => { aufrufe.push(args); }, fehler: () => fehler.push(true) };
  const schluessel = () => { const k = deps.kontext(); return JSON.stringify([k.role, k.uid, k.ownerId, k.leadId, k.businessId, k.sharing, k.sector]); };
  const klick = (art, gesehen = schluessel()) => fuehreAkteAktionAus(AKTE_AKTIONEN.find((a) => a.art === art), gesehen, deps);
  return { deps, kontext, rechte, reiter, aufrufe, fehler, schluessel, klick, arten: () => akteEintraege(deps).map((a) => a.art) };
}

test('Podologie, Inhaber: alle Einträge in fester Reihenfolge', () => {
  assert.deepEqual(fixture().arten(), ['termin', 'verordnung', 'fussbefund', 'anamnese', 'notizen', 'dokument', 'ueberweisung', 'einwilligung', 'rechnung']);
});
for (const sector of ['physiotherapy', 'ergotherapie', 'logopaedie']) test(`${sector}: Dokumentation statt Fußbefund und Sammelnotiz`, () => {
  assert.deepEqual(fixture({ sector }).arten(), ['termin', 'verordnung', 'doku', 'anamnese', 'dokument', 'ueberweisung', 'einwilligung', 'rechnung']);
});
test('Jeder Eintrag bekommt ausschließlich den Patienten der Akte', async () => {
  const f = fixture(); for (const art of f.arten()) await f.klick(art);
  assert.deepEqual(f.aufrufe, f.arten().map((a) => [a, 'P']));
});
test('Fehlende Rechte und verborgene Reiter: keine Einträge', () => {
  const f = fixture({ role: 'employee' }); f.rechte.clear(); f.reiter.clear(); assert.deepEqual(f.arten(), []);
});
test('Angestellte ohne Recht anamnese: weder Anamnese noch Fußbefund; ohne Rechnungsrecht keine Rechnung', () => {
  const f = fixture({ role: 'employee' }); for (const r of ['anamnese', 'fussstatus', 'rechnungen']) f.rechte.delete(r);
  assert.deepEqual(f.arten(), ['termin', 'verordnung', 'dokument', 'ueberweisung', 'einwilligung']);
});
test('Notiz nur für Inhaber, auch wenn das Recht da ist', () => {
  assert.ok(!fixture({ role: 'employee' }).arten().includes('notizen')); assert.ok(fixture().arten().includes('notizen'));
});
test('Panel-Ziele wie switchPanel: Fußbefund über fussstatus, nie über abrechnung', () => {
  const f = fixture(); const gefragt = []; f.deps.darfPanel = (id) => { gefragt.push(id); return true; }; f.arten();
  assert.deepEqual([...new Set(gefragt)].sort(), ['anamnese', 'b2c', 'calendar', 'fussstatus', 'notizen', 'rechnungen', 'verordnungen']);
});
test('E-Mail nur mit Recht Patientenpost', () => {
  const f = fixture({ role: 'employee' }); assert.ok(!f.arten().includes('mail')); f.rechte.add('b2c'); assert.ok(f.arten().includes('mail'));
});
for (const feld of ['role', 'uid', 'ownerId', 'leadId', 'businessId', 'sharing', 'sector']) test(`Klick nach ${feld}-Wechsel öffnet nichts`, async () => {
  const f = fixture(); const gesehen = f.schluessel(); f.kontext[feld] = feld === 'sharing' ? true : 'ANDERS';
  await f.klick('anamnese', gesehen); assert.deepEqual(f.aufrufe, []);
});
test('Rechteentzug nach dem Öffnen des Menüs sperrt den Klick', async () => {
  const f = fixture(); f.rechte.delete('rechnungen'); await f.klick('rechnung'); assert.deepEqual(f.aufrufe, []);
});
test('Unbekannte Rolle, fehlender Patient oder Sitzung: keine Einträge', () => {
  for (const feld of ['role', 'uid', 'ownerId', 'leadId']) { const f = fixture(); f.kontext[feld] = null; assert.deepEqual(f.arten(), []); }
});
test('Doppelklick und parallele Einträge führen zu genau einem Öffner', async () => {
  const f = fixture(); let fertig; f.deps.oeffnen = (...args) => { f.aufrufe.push(args); return new Promise((r) => { fertig = r; }); };
  const lauf = f.klick('anamnese'); await f.klick('anamnese'); await f.klick('termin'); assert.equal(f.aufrufe.length, 1);
  fertig(); await lauf; const zweiter = f.klick('termin'); fertig(); await zweiter; assert.equal(f.aufrufe.length, 2);
});
test('Öffnerfehler: fester Hinweis, danach wieder benutzbar', async () => {
  const f = fixture(); f.deps.oeffnen = async () => { throw new Error('synthetisch'); };
  await f.klick('termin'); await f.klick('termin'); assert.equal(f.fehler.length, 2);
});
test('Defekte Kontext- oder Rechtequelle verweigert', () => {
  const f = fixture(); f.deps.darfPanel = () => { throw new Error('synthetisch'); }; assert.deepEqual(f.arten(), ['dokument', 'ueberweisung', 'einwilligung']);
  f.deps.kontext = () => { throw new Error('synthetisch'); }; assert.deepEqual(f.arten(), []);
});
