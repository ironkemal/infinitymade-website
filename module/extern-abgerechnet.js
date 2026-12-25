/**
 * extern-abgerechnet.js — Oberfläche zum Parallelbetrieb mit THEORG / einem anderen System (Ops #419, Restplan Schritt 4).
 *
 *   zeigeExternAbrechnung()  ersetzt bei „Kassenabrechnung extern“ die §302-Auswahl: markieren und zurücknehmen.
 *   renderExternSettings()   die zwei Einstellungen unter Einstellungen → Krankenkasse (nur Inhaber).
 *
 * Regeln und Rechte prüft der Server (api-backend/billing/api/extern-abgerechnet.routes.js).
 */

import { datumDe } from './datum.js?v=20261001a';
import { alsBerlinDatum } from './berlin-datum.js';
import { TEXT_KASSE_EXTERN } from './extern-betrieb.js?v=20261214c1';

/** @param {any} s */
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => (/** @type {Record<string, string>} */ ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }))[c]);

/**
 * @typedef {{ id: string, patient: string, nummer: string | null, heilmittel: string | null, ausstellungsdatum: string | null,
 *   erbracht: number, verordnet: number, letzte_behandlung: string | null, abbruch: boolean, extern_abgerechnet_am: string | null }} Zeile
 */

/**
 * @param {{ supabase: any, apiBase: string }} ctx @param {string} method @param {any} [body]
 * @returns {Promise<{ ok: boolean, status: number, daten: any }>}
 */
