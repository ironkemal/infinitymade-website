/**
 * ergo-blanko-plan.js — Therapieplan einer Ergo-Blankoverordnung und Druck „Information zur Zuzahlung“ (E9b, Teil 2).
 *
 * Warum: Die Praxis hält Heilmittel, Frequenz, Dauer und Zahl der Termine fest (Vertrag § 125a, § 6) und nennt vor Beginn
 * schriftlich die voraussichtliche Zuzahlung (§ 3). Nichts wird vorgeschlagen; der Betrag kommt vom Server
 * (api-backend/lib/blanko-plan.js). Der Plan ist nie eine Abrechnungsmenge.
 * Zuerst benutzt: verordnung-detail.js unter der Heilmittelwahl.
 */
import { brandingAus } from './branding.js?v=20261214c1';
import { datumDe } from './datum.js?v=20261001a';
import { istBeratungCode, istErgoBlankoRx, istOhneZiCode, positionKurzname } from './ergo-blanko-behandlung.js?v=20261230of2';
import { esc } from './start-aufgaben.js?v=20261225bt2';

const euro = (/** @type {number} */ n) => new Intl.NumberFormat('de-DE', { style: 'currency', currency: 'EUR' }).format(n);
const zahl = (/** @type {string} */ s) => (/^\d+$/.test(s.trim()) ? Number(s) : null);

/** Satz zur voraussichtlichen Zuzahlung. @param {any} z  { betrag, grund, blatt, anteil } */
export function zuzahlungSatz(z) {
  if (z?.grund === 'kein_plan') return 'Voraussichtliche Zuzahlung: Bitte zuerst den Therapieplan ausfüllen und speichern.';
  if (z?.grund === 'befreit') return 'Voraussichtliche Zuzahlung: keine, die versicherte Person ist befreit oder unter 18.';
  if (z?.grund === 'keine_gesetzliche') return 'Für diese Verordnung gibt es keine gesetzliche Zuzahlung.';
  if (z?.hinweis) return `Voraussichtliche Zuzahlung: ${z.hinweis}`;
  if (typeof z?.betrag !== 'number') return 'Die voraussichtliche Zuzahlung konnte nicht berechnet werden.';
  return `Voraussichtliche Zuzahlung: ${euro(z.betrag)} (${euro(z.anteil)} Anteil an den geplanten Leistungen und ${euro(z.blatt)} je Verordnung).`;
}

/** Ist eine Beratung im Umfeld geplant, ohne dass ein Hausbesuch verordnet ist? @param {any} rx @param {any} plan */
const beratungOhneHausbesuch = (rx, plan) => !rx.hausbesuch && (plan.zeilen || []).some((/** @type {any} */ z) => istBeratungCode(rx.heilmittel_items?.[z.heilmittel_index]?.code));

