import test from 'node:test';
import assert from 'node:assert/strict';
import {
  KONTO_ZUGANG_FELDER,
  kontoZugangSelect,
  leseBearerToken,
  pruefeKontoZugang,
} from './konto-zugang.js';

test('kontoZugangSelect: liefert Basisspalten und dedupliziert Zusatzspalten', () => {
  assert.equal(kontoZugangSelect(), KONTO_ZUGANG_FELDER);
  assert.equal(
    kontoZugangSelect('sector, id, role, business_name'),
    'id, role, owner_id, is_active, plan_status, sector, business_name',
  );
});

test('leseBearerToken: akzeptiert nur echtes Bearer-Präfix', () => {
  assert.equal(leseBearerToken({ headers: { authorization: 'Bearer abc.123' } }), 'abc.123');
  assert.equal(leseBearerToken({ headers: { authorization: 'Basic abc123' } }), null);
  assert.equal(leseBearerToken({ headers: { authorization: 'Bearer ' } }), null);
  assert.equal(leseBearerToken({ headers: {} }), null);
  assert.equal(leseBearerToken(null), null);
});

test('pruefeKontoZugang: aktiver Inhaber und Inhaber nach Stripe-Kündigung (is_active=false) zulässig', () => {
  assert.deepEqual(
    pruefeKontoZugang({ id: 'owner-1', role: 'owner', owner_id: null, is_active: true, plan_status: 'active' }, 'owner-1'),
    { ok: true, tenantId: 'owner-1', role: 'owner' },
  );
  assert.deepEqual(
    pruefeKontoZugang({ id: 'owner-1', role: 'owner', owner_id: null, is_active: false, plan_status: 'canceled' }, 'owner-1'),
    { ok: true, tenantId: 'owner-1', role: 'owner' },
  );
});

test('pruefeKontoZugang: gelöschter Inhaber oder gelöschter Mitarbeiter wird abgewiesen (403)', () => {
  assert.deepEqual(
    pruefeKontoZugang({ id: 'owner-1', role: 'owner', owner_id: null, is_active: false, plan_status: 'deleted' }, 'owner-1'),
    { ok: false, status: 403, error: 'Konto gelöscht' },
  );
  assert.deepEqual(
    pruefeKontoZugang({ id: 'emp-1', role: 'employee', owner_id: 'owner-1', is_active: true, plan_status: 'deleted' }, 'emp-1'),
    { ok: false, status: 403, error: 'Konto gelöscht' },
  );
});

test('pruefeKontoZugang: Mitarbeiter nur mit is_active === true und fremder owner_id zulässig (fail closed)', () => {
  assert.deepEqual(
    pruefeKontoZugang({ id: 'emp-1', role: 'employee', owner_id: 'owner-1', is_active: true, plan_status: 'active' }, 'emp-1'),
    { ok: true, tenantId: 'owner-1', role: 'employee' },
  );
  // Deaktiviert, unbekannt (null) oder fehlendes Feld (undefined) → 403 Zugang deaktiviert
  for (const aktiv of [false, null, undefined]) {
    assert.deepEqual(
      pruefeKontoZugang({ id: 'emp-1', role: 'employee', owner_id: 'owner-1', is_active: aktiv, plan_status: 'active' }, 'emp-1'),
      { ok: false, status: 403, error: 'Zugang deaktiviert' },
    );
  }
  // Verwaiste oder selbstreferenzierende owner_id → 403 Forbidden (nie Rückfall auf eigene ID)
  assert.deepEqual(
    pruefeKontoZugang({ id: 'emp-1', role: 'employee', owner_id: null, is_active: true, plan_status: 'active' }, 'emp-1'),
    { ok: false, status: 403, error: 'Forbidden' },
  );
  assert.deepEqual(
    pruefeKontoZugang({ id: 'emp-1', role: 'employee', owner_id: 'emp-1', is_active: true, plan_status: 'active' }, 'emp-1'),
    { ok: false, status: 403, error: 'Forbidden' },
  );
});

test('pruefeKontoZugang: fehlendes Profil, ID-Mismatch, fehlende Owner-ID oder fremde Rolle → 403; Owner-Tenant bleibt eigene ID', () => {
  assert.deepEqual(pruefeKontoZugang(null, 'u-1'), { ok: false, status: 403, error: 'Profile not found' });
  assert.deepEqual(
    pruefeKontoZugang({ id: 'owner-2', role: 'owner', owner_id: null, is_active: true, plan_status: 'active' }, 'owner-1'),
    { ok: false, status: 403, error: 'Forbidden' },
  );
  // Auch eine gesetzte owner_id darf den Owner-Tenant nicht umbiegen (tenantId bleibt profile.id)
  assert.deepEqual(
    pruefeKontoZugang({ id: 'owner-1', role: 'owner', owner_id: 'other-owner', is_active: true, plan_status: 'active' }, 'owner-1'),
    { ok: true, tenantId: 'owner-1', role: 'owner' },
  );
  assert.deepEqual(
    pruefeKontoZugang({ id: 'u-1', role: 'admin', owner_id: null, is_active: true, plan_status: 'active' }, 'u-1'),
    { ok: false, status: 403, error: 'Forbidden' },
  );
});
