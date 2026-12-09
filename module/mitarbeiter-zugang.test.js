import test from 'node:test';
import assert from 'node:assert/strict';
import {
  normalizeCode,
  formatCode,
  isValidCodeFormat,
  mitarbeiterAnlegen,
  behandlerAuswahlLesen,
  standortZuordnen,
  behandlerMerkmalSetzen,
  mitarbeiterReaktivieren,
  kioskPinZuruecksetzen,
  kioskPinResetKnopfHtml,
  behandlerKnopfHtml,
  neuerEinrichtungscode,
  mitarbeiterEntfernen,
  zeigeEinrichtungscode,
} from './mitarbeiter-zugang.js';

test('normalizeCode: strips whitespace, dashes, underscores and converts to uppercase', () => {
  assert.equal(normalizeCode('  abc-de_fg-23  '), 'ABCDEFG23');
  assert.equal(normalizeCode(''), '');
  assert.equal(normalizeCode(/** @type {any} */ (null)), '');
  assert.equal(normalizeCode(/** @type {any} */ (undefined)), '');
  assert.equal(normalizeCode(/** @type {any} */ (12345)), '');
});

test('formatCode: formats 10-character code as XXXXX-XXXXX', () => {
  assert.equal(formatCode('23456789AB'), '23456-789AB');
  assert.equal(formatCode('23456-789ab'), '23456-789AB');
  assert.equal(formatCode('  23456 789ab  '), '23456-789AB');
  // non-10 length returns normalized
  assert.equal(formatCode('123'), '123');
  assert.equal(formatCode(''), '');
});

test('isValidCodeFormat: validates 10 unambiguous characters (no 0, 1, O, I)', () => {
  // Valid codes
  assert.equal(isValidCodeFormat('ABCDE23456'), true);
  assert.equal(isValidCodeFormat('abcde-23456'), true);
  assert.equal(isValidCodeFormat('  JKLMN-PQRST  '), true);
  assert.equal(isValidCodeFormat('UVWXY-Z2345'), true);

  // Ambiguous characters: 0, 1, O, I
  assert.equal(isValidCodeFormat('0BCDE23456'), false);
  assert.equal(isValidCodeFormat('1BCDE23456'), false);
  assert.equal(isValidCodeFormat('OBCDE23456'), false);
  assert.equal(isValidCodeFormat('IBCDE23456'), false);

  // Invalid length
  assert.equal(isValidCodeFormat('ABCDE2345'), false); // 9 chars
  assert.equal(isValidCodeFormat('ABCDE234567'), false); // 11 chars
  assert.equal(isValidCodeFormat(''), false);
  assert.equal(isValidCodeFormat(/** @type {any} */ (null)), false);
});

test('mitarbeiterAnlegen: throws error if token is missing', async () => {
  await assert.rejects(
    () => mitarbeiterAnlegen({ vorname: 'Anna', nachname: 'Muster', email: 'anna@example.com' }),
    /Keine aktive Sitzung gefunden/
  );
});

test('mitarbeiterAnlegen: calls POST /team/mitarbeiter with correct headers and payload', async () => {
  let calledUrl = '';
  /** @type {any} */
  let calledOptions = {};

  const mockFetch = async (/** @type {string} */ url, /** @type {any} */ options) => {
    calledUrl = url;
    calledOptions = options;
    return {
      ok: true,
      json: async () => ({
        id: 'usr_123',
        email: 'anna@example.com',
        einrichtungscode: 'ABCDE-23456',
        gueltig_bis: '2026-10-08T12:00:00.000Z',
      }),
    };
  };

  const result = await mitarbeiterAnlegen(
    { vorname: 'Anna', nachname: 'Muster', email: 'anna@example.com', anrede: 'Frau', istBehandler: false },
    { token: 'mock-jwt-token', apiBase: 'https://api.test', fetchImpl: mockFetch }
  );

  assert.equal(calledUrl, 'https://api.test/team/mitarbeiter');
  assert.equal(calledOptions.method, 'POST');
  assert.equal(calledOptions.headers['Authorization'], 'Bearer mock-jwt-token');
  assert.equal(calledOptions.headers['Content-Type'], 'application/json');

  const body = JSON.parse(calledOptions.body);
  assert.equal(body.vorname, 'Anna');
  assert.equal(body.nachname, 'Muster');
  assert.equal(body.email, 'anna@example.com');
  assert.equal(body.anrede, 'Frau');
  assert.equal(body.ist_behandler, false);

  assert.equal(result.id, 'usr_123');
  assert.equal(result.einrichtungscode, 'ABCDE-23456');
});

