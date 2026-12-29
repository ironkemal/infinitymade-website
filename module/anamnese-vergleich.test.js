// Vergleich mit dem Stand vor S9 (Commit 5110c455): Die neue Logo-Anamnese darf Physio, Ergo und Podologie nicht
// verändern, und Logo Fassung 1 bleibt lesbar wie vorher (§ 630f BGB). Die Prüfsummen wurden mit genau diesem
// Test auf 5110c455 erzeugt. Wer einen Bogen ABSICHTLICH ändert, erzeugt sie mit ANAM_SUMMEN=1 neu und begründet es.
import test, { mock } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import * as F from './anamnese-formulare.js';
import { formHtml, initAnamnese, ladePatientenAnamnese } from './anamnese.js';
import { alleZeilen } from './anamnese-beschwerden.js';
import { kurzZeilen, standHtml, alleHtml, vergleichHtml, vorlageFuerNeu } from './anamnese-verlauf.js';
import { rozetHtml } from './anamnese-rozet.js';
import { readFileSync } from 'node:fs';

// Datumsfelder tragen max="heute". Ohne feste Uhr stimmten die Prüfsummen nur an dem Tag, an dem sie entstanden sind.
mock.timers.enable({ apis: ['Date'], now: new Date('2026-12-28T12:00:00+01:00') });
// Dieselbe Modul-URL wie anamnese.js, sonst hätte der Test eine zweite, leere Instanz.
const { montiereAkteAktionen } = await import(/\.\/akte-aktionen\.js\?v=\w+/.exec(readFileSync(new URL('./anamnese.js', import.meta.url), 'utf8'))[0]);

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const SEKTOR = { physio: 'physiotherapy', ergo: 'ergotherapie', podo: 'podologie', logo: 'logopaedie' };
const basis = (fb, felder, mehr = {}) => ({ id: `${fb}-1`, version: 1, form_version: 1, fachbereich: fb, ist_aktuell: true, quelle: 'praxis', aufnahmedatum: '2026-10-01', created_at: '2026-10-01T09:00:00Z', geprueft_am: null, felder, ...mehr });
const ZEILEN = {
  physio: [basis('physio', {}, { hauptbeschwerde: 'Knie', schmerz_skala: 4, medikamente: 'Erfundin', allergien: 'Latex' }), basis('physio', {}, { hauptbeschwerde: 'Rücken', version: 2 })],
  ergo: [
    basis('ergo', { hauptanliegen: 'Greifen', vorerkrankungen: 'Rheuma', kognition: 'leicht', bemerkungen: 'ruhig' }),
    basis('ergo', { formularart: 'kind', hauptanliegen: 'Schere', sicht_kind: 'malen', warnhinweise: ['keine'] }, { form_version: 2, version: 2 }),
    basis('ergo', { formularart: 'erwachsen', hauptanliegen: 'Greifen', gesundheit: 'Rheuma', krise: 'ja', warnhinweise: ['sturz'] }, { form_version: 2, version: 3 }),
  ],
  podo: [basis('podo', { diabetes: 'typ2', gerinnung: ['ass'], allergien: ['latex'], infektion: 'mrsa' }), basis('podo', { diabetes: 'nein', gerinnung: ['nein'] }, { version: 2 })],
  logo: [
    basis('logo', { hauptanliegen: 'Heiserkeit', medikamente: 'Erfundin', bereiche: ['stimme', 'schlucken'], hoerstatus: 'eingeschraenkt', hoergeraet: 'ja', muttersprache: 'Deutsch', bemerkungen: 'ruhig' }, { arzt_name: 'Dr. Erfunden' }),
    basis('logo', { hauptanliegen: 'Aussprache', bereiche: ['keine'], hoergeraet: 'nein' }, { version: 2 }),
  ],
};
const def1 = (fb) => (fb === 'logo' ? F.defFuerRow(F.FORMULARE.logo, ZEILEN.logo[0]) : F.FORMULARE[fb]);

