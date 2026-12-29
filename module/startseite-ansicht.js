/** Authgebundener Viewadapter der bestätigten Startgestaltung. Keine Datenabfragen.
 * Nur Renderinseln ersetzen Markup; alle aktuellen Aufgaben/KPI/Gaps/Schedule-Knoten
 * werden mit Rückkehrankern bewegt. Eigentum ihrer Handler bleibt beim Bestand.
 */
import { begruessung, heutigeTermine, alsNaechstes, abstandText, dauerMin, tageszeile, zuErledigen, nutzbareLuecken, beginnfristen } from './startseite-darstellung.js?v=20261230sd2';
import { uhrzeitBerlin } from './termin-heute.js?v=20261228rv1';
import { alsBerlinDatum } from './berlin-datum.js';
import { createHandlungsbedarfKarte, handlungsbedarfHtml } from './startseite-handlungsbedarf-karte.js?v=20261230of5';
import { ladeGeld, geldHtml } from './startseite-geld.js?v=20261225sa2';
import { DOKU_OFFEN_TAGE, ladeOffeneDoku } from './behandlungsdoku-daten.js?v=20261230of5';
import { dokuOffenKarteHtml } from './doku-offen.js?v=20261230of5';
import { on } from './signal.js?v=20260813';
import { zeigeUpdatekarte } from './testbox-updatekarte.js?v=20261230of5';
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const SVG = (p, w = 18) => `<svg viewBox="0 0 24 24" width="${w}" height="${w}" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${p}</svg>`;
const ICON = {
  pfeil: SVG('<path d="M9 6l6 6-6 6"/>', 16),
  rechts: SVG('<path d="M5 12h14M13 6l6 6-6 6"/>', 16),
  kalender: SVG('<rect x="3" y="4" width="18" height="18" rx="2"/><path d="M16 2v4M8 2v4M3 10h18"/>'),
  akte: SVG('<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6"/>'),
  haus: SVG('<path d="M3 11l9-8 9 8"/><path d="M5 10v10h14V10"/>', 14),
  warn: SVG('<path d="M12 9v4M12 17h.01"/><path d="M10.3 3.9L1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z"/>'),
  uhr: SVG('<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>'),
  post: SVG('<path d="M4 4h16v16H4z"/><path d="M4 7l8 6 8-6"/>'),
  haken: SVG('<path d="M20 6L9 17l-5-5"/>'),
};
const TODO_ICON = { 'vo-ueberfaellig': ICON.warn, 'vo-bald': ICON.uhr, anfragen: ICON.post };


let kontext = () => null;
let zustand = { laden: true, fehler: false, liste: [], stand: null };
// V6.F06 (podoloji): Für die Inhaberin speist die Handlungsbedarf-Rechnung auch „Zu erledigen“, damit derselbe Fall
// nicht zwei Zahlen hat (alte Kacheln zählen gueltig_bis). null = unbekannt; ohne Karte (Mitarbeiterin) bleibt die Altquelle.
let bedarfLesen = null;
const inLeiste = panel => document.querySelector(`#sidebarNav .sidebar-item[data-panel="${panel}"]`);
const zahlAus = id => { const e = document.getElementById(id); const n = Number(e?.textContent); return e && Number.isFinite(n) ? n : null; };
const voKpiDa = () => { const e = document.getElementById('physioRezKpi'); return !!e && e.dataset.pxStatus === 'ok' && e.style.display !== 'none' && !e.hidden; };
const istOwner = () => kontext()?.rolle?.() === 'owner';
// V9.08 (physio-Bildabnahme 17.11.2026): bei mehreren Behandlern heute nennt jede Zeile, bei wem der Termin ist (Empfang).
const behandlerVon = b => { if (!istOwner() || new Set(zustand.liste.map(x => x?.user_id).filter(Boolean)).size < 2) return ''; return (kontext()?.behandler?.() || []).find(m => m?.id === b?.user_id)?.name || ''; };
const berlinStunde = d => Number(new Intl.DateTimeFormat('de-DE', {hour:'numeric',hourCycle:'h23',timeZone:'Europe/Berlin'}).formatToParts(d).find(x=>x.type==='hour')?.value);
const datumLang = d => new Intl.DateTimeFormat('de-DE',{weekday:'long',day:'numeric',month:'long',timeZone:'Europe/Berlin'}).format(d);
const leistung = b => b.services?.title || 'Termin';
function kopfHtml() {
  const jetzt = new Date();
  const zeile = zustand.laden ? 'Termine werden geladen …' : zustand.fehler ? 'Termine konnten nicht geladen werden' : tageszeile(zustand.liste);
  return `<div class="px-start-kopf"><h1>${esc(begruessung(berlinStunde(jetzt)))}</h1>
    <p>${esc(datumLang(jetzt))} · ${esc(zeile)}</p></div>`;
}