test('mitarbeiterAnlegen: throws backend error message on failure', async () => {
  const mockFetch = async () => ({
    ok: false,
    json: async () => ({ error: 'Plan-Limit erreicht.' }),
  });

  await assert.rejects(
    () => mitarbeiterAnlegen(
      { vorname: 'Anna', nachname: 'Muster', email: 'anna@example.com' },
      { token: 'mock-jwt-token', apiBase: 'https://api.test', fetchImpl: mockFetch }
    ),
    /Plan-Limit erreicht\./
  );
});

test('neuerEinrichtungscode: throws error if employee ID or token is missing', async () => {
  await assert.rejects(
    () => neuerEinrichtungscode('', { token: 'mock-token' }),
    /Mitarbeiter-ID fehlt/
  );

  await assert.rejects(
    () => neuerEinrichtungscode('emp_123', { token: '' }),
    /Keine aktive Sitzung gefunden/
  );
});

test('neuerEinrichtungscode: calls POST /team/mitarbeiter/:id/einrichtungscode', async () => {
  let calledUrl = '';
  /** @type {any} */
  let calledOptions = {};

  const mockFetch = async (/** @type {string} */ url, /** @type {any} */ options) => {
    calledUrl = url;
    calledOptions = options;
    return {
      ok: true,
      json: async () => ({
        einrichtungscode: 'FGHKL-23456',
        gueltig_bis: '2026-10-08T12:00:00.000Z',
      }),
    };
  };

  const result = await neuerEinrichtungscode('emp_456', {
    token: 'jwt-owner',
    apiBase: 'https://api.test',
    fetchImpl: mockFetch,
  });

  assert.equal(calledUrl, 'https://api.test/team/mitarbeiter/emp_456/einrichtungscode');
  assert.equal(calledOptions.method, 'POST');
  assert.equal(calledOptions.headers['Authorization'], 'Bearer jwt-owner');
  assert.equal(result.einrichtungscode, 'FGHKL-23456');
});

test('neuerEinrichtungscode: throws backend error on failure', async () => {
  const mockFetch = async () => ({
    ok: false,
    json: async () => ({ error: 'Mitarbeiter nicht gefunden.' }),
  });

  await assert.rejects(
    () => neuerEinrichtungscode('emp_999', {
      token: 'jwt-owner',
      apiBase: 'https://api.test',
      fetchImpl: mockFetch,
    }),
    /Mitarbeiter nicht gefunden\./
  );
});

test('mitarbeiterEntfernen: calls POST /team/mitarbeiter/:id/entfernen with correct URL, method, and bearer header', async () => {
  let calledUrl = '';
  /** @type {any} */
  let calledOptions = {};

  const mockFetch = async (/** @type {string} */ url, /** @type {any} */ options) => {
    calledUrl = url;
    calledOptions = options;
    return {
      ok: true,
      json: async () => ({ ok: true }),
    };
  };

  const result = await mitarbeiterEntfernen('emp_789', {
    token: 'jwt-owner',
    apiBase: 'https://api.test',
    fetchImpl: mockFetch,
  });

  assert.equal(calledUrl, 'https://api.test/team/mitarbeiter/emp_789/entfernen');
  assert.equal(calledOptions.method, 'POST');
  assert.equal(calledOptions.headers['Authorization'], 'Bearer jwt-owner');
  assert.deepEqual(result, { ok: true });
});

test('mitarbeiterEntfernen: throws backend error on failure', async () => {
  const mockFetch = async () => ({
    ok: false,
    json: async () => ({ error: 'Mitarbeiter konnte nicht gesperrt werden' }),
  });

  await assert.rejects(
    () => mitarbeiterEntfernen('emp_999', {
      token: 'jwt-owner',
      apiBase: 'https://api.test',
      fetchImpl: mockFetch,
    }),
    /Mitarbeiter konnte nicht gesperrt werden/
  );
});