/** @param {any} rx @param {any} zuzahlung */
export function blankoPlanHtml(rx, zuzahlung) {
  const plan = rx.therapieplan || {};
  const fest = !!(rx.belegnummer || rx.abrechnung_id || rx.extern_abgerechnet_am || rx.status === 'billed');
  const aus = fest ? ' disabled' : '';
  const zeilen = (rx.heilmittel_items || []).map((/** @type {any} */ it, /** @type {number} */ i) => {
    const z = (plan.zeilen || []).find((/** @type {any} */ x) => x.heilmittel_index === i) || {};
    const name = esc(positionKurzname(it?.code, it?.bezeichnung));
    const ohneZeit = istOhneZiCode(it?.code);
    return `<div class="blanko-plan-zeile" data-plan-zeile="${i}"${ohneZeit ? ' data-ohne-zeit="1"' : ''}>
      <span>${name}</span>
      <label>Termine<input class="form-input" inputmode="numeric" maxlength="3" data-plan-termine value="${esc(z.termine ?? '')}"${aus}></label>
      ${ohneZeit ? '<span class="blanko-hm-meta">ohne Zeitangabe</span>' : `<label>Minuten je Termin<select class="form-input" data-plan-minuten${aus}><option value="">Bitte wählen</option>${Array.from({ length: 12 }, (_, n) => `<option value="${n + 1}"${z.intervalle_je_termin === n + 1 ? ' selected' : ''}>${(n + 1) * 15}</option>`).join('')}</select></label>`}
    </div>`;
  }).join('');
  return `<section class="blanko-hm-wahl" data-blanko-plan-karte>
    <div class="blanko-hm-kopf"><strong>Therapieplan</strong>${plan.am ? `<span class="blanko-hm-meta">Stand ${esc(datumDe(plan.am))}</span>` : ''}</div>
    <div class="blanko-plan-zeile">
      <span>Insgesamt</span>
      <label>Termine<input class="form-input" inputmode="numeric" maxlength="3" data-plan-gesamt value="${esc(plan.termine ?? '')}"${aus}></label>
      <label>Frequenz<input class="form-input" maxlength="60" data-plan-frequenz value="${esc(plan.frequenz ?? '')}"${aus}></label>
    </div>
    <div class="blanko-plan-zeile">
      <span>Analyse des ergotherapeutischen Bedarfs (54003)</span>
      <label class="blanko-plan-breit">Einmal zu Beginn<select class="form-input" data-plan-analyse${aus}><option value="">Bitte wählen</option><option value="ja"${plan.analyse === true ? ' selected' : ''}>geplant</option><option value="nein"${plan.analyse === false ? ' selected' : ''}>nicht geplant</option></select></label>
    </div>
    ${zeilen}
    ${beratungOhneHausbesuch(rx, plan) ? '<p class="blanko-hm-meta" data-plan-mehraufwand>Findet die Beratung im Umfeld zu Hause oder in einer Einrichtung statt, kommt der Mehraufwand (59972) mit Zuzahlung dazu. Er ist im Betrag nicht enthalten.</p>' : ''}
    <p class="blanko-hm-meta" data-plan-zuzahlung aria-live="polite">${esc(zuzahlungSatz(zuzahlung))}</p>
    <div class="blanko-hm-aktionen">
      ${fest ? '' : '<button type="button" class="btn-primary btn-sm" data-plan-speichern>Therapieplan speichern</button>'}
      <button type="button" class="btn-ghost btn-sm" data-plan-drucken${typeof zuzahlung?.betrag === 'number' && zuzahlung.grund !== 'keine_gesetzliche' ? '' : ' hidden'}>Information zur Zuzahlung drucken</button>
    </div>
    <p class="blanko-hm-fehler" data-plan-fehler role="alert" hidden></p>
  </section>`;
}

/**
 * Eingabe lesen. Leere Zeilen gelten als nicht geplant, halb ausgefüllte gehen zur Prüfung an den Server.
 * @param {ParentNode} wurzel
 */
export function lesePlan(wurzel) {
  const wert = (/** @type {ParentNode} */ w, /** @type {string} */ s) => /** @type {HTMLInputElement | null} */ (w.querySelector(s))?.value ?? '';
  const zeilen = [...wurzel.querySelectorAll('[data-plan-zeile]')].flatMap((el) => {
    const z = /** @type {HTMLElement} */ (el), termine = wert(z, '[data-plan-termine]'), minuten = wert(z, '[data-plan-minuten]');
    if (!termine.trim() && !minuten) return [];
    return [{ heilmittel_index: Number(z.dataset.planZeile), termine: zahl(termine), intervalle_je_termin: z.dataset.ohneZeit ? 0 : zahl(minuten) }];
  });
  return { termine: zahl(wert(wurzel, '[data-plan-gesamt]')), frequenz: wert(wurzel, '[data-plan-frequenz]').trim(),
    analyse: /** @type {Record<string, boolean>} */ ({ ja: true, nein: false })[wert(wurzel, '[data-plan-analyse]')] ?? null, zeilen };
}