function fehlerHtml(text) {
  return `<div class="px-karte-zustand"><p>${esc(text)}</p><button type="button" class="px-knopf px-knopf--zweit" data-aktion="neu-laden">Erneut versuchen</button></div>`;
}

function naechstesHtml() {
  let inhalt;
  if (zustand.laden) inhalt = '<div class="px-karte-zustand"><div class="px-skelett"></div><div class="px-skelett px-skelett--kurz"></div></div>';
  else if (zustand.fehler) inhalt = fehlerHtml('Der nächste Termin konnte nicht geladen werden.');
  else {
    const { termin, danach } = alsNaechstes(zustand.liste);
    if (!termin) {
      inhalt = `<div class="px-naechstes-kopf"><div class="px-zeile"><h2>Als Nächstes</h2></div>
        <p class="px-naechstes-leer">${zustand.liste.length ? 'Heute stehen keine weiteren Termine an.' : 'Heute stehen keine Termine an.'}</p></div>
        <div class="px-naechstes-rumpf"><div class="px-aktionen"><button type="button" class="px-knopf" data-aktion="kalender">${ICON.kalender}<span>Zum Kalender</span></button></div></div>`;
    } else {
      const d = dauerMin(termin);
      const sub = [esc(leistung(termin)), d ? `${d} Min` : '', esc(behandlerVon(termin)), termin.hausbesuch ? `${ICON.haus}Hausbesuch` : ''].filter(Boolean).map((x) => `<span>${x}</span>`).join('');
      const danachHtml = danach.length
        ? `<div class="px-danach"><h3>Danach</h3><ul>${danach.map((b) => `<li><span class="t">${esc(uhrzeitBerlin(b.start_time))}</span><span class="n">${esc(b.customer_name || 'Ohne Namen')} · ${esc(leistung(b))}</span>${b.hausbesuch ? '<span class="px-pille">Hausbesuch</span>' : '<span></span>'}</li>`).join('')}</ul></div>`
        : '<div class="px-danach"><h3>Danach</h3><p class="px-leise">Keine weiteren Termine heute.</p></div>';
      inhalt = `<div class="px-naechstes-kopf">
          <div class="px-zeile"><h2>Als Nächstes</h2><span class="px-pille px-pille--voll">${esc(abstandText(termin))}</span></div>
          <div class="px-naechstes-haupt"><span class="zeit">${esc(uhrzeitBerlin(termin.start_time))}</span><span class="name">${esc(termin.customer_name || 'Ohne Namen')}</span></div>
          <div class="px-naechstes-sub">${sub}</div>
        </div>
        <div class="px-naechstes-rumpf">
          <div class="px-aktionen">
            <button type="button" class="px-knopf" data-aktion="kalender">${ICON.kalender}<span>Im Kalender öffnen</span></button>
            ${termin.lead_id ? `<button type="button" class="px-knopf px-knopf--zweit" data-aktion="akte" data-lead="${esc(termin.lead_id)}">${ICON.akte}<span>Patientenakte</span></button>` : ''}
          </div>
          ${danachHtml}
        </div>`;
    }
  }
  return `<section class="px-karte px-k-next" aria-label="Als Nächstes">${inhalt}</section>`;
}