test('zeigeEinrichtungscode: resolves safely in Node environment without document', async () => {
  await assert.doesNotReject(async () => {
    await zeigeEinrichtungscode('ABCDE23456', '2026-10-08T12:00:00.000Z', 'Test Person');
  });
});

test('behandlerAuswahlLesen: ja / nein / nichts gewaehlt (null blockiert das Speichern)', () => {
  const mit = (/** @type {any} */ gewaehlt) => ({ querySelector: () => gewaehlt });
  assert.equal(behandlerAuswahlLesen(mit({ value: 'ja' })), true);
  assert.equal(behandlerAuswahlLesen(mit({ value: 'nein' })), false);
  assert.equal(behandlerAuswahlLesen(mit(null)), null);
  assert.equal(behandlerAuswahlLesen(null), null);
});

test('behandlerMerkmalSetzen: POST /team/mitarbeiter/:id/behandler mit ist_behandler', async () => {
  /** @type {any} */ let aufruf = {};
  const mockFetch = async (/** @type {string} */ url, /** @type {any} */ options) => {
    aufruf = { url, options };
    return { ok: true, json: async () => ({ ok: true, ist_behandler: false }) };
  };
  const r = await behandlerMerkmalSetzen('abc', false, { token: 't', apiBase: 'https://api.test', fetchImpl: mockFetch });
  assert.equal(aufruf.url, 'https://api.test/team/mitarbeiter/abc/behandler');
  assert.equal(aufruf.options.method, 'POST');
  assert.deepEqual(JSON.parse(aufruf.options.body), { ist_behandler: false });
  assert.equal(r.ist_behandler, false);
});

test('behandlerMerkmalSetzen: Serverfehler wird als Klartext geworfen, ohne Token Abbruch', async () => {
  const mockFetch = async () => ({ ok: false, status: 409, json: async () => ({ error: 'Behandler-Limit erreicht.' }) });
  await assert.rejects(() => behandlerMerkmalSetzen('abc', true, { token: 't', apiBase: 'https://api.test', fetchImpl: mockFetch }), /Behandler-Limit erreicht\./);
  await assert.rejects(() => behandlerMerkmalSetzen('abc', true, {}), /Sitzung/);
});

test('behandlerKnopfHtml: nur Inhaber:in sieht ihn, auch auf der eigenen Karte (0175); fehlendes Merkmal zaehlt als Ja', () => {
  assert.equal(behandlerKnopfHtml({ id: 'a', role: 'employee' }, false), '');
  assert.equal(behandlerKnopfHtml({ id: 'a', role: 'owner' }, false), '');
  assert.match(behandlerKnopfHtml({ id: 'a', role: 'owner' }, true), /Behandler:in: Ja/);
  assert.equal(behandlerKnopfHtml({ id: 'a', role: 'admin' }, true), '');
  assert.match(behandlerKnopfHtml({ id: 'a', role: 'employee' }, true), /Behandler:in: Ja/);
  assert.match(behandlerKnopfHtml({ id: 'a', role: 'employee', ist_behandler: false }, true), /Behandler:in: Nein/);
});

test('mitarbeiterReaktivieren: POST .../reaktivieren liefert Einrichtungscode, Fehler als Klartext', async () => {
  /** @type {any} */ let aufruf = {};
  const ok = async (/** @type {string} */ url, /** @type {any} */ options) => { aufruf = { url, options }; return { ok: true, json: async () => ({ ok: true, einrichtungscode: 'ABCDE-23456', gueltig_bis: '2026-12-13' }) }; };
  const r = await mitarbeiterReaktivieren('abc', { token: 't', apiBase: 'https://api.test', fetchImpl: ok });
  assert.equal(aufruf.url, 'https://api.test/team/mitarbeiter/abc/reaktivieren');
  assert.equal(aufruf.options.method, 'POST');
  assert.equal(r.einrichtungscode, 'ABCDE-23456');
  const fehl = async () => ({ ok: false, status: 409, json: async () => ({ error: 'Behandler-Limit erreicht.' }) });
  await assert.rejects(() => mitarbeiterReaktivieren('abc', { token: 't', apiBase: 'https://api.test', fetchImpl: fehl }), /Behandler-Limit erreicht\./);
  await assert.rejects(() => mitarbeiterReaktivieren('abc', {}), /Sitzung/);
});