/**
 * Druckseite nach Vertrag § 125a, § 3 Abs. 1 und 2. @param {{ rx: any, praxis: any, zuzahlung: any, jetzt?: Date }} p
 */
export function zuzahlungInfoHtml({ rx, praxis: roh, zuzahlung, jetzt = new Date() }) {
  const praxis = brandingAus(roh), p = rx.leads || {}, plan = rx.therapieplan || {};
  const heute = new Intl.DateTimeFormat('de-DE', { timeZone: 'Europe/Berlin', day: '2-digit', month: '2-digit', year: 'numeric' }).format(jetzt);
  const zeilen = (plan.zeilen || []).map((/** @type {any} */ z) => {
    const it = rx.heilmittel_items?.[z.heilmittel_index];
    return `<li>${esc(positionKurzname(it?.code, it?.bezeichnung))}: ${esc(z.termine)} ${z.termine === 1 ? 'Termin' : 'Termine'}${z.intervalle_je_termin ? `, je ${z.intervalle_je_termin * 15} Minuten` : ''}</li>`;
  }).join('');
  return `<!DOCTYPE html><html lang="de"><head><meta charset="utf-8"><title>Information zur Zuzahlung</title><style>
  @page { size: A4; margin: 20mm; } body { font-family: -apple-system, "Segoe UI", Helvetica, Arial, sans-serif; color: #000; background: #fff; font-size: 11pt; line-height: 1.45; margin: 0; }
  h1 { font-size: 16pt; margin: 10mm 0 4mm; } .betrag { font-size: 13pt; font-weight: 700; } .linie { margin-top: 18mm; border-top: .5pt solid #000; width: 90mm; padding-top: 1mm; font-size: 9pt; }
  @media screen { body { padding: 20mm; max-width: 210mm; margin: 0 auto; } }</style></head><body>
<div><strong>${esc(praxis.name)}</strong><br>${esc(praxis.strasse)}<br>${esc(praxis.plzOrt)}</div>
<h1>Information zur Zuzahlung</h1>
<p>Für: <strong>${esc([p.first_name, p.last_name].filter(Boolean).join(' '))}</strong><br>Blankoverordnung Ergotherapie vom ${esc(datumDe(String(rx.ausstellungsdatum || '').slice(0, 10)))}</p>
<p>Bei einer Blankoverordnung entscheidet die Praxis nach medizinisch-therapeutischen Gesichtspunkten über Auswahl und Dauer der Therapie und über die Frequenz der Termine. Deshalb kann sich die Höhe der gesetzlichen Zuzahlung ändern.</p>
<p>Geplant sind ${esc(plan.termine)} ${plan.termine === 1 ? 'Termin' : 'Termine'}, Frequenz: ${esc(plan.frequenz)}.</p><ul>${plan.analyse ? '<li>Analyse des ergotherapeutischen Bedarfs: einmal zu Beginn</li>' : ''}${zeilen}</ul>${beratungOhneHausbesuch(rx, plan) ? '<p>Findet die Beratung im häuslichen oder sozialen Umfeld vor Ort statt, kommt ein Mehraufwand mit gesetzlicher Zuzahlung hinzu. Er ist im Betrag nicht enthalten.</p>' : ''}
<p class="betrag">${esc(zuzahlungSatz(zuzahlung))}</p>
<p>Haben Sie am Ende zu viel gezahlt, erstattet die Praxis Ihnen den Betrag und ändert die Quittung. Werden mehr oder andere Leistungen erbracht als geplant, kann sich die Zuzahlung erhöhen.</p>
<p>${esc(heute)}</p><div class="linie">Erhalten: Unterschrift der versicherten Person oder ihrer Vertretung</div>
<script>window.addEventListener('load', function () { window.print(); });<\/script></body></html>`;
}

/**
 * @param {HTMLElement | null} host
 * @param {{ supabase: any, apiBase: string, rx: any, toast?: (text: string, art?: string) => void, neuLaden: () => Promise<any> | void, veraltet?: () => boolean, fenster?: any }} o
 */
