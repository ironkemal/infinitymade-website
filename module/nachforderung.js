/**
 * Nachforderung (VKZ 02): vergessene oder zu niedrig berechnete Leistungen an einem eingereichten Beleg nachfordern.
 *
 * Die Seite wählt nur Posten; was fehlt, was gesperrt ist und was es kostet, rechnet der Server
 * (`GET`/`POST /abrechnung/zeile/:id/nachforderung`). Die Summe hier ist eine Anzeige.
 */
import { fmtEur } from './geld.js?v=20260909';
import { fehlerHtml } from './liste-werkzeug.js?v=20261225bt2';

/** @param {unknown} s */
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c] || c));
const datum = (/** @type {string} */ d) => String(d).split('-').reverse().join('.');
const cent = (/** @type {number} */ n) => Math.round(n * 100);

/** Der Abschnitt unter einer Erstrechnung. @param {any[]} zeilen @param {{ verarbeitungskennzeichen?: string, status?: string }} ab */
export function nachforderungHtml(zeilen, ab) {
  if (ab?.verarbeitungskennzeichen === '02') return abweisungHtml(zeilen, ab);
  if (!zeilen?.length || ['02', '03', '04'].includes(String(ab?.verarbeitungskennzeichen)) || ab?.status === 'verworfen') return '';
  return `<details class="ab-nf">
    <summary>Vergessene Leistung nachfordern (VKZ 02)</summary>
    <p class="ab-nf-text">Für Leistungen, die beim Einreichen schon erbracht und auf dem Beleg bestätigt waren, aber vergessen
      oder zu niedrig berechnet wurden. Bitte zuerst die Angaben in Praxura berichtigen, nicht die Verordnung auf Papier. Unterschriften und
      Behandlungsunterlagen dürfen dafür nicht nachträglich geändert werden.</p>
    ${zeilen.map(z => `<div class="ab-nf-beleg">
      <div class="ab-nf-kopf"><span><code>${esc(z.belegnummer || '—')}</code> · ${esc(z.patient_name || '—')}</span>
        <button type="button" class="btn-ghost btn-sm" data-nf-pruefen="${esc(z.id)}">Beleg prüfen</button></div>
      <div data-nf-feld="${esc(z.id)}" aria-live="polite"></div>
    </div>`).join('')}
  </details>`;
}

/** Unter einer versendeten Nachforderung: Posten nach Abweisung wieder freigeben. @param {any[]} zeilen @param {any} ab */
function abweisungHtml(zeilen, ab) {
  if (!['erprobung', 'echt'].includes(ab.betriebsart) || !['heruntergeladen', 'gesendet', 'rejected'].includes(ab.status)
    || !zeilen?.length || zeilen.some(z => z.status !== 'eingereicht' || Number(z.absetzung_eur) > 0)) return '';
  return `<div class="ab-nf ab-nf-abweisung"><div class="ab-nf-beleg">
    <p class="ab-nf-text">Hat die Annahmestelle diese Datei abgewiesen (technisch fehlerhaft, nichts verarbeitet)? Dann lassen sich
      ihre Leistungen wieder freigeben und neu nachfordern. Bei einer Kürzung der Kasse ist das nicht der richtige Weg.</p>
    <button type="button" class="btn-ghost btn-sm" data-nf-abgewiesen="${esc(ab.id)}">Von der Annahmestelle abgewiesen</button>
    <p class="ab-nf-fehler" role="alert" hidden></p>
  </div></div>`;
}