test('standortZuordnen: upsert mit Gruppe; ohne IDs nichts; Fehler blockiert nicht', async () => {
  /** @type {Array<{ t: string, row: any, opt: any }>} */
  const calls = [];
  const db = { from: (/** @type {string} */ t) => ({ select: () => ({ eq: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { id: 'g1' } }) }) }) }),
    upsert: async (/** @type {any} */ row, /** @type {any} */ opt) => { calls.push({ t, row, opt }); return { error: null }; } }) };
  assert.equal(await standortZuordnen(db, 'e1', 'b2'), true);
  assert.deepEqual(calls[0].row, { employee_id: 'e1', business_id: 'b2', group_id: 'g1' });
  assert.equal(calls[0].opt.onConflict, 'employee_id,business_id');
  assert.equal(await standortZuordnen(db, undefined, 'b2'), false);
  assert.equal(await standortZuordnen({ from: () => { throw new Error('x'); } }, 'e1', 'b2'), false);
});

// Phase E (09.12.2026): Inhaber:in löscht die Kiosk-PIN einer angestellten Person.
test('kioskPinZuruecksetzen: POST /kiosk/pin/reset nur mit mitarbeiter_id, nie mit PIN', async () => {
  /** @type {any} */ let aufruf;
  const fetchImpl = async (/** @type {string} */ url, /** @type {any} */ opts) => { aufruf = { url, opts }; return { ok: true, status: 200, json: async () => ({ ok: true }) }; };
  await kioskPinZuruecksetzen('abc', { token: 't', apiBase: 'https://api.test', fetchImpl });
  assert.equal(aufruf.url, 'https://api.test/kiosk/pin/reset');
  assert.deepEqual(JSON.parse(aufruf.opts.body), { mitarbeiter_id: 'abc' });
  await assert.rejects(kioskPinZuruecksetzen('abc', { token: 't', apiBase: 'x', fetchImpl: async () => ({ ok: false, status: 404, json: async () => ({ error: 'Mitarbeiter:in nicht gefunden.' }) }) }));
});

test('kioskPinResetKnopfHtml: nur Inhaber:in, nur Angestellte, Name escaped', () => {
  assert.equal(kioskPinResetKnopfHtml({ id: '1', role: 'employee' }, false), '');
  assert.equal(kioskPinResetKnopfHtml({ id: '1', role: 'owner' }, true), '');
  const html = kioskPinResetKnopfHtml({ id: '1', role: 'employee', business_name: 'A"<b>' }, true);
  assert.match(html, /emp-kiosk-pin/);
  assert.match(html, /data-emp-name="A&quot;&lt;b>"/);
});

test('azubiKnopfHtml: nur mit Lizenz und auf Mitarbeiterkarten; abgelaufene Frist ohne Merkmal verschwindet', async () => {
  const { azubiKnopfHtml } = await import('./mitarbeiter-zugang.js');
  const mit = { lizenz: { vorhanden: true } };
  const m = { id: 'a', role: 'employee', azubi: false, azubi_bis: null };
  assert.match(azubiKnopfHtml(m, true, mit), /Azubi: Nein/);
  assert.equal(azubiKnopfHtml(m, false, mit), '');
  assert.equal(azubiKnopfHtml({ ...m, role: 'owner' }, true, mit), '');
  assert.equal(azubiKnopfHtml(m, true, { lizenz: { vorhanden: false } }), '');
  assert.equal(azubiKnopfHtml({ ...m, azubi_bis: '2000-01-01T00:00:00Z' }, true, mit), '');
  assert.match(azubiKnopfHtml({ ...m, azubi: true, azubi_bis: '2999-01-01T00:00:00Z' }, true, mit), /Azubi: bis /);
  assert.equal(azubiKnopfHtml({ ...m, azubi: true, azubi_bis: '2000-01-01T00:00:00Z' }, true, mit), '');
});