export async function mountBlankoPlan(host, { supabase, apiBase, rx, toast, neuLaden, veraltet = () => false, fenster = globalThis.window }) {
  if (!host || !istErgoBlankoRx(rx) || rx.status === 'parsed') return;
  if (!rx.heilmittel_items?.length) {
    host.innerHTML = '<p class="blanko-hm-meta">Therapieplan: Bitte zuerst oben die Heilmittel wählen.</p>';
    return;
  }
  const ruf = async (/** @type {any} */ mehr = {}) => {
    const { data: { session } } = await supabase.auth.getSession();
    const res = await fetch(`${apiBase}/rezept/${encodeURIComponent(rx.id)}/therapieplan`, { ...mehr, headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session?.access_token || ''}` } });
    const json = await res.json().catch(() => null);
    if (!res.ok) throw Object.assign(new Error(json?.error || 'Der Therapieplan konnte nicht geladen werden.'), { bekannt: true });
    return json;
  };
  /** @type {any} */ let stand;
  try { stand = await ruf(); } catch (e) {
    if (!veraltet()) host.innerHTML = `<p class="blanko-hinweis-box" role="alert">${esc(/** @type {any} */ (e)?.bekannt ? /** @type {Error} */ (e).message : 'Der Therapieplan konnte nicht geladen werden. Bitte neu laden.')}</p>`;
    return;
  }
  if (veraltet()) return;
  const mitPlan = { ...rx, therapieplan: stand.therapieplan };
  host.innerHTML = blankoPlanHtml(mitPlan, stand.zuzahlung);
  const fehlerEl = /** @type {HTMLElement} */ (host.querySelector('[data-plan-fehler]'));
  const zeigeFehler = (/** @type {string} */ text) => { fehlerEl.textContent = text; fehlerEl.hidden = !text; };
  const druckKnopf = /** @type {HTMLButtonElement} */ (host.querySelector('[data-plan-drucken]'));
  // Nach einer Eingabe passt der gedruckte Betrag nicht mehr: erst speichern.
  host.addEventListener('input', () => { druckKnopf.hidden = true; });

  host.querySelector('[data-plan-speichern]')?.addEventListener('click', async (ev) => {
    const knopf = /** @type {HTMLButtonElement} */ (ev.currentTarget);
    zeigeFehler(''); knopf.disabled = true;
    try {
      await ruf({ method: 'POST', body: JSON.stringify({ expected_updated_at: rx.updated_at || null, therapieplan: lesePlan(host) }) });
      toast?.('Therapieplan gespeichert.');
      await neuLaden();
    } catch (e) {
      zeigeFehler(/** @type {any} */ (e)?.bekannt ? /** @type {Error} */ (e).message : 'Der Therapieplan konnte nicht gespeichert werden. Bitte erneut versuchen.');
    } finally { knopf.disabled = false; }
  });

  druckKnopf.addEventListener('click', async () => {
    const w = fenster.open('', '_blank');
    if (!w) { toast?.('Das Fenster wurde blockiert. Bitte Fenster für diese Seite erlauben.', 'error'); return; }
    const [{ data: patient }, { data: praxis }] = await Promise.all([
      supabase.from('leads').select('first_name, last_name').eq('id', rx.patient_id).maybeSingle(),
      supabase.from('profiles').select('id, business_name, owner_first_name, owner_last_name, street, house_number, plz, zip, city, phone, ik_number').eq('id', rx.owner_id).maybeSingle(),
    ]).catch(() => [{ data: null }, { data: null }]);
    if (!patient || !praxis) { w.close(); toast?.('Patient oder Praxisdaten konnten nicht geladen werden.', 'error'); return; }
    w.document.open(); w.document.write(zuzahlungInfoHtml({ rx: { ...mitPlan, leads: patient }, praxis, zuzahlung: stand.zuzahlung })); w.document.close();
  });
}