async function ruf({ supabase, apiBase }, method, body) {
  const { data } = await supabase.auth.getSession();
  const res = await fetch(`${apiBase}/billing/extern-abgerechnet`, {
    method,
    headers: { Authorization: `Bearer ${data?.session?.access_token || ''}`, ...(body ? { 'Content-Type': 'application/json' } : {}) },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const daten = await res.json().catch(() => ({}));
  if (res.status === 404 && !daten?.error) daten.error = 'Der Server kennt diese Funktion noch nicht. Bitte zuerst das Update abschließen.';
  return { ok: res.ok, status: res.status, daten };
}

/** @param {Zeile[]} zeilen @param {'offen' | 'markiert'} art */
export function tabelleHtml(zeilen, art) {
  if (!zeilen.length) {
    return `<p class="form-hint">${art === 'offen' ? 'Keine offene Kassenverordnung mit erbrachter Behandlung.' : 'Noch nichts markiert.'}</p>`;
  }
  return `<div style="overflow-x:auto;"><table class="data-table" style="width:100%;font-size:13px;">
    <thead><tr>
      <th style="width:44px;"><input type="checkbox" data-ext-alle="${art}" aria-label="Alle auswählen" style="width:18px;height:18px;"></th>
      <th>Patient</th><th>Verordnung</th><th>Heilmittel</th><th>Erbracht</th><th>${art === 'offen' ? 'Letzte Behandlung' : 'Extern abgerechnet'}</th>
    </tr></thead>
    <tbody>${zeilen.map((z) => `<tr>
      <td><input type="checkbox" data-ext-zeile="${art}" value="${esc(z.id)}" ${z.abbruch ? 'data-abbruch="1"' : ''} aria-label="${esc(z.patient)} auswählen" style="width:18px;height:18px;"></td>
      <td>${esc(z.patient)}</td>
      <td style="white-space:nowrap;">${esc(z.nummer || '—')} · ${esc(datumDe(z.ausstellungsdatum, '—'))}</td>
      <td>${esc(z.heilmittel || '—')}</td>
      <td style="white-space:nowrap;">${Number(z.erbracht)} von ${Number(z.verordnet)}${z.abbruch ? '<div style="font-size:11px;color:var(--text-muted);">noch nicht beendet</div>' : ''}</td>
      <td style="white-space:nowrap;">${esc(datumDe(art === 'offen' ? z.letzte_behandlung : z.extern_abgerechnet_am, '—'))}</td>
    </tr>`).join('')}</tbody></table></div>`;
}

/**
 * @param {HTMLElement} ziel
 * @param {{ supabase: any, apiBase: string, showToast: (t: string, art?: string) => void, showConfirmModal: (o: any) => Promise<boolean>, istInhaber: () => boolean }} ctx
 */
export async function zeigeExternAbrechnung(ziel, ctx) {
  const info = document.getElementById('abEinstiegNeuInfo');
  if (info) info.textContent = 'In THEORG / einem anderen System';
  const kopf = `<p class="form-hint" style="margin-bottom:12px;">${esc(TEXT_KASSE_EXTERN)} Praxura erstellt keine Abrechnungsdatei.
    Markieren Sie hier, was dort schon abgerechnet ist, dann verschwindet es aus den offenen Listen.</p>`;
  if (!ctx.istInhaber()) { ziel.innerHTML = `${kopf}<p class="form-hint">Markieren kann nur die Praxisinhaberin oder der Praxisinhaber.</p>`; return; }

  ziel.innerHTML = `${kopf}<p class="form-hint">Lade…</p>`;
  let r;
  try { r = await ruf(ctx, 'GET'); } catch { r = { ok: false, status: 0, daten: {} }; }
  if (!r.ok) {
    ziel.innerHTML = `${kopf}<p role="alert" style="color:var(--danger);font-size:13px;">${esc(r.daten?.error || 'Die Verordnungen konnten nicht geladen werden. Bitte erneut versuchen.')}</p>
      <button type="button" class="btn-ghost" data-ext-neu>Neu laden</button>`;
    ziel.querySelector('[data-ext-neu]')?.addEventListener('click', () => zeigeExternAbrechnung(ziel, ctx));
    return;
  }

  const heute = alsBerlinDatum(new Date().toISOString());
  ziel.innerHTML = `${kopf}
    <h4 style="font-size:14px;font-weight:600;margin:4px 0 8px;">Offen (${r.daten.offen.length})</h4>
    ${tabelleHtml(r.daten.offen, 'offen')}
    <div style="display:flex;gap:12px;align-items:flex-end;flex-wrap:wrap;margin:12px 0 22px;">
      <label style="font-size:12px;color:var(--text-muted);">Abgerechnet am
        <input class="form-input" type="date" data-ext-datum value="${esc(heute)}" max="${esc(heute)}" style="display:block;margin-top:2px;min-height:44px;">
      </label>
      <button type="button" class="btn-primary" data-ext-tun="offen" disabled style="min-height:44px;">Als extern abgerechnet markieren</button>
    </div>
    <h4 style="font-size:14px;font-weight:600;margin:4px 0 8px;">Zuletzt markiert (${r.daten.markiert.length})</h4>
    ${tabelleHtml(r.daten.markiert, 'markiert')}
    ${r.daten.markiert.length ? '<button type="button" class="btn-ghost" data-ext-tun="markiert" disabled style="min-height:44px;margin-top:10px;">Markierung zurücknehmen</button>' : ''}
    <p role="alert" data-ext-fehler hidden style="color:var(--danger);font-size:13px;margin-top:10px;"></p>`;
  verdrahte(ziel, ctx);
}

/** @param {HTMLElement} ziel @param {Parameters<typeof zeigeExternAbrechnung>[1]} ctx */
function verdrahte(ziel, ctx) {
  /** @param {string} art @returns {HTMLInputElement[]} */
  const boxen = (art) => [...ziel.querySelectorAll(`[data-ext-zeile="${art}"]`)].map((e) => /** @type {HTMLInputElement} */ (e));
  const knopf = (/** @type {string} */ art) => /** @type {HTMLButtonElement | null} */ (ziel.querySelector(`[data-ext-tun="${art}"]`));
  const TEXT = /** @type {Record<string, string>} */ ({ offen: 'als extern abgerechnet markieren', markiert: 'Markierung zurücknehmen' });

  /** @param {string} art */
  const stand = (art) => {
    const b = boxen(art); const n = b.filter((x) => x.checked).length;
    const k = knopf(art);
    if (k) {
      k.disabled = n === 0;
      k.textContent = n === 0 ? (art === 'offen' ? 'Als extern abgerechnet markieren' : TEXT.markiert)
        : art === 'offen' ? `${n} ${TEXT.offen}` : `${n} × ${TEXT.markiert}`;
    }
    const alle = /** @type {HTMLInputElement | null} */ (ziel.querySelector(`[data-ext-alle="${art}"]`));
    if (alle) { alle.checked = n > 0 && n === b.length; alle.indeterminate = n > 0 && n < b.length; }
  };

  for (const art of ['offen', 'markiert']) {
    for (const b of boxen(art)) b.addEventListener('change', () => stand(art));
    const alle = /** @type {HTMLInputElement | null} */ (ziel.querySelector(`[data-ext-alle="${art}"]`));
    alle?.addEventListener('change', () => { for (const b of boxen(art)) b.checked = alle.checked; stand(art); });
    knopf(art)?.addEventListener('click', () => ausfuehren(art));
  }

  /** @param {string} text */
  const fehler = (text) => {
    const el = /** @type {HTMLElement | null} */ (ziel.querySelector('[data-ext-fehler]'));
    if (el) { el.hidden = !text; el.textContent = text; }
  };

  /** @param {string} art */
  async function ausfuehren(art) {
    const gewaehlt = boxen(art).filter((b) => b.checked);
    const datum = (/** @type {HTMLInputElement | null} */ (ziel.querySelector('[data-ext-datum]')))?.value || '';
    const abbrueche = gewaehlt.filter((b) => b.dataset.abbruch === '1').length;
    fehler('');
    if (gewaehlt.length > 100) { fehler('Bitte höchstens 100 Verordnungen auf einmal auswählen.'); return; }
    if (art === 'offen' && !datum) { fehler('Bitte das Datum der externen Abrechnung angeben.'); return; }
    const eine = gewaehlt.length === 1;
    const ok = await ctx.showConfirmModal(art === 'offen' ? {
      title: eine ? 'Eine Verordnung markieren?' : `${gewaehlt.length} Verordnungen markieren?`,
      message: `Abgerechnet am ${datumDe(datum, datum)} in THEORG / einem anderen System. Praxura rechnet sie dann nicht mehr ab und sperrt Änderungen.`
        + (abbrueche ? ` Achtung: Bei ${abbrueche === 1 ? 'einer' : abbrueche} sind noch Einheiten offen. Mit dem Markieren gilt die Behandlung als beendet.` : ''),
      confirmText: 'Markieren',
    } : {
      title: eine ? 'Markierung zurücknehmen?' : `${gewaehlt.length} Markierungen zurücknehmen?`,
      message: 'Die Verordnungen gelten danach wieder als nicht abgerechnet. Nur zurücknehmen, wenn sie im anderen System nicht abgerechnet wurden.',
      confirmText: 'Zurücknehmen',
    });
    if (!ok) return;
    const k = knopf(art);
    if (k) k.disabled = true;
    try {
      const r = await ruf(ctx, 'POST', {
        ids: gewaehlt.map((b) => b.value),
        ...(art === 'offen' ? { datum, abbruchBestaetigt: abbrueche > 0 } : { zuruecknehmen: true }),
      });
      if (!r.ok) throw new Error(r.daten?.error || 'Die Markierung konnte nicht gespeichert werden.');
      ctx.showToast(art === 'offen' ? `${r.daten.anzahl} als extern abgerechnet markiert` : `${r.daten.anzahl} wieder offen`);
      await zeigeExternAbrechnung(ziel, ctx);
    } catch (e) {
      fehler(e instanceof Error ? e.message : 'Die Markierung konnte nicht gespeichert werden.');
      stand(art);
    }
  }
}

// ─── Einstellungen ───────────────────────────────────────────────────────────

/**
 * @param {{ supabase: any, profile: () => any, ownerId: () => string, apiBase: string,
 *   showToast: (t: string, art?: string) => void, showConfirmModal: (o: any) => Promise<boolean> }} deps
 */
export function renderExternSettings(deps) {
  const ziel = document.getElementById('externBetriebMount');
  if (!ziel) return;
  const prof = deps.profile();
  ziel.hidden = prof?.role !== 'owner';
  if (ziel.hidden) { ziel.innerHTML = ''; return; }
  const wahl = (/** @type {string} */ name, /** @type {string} */ titel, /** @type {string} */ hinweis, /** @type {boolean} */ extern) => `
    <div class="form-group">
      <label class="form-label" for="${name}">${titel}</label>
      <select class="form-select" id="${name}" aria-describedby="${name}Hinweis" style="max-width:340px;min-height:44px;">
        <option value="praxura" ${extern ? '' : 'selected'}>In Praxura</option>
        <option value="extern" ${extern ? 'selected' : ''}>THEORG / anderes System</option>
      </select>
      <div class="form-hint" id="${name}Hinweis">${hinweis}</div>
    </div>`;
  ziel.innerHTML = `
    <div style="margin-top:18px;padding-top:16px;border-top:1px solid var(--border);">
      ${wahl('setKasseExtern', 'Kassenabrechnung', 'Bei „THEORG / anderes System“ erstellt Praxura keine Kassenabrechnung, auch keine Testabrechnung. Privatrechnungen sind nicht betroffen.', prof?.kassenabrechnung_extern === true)}
      ${wahl('setZuzahlungKasse', 'Zuzahlung kassieren', 'Nur an einer Stelle kassieren, sonst zahlt der Patient doppelt. Wird in Praxura kassiert und in THEORG abgerechnet: Betrag und Zahldatum vor der Abrechnung in THEORG als bezahlt eintragen. Weicht der Betrag ab, bitte klären. Bei „THEORG / anderes System“ bleiben Einzug, Quittung und Zahlungsaufforderung der Zuzahlung Aufgabe der Praxis im anderen System.', prof?.zuzahlung_kasse === 'extern')}
      <button class="btn-primary" type="button" data-extern-speichern>Speichern</button>
    </div>`;
  ziel.querySelector('[data-extern-speichern]')?.addEventListener('click', (ev) => speichere(deps, /** @type {HTMLButtonElement} */ (ev.currentTarget)));
}

/** Rückfrage vor dem Umschalten der Kassenabrechnung. null = nicht prüfbar. @param {any} deps @param {boolean} extern @returns {Promise<string | null>} '' = keine Rückfrage nötig */
async function umschaltHinweis(deps, extern) {
  if (extern) {
    const { count, error } = await deps.supabase.from('prescriptions').select('id', { count: 'exact', head: true })
      .eq('owner_id', deps.ownerId()).in('abrechnung_status', ['in_abrechnung', 'rejected', 'teilabsetzung']);
    if (error) return null;
    return count ? `${count === 1 ? 'Eine Verordnung steckt' : `${count} Verordnungen stecken`} noch in einer Praxura-Abrechnung oder wurde${count === 1 ? '' : 'n'} abgesetzt. Nach dem Umstellen kann Praxura dafür keine Datei und keine Korrektur mehr erstellen. Rückmeldungen und Zahlungen lassen sich weiter eintragen.` : '';
  }
  const r = await ruf(deps, 'GET');
  if (!r.ok) return null;
  const n = r.daten.offen.length;
  return n ? `${n === 1 ? 'Eine Kassenverordnung mit erbrachter Behandlung ist' : `${n} Kassenverordnungen mit erbrachter Behandlung sind`} nicht als extern abgerechnet markiert. Praxura kann ${n === 1 ? 'sie' : 'diese'} danach abrechnen. Wurde davon schon etwas in THEORG abgerechnet, droht eine Doppelabrechnung. Bitte vorher unter „Abrechnung“ im Reiter „Krankenkasse“ markieren.` : '';
}

/** @param {any} deps @param {HTMLButtonElement} knopf */
async function speichere(deps, knopf) {
  const wert = (/** @type {string} */ id) => (/** @type {HTMLSelectElement | null} */ (document.getElementById(id)))?.value === 'extern';
  const prof = deps.profile();
  const neu = { kassenabrechnung_extern: wert('setKasseExtern'), zuzahlung_kasse: wert('setZuzahlungKasse') ? 'extern' : 'praxura' };
  knopf.disabled = true;
  try {
    if (neu.kassenabrechnung_extern !== (prof?.kassenabrechnung_extern === true)) {
      const hinweis = await umschaltHinweis(deps, neu.kassenabrechnung_extern);
      if (hinweis === null) throw new Error('HINWEIS');
      if (hinweis && !await deps.showConfirmModal({ title: 'Kassenabrechnung umstellen?', message: hinweis, confirmText: 'Trotzdem umstellen' })) return;
    }
    const { data, error } = await deps.supabase.from('profiles').update(neu).eq('id', deps.ownerId()).select('kassenabrechnung_extern, zuzahlung_kasse').maybeSingle();
    if (error || !data) throw error || new Error('LEER');
    Object.assign(prof, data);   // dashboard.js hält dieselbe Referenz — die Sperren greifen sofort
    deps.showToast('Einstellung gespeichert');
  } catch {
    deps.showToast('Die Einstellung konnte nicht gespeichert werden. Es gilt weiter der bisherige Stand.', 'error');
  } finally { knopf.disabled = false; }
}