function todoHtml() {
  const badge = document.getElementById('anfragenNavBadge');
  const anfrageZahl = badge?.dataset.pxStatus === 'ok' && /^\d+$/.test(badge.dataset.pxCount || '') ? Number(badge.dataset.pxCount) : null;
  const quellen = {
    anfragen: inLeiste('anfragen') && Number.isSafeInteger(anfrageZahl) ? anfrageZahl : null,
    voUeberfaellig: inLeiste('verordnungen') && voKpiDa() ? zahlAus('rezKpiOverdue') : null,
    voBald: inLeiste('verordnungen') && voKpiDa() ? zahlAus('rezKpiSoon') : null,
  };
  let fristen = null;
  if (bedarfLesen) {
    const s = bedarfLesen();
    fristen = beginnfristen(inLeiste('verordnungen') && !s?.laden && !s?.fehler ? s?.daten : null);
    quellen.voUeberfaellig = fristen.voUeberfaellig; quellen.voBald = fristen.voBald;
  }
  const zeilen = zuErledigen({ ...quellen, mindestens: fristen?.mindestens });
  // Nur berechtigte Quellen verlangen; jede muss erfolgreich bekannt sein.
  const relevant = [...(inLeiste('anfragen') ? [quellen.anfragen] : []), ...(inLeiste('verordnungen') ? [quellen.voUeberfaellig, quellen.voBald] : [])];
  const bekannt = relevant.length > 0 && relevant.every(n => n !== null);
  const teilweise = inLeiste('verordnungen') && fristen?.stand === 'teilweise';
  // Unbekannt bleibt sichtbar (nie als 0), aber benannt statt pauschal (podoloji 13.11.2026).
  const fehlt = [inLeiste('anfragen') && quellen.anfragen === null ? 'Online-Anfragen' : '', inLeiste('verordnungen') && !teilweise && (quellen.voUeberfaellig === null || quellen.voBald === null) ? 'Verordnungsfristen' : ''].filter(Boolean);
  const luecken = [fehlt.length ? `Nicht verfügbar: ${esc(fehlt.join(', '))}.` : '', teilweise ? 'Nicht alle Verordnungsfristen konnten geprüft werden.' : ''].filter(Boolean).join(' ');
  const rumpf = zeilen.length
    ? `<div class="px-todo">${zeilen.map((z) => {
      const ziel = inLeiste(z.ziel) ? z.ziel : '';
      return `<button type="button" class="px-todo-zeile px-ton-${z.ton}" ${ziel ? `data-ziel="${ziel}"` : 'disabled'}>
        <span class="kachel">${TODO_ICON[z.id] || ''}</span>
        <span class="text"><b>${esc(z.titel)}</b><small>${esc(z.text)}</small></span>
        <span class="zahl">${z.mindestens ? `mind. ${z.zahl}` : z.zahl}</span><span class="pfeil">${ziel ? ICON.pfeil : ''}</span></button>`;
    }).join('')}</div>${luecken ? `<div class="px-karte-zustand"><p>${luecken}</p></div>` : ''}`
    : bekannt
      ? `<div class="px-karte-zustand px-karte-zustand--ruhig">${ICON.haken}<p>Keine Beginnfristen oder Anfragen offen.</p></div>` // V9.09: genau sagen, was geprüft ist (Verordnungen-Karte zählt Folgetermine/Pausen eigens)
      : `<div class="px-karte-zustand"><p>${luecken || 'Hinweise sind gerade nicht verfügbar.'}</p></div>`; // V9.03: benennen, was fehlt
  // V6.F02 (E8): der frühere „Überblick“ (Fristen, No-Shows, Abwesenheiten, Geburtstage) ist von hier aus erreichbar.
  const mehr = inLeiste('ueberblick')
    ? `<div class="px-karte-fuss"><button type="button" class="px-fuss-knopf" data-ziel="ueberblick">Fristen, Nichterscheinen und Abwesenheiten ${ICON.rechts}</button></div>` : '';
  return `<section class="px-karte px-k-todo" aria-labelledby="pxTodoTitel">
    <div class="px-karte-kopf"><div><h2 id="pxTodoTitel">Zu erledigen</h2><p>Was heute Aufmerksamkeit braucht</p></div></div>${rumpf}${mehr}</section>`;
}

/** V6.F03: „Freie Zeit“ liest die schon gerenderten Lücken (renderGapsForDate → #gapsList, je eingeloggter Person)
 *  und zeigt nur nutzbare von heute. Keine Abfrage; der Originalknoten bleibt für seinen Lader im DOM. */
