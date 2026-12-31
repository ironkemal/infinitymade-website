import { setzeDmrzKnopf } from './rechnung-dmrz.js';
import { aktualisiereNettoPositionen, ergaenzePositionssteuer, rechnungEditorSummen, rechnungsartFehler, rechnungspositionenFehler } from './rechnung-editor-betraege.js';
import { aggregateInvLines } from './rechnung-editor.js';
import { berechneSteuer, steuerStatusVon, TAX_EXEMPT_OPTIONS, zeilenSteuerVon } from './rechnung-steuer.js';
import test, { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { createPendingGuard, setzeSpeichernText } from './rechnung-speichern.js';

const dashboardUrl = new URL('../dashboard.js', import.meta.url);
const dashboardContent = fs.readFileSync(dashboardUrl, 'utf8');

function extractSaveInvoiceDeclaration(src) {
  const guardStart = src.indexOf('const invoiceSaveGuard');
  if (guardStart !== -1) {
    const fnStart = src.indexOf('async function saveInvoice', guardStart);
    if (fnStart !== -1) {
      const openBrace = src.indexOf('{', fnStart);
      let depth = 1;
      let inString = null;
      let inComment = false;
      for (let i = openBrace + 1; i < src.length; i++) {
        const char = src[i];
        const prev = src[i - 1];
        if (inComment) {
          if (inComment === 'line' && char === '\n') inComment = false;
          else if (inComment === 'block' && prev === '*' && char === '/') inComment = false;
          continue;
        }
        if (inString) {
          if (char === inString && prev !== '\\') inString = null;
          continue;
        }
        if (char === '/' && src[i + 1] === '/') { inComment = 'line'; i++; continue; }
        if (char === '/' && src[i + 1] === '*') { inComment = 'block'; i++; continue; }
        if (char === "'" || char === '"' || char === '`') { inString = char; continue; }
        if (char === '{') depth++;
        else if (char === '}') {
          depth--;
          if (depth === 0) {
            return src.slice(guardStart, i + 1);
          }
        }
      }
    }
  }

  const fnMatch = src.match(/async\s+function\s+saveInvoice\s*\([^)]*\)\s*\{/);
  if (fnMatch) {
    const startIndex = fnMatch.index;
    const openBrace = src.indexOf('{', startIndex);
    let depth = 1;
    let inString = null;
    let inComment = false;
    for (let i = openBrace + 1; i < src.length; i++) {
      const char = src[i];
      const prev = src[i - 1];
      if (inComment) {
        if (inComment === 'line' && char === '\n') inComment = false;
        else if (inComment === 'block' && prev === '*' && char === '/') inComment = false;
        continue;
      }
      if (inString) {
        if (char === inString && prev !== '\\') inString = null;
        continue;
      }
      if (char === '/' && src[i + 1] === '/') { inComment = 'line'; i++; continue; }
      if (char === '/' && src[i + 1] === '*') { inComment = 'block'; i++; continue; }
      if (char === "'" || char === '"' || char === '`') { inString = char; continue; }
      if (char === '{') depth++;
      else if (char === '}') {
        depth--;
        if (depth === 0) {
          return src.slice(startIndex, i + 1);
        }
      }
    }
  }
  throw new Error('Could not find saveInvoice declaration in dashboard.js');
}

const extractedDeclaration = extractSaveInvoiceDeclaration(dashboardContent);

function createDeferred() {
  let resolve, reject;
  const promise = new Promise((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function createTestEnvironment(customMocks = {}) {
  const domElements = {
    invPatientSelect: {
      id: 'invPatientSelect',
      value: 'patient-synthetic-1',
      selectedIndex: 0,
      options: [{ value: 'patient-synthetic-1', text: 'Erika Mustermann' }]
    },
    invEigenPct: { id: 'invEigenPct', value: '10' },
    invKasse: { id: 'invKasse', value: '45.00' },
    invNotes: { id: 'invNotes', value: 'Synthetic test invoice notes' },
    invPrintBtn: { id: 'invPrintBtn', disabled: true },
    invDmrzBtn: { id: 'invDmrzBtn', disabled: true },
    invSaveBtn: { id: 'invSaveBtn', disabled: customMocks.initialSaveBtnDisabled ?? false }
  };

  if (customMocks.dom) {
    Object.assign(domElements, customMocks.dom);
  }

  const documentMock = {
    getElementById(id) {
      return domElements[id] || null;
    }
  };

  const insertCalls = [];
  const updateCalls = [];
  let insertDeferred = customMocks.insertDeferred || null;
  let updateDeferred = customMocks.updateDeferred || null;
  let insertResult = customMocks.insertResult !== undefined
    ? customMocks.insertResult
    : { data: { id: 'inv-synth-999', invoice_number: 'RE-2026-0001' }, error: null };
  let updateResult = customMocks.updateResult !== undefined
    ? customMocks.updateResult
    : { data: { id: 'inv-synth-999', invoice_number: 'RE-2026-0001' }, error: null };

  const supabaseMock = {
    insertCalls,
    updateCalls,
    auth: {
      async getSession() {
        return { data: { session: { access_token: 'synthetic-jwt-token' } }, error: null };
      }
    },
    from(tableName) {
      return {
        insert(payload) {
          insertCalls.push(payload);
          return {
            select(fields) {
              return {
                maybeSingle() {
                  if (insertDeferred) {
                    return insertDeferred.promise.then(() => insertResult);
                  }
                  return Promise.resolve(insertResult);
                }
              };
            }
          };
        },
        update(payload) {
          let targetId = null;
          return {
            eq(col, val) {
              targetId = val;
              updateCalls.push({ payload, col, val });
              return {
                select(fields) {
                  return {
                    maybeSingle() {
                      if (updateDeferred) {
                        return updateDeferred.promise.then(() => updateResult);
                      }
                      return Promise.resolve(updateResult);
                    }
                  };
                }
              };
            }
          };
        }
      };
    }
  };

  const toastCalls = [];
  const consoleErrors = [];
  const behandlungenVerknuepfenCalls = [];
  const zahlungsartCalls = [];
  let loadRechnungenCalls = 0;
  const openInvViewCalls = [];
  const zeigeRechnungsModusCalls = [];

  const windowObj = {
    _currentInvoiceId: customMocks.initialInvoiceId || null
  };

  const sandbox = {
    createPendingGuard, setzeSpeichernText,
    document: documentMock,
    window: windowObj,
    supabase: supabaseMock,
    console: {
      log() {},
      warn() {},
      error(...args) { consoleErrors.push(args); }
    },
    showToast(msg, type = 'info') {
      toastCalls.push({ msg, type });
    },
    invLines: customMocks.invLines !== undefined
      ? customMocks.invLines
      : [{ name: 'Physiotherapie', quantity: 2, unit_price: 35.5 }],
    invPatientInsuranceType: 'invPatientInsuranceType' in customMocks ? customMocks.invPatientInsuranceType : 'privat',
    invPrescriptionId: customMocks.invPrescriptionId || null,
    invVerordnungId: customMocks.invVerordnungId || null,
    invBehandlungIds: customMocks.invBehandlungIds || ['beh-101'],
    currentProfile: {
      steuernummer: '99/888/7777',
      ust_id: 'DE999888777'
    },
    API: 'https://api.praxura.synthetic',
    kassiereZuzahlung() {},
    aggregateInvLines, ergaenzePositionssteuer, rechnungsartFehler, rechnungspositionenFehler,
    openInvEditor: { _session: 1 },
    mitGesperrtemRechnungseditor: speichern => speichern(),
    renderInvLines() {},
    calcInvTotals() {},
    getOwnerId: () => 'owner-synthetic-uuid',
    getSector: () => 'physiotherapy',
    steuerStatusVon, berechneSteuer,
    leistungszeitraum: () => ({ von: '2026-10-01', bis: '2026-10-04' }),
    // KHS M2: festgeschriebene Rechnungen schreiben nur noch erlaubte Spalten (module/rechnung-festschreibung.js)
    payloadFuerUpdate: (payload) => payload,
    // 0075: Aussteller/Empfänger-Snapshot (module/rechnung-snapshot.js) — hier nur die Verdrahtung
    ownerProfile: customMocks.ownerProfile || null,
    rechnungSnapshotsGeprueft: customMocks.rechnungSnapshotsGeprueft || (async (_sb, q) => ({ aussteller_snapshot: { v: 1, quelle: q.profil === null ? 'leer' : 'profil' }, empfaenger_snapshot: { v: 1, art: 'patient', patientId: q.patientId } })),
    showConfirmModal: async () => true,
    rechnungEditorSummen, aktualisiereNettoPositionen,
    setzeDmrzKnopf,
    invListCache: [],
    verordnungAuswahl: () => ({ prescriptionId: null, notizZeile: null }),
    // KHS §4 (10.10.2026): BG-Sperre beim Speichern (module/rechnung-zur-verordnung.js) — hier nur die Verdrahtung
    bgSperreBeimSpeichern: customMocks.bgSperreBeimSpeichern || (async () => null),
    pruefeZuzahlungsBezug: customMocks.pruefeZuzahlungsBezug || (async () => null),
    steuerhinweisText: () => 'Kein Steuerausweis',
    behandlungenVerknuepfen: customMocks.behandlungenVerknuepfen || (async (sb, opts) => {
      behandlungenVerknuepfenCalls.push(opts);
    }),
    zahlungsartNachRechnungAbfragen: customMocks.zahlungsartNachRechnungAbfragen || (async (opts) => {
      zahlungsartCalls.push(opts);
    }),
    loadRechnungen: async () => { loadRechnungenCalls++; },
    openInvView: async (id) => { openInvViewCalls.push(id); },
    zeigeRechnungsModus: (mode) => { zeigeRechnungsModusCalls.push(mode); },
    parseFloat,
    Boolean
  };

  const context = vm.createContext(sandbox);

  const wrapperCode = `
    ${extractedDeclaration}
    globalThis.saveInvoice = saveInvoice;
  `;

  vm.runInContext(wrapperCode, context);

  return {
    context,
    saveInvoice: context.saveInvoice,
    domElements,
    supabaseMock,
    toastCalls,
    consoleErrors,
    windowObj,
    behandlungenVerknuepfenCalls,
    zahlungsartCalls,
    getLoadRechnungenCalls: () => loadRechnungenCalls,
    openInvViewCalls,
    setInsertDeferred(d) { insertDeferred = d; },
    setInsertResult(r) { insertResult = r; },
    setUpdateDeferred(d) { updateDeferred = d; },
    setUpdateResult(r) { updateResult = r; }
  };
}

describe('saveInvoice & createPendingGuard module suite', () => {
  it('concurrent calls: baseline executes 2 INSERTs while guarded executes exactly 1 INSERT', async () => {
    const deferred = createDeferred();
    const env = createTestEnvironment({ insertDeferred: deferred });
    const saveBtn = env.domElements.invSaveBtn;
    assert.strictEqual(saveBtn.disabled, false, 'Pre-condition: save button should initially be enabled');

    const firstCallPromise = env.saveInvoice();
    const disabledDuringSave = saveBtn.disabled;
    const secondCallPromise = env.saveInvoice();

    deferred.resolve();
    await Promise.all([firstCallPromise, secondCallPromise]);

    assert.strictEqual(
      env.supabaseMock.insertCalls.length,
      1,
      'Concurrent saveInvoice calls must result in exactly 1 INSERT (fails on baseline 2 INSERTs)'
    );
    assert.strictEqual(disabledDuringSave, true, 'Save button must be disabled immediately while pending');
    assert.strictEqual(saveBtn.disabled, false, 'Save button must be restored to enabled state after completion');
  });

  it('preserves previousDisabled=true when button was already disabled before invocation', async () => {
    const env = createTestEnvironment({ initialSaveBtnDisabled: true });
    const saveBtn = env.domElements.invSaveBtn;
    assert.strictEqual(saveBtn.disabled, true, 'Pre-condition: button starts disabled');

    await env.saveInvoice();

    assert.strictEqual(saveBtn.disabled, true, 'Save button must remain disabled when originally disabled');
  });

  it('validation error (missing patient) releases pending guard and restores button state', async () => {
    const env = createTestEnvironment();
    const saveBtn = env.domElements.invSaveBtn;
    env.domElements.invPatientSelect.value = '';

    await env.saveInvoice();

    assert.strictEqual(env.supabaseMock.insertCalls.length, 0, 'No DB call on validation error');
    assert.strictEqual(saveBtn.disabled, false, 'Save button must be restored after validation return');
    assert.ok(env.toastCalls.some(t => t.type === 'error' && t.msg.includes('Patienten')));

    env.domElements.invPatientSelect.value = 'patient-synthetic-1';
    await env.saveInvoice();
    assert.strictEqual(env.supabaseMock.insertCalls.length, 1, 'Subsequent save must succeed');
  });

  it('Empfänger fehlt und Nutzer bricht ab → kein INSERT, Knopf wieder frei (KHS §6 2 (v))', async () => {
    const env = createTestEnvironment({ rechnungSnapshotsGeprueft: async () => null });
    await env.saveInvoice();
    assert.strictEqual(env.supabaseMock.insertCalls.length, 0);
    assert.strictEqual(env.domElements.invSaveBtn.disabled, false);
  });

  it('validation error (empty invoice lines) releases pending guard and restores button state', async () => {
    const env = createTestEnvironment({ invLines: [] });
    const saveBtn = env.domElements.invSaveBtn;

    await env.saveInvoice();

    assert.strictEqual(env.supabaseMock.insertCalls.length, 0, 'No DB call on empty lines');
    assert.strictEqual(saveBtn.disabled, false, 'Save button must be restored after empty lines validation');
    assert.ok(env.toastCalls.some(t => t.type === 'error' && t.msg.includes('Leistung')));

    env.context.invLines = [{ name: 'Massage', quantity: 1, unit_price: 20 }];
    await env.saveInvoice();
    assert.strictEqual(env.supabaseMock.insertCalls.length, 1, 'Subsequent save must succeed');
  });

  it('database error releases pending guard, restores button, logs to console, and allows retry', async () => {
    const env = createTestEnvironment({
      insertResult: { data: null, error: new Error('Postgres connection pool exhausted') }
    });
    const saveBtn = env.domElements.invSaveBtn;

    await env.saveInvoice();

    assert.strictEqual(env.supabaseMock.insertCalls.length, 1);
    const nutzlast = env.supabaseMock.insertCalls[0];
    assert.deepEqual(nutzlast.aussteller_snapshot, { v: 1, quelle: 'profil' }, '0075: Aussteller-Snapshot aus dem Praxisprofil in der Nutzlast');
    assert.equal(nutzlast.empfaenger_snapshot.patientId, nutzlast.patient_id, '0075: Empfänger-Snapshot zum gewählten Patienten');
    assert.strictEqual(saveBtn.disabled, false, 'Save button must be restored after DB error');
    assert.ok(env.toastCalls.some(t => t.type === 'error' && t.msg.includes('Fehler beim Speichern')));
    assert.ok(env.consoleErrors.length > 0);

    env.setInsertResult({ data: { id: 'inv-synth-100', invoice_number: 'RE-2026-0002' }, error: null });
    await env.saveInvoice();
    assert.strictEqual(env.supabaseMock.insertCalls.length, 2, 'Subsequent retry save must be executed');
  });

  it('thrown helper error is caught, reported via German toast, and releases pending guard', async () => {
    let shouldThrow = true;
    const env = createTestEnvironment({
      behandlungenVerknuepfen: async () => {
        if (shouldThrow) {
          throw new Error('Helper failure during treatment linking');
        }
      }
    });
    const saveBtn = env.domElements.invSaveBtn;

    await env.saveInvoice();

    assert.strictEqual(saveBtn.disabled, false, 'Save button must be restored after thrown error');
    assert.ok(env.toastCalls.some(t => t.type === 'error' && t.msg.includes('Fehler beim Speichern: Helper failure')));
    assert.ok(env.consoleErrors.length > 0);

    shouldThrow = false;
    await env.saveInvoice();
    assert.strictEqual(env.supabaseMock.insertCalls.length, 1);
  });

  it('success sets window._currentInvoiceId and subsequent save triggers UPDATE instead of INSERT', async () => {
    const env = createTestEnvironment();
    assert.strictEqual(env.windowObj._currentInvoiceId, null);

    await env.saveInvoice();
    assert.strictEqual(env.supabaseMock.insertCalls.length, 1, 'First save performs INSERT');
    assert.strictEqual(env.supabaseMock.updateCalls.length, 0);
    assert.strictEqual(env.windowObj._currentInvoiceId, 'inv-synth-999');

    await env.saveInvoice();
    assert.strictEqual(env.supabaseMock.insertCalls.length, 1, 'Second save does not perform another INSERT');
    assert.strictEqual(env.supabaseMock.updateCalls.length, 1, 'Second save performs UPDATE');
    assert.strictEqual(env.supabaseMock.updateCalls[0].val, 'inv-synth-999');
    assert.strictEqual(env.domElements.invSaveBtn.disabled, false);
  });

  it('createPendingGuard helper: preserves this, arguments, return value, and propagates thrown errors when no onError', async () => {
    const mockBtn = { disabled: false };
    const targetContext = { role: 'admin-tester' };

    const guard = createPendingGuard(() => mockBtn);
    const result = await guard.call(targetContext, async function (a, b) {
      assert.strictEqual(this.role, 'admin-tester', 'this context must be preserved');
      return a + b;
    }, 40, 2);
    assert.strictEqual(result, 42, 'Return value must be preserved');
    assert.strictEqual(mockBtn.disabled, false, 'Button restored after success');

    const failingGuard = createPendingGuard(() => mockBtn);
    await assert.rejects(
      () => failingGuard(async function () {
        throw new Error('Helper internal rejection');
      }),
      /Helper internal rejection/,
      'Thrown error must propagate when no onError provided'
    );
    assert.strictEqual(mockBtn.disabled, false, 'Button restored after thrown error');
  });
});

test('setzeSpeichernText: neuer Entwurf vs. vorhandene Rechnung, ohne Knopf kein Fehler', async () => {
  const { setzeSpeichernText } = await import('./rechnung-speichern.js');
  const btn = { textContent: '' };
  setzeSpeichernText(btn, true); assert.strictEqual(btn.textContent, 'Änderungen speichern');
  setzeSpeichernText(btn, false); assert.strictEqual(btn.textContent, 'Rechnung erstellen');
  setzeSpeichernText(null, true);
});

test('Netto-Einzelpreise werden erst in der Steuergruppe gerundet', () => {
  const position = { quantity: 3, netto_einzelpreis: 0.03, ...zeilenSteuerVon('kosmetisch') };
  const zeilen = aktualisiereNettoPositionen([position], {});
  const { netto, steuer, brutto } = berechneSteuer(zeilen);
  assert.deepEqual([netto, steuer, brutto], [0.09, 0.02, 0.11]);
  assert.equal(rechnungEditorSummen(zeilen, 'selbstzahler', 0, 0, { profil: {} }).total, brutto);

  const klein = { tax_exempt_note: TAX_EXEMPT_OPTIONS['§19'] };
  const kleinZeilen = aktualisiereNettoPositionen(zeilen, klein);
  assert.equal(rechnungEditorSummen(kleinZeilen, 'selbstzahler', 0, 0, { profil: klein }).total, 0.09);
});

test('Nettopreis mit halbem Cent Umsatzsteuer wird beim Speichern aufgerundet', async () => {
  const env = createTestEnvironment({
    invLines: [{ title: 'Testleistung', quantity: 1, netto_einzelpreis: 29.5, ...zeilenSteuerVon('kosmetisch') }],
  });
  await env.saveInvoice();
  assert.equal(env.supabaseMock.insertCalls.length, 1);
  const { netto_gesamt, steuer_gesamt, total_patient } = env.supabaseMock.insertCalls[0];
  assert.deepEqual([netto_gesamt, steuer_gesamt, total_patient], [29.5, 5.61, 35.11]);
});

test('Ungültige Menge und Einzelpreise werden vor dem Speichern abgefangen', async () => {
  for (const [eingabe, hinweis] of [
    [{ quantity: 0 }, /Menge größer als 0/],
    [{ quantity: NaN }, /Menge größer als 0/],
    [{ unit_price: -10 }, /Einzelpreis ab 0,00/],
    [{ netto_einzelpreis: -10 }, /Einzelpreis ab 0,00/],
    [{ unit_price: NaN }, /Einzelpreis ab 0,00/],
  ]) {
    const env = createTestEnvironment({
      invLines: [{ title: 'Testleistung', quantity: 1, unit_price: 100, ...eingabe }],
    });
    await env.saveInvoice();
    assert.equal(env.supabaseMock.insertCalls.length, 0);
    assert.match(env.toastCalls.at(-1)?.msg ?? '', hinweis);
  }
  const gratis = createTestEnvironment({ invLines: [{ title: 'Testleistung', quantity: 1, unit_price: 0 }] });
  await gratis.saveInvoice();
  assert.equal(gratis.supabaseMock.insertCalls[0].total_patient, 0);
});

test('Prüfbericht 20.12.2026: Entwurf speichern öffnet keinen automatischen Zahlungsdialog', async () => {
  const env = createTestEnvironment({
    invLines: [{ title: 'KG', quantity: 2, unit_price: 30 }],
  });
  await env.saveInvoice();
  assert.equal(env.supabaseMock.insertCalls.length, 1);
  assert.equal(env.zahlungsartCalls.length, 0);
});