/** Akte mit einfacher DOM-Attrappe zeichnen. */
async function akte(sektor, rows, { design = 'neu', mehr = {}, fehler = null, knopf = null } = {}) {
  const el = {};
  const neu = () => ({ innerHTML: '', hidden: false, dataset: {}, textContent: '', querySelector: (q) => (q === '[data-anam-anlegen]' ? knopf : null), prepend() {}, insertAdjacentHTML(_, h) { this.innerHTML += h; }, addEventListener() {} });
  const vorher = globalThis.document;
  globalThis.document = { documentElement: { dataset: design === 'neu' ? { design: 'neu' } : {} }, addEventListener() {}, createElement: neu, getElementById: (id) => (['pdAnamContent', 'pdAnamLoading', 'pdRozetHost'].includes(id) ? (el[id] ||= neu()) : null) };
  const kette = (tabelle) => new Proxy({}, { get: (_, p) => {
    if (p === 'then') return (ok) => ok(tabelle === 'anamnese' && fehler ? { data: null, error: { message: 'synthetisch' } } : { data: tabelle === 'anamnese' ? rows : [], error: null });
    if (p === 'maybeSingle' || p === 'single') return async () => ({ data: null, error: null });
    return () => kette(tabelle);
  } });
  try {
    initAnamnese({ supabase: { from: kette }, getOwnerId: () => 'O', getUserId: () => 'U', getSector: () => sektor, getProfile: () => ({ role: 'owner' }), showToast() {}, closeModal() {}, ...mehr });
    await ladePatientenAnamnese('P');
    return el;
  } finally { globalThis.document = vorher; }
}

async function abbild(fb) {
  const def = def1(fb); const voll = F.FORMULARE[fb]; const rows = ZEILEN[fb]; const teile = [];
  const nimm = (name, wert) => teile.push([name, wert]);
  nimm('definition', JSON.stringify(def, (_, v) => (typeof v === 'function' ? String(v) : v)));
  for (const kiosk of [false, true]) for (const art of def.arten ? [null, 'kind', 'erwachsen'] : [null]) nimm(`bogen ${kiosk} ${art}`, formHtml(def, { kiosk, art }));
  for (const r of rows) {
    nimm(`druck ${r.version}`, JSON.stringify(alleZeilen(voll, r, null)));
    nimm(`kurz ${r.version}`, JSON.stringify(kurzZeilen(voll, r)));
    nimm(`stand ${r.version}`, standHtml({ def: voll, row: r, verlauf: rows, ersteller: '', esc }) + alleHtml(voll, r, esc));
    if (fb !== 'logo') {
      nimm(`vorlage ${r.version}`, JSON.stringify(vorlageFuerNeu(voll, r)));
      const el = await akte(SEKTOR[fb], [r]);
      nimm(`akte ${r.version}`, el.pdAnamContent.innerHTML + el.pdRozetHost.innerHTML);
    }
  }
  nimm('vergleich', vergleichHtml(voll, rows[0], rows.at(-1), esc));
  if (fb === 'podo') nimm('rozet', rozetHtml(rows[0], esc));
  if (fb !== 'logo') { const el = await akte(SEKTOR[fb], []); nimm('akte leer', el.pdAnamContent.innerHTML + el.pdRozetHost.innerHTML); }
  return Object.fromEntries(teile.map(([n, w]) => [n, createHash('sha256').update(String(w)).digest('hex').slice(0, 12)]));
}

