/** Lokale Docker-Box-Abnahme M3 (C2, 16.12.2026):
 *  Prüft Mehrstandort-Betrieb gegen echte Container (supabase/postgres:17.6.1.136, storage-api, gotrue, postgrest)
 *  mit echter Migrationskette 0000–0186:
 *   1) GoTrue-Signup + handle_new_user → profiles
 *   2) 2 Standorte (businesses) anlegen über PostgREST + RLS (mit Box-Lizenzgrenze)
 *   3) Wochenmuster in employee_standort_plan (Mo Standort A, Di Standort B) über PostgREST + RLS
 *   4) RLS-Negativtest: zweiter Mandant sieht 0 Standorte und 0 Einsatzpläne von Mandant 1
 *   5) PostgREST-Neustart → Persistenz aller Standorte & Einsatzpläne erneut über JWT verifiziert
 *  Kein Hetzner-SSH, keine Live-Daten; räumt Container in finally vollständig ab. */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const REPO = new URL('../../', import.meta.url).pathname.replace(/\/$/, '');
const STACK = join(REPO, 'tools/box-abnahme-mail/stack.sh');
const BOX_DIR = mkdtempSync(join(tmpdir(), 'praxura-m3-'));

async function postJson(url, body, headers = {}) {
  const r = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify(body),
  });
  const text = await r.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch { data = text; }
  return { status: r.status, data };
}

async function getJson(url, headers = {}) {
  const r = await fetch(url, { headers });
  const text = await r.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch { data = text; }
  return { status: r.status, data };
}

const ergebnis = {};