function freiHtml() {
  const liste = document.getElementById('gapsList'), titel = document.getElementById('gapsDateLabel');
  const zustandP = (t, ruhig = false) => `<div class="px-karte-zustand${ruhig ? ' px-karte-zustand--ruhig' : ''}"><p>${esc(t)}</p></div>`;
  if (!liste) return zustandP('Freie Zeiten sind gerade nicht verfügbar.');
  if (liste.querySelector('.gaps-loading')) return '<div class="px-karte-zustand"><div class="px-skelett"></div><div class="px-skelett px-skelett--kurz"></div></div>';
  // Der Originallader folgt dem Kalendertag; zeigt er nicht heute, nichts Falsches als „heute“ ausgeben.
  if (titel && titel.textContent.trim() !== 'Freie Zeiten') return zustandP('Die Kalenderansicht zeigt gerade einen anderen Tag.');
  const leer = liste.querySelector('.gap-empty');
  if (leer) return zustandP(leer.textContent.trim() || 'Heute keine freie Zeit.', !leer.classList.contains('gap-fehler'));
  const roh = [...liste.querySelectorAll('.gap-card-time')].map(e => { const [start, end] = e.textContent.split('-').map(s => s.trim()); return { start, end }; });
  const teile = new Intl.DateTimeFormat('de-DE', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone: 'Europe/Berlin' }).formatToParts(new Date());
  const jetztMin = Number(teile.find(t => t.type === 'hour')?.value) * 60 + Number(teile.find(t => t.type === 'minute')?.value);
  const { liste: frei, summeMin } = nutzbareLuecken(roh, { jetztMin });
  if (!frei.length) return zustandP('Heute keine freie Zeit ab 30 Minuten mehr.', true);
  const dauer = (m) => (m >= 60 ? `${Math.floor(m / 60)} Std${m % 60 ? ` ${m % 60} Min` : ''}` : `${m} Min`);
  return `<div class="px-frei"><p class="px-frei-summe"><b>${esc(dauer(summeMin))}</b> frei · ab 30 Minuten</p>
    <ul class="px-frei-liste">${frei.map(l => `<li><span class="t">${esc(l.start)} – ${esc(l.end)}</span><span class="d">${esc(dauer(l.dauer))}</span></li>`).join('')}</ul></div>`;
}

function listeHtml() {
  let rumpf;
  if (zustand.laden) rumpf = '<div class="px-karte-zustand"><div class="px-skelett"></div><div class="px-skelett"></div><div class="px-skelett px-skelett--kurz"></div></div>';
  else if (zustand.fehler) rumpf = fehlerHtml('Die Termine von heute konnten nicht geladen werden.');
  else if (!zustand.liste.length) rumpf = '<div class="px-karte-zustand px-karte-zustand--ruhig"><p>Heute sind keine Termine eingetragen.</p></div>';
  else {
    const l = zustand.liste;
    const vorbei = l.filter((b) => b.zustand === 'vorbei').length;
    const hb = l.filter((b) => b.hausbesuch).length;
    const naechster = alsNaechstes(l).termin;
    // „vorbei“ klingt nach „behandelt“, auch bei Nichterscheinen (podoloji 13.11.2026): nur zählen, was noch kommt.
    const meta = [`${l.length - vorbei} noch offen`, hb ? `${hb} ${hb === 1 ? 'Hausbesuch' : 'Hausbesuche'}` : ''].filter(Boolean).join(' · ');
    rumpf = `<div class="px-summe"><div><b>Gesamt</b><small>${esc(meta)}</small></div><span class="zahl">${l.length}</span></div>
      <ul class="px-termine">${l.map((b) => {
        const ende = b === naechster ? '<span class="px-pille px-pille--voll">als Nächstes</span>'
          : b.zustand === 'laeuft' ? '<span class="px-pille">läuft</span>'
          : b.hausbesuch ? '<span class="px-pille">Hausbesuch</span>' : '';
        const klick = (b.lead_id ? `data-aktion="akte" data-lead="${esc(b.lead_id)}"` : 'disabled') + (b.id ? ` data-termin="${esc(b.id)}"` : '');
        return `<li><button type="button" class="px-termin${b.zustand === 'vorbei' ? ' ist-vorbei' : ''}${b === naechster ? ' ist-naechster' : ''}" ${klick}>
          <span class="t">${esc(uhrzeitBerlin(b.start_time))}</span>
          <span class="mitte"><span class="n">${esc(b.customer_name || 'Ohne Namen')}${b.hausbesuch ? ICON.haus : ''}</span><span class="s">${esc(leistung(b))}${behandlerVon(b) ? ` · ${esc(behandlerVon(b))}` : ''}</span></span>
          <span class="ende">${ende}</span></button></li>`;
      }).join('')}</ul>`;
  }
  const datum = new Intl.DateTimeFormat('de-DE', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'Europe/Berlin' }).format(new Date());
  return `<section class="px-karte px-k-list" aria-labelledby="pxListeTitel">
    <div class="px-karte-kopf"><div><h2 id="pxListeTitel">Termine heute</h2><p>${esc(datum)}${istOwner() ? '' : ' · nur Ihre Termine'}</p></div></div>
    ${rumpf}
    <div class="px-karte-fuss"><button type="button" class="px-fuss-knopf" data-aktion="kalender">Zum Kalender ${ICON.rechts}</button></div></section>`;
}