const SUMMEN = {
  physio: {"definition":"4521ce807718","bogen false null":"89ef3f5fd8f2","bogen true null":"c89bf7fd8147","druck 1":"7d2868107748","kurz 1":"8e791bb400e6","stand 1":"79c6c5c6de81","vorlage 1":"df96c26a4a22","akte 1":"5585defbcf3a","druck 2":"0bfbfdb35411","kurz 2":"fd339afe06b3","stand 2":"e66c9a03ac6f","vorlage 2":"aebd861faa3c","akte 2":"d2aab620efd8","vergleich":"66ae5ad75703","akte leer":"49bc2fd12c11"},
  ergo: {"definition":"e930072f01d1","bogen false null":"e41e49b4a9f1","bogen false kind":"aa5d1e86c394","bogen false erwachsen":"3abdb0046db1","bogen true null":"e41e49b4a9f1","bogen true kind":"109ea6f93738","bogen true erwachsen":"395bc2ca0ef4","druck 1":"a9a15127bf80","kurz 1":"165888a367d6","stand 1":"9ef7f1e22bf5","vorlage 1":"caef5dc1cf19","akte 1":"8f44809396fd","druck 2":"f083395b5745","kurz 2":"0c9874c6b40b","stand 2":"91f1a24d6604","vorlage 2":"094cf5c757bb","akte 2":"96199ec118aa","druck 3":"338d7d9766d2","kurz 3":"3a90270fa40e","stand 3":"5465d6adc415","vorlage 3":"bac0f9de4e94","akte 3":"89d5afd3fb9e","vergleich":"acf10681863d","akte leer":"5c87699c90bc"},
  podo: {"definition":"bfe50bac0d5e","bogen false null":"5ca3efa14a35","bogen true null":"a7bb6dc02b78","druck 1":"468a701646d1","kurz 1":"104572d16bee","stand 1":"469a06899a41","vorlage 1":"8502fcec565b","akte 1":"85fe9b282e81","druck 2":"8c371e5575ec","kurz 2":"b9edc4565526","stand 2":"119445f401d8","vorlage 2":"0da5c07ac18f","akte 2":"87fbdf59ee5c","vergleich":"cffebf7ece54","rozet":"53b57024ac0a","akte leer":"b9ad8d1c0344"},
  logo: {"definition":"c40dcfecf4ef","bogen false null":"c306ef82d14d","bogen true null":"78672184fb53","druck 1":"7025e8875206","kurz 1":"822e18e61264","stand 1":"7dd4e7030f0a","druck 2":"dcdb06b5892d","kurz 2":"38d85a22480a","stand 2":"fe7482e3f886","vergleich":"80a3a4bea11c"},
};

for (const fb of ['physio', 'ergo', 'podo', 'logo']) {
  test(`${fb === 'logo' ? 'Logopädie Fassung 1' : fb}: Bogen, Druck, Übersicht, Vergleich und Akte wie vor S9`, async () => {
    const ist = await abbild(fb);
    if (process.env.ANAM_SUMMEN) return void console.log(`  ${fb}: ${JSON.stringify(ist)},`);
    assert.deepEqual(ist, SUMMEN[fb]);
  });
}

// ── Akte: Anlegen-Knopf und Warnmarken ──────────────────────────────────────

const LEER = '<div class="pd-empty">';
/** Rechte und Patient der geöffneten Akte wie in dashboard.js. */
function rechte({ sektor, role = 'owner', darf = true, leadId = 'P' }) {
  const geoeffnet = []; const k = { role, uid: 'U', ownerId: 'O', leadId, businessId: null, sharing: false, sector: sektor };
  const vorher = globalThis.document; globalThis.document = { getElementById: () => null };
  montiereAkteAktionen({ kontext: () => ({ ...k }), darfPanel: () => darf, reiterSichtbar: () => true, oeffnen: async (...a) => { geoeffnet.push(a); } });
  globalThis.document = vorher;
  return { geoeffnet, k };
}