/** Was der Server gefunden hat. @param {{ posten: any[], zuViel: any[], frist: string, fristAbgelaufen?: boolean }} v */
export function postenHtml(v) {
  const zuViel = v.zuViel.length ? `<p class="ab-nf-warn">Zu viel berechnet am ${esc([...new Set(v.zuViel.map(z => datum(z.datum)))].join(', '))}.
    Dafür entsteht keine Datei. Bitte der Kasse melden.</p>` : '';
  if (!v.posten.length) return `<p class="ab-nf-text">Nichts nachzufordern: Die Verordnung ergibt nichts, was noch nicht berechnet ist.</p>${zuViel}`;
  const frei = v.posten.some(p => !p.gesperrt);
  return `${v.posten.map(p => `<label class="ab-nf-posten">
      <input type="checkbox" data-nf-key="${esc(p.key)}" data-cent="${cent(p.einzelbetrag) * p.anzahl}" data-zz="${cent(p.zuzahlung) * p.anzahl}" ${p.gesperrt ? 'disabled' : ''}>
      <span>${esc(datum(p.datum))} · ${esc(p.positionsnummer)}${p.statt && p.statt !== p.positionsnummer ? ` statt ${esc(p.statt)}` : ''} · ${p.anzahl}×
        ${p.statt ? 'Differenz ' : ''}${esc(fmtEur(p.einzelbetrag))}${p.zuzahlung ? ` · Zuzahlung ${esc(fmtEur(p.zuzahlung * p.anzahl))}` : ''}
        ${p.gesperrt ? `<span class="ab-nf-sperre">${esc(p.sperrtext)}</span>` : ''}</span>
    </label>`).join('')}${zuViel}${frei ? `
    <p class="ab-nf-text">Frist: ${esc(datum(v.frist))}${v.fristAbgelaufen ? ' <strong>abgelaufen</strong>' : ''} (neun Monate, der Eingang bei der Kasse zählt). Die Nachforderung ist eine
      eigene Datei, ohne Urbelege. Wurde auch etwas gekürzt, die Korrekturrechnung (VKZ 04) vorher oder gleichzeitig einreichen.
      Die Zuzahlung (10 % des nachgeforderten Betrags, falls zuzahlungspflichtig) schuldet die versicherte Person zusätzlich; Praxura erstellt dafür keine Rechnung.</p>
    <p class="ab-nf-summe" role="status">Bitte Leistungen wählen.</p>
    <button type="button" class="btn-primary btn-sm" data-nf-erstellen disabled>Nachforderung erstellen (VKZ 02)</button>` : ''}
    <p class="ab-nf-fehler" role="alert" hidden></p>`;
}

/**
 * @param {HTMLElement} wurzel @param {any} ctx Abhängigkeiten der Abrechnungsansicht
 * @param {() => Promise<unknown>} neuLaden nach einer erstellten Datei
 */
export function verdrahteNachforderung(wurzel, ctx, neuLaden) {
  wurzel.querySelectorAll('[data-nf-abgewiesen]').forEach((el) => {
    const knopf = /** @type {HTMLButtonElement} */ (el);
    knopf.addEventListener('click', () => ctx.showHtmlModal({
      title: 'Datei abgewiesen?', confirmText: 'Ja, Leistungen freigeben',
      html: '<p style="margin:0;font-size:14px;line-height:1.5;">Datei von der Annahmestelle abgewiesen, nichts bezahlt. Danach gelten ihre Leistungen nicht mehr als gefordert. Datei und Nummer bleiben gespeichert.</p>',
      onConfirm: () => { gibFrei(ctx, knopf, neuLaden); },
    }));
  });
  wurzel.querySelectorAll('[data-nf-pruefen]').forEach((knopf) => knopf.addEventListener('click', () => {
    const id = /** @type {HTMLElement} */ (knopf).dataset.nfPruefen;
    const feld = /** @type {HTMLElement | null} */ (wurzel.querySelector(`[data-nf-feld="${id}"]`));
    if (feld) pruefe(ctx, String(id), feld, neuLaden);
  }));
}

async function gibFrei(ctx, knopf, neuLaden) {
  if (knopf.disabled) return;
  const fehler = /** @type {HTMLElement} */ (knopf.parentElement?.querySelector('.ab-nf-fehler'));
  fehler.hidden = true;
  knopf.disabled = true;
  try {
    const { res, json } = await ruf(ctx, `${knopf.dataset.nfAbgewiesen}/nachforderung-abgewiesen`, { bestaetigt: true });
    if (!res.ok) throw new Error(json.error || `HTTP ${res.status}`);
    ctx.showToast?.('Leistungen freigegeben. Bitte am ersten Beleg neu nachfordern.');
    await neuLaden();
  } catch (e) {
    console.error('[nachforderung]', e);
    fehler.textContent = e.message || 'Die Freigabe ist fehlgeschlagen.';
    fehler.hidden = false;
    knopf.disabled = false;
  }
}