try {
  execFileSync('bash', [STACK, 'up', BOX_DIR], { stdio: 'inherit' });
  const env = JSON.parse(readFileSync(join(BOX_DIR, 'env.json'), 'utf8'));
  const authUrl = `http://127.0.0.1:${env.pauth}`;
  const restUrl = `http://127.0.0.1:${env.prest}`;
  const psql = (sql) => execFileSync('docker', ['exec', env.db, 'psql', '-U', 'supabase_admin', '-h', 'localhost', '-d', 'postgres', '-At', '-c', sql], { encoding: 'utf8' }).trim();

  // Warte bis GoTrue + PostgREST wirklich erreichbar sind
  for (let i = 0; i < 40; i++) {
    try {
      const [ha, hr] = await Promise.all([fetch(`${authUrl}/health`), fetch(`${restUrl}/`)]);
      if (ha.ok && hr.status < 500) break;
    } catch { /* startet noch */ }
    await new Promise((r) => setTimeout(r, 500));
  }

  // 1. Signup Owner 1 + Owner 2 via echtes GoTrue (handle_new_user)
  const s1 = await postJson(`${authUrl}/signup`, { email: 'm3-owner1@example.invalid', password: 'Synthetisch-M3-Test!1' });
  assert.equal(s1.status, 200, `Signup Owner 1 fehlgeschlagen: ${JSON.stringify(s1)}`);
  const tok1 = s1.data.access_token;
  const uid1 = s1.data.user.id;
  assert.ok(tok1 && uid1, 'JWT + User-ID für Owner 1 erhalten');

  const s2 = await postJson(`${authUrl}/signup`, { email: 'm3-owner2@example.invalid', password: 'Synthetisch-M3-Test!2' });
  assert.equal(s2.status, 200, `Signup Owner 2 fehlgeschlagen: ${JSON.stringify(s2)}`);
  const tok2 = s2.data.access_token;
  const uid2 = s2.data.user.id;

  // Profile durch handle_new_user angelegt?
  const p1 = await getJson(`${restUrl}/profiles?id=eq.${uid1}&select=id,role,plan`, { Authorization: `Bearer ${tok1}` });
  assert.equal(p1.status, 200);
  assert.equal(p1.data.length, 1, 'handle_new_user hat profiles-Zeile erzeugt');
  ergebnis.signup = { owner1: uid1, role: p1.data[0].role };

  // Box-Lizenz für 2 Standorte eintragen (wie im Box-Setup) und Owner 1/2 auf role=owner / physio setzen
  psql(`UPDATE public.profiles SET role='owner', sector='physiotherapy', plan='professional' WHERE id IN ('${uid1}','${uid2}');`);
  psql(`INSERT INTO public.box_lizenz_status (id, paket, max_behandler, max_standorte, modus) VALUES (true, 'enterprise', 10, 3, 'voll') ON CONFLICT (id) DO UPDATE SET paket='enterprise', max_behandler=10, max_standorte=3, modus='voll';`);

  // 2. Zwei Standorte über echtes PostgREST + RLS anlegen
  const b1 = await postJson(`${restUrl}/businesses`, {
    owner_id: uid1, business_name: 'Physio Standort Nord', is_default: true,
  }, { Authorization: `Bearer ${tok1}`, Prefer: 'return=representation' });
  assert.equal(b1.status, 201, `Standort 1 anlegen fehlgeschlagen: ${JSON.stringify(b1)}`);
  const biz1 = b1.data[0].id;

  const b2 = await postJson(`${restUrl}/businesses`, {
    owner_id: uid1, business_name: 'Physio Standort Süd', is_default: false,
  }, { Authorization: `Bearer ${tok1}`, Prefer: 'return=representation' });
  assert.equal(b2.status, 201, `Standort 2 anlegen fehlgeschlagen: ${JSON.stringify(b2)}`);
  const biz2 = b2.data[0].id;
  ergebnis.standorte = { biz1, biz2 };

  // 3. Wochenmuster in employee_standort_plan (Mo → Nord, Di → Süd) über PostgREST + RLS
  const sp1 = await postJson(`${restUrl}/employee_standort_plan`, {
    owner_id: uid1, employee_id: uid1, business_id: biz1, weekday: 1, gueltig_ab: '2026-12-01',
  }, { Authorization: `Bearer ${tok1}`, Prefer: 'return=representation' });
  assert.equal(sp1.status, 201, `Standortplan Mo fehlgeschlagen: ${JSON.stringify(sp1)}`);

  const sp2 = await postJson(`${restUrl}/employee_standort_plan`, {
    owner_id: uid1, employee_id: uid1, business_id: biz2, weekday: 2, gueltig_ab: '2026-12-01',
  }, { Authorization: `Bearer ${tok1}`, Prefer: 'return=representation' });
  assert.equal(sp2.status, 201, `Standortplan Di fehlgeschlagen: ${JSON.stringify(sp2)}`);

  // 4. RLS-Negativtest: Owner 2 sieht 0 Standorte und 0 Einsatzpläne von Owner 1
  const fremdBiz = await getJson(`${restUrl}/businesses?owner_id=eq.${uid1}`, { Authorization: `Bearer ${tok2}` });
  assert.equal(fremdBiz.status, 200);
  assert.equal(fremdBiz.data.length, 0, 'RLS-Negativtest: Owner 2 sieht 0 Standorte von Owner 1');

  const fremdPlan = await getJson(`${restUrl}/employee_standort_plan?owner_id=eq.${uid1}`, { Authorization: `Bearer ${tok2}` });
  assert.equal(fremdPlan.status, 200);
  assert.equal(fremdPlan.data.length, 0, 'RLS-Negativtest: Owner 2 sieht 0 Standortpläne von Owner 1');
  ergebnis.rlsNegativ = { fremdBiz: fremdBiz.data.length, fremdPlan: fremdPlan.data.length };

  // 5. PostgREST-Container neu starten und Persistenz prüfen
  execFileSync('docker', ['restart', 'praxura-abn-rest'], { stdio: 'ignore' });
  for (let i = 0; i < 30; i++) {
    try {
      const probe = await fetch(`${restUrl}/businesses?limit=1`, { headers: { Authorization: `Bearer ${tok1}` } });
      if (probe.ok) break;
    } catch { /* wartet auf Neustart */ }
    await new Promise((r) => setTimeout(r, 500));
  }
  const nachBiz = await getJson(`${restUrl}/businesses?owner_id=eq.${uid1}&order=business_name.asc`, { Authorization: `Bearer ${tok1}` });
  assert.equal(nachBiz.status, 200);
  assert.equal(nachBiz.data.length, 2, 'Beide Standorte nach Neustart vorhanden');

  const nachPlan = await getJson(`${restUrl}/employee_standort_plan?owner_id=eq.${uid1}&order=weekday.asc`, { Authorization: `Bearer ${tok1}` });
  assert.equal(nachPlan.status, 200);
  assert.equal(nachPlan.data.length, 2, 'Beide Wochenmuster-Zeilen nach Neustart vorhanden');
  assert.equal(nachPlan.data[0].business_id, biz1);
  assert.equal(nachPlan.data[1].business_id, biz2);
  ergebnis.persistenzNachNeustart = { standorte: nachBiz.data.length, planZeilen: nachPlan.data.length };

  console.log(JSON.stringify({ ok: true, ...ergebnis }));
} catch (err) {
  console.log(JSON.stringify({ ok: false, fehler: err instanceof Error ? err.message : String(err), ...ergebnis }));
  process.exitCode = 1;
} finally {
  try { execFileSync('bash', [STACK, 'down'], { stdio: 'ignore' }); } catch { /* ignore */ }
  try { rmSync(BOX_DIR, { recursive: true, force: true }); } catch { /* ignore */ }
}
process.exit(process.exitCode ?? 0);