for (const [fb, sektor] of Object.entries(SEKTOR)) {
  test(`${fb}: „Anamnese anlegen" nur im alten Design, nur mit Recht, nie bei Nur-Lesen`, async () => {
    rechte({ sektor });
    const html = async (o) => (await akte(sektor, o?.rows || [], o)).pdAnamContent.innerHTML;
    assert.match(await html({ design: 'alt' }), /<button type="button" class="btn-primary[^"]*" data-anam-anlegen[^>]*>Anamnese anlegen<\/button>/);
    assert.doesNotMatch(await html({ design: 'neu' }), /data-anam-anlegen/);
    assert.doesNotMatch(await html({ design: 'alt', mehr: { nurLesen: () => true } }), /data-anam-anlegen/, 'gesperrte Praxis');
    assert.doesNotMatch(await html({ design: 'alt', rows: [ZEILEN[fb][0]] }), /data-anam-anlegen/, 'Anamnese vorhanden');
    rechte({ sektor, role: 'employee', darf: false });
    const ohne = await html({ design: 'alt' });
    assert.doesNotMatch(ohne, /data-anam-anlegen/, 'ohne Recht'); assert.ok(ohne.startsWith(LEER));
    rechte({ sektor, leadId: 'ANDERER' });
    assert.doesNotMatch(await html({ design: 'alt' }), /data-anam-anlegen/, 'Akte gehört inzwischen zu jemand anderem');
  });
}

test('Der Knopf benutzt den Weg von „+ Hinzufügen": gleicher Patient, Rechteentzug sperrt den Klick', async () => {
  const { k, geoeffnet } = rechte({ sektor: SEKTOR.logo });
  let klick; const knopf = { addEventListener: (_, f) => { klick = f; } };
  const el = await akte(SEKTOR.logo, [], { design: 'alt', knopf });
  assert.match(el.pdAnamContent.innerHTML, /data-anam-anlegen/);
  await klick(); assert.deepEqual(geoeffnet, [['anamnese', 'P']]);
  k.leadId = 'Q'; await klick(); assert.equal(geoeffnet.length, 1, 'nach Patientenwechsel öffnet der alte Knopf nichts');
});

const V2 = basis('logo', { formularart: 'erwachsen', hauptanliegen: 'x', hoerstatus: 'eingeschraenkt', schlucken_auffaellig: 'ja' }, { form_version: 2, geprueft_am: '2026-10-02T09:00:00Z' });

test('Logo: Warnmarken stehen im Aktenkopf, nur mit Recht auf die Anamnese', async () => {
  rechte({ sektor: SEKTOR.logo });
  assert.match((await akte(SEKTOR.logo, [V2])).pdRozetHost.innerHTML, /Hören eingeschränkt[\s\S]*Schlucken auffällig/);
  rechte({ sektor: SEKTOR.logo, role: 'employee', darf: false });
  assert.equal((await akte(SEKTOR.logo, [V2])).pdRozetHost.innerHTML, '', 'Gesundheitsdaten nie ohne Recht');
  rechte({ sektor: SEKTOR.logo, leadId: 'ANDERER' });
  assert.equal((await akte(SEKTOR.logo, [V2])).pdRozetHost.innerHTML, '');
});

test('Logo: Ladefehler ist sichtbar und sieht nicht aus wie „keine Marken"; ohne Recht kein Hinweis', async () => {
  rechte({ sektor: SEKTOR.logo });
  assert.match((await akte(SEKTOR.logo, [], { fehler: true })).pdRozetHost.innerHTML, /Warnhinweise konnten nicht geladen werden/);
  assert.equal((await akte(SEKTOR.logo, [])).pdRozetHost.innerHTML, '', 'keine Anamnese: keine Marke, kein Fehler');
  rechte({ sektor: SEKTOR.logo, role: 'employee', darf: false });
  assert.equal((await akte(SEKTOR.logo, [], { fehler: true })).pdRozetHost.innerHTML, '');
});

for (const fb of ['physio', 'ergo', 'podo']) test(`${fb}: keine Logo-Warnmarken, auch bei gleichnamigen Feldern`, async () => {
  rechte({ sektor: SEKTOR[fb] });
  const el = await akte(SEKTOR[fb], [{ ...V2, fachbereich: fb }]);
  assert.doesNotMatch(el.pdRozetHost.innerHTML, /Hören|Schlucken|Dolmetscher/);
  assert.doesNotMatch((await akte(SEKTOR[fb], [], { fehler: true })).pdRozetHost.innerHTML, /Warnhinweise/);
});