async function ruf(ctx, pfad, body) {
  const { data: { session } } = await ctx.supabase.auth.getSession();
  if (!session?.access_token) throw new Error('Nicht angemeldet');
  const res = await fetch(`${ctx.apiBase}/billing/abrechnung/${pfad}`, {
    ...(body ? { method: 'POST', body: JSON.stringify(body) } : {}),
    headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + session.access_token },
  });
  return { res, json: await res.json().catch(() => ({})) };
}

async function pruefe(ctx, id, feld, neuLaden) {
  feld.innerHTML = '<p class="ab-nf-text">Lädt…</p>';
  try {
    const { res, json } = await ruf(ctx, `zeile/${id}/nachforderung`);
    if (!res.ok) throw new Error(json.error || `HTTP ${res.status}`);
    feld.innerHTML = postenHtml(json);
  } catch (e) {
    console.error('[nachforderung]', e);
    feld.innerHTML = fehlerHtml(`Konnte nicht geprüft werden: ${e.message}`);
    feld.querySelector('[data-hw-aktion="neu-laden"]')?.addEventListener('click', () => pruefe(ctx, id, feld, neuLaden));
    return;
  }
  const knopf = /** @type {HTMLButtonElement | null} */ (feld.querySelector('[data-nf-erstellen]'));
  if (!knopf) return;
  const gewaehlt = () => /** @type {HTMLInputElement[]} */ ([...feld.querySelectorAll('[data-nf-key]:checked')]);
  const summe = (/** @type {string} */ feldname) => gewaehlt().reduce((a, x) => a + Number(x.dataset[feldname]), 0);
  feld.addEventListener('change', () => {
    knopf.disabled = !gewaehlt().length;
    const text = feld.querySelector('.ab-nf-summe');
    if (text) text.textContent = gewaehlt().length
      ? `Nachforderung ${fmtEur(summe('cent') / 100)}, davon Zuzahlung ${fmtEur(summe('zz') / 100)}, Kassenanteil ${fmtEur((summe('cent') - summe('zz')) / 100)}.`
      : 'Bitte Leistungen wählen.';
  });
  knopf.addEventListener('click', () => sende(ctx, id, feld, knopf, { posten: gewaehlt().map(x => x.dataset.nfKey), gesehenCent: summe('cent') }, neuLaden));
}

async function sende(ctx, id, feld, knopf, body, neuLaden) {
  if (knopf.disabled) return;
  const fehler = /** @type {HTMLElement} */ (feld.querySelector('.ab-nf-fehler'));
  fehler.hidden = true;
  knopf.disabled = true;
  try {
    const { res, json } = await ruf(ctx, `zeile/${id}/nachforderung`, body);
    if (json.code === 'NACHFORDERUNG_BESTAETIGEN') {
      // Eine Rückfrage ist kein Fehler: kein roter Text daneben.
      knopf.disabled = false;
      ctx.showHtmlModal({ title: 'Leistung bestätigt?', confirmText: 'Ja, nachfordern',
        html: `<p style="margin:0;font-size:14px;line-height:1.5;">${esc(json.error)}</p>`,
        onConfirm: () => { sende(ctx, id, feld, knopf, { ...body, bestaetigt: true }, neuLaden); } });
      return;
    }
    if (!res.ok) throw new Error(json.error || `HTTP ${res.status}`);
    ctx.showToast?.(`Nachforderung erstellt: ${json.sammelRechnungsnummer} · VKZ 02 ✓`);
    if (json.begleitzettelFehler) ctx.showToast?.('Der Begleitzettel fehlt. In der neuen Datei „Neu erzeugen“ wählen.', 'error');
    await neuLaden();
  } catch (e) {
    console.error('[nachforderung]', e);
    fehler.textContent = e.message || 'Nachforderung fehlgeschlagen.';
    fehler.hidden = false;
    knopf.disabled = false;
  }
}