export function montiereStartansicht(k) {
 const panel = document.getElementById('panel-overview');
 if (!panel || panel.dataset.pxStartAdapter || !k?.uid?.() || !['owner','employee'].includes(k.rolle?.())) return null;
 const boundScope = k.scope?.() || `${k.rolle()}:${k.uid()}`;
 panel.dataset.pxStartAdapter = '1'; kontext = () => k;
 // Handlungsbedarf (V6.F02): nur Inhaberin (Rolle owner UND uid = Mandant), sonst Karte nicht im DOM und 0 Reads.
 const hb = k.hb;
 const voNeu = istOwner() && !!hb?.supabase && typeof hb.ownerId === 'function' && k.uid() === hb.ownerId();
 const root = document.createElement('div'); root.id = 'pxStartseite'; root.className = 'px-start'; root.hidden = true;
 // Slots werden nur einmal angelegt. Insbesondere der Aufgabenslot ist keine Renderinsel.
 // V6.F07 (Melih 13.11.): DOM-Folge = Telefon-Folge (Verordnungen vor Termine heute), damit die Tab-Folge nicht zurückspringt.
 root.innerHTML = `<div data-start-insel="kopf"></div><div class="px-start-raster"><div data-start-insel="next" style="display:contents"></div><div data-start-insel="todo" style="display:contents"></div><div data-start-insel="doku-offen" style="display:contents"></div><section class="px-karte px-k-vo"><div class="px-karte-kopf"><h2>Verordnungen</h2></div>${voNeu ? '<div data-start-insel="bedarf"></div>' : '<div data-start-slot="vo"></div><p class="px-karte-zustand" data-start-vo-unbekannt>Verordnungszahlen sind noch nicht verfügbar.</p>'}</section><section class="px-karte px-k-list"><div data-start-insel="liste" style="display:contents"></div><details class="px-start-bestand"><summary>Kalenderansicht und Filter</summary><div data-start-slot="kalender"></div></details></section><section class="px-karte px-k-frei"><div class="px-karte-kopf"><h2>Freie Zeit</h2></div><div data-start-insel="frei" style="display:contents"></div><div class="px-frei-ziel" data-start-slot="frei"></div></section><div class="px-start-aufgaben" data-start-slot="aufgaben"></div></div>`;
 // V6.B03: Zahlen nur, wenn Inhaberin = Mandant und eine API-Basis da ist (guvenlik 14.11.: owner, uid===ownerId, neues Design).
 const geldNeu = voNeu && typeof k.api === 'function' && !!k.api();
 if(istOwner()){
  const finance=document.createElement('section');finance.className='px-karte px-k-geld';
  finance.innerHTML='<div class="px-karte-kopf"><div><h2>Abrechnung</h2>'+(geldNeu?'<p>Alle Standorte</p>':'')+'</div></div>'+(geldNeu?'<div data-start-insel="geld"></div>':'<div class="px-karte-zustand"><p>Finanzübersicht ist hier noch nicht verfügbar.</p></div>')+'<div class="px-karte-fuss"><button type="button" class="px-fuss-knopf" data-ziel="abrechnung-start">Abrechnung öffnen</button></div>';
  root.querySelector('.px-start-raster').append(finance);
 }
 const moves = [ ['#startAufgaben','aufgaben'], ...(voNeu ? [] : [['#physioRezKpi','vo']]), ['.gaps-section','frei'], ['.today-section','kalender'] ].map(([sel,slot])=>{
  const node=panel.querySelector(sel); if(!node)return null;
  const anchor=document.createComment('start-original:'+slot); node.before(anchor);
  return {node,anchor,slot};
 }).filter(Boolean);
 const replaced=[...panel.children].filter(n=>n.matches('.panel-header,#welcomeOverview,#todayKpiBlock'+(voNeu?',#physioRezKpi':'')));
 // V6.F05: Mitarbeiterin behält die Altkacheln (gueltig_bis); im neuen Design neutral wie V6.F01, beim Abschalten zurück.
 const voLbl=voNeu?[]:[['.rez-kpi-overdue .rez-kpi-lbl','Beginnfrist überschritten'],['.rez-kpi-soon .rez-kpi-lbl','Beginnfrist ≤ 7 Tage']].map(([sel,neu])=>{const e=panel.querySelector('#physioRezKpi '+sel);return e?{e,alt:e.textContent,neu}:null;}).filter(Boolean);
 // V6.F07 (podoloji/Melih 13.11.): „in Therapie“ sagt in der Podologie nichts (laufende Behandlungsserie ohne Fristbezug).
 // Nur markieren; ausgeblendet wird ausschließlich unter data-design="neu" (design/startseite.css), Alt bleibt gleich.
 if(!voNeu && k.sektor?.()==='podologie')panel.querySelector('#physioRezKpi .rez-kpi-active')?.setAttribute('data-px-start-aus','');
 panel.prepend(root);
 zeigeUpdatekarte(root.querySelector('.px-start-raster'), { getToken: async () => (await hb.supabase?.auth.getSession())?.data?.session?.access_token }); // vorübergehend, nur Testboxen (O-302)
 const bedarfKontext = () => {
  const ownerId = hb.ownerId?.(), gemeinsam = hb.patientsGemeinsam?.(), rolle = k.rolle?.(), uid = k.uid?.();
  return { rolle, uid, ownerId, businessId: hb.businessId?.() ?? null, patientsGemeinsam: typeof gemeinsam === 'boolean' ? gemeinsam : null,
    bereit: rolle === 'owner' && !!uid && uid === ownerId && (k.scope?.() || `${rolle}:${uid}`) === boundScope, supabase: hb.supabase, scope: k.scope?.() };
 };
 const bedarf = voNeu ? createHandlungsbedarfKarte({ kontext: bedarfKontext, heute: () => alsBerlinDatum(new Date()), zeichne: () => redraw() }) : null;
 bedarfLesen = bedarf ? () => bedarf.lesen() : null;
 // V6.B03 Abrechnungskarte: Generation + Kontext nach dem await prüfen (guvenlik-Auflage 8); Ergebnis höchstens 5 Min alt.
 let geld = { status: 'laden' }, geldNr = 0, geldAbbruch = null, geldStand = 0;
 const geldKontextOk = () => istOwner() && k.uid?.() === hb.ownerId?.() && document.documentElement.dataset.design === 'neu' && (k.scope?.() || `${k.rolle?.()}:${k.uid?.()}`) === boundScope;
 async function geldLaden({ erzwingen = false } = {}) {
  if (!geldNeu || !geldKontextOk() || (!erzwingen && geld.status === 'ok' && Date.now() - geldStand < 300000)) return;
  const nr = ++geldNr; geldAbbruch?.abort(); const c = new AbortController(); geldAbbruch = c;
  geld = { status: 'laden' }; redraw();
  const r = await ladeGeld({ supabase: hb.supabase, apiBase: k.api(), signal: c.signal });
  if (nr !== geldNr || c.signal.aborted || !geldKontextOk()) return;
  geld = r.status === 'ok' ? r : { status: 'fehler' }; geldStand = r.status === 'ok' ? Date.now() : 0; redraw();
 }
 const geldLeeren = () => { geldNr++; geldAbbruch?.abort(); geldAbbruch = null; geld = { status: 'laden' }; geldStand = 0; };
 // S9b-A (E51): „Dokumentation offen“ für Logopädie — Inhabung sieht alle Lücken, Mitarbeitende mit Recht „Notizen“ nur eigene Termine.
 // Schaltet KEINE weiteren Inhalte des Handlungsbedarfs für Mitarbeitende frei.
 const dokuOffenAktiv = typeof k.darfNotizen === 'function' && k.sektor?.() !== 'podologie' && !!hb?.supabase && typeof hb.ownerId === 'function';
 let dokuOffen = { verfuegbar: false, fehler: false, laden: false, eintraege: [], tage: DOKU_OFFEN_TAGE }, dokuNr = 0, dokuStand = 0, dokuHtml = '';
 const dokuKontextOk = () => dokuOffenAktiv && k.darfNotizen() && document.documentElement.dataset.design === 'neu' && (k.scope?.() || `${k.rolle?.()}:${k.uid?.()}`) === boundScope;
 async function dokuOffenLaden({ erzwingen = false } = {}) {
  if (!dokuKontextOk() || (!erzwingen && dokuStand && Date.now() - dokuStand < 60000)) return;
  const nr = ++dokuNr;
  const bekannt = dokuOffen.eintraege.length > 0 || !!dokuOffen.bekannt;
  dokuOffen = { ...dokuOffen, verfuegbar: true, laden: true, fehler: false, bereiche: ['stimme', 'ergo'] }; redraw();
  const r = await ladeOffeneDoku(hb.supabase, { ownerId: hb.ownerId(), heuteIso: alsBerlinDatum(new Date()), tage: DOKU_OFFEN_TAGE, nurUserId: istOwner() ? null : k.uid(), bereiche: ['stimme', 'ergo'] });
  if (nr !== dokuNr || !dokuKontextOk()) return;
  dokuOffen = { ...r, bekannt, laden: false }; dokuStand = r.fehler ? 0 : Date.now(); redraw();
 }
 // Eintrag, Storno oder Abschluss: sofort nachziehen, Meldungsserien zu einem Laden bündeln. Beim Zurückkommen gilt die Minute.
 let dokuUhr = 0;
 const dokuNachziehen = () => { clearTimeout(dokuUhr); dokuUhr = window.setTimeout(() => dokuOffenLaden({ erzwingen: true }), 250); };
 if (dokuOffenAktiv) {
  for (const thema of ['behandlungsnotizen:changed', 'bookings:changed', 'verordnungen:changed']) on(thema, dokuNachziehen);
  document.addEventListener('praxura:uebersicht', () => dokuOffenLaden());
 }
 const dokuOffenLeeren = () => { dokuNr++; dokuOffen = { verfuegbar: false, fehler: false, laden: false, eintraege: [], tage: DOKU_OFFEN_TAGE }; dokuStand = 0; };
 const insel = (name,html) => { const e=root.querySelector(`[data-start-insel="${name}"]`); if(e.innerHTML!==html)e.innerHTML=html; };
 function redraw() {
  if(root.hidden)return;
  const focus=document.activeElement, key=focus?.dataset?.termin || focus?.dataset?.aktion || focus?.dataset?.ziel;
  const own = ['owner','employee'].includes(k.rolle?.()) && !!k.uid?.() && (k.scope?.() || `${k.rolle()}:${k.uid()}`) === boundScope;
  if(!own){toggle(false);return;}
  insel('kopf',kopfHtml()); insel('next',naechstesHtml()); insel('todo',todoHtml());
  // Die bestätigte Listenkarte wird in ihre eigene Insel entpackt, nie um aktuelle Slots herum.
  const temp=document.createElement('template'); temp.innerHTML=listeHtml();
  insel('liste',temp.content.firstElementChild.innerHTML);
  insel('frei',freiHtml());
  if(bedarf)insel('bedarf',handlungsbedarfHtml(bedarf.lesen(),{erreichbar:!!inLeiste('verordnungen')}));
  else root.querySelector('[data-start-vo-unbekannt]').hidden=voKpiDa();
  const dokuNeu=dokuKontextOk()?dokuOffenKarteHtml(dokuOffen,{kontext:'neu',nurEigene:!istOwner(),sektor:k.sektor?.(),esc}):'';if(dokuNeu!==dokuHtml){dokuHtml=dokuNeu;insel('doku-offen',dokuNeu);}   // eigener Vergleich, sonst klappt „Weitere anzeigen“ jede Minute zu
  if(geldNeu)insel('geld',geldHtml(geldKontextOk()?geld:{status:'laden'}));
  if(focus && !focus.isConnected && key){const target=[...root.querySelectorAll('[data-termin],[data-aktion],[data-ziel]')].find(e=>e.dataset.termin===key||e.dataset.aktion===key||e.dataset.ziel===key);target?.focus({preventScroll:true});}
 }
 let anfragenAngestossen=false;
 function toggle(neu = document.documentElement.dataset.design === 'neu') {
  root.hidden=!neu;
  for(const m of moves){if(neu)root.querySelector(`[data-start-slot="${m.slot}"]`).append(m.node);else m.anchor.after(m.node);}
  for(const n of replaced)neu?n.setAttribute('data-px-start-ersetzt',''):n.removeAttribute('data-px-start-ersetzt');
  for(const l of voLbl)l.e.textContent=neu?l.neu:l.alt;
  redraw();
  if(bedarf){if(neu)bedarf.laden();else bedarf.leeren();}
  if(dokuOffenAktiv){if(neu)dokuOffenLaden();else dokuOffenLeeren();}
  if(geldNeu){if(neu)geldLaden();else geldLeeren();}
  // V9.05: Anfragen-Zähler lud bisher erst beim Öffnen von „Anfragen“ → „Zu erledigen“ blieb dauerhaft „nicht verfügbar“. Einmal je Seite, nur neu, nur wenn erreichbar.
  if(neu && !anfragenAngestossen && inLeiste('anfragen') && typeof k.anfragenLaden==='function'){anfragenAngestossen=true;Promise.resolve().then(()=>k.anfragenLaden()).catch(()=>{});}
 }
 root.addEventListener('click', e=>{
  const dLead=e.target.closest('[data-doku-offen-lead]');if(dLead){k.akte?.(dLead.getAttribute('data-doku-offen-lead'));return;}
  if(e.target.closest('[data-doku-offen-neu]')){dokuOffenLaden({erzwingen:true});return;}
  const b=e.target.closest('[data-aktion],[data-ziel]');if(!b||b.disabled)return;
  if(b.dataset.aktion==='neu-laden')k.neuLaden?.();
  else if(b.dataset.aktion==='bedarf-neu')bedarf?.laden({erzwingen:true});
  else if(b.dataset.aktion==='geld-neu')geldLaden({erzwingen:true});
  else if(b.dataset.aktion==='akte')k.akte?.(b.dataset.lead);
  else {let target=b.dataset.ziel || (b.dataset.aktion==='kalender'?'calendar':null);if(target==='abrechnung-start' && !inLeiste(target))target='rechnungen'; // nur ein Geldbereich: kein Sammeleintrag
   if(target && inLeiste(target))k.springe?.(target);}
 });
 const obs=new MutationObserver(redraw);
 for(const id of ['gapsList','gapsDateLabel']){const node=document.getElementById(id);if(node)obs.observe(node,{childList:true,subtree:true,characterData:true});}
 for(const id of ['physioRezKpi','anfragenNavBadge']){const node=document.getElementById(id);if(node)obs.observe(node,{childList:true,subtree:true,characterData:true,attributes:true,attributeFilter:['data-px-status','data-px-count','style','hidden']});}
 const nav=document.getElementById('sidebarNav');
 if(nav)new MutationObserver(()=>{const badge=document.getElementById('anfragenNavBadge');if(badge)obs.observe(badge,{childList:true,subtree:true,characterData:true,attributes:true,attributeFilter:['data-px-status','data-px-count','style','hidden']});redraw();}).observe(nav,{childList:true,subtree:true});
 setInterval(()=>{if(root.hidden || !panel.classList.contains('active'))return;const today=new Intl.DateTimeFormat('en-CA',{timeZone:'Europe/Berlin'}).format(new Date());if(zustand.tag && zustand.tag!==today){zustand={...zustand,laden:false,fehler:true,liste:[],stand:null};bedarf?.laden({erzwingen:true});}else zustand.liste=heutigeTermine(zustand.liste,{uid:k.uid(),nurEigene:!istOwner()});redraw();},60000);
 new MutationObserver(()=>toggle()).observe(document.documentElement,{attributes:true,attributeFilter:['data-design']});
 window.addEventListener('beforeprint',()=>toggle(false));window.addEventListener('afterprint',()=>toggle());
 toggle();
 return { termine({bookings=[],error=null,laden=false,date=new Date()}={}) {
  // Nur der vollständige heutige Snapshot des vorhandenen Loaders. Andere Tage nie als heute ausgeben.
  const heute = new Intl.DateTimeFormat('en-CA',{timeZone:'Europe/Berlin'});
  zustand={laden,tag:heute.format(date),fehler:!!error || heute.format(date)!==heute.format(new Date()),liste:heutigeTermine(bookings,{uid:k.uid(),nurEigene:!istOwner()}),stand:laden?null:new Date()};redraw();
 }, aktualisieren:redraw };
}
