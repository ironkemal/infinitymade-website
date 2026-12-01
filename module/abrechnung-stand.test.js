import test from 'node:test';
import assert from 'node:assert/strict';
import { formatiereDeDatum, renderAbrechnungStandHtml, ladeUndZeigeAbrechnungStand } from './abrechnung-stand.js';

test('formatiereDeDatum: wandelt YYYY-MM-DD und ISO-Timestamps ins deutsche Format', () => {
  assert.equal(formatiereDeDatum('2026-11-01'), '01.11.2026');
  assert.equal(formatiereDeDatum('2026-12-01T08:30:00Z'), '01.12.2026');
  assert.equal(formatiereDeDatum(null), '—');
  assert.equal(formatiereDeDatum('ungueltig'), '—');
});

test('renderAbrechnungStandHtml: zeigt Kostenträger-Stand, 60-Tage-Warnung und Zähler rein lesend ohne Emojis', () => {
  const html = renderAbrechnungStandHtml({
    kostentraeger: { stand: '2026-11-01', quelle: 'AO05Q426_KE2.txt' },
    itsgZertifikat: { vorhanden: true, validTo: '2027-01-15', daysLeft: 45, status: 'bald_ablaufend' },
    empfaengerAnker: { status: 'ok', anzahl: 65, fruehesterAblauf: '2027-06-30', warnung: null },
    datenaustauschZaehler: [
      {
        absender_ik: '460123456',
        empfaenger_ik: '101575519',
        letzte_referenz: 12,
        letzte_transfernummer: 4,
        aktualisiert_am: '2026-11-28T09:15:00Z',
      },
    ],
  });

  assert.match(html, /Stand 01\.11\.2026 \(AO05Q426_KE2\.txt\)/);
  assert.match(html, /Läuft bald ab: 15\.01\.2027 \(45 Tage\)/);
  assert.match(html, /65 Zertifikate lokal gebündelt/);
  assert.match(html, /460123456/);
  assert.match(html, /101575519/);
  assert.match(html, />12</);
  assert.match(html, />4</);
  // Strikt read-only (O-123): keine Schreib-/Zurücksetzen-Elemente im Browser
  assert.equal(/<(input|button|select|textarea)\b/i.test(html), false);
  assert.equal(/contenteditable/i.test(html), false);
  // Handwerk-Regel 4: keine Emojis
  assert.equal(/\p{Extended_Pictographic}/u.test(html), false);
});

test('renderAbrechnungStandHtml: maskiert XSS und behandelt leeren Stand sauber', () => {
  const html = renderAbrechnungStandHtml({
    kostentraeger: { stand: '2026-11-01', quelle: '<img src=x onerror=alert(1)>' },
    itsgZertifikat: { vorhanden: true, validTo: '2026-10-01', daysLeft: -61, status: 'abgelaufen' },
    empfaengerAnker: { status: 'abgelaufen', anzahl: 0, warnung: '<script>x</script>' },
    datenaustauschZaehler: [],
  });
  assert.equal(html.includes('<img'), false);
  assert.equal(html.includes('<script>'), false);
  assert.match(html, /&lt;img src=x onerror=alert\(1\)&gt;/);
  assert.match(html, /Abgelaufen seit 01\.10\.2026/);
  assert.match(html, /Noch keine §302-Übermittlung gezählt/);
});

test('ladeUndZeigeAbrechnungStand: ruft /billing/abrechnung/stand mit Bearer-Token ab und fällt bei Fehler weich ab', async () => {
  const mountEl = /** @type {any} */ ({ innerHTML: '' });
  /** @type {Array<{ url: string, auth: string }>} */
  const calls = [];
  const supabase = { auth: { getSession: async () => ({ data: { session: { access_token: 'tok-123' } } }) } };

  await ladeUndZeigeAbrechnungStand({
    mountEl,
    supabase,
    apiBase: 'https://box.local/api',
    fetchImpl: /** @type {any} */ (async (/** @type {string} */ url, /** @type {any} */ init) => {
      calls.push({ url, auth: init.headers.Authorization });
      return {
        ok: true,
        json: async () => ({
          kostentraeger: { stand: '2026-11-01', quelle: 'AO05Q426_KE2.txt' },
          itsgZertifikat: { vorhanden: false, status: 'fehlt' },
          empfaengerAnker: { status: 'ok', anzahl: 65, fruehesterAblauf: '2027-06-30' },
          datenaustauschZaehler: [],
        }),
      };
    }),
  });

  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, 'https://box.local/api/billing/abrechnung/stand');
  assert.equal(calls[0].auth, 'Bearer tok-123');
  assert.match(mountEl.innerHTML, /Stand 01\.11\.2026/);

  // Weicher Abfall bei Netz-/HTTP-Fehler
  await ladeUndZeigeAbrechnungStand({
    mountEl,
    supabase,
    apiBase: 'https://box.local/api',
    fetchImpl: /** @type {any} */ (async () => { throw new Error('offline'); }),
  });
  assert.equal(mountEl.innerHTML, '');
});
