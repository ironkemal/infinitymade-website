/**
 * leistungen-liste.js — die Leistungsübersicht als Tabelle, nach Kostenträger
 * gruppiert.
 *
 * Warum es das gibt
 * ─────────────────
 * Die Übersicht war eine Kachelwand: jede Leistung eine Karte, alle gleich
 * groß, alle untereinander weg. Rückmeldung aus der Beta: „Kachel-Chaos
 * vereinfachen und tabellarisch/gruppiert darstellen", und vor allem „klare
 * Trennung nach Abrechnungsart: GKV bundeseinheitlich, Privat, Selbstzahler,
 * BG."
 *
 * Der zweite Teil war bisher gar nicht abbildbar. Unterschieden wurde nur
 * implizit — `gkv_position_nr` gesetzt hieß GKV, leer hieß Privat. Selbstzahler
 * und BG gab es schlicht nicht.
 *
 * Warum es trotzdem schon ohne die neue Spalte läuft
 * ─────────────────────────────────────────────────
 * `services.kostentraeger_typ` kommt per Migration
 * (`supabase/migrations/20260902090000_services_kostentraeger_typ.sql`). Bis die gelaufen ist, ist die
 * Spalte nicht da und jeder Datensatz liefert `undefined`. Deshalb entscheidet
 * `kostentraegerTyp()` mit Rückfall auf die alte, implizite Regel: die Ansicht
 * funktioniert vorher und nachher, und die Migration verbessert sie, statt sie
 * zu ermöglichen. Anders herum hätte ein Deploy vor der Migration eine leere
 * Leistungsliste bedeutet — in einer Praxis, die damit arbeitet.
 */

const escapeHtml = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
}[c]));

/**
 * Die Gruppen in der Reihenfolge, in der die Praxis sie braucht: GKV zuerst,
 * weil dort das Geld herkommt; „Intern" zuletzt, weil es keine Leistung am
 * Patienten ist.
 */
export const TYP_GRUPPEN = [
  { typ: 'gkv', label: 'GKV — bundeseinheitliche Vergütung', hinweis: '§125 SGB V · Preise und Positionsnummern sind vorgegeben' },
  { typ: 'privat', label: 'Privat', hinweis: 'Eigene Preise' },
  { typ: 'selbstzahler', label: 'Selbstzahler', hinweis: 'Ohne Verordnung, Patient zahlt selbst' },
  { typ: 'bg', label: 'BG — Berufsgenossenschaft', hinweis: 'Arbeitsunfall / Berufskrankheit' },
  { typ: 'intern', label: 'Intern', hinweis: 'Blocker und Zuschläge — erscheinen nicht in der Patientenauswahl' },
];

/** Privat und Selbstzahler zeigen keine Kassenbegriffe, auch nicht die Positionsnummer (S11). @param {string} art */
export const istOhneKasse = (art) => art === 'privat' || art === 'selbstzahler';

/**
 * Welcher Kostenträgertyp gilt für diese Leistung?
 *
 * Reihenfolge der Entscheidung — jede Stufe hat einen Grund:
 *   1. `is_internal` schlägt alles. Ein Blocker ist keine abrechenbare Leistung,
 *      auch wenn er zufällig eine Positionsnummer trüge.
 *   2. Die gepflegte Spalte, sobald es sie gibt.
 *   3. Rückfall auf die alte implizite Regel, damit die Ansicht auch vor der
 *      Migration und bei nie bearbeiteten Altdaten etwas anzeigt.
 */
export function kostentraegerTyp(leistung) {
  if (!leistung) return 'privat';
  if (leistung.is_internal) return 'intern';
  const gepflegt = leistung.kostentraeger_typ;
  if (gepflegt && TYP_GRUPPEN.some(g => g.typ === gepflegt)) return gepflegt;
  return (leistung.gkv_position_nr && String(leistung.gkv_position_nr).trim()) ? 'gkv' : 'privat';
}

/**
 * Gruppiert und sortiert. Leere Gruppen fallen raus — eine Praxis ohne
 * BG-Leistungen soll keine leere BG-Tabelle sehen.
 */
export function gruppiereLeistungen(leistungen = []) {
  const nachTyp = new Map(TYP_GRUPPEN.map(g => [g.typ, []]));
  for (const l of leistungen) {
    const typ = kostentraegerTyp(l);
    (nachTyp.get(typ) || nachTyp.get('privat')).push(l);
  }
  return TYP_GRUPPEN
    .map(g => ({ ...g, leistungen: (nachTyp.get(g.typ) || []).sort(
      (a, b) => String(a.title || '').localeCompare(String(b.title || ''), 'de')) }))
    .filter(g => g.leistungen.length > 0);
}

/**
 * Die Dauer-/Preis-Zelle. `price_config.durations` ist die aktive Quelle;
 * `duration_minutes` + `price` sind der Altbestand.
 */
function dauerZelle(l, formatEur) {
  const cfg = l.price_config?.durations;
  if (cfg) {
    const aktiv = Object.entries(cfg)
      .filter(([, v]) => v && v.active)
      .map(([k, v]) => ({ min: parseInt(k, 10), preis: v.price }))
      .sort((a, b) => a.min - b.min);
    if (!aktiv.length) return '<span class="srv-chip srv-chip-warn">Keine aktive Dauer</span>';
    return aktiv.map(d =>
      `<span class="srv-chip">${d.min} Min${d.preis != null ? ' · ' + formatEur(d.preis) : ''}</span>`
    ).join(' ');
  }
  const preis = l.price != null ? ' · ' + formatEur(l.price) : '';
  return `<span class="srv-chip">${l.duration_minutes || '–'} Min${preis}</span>`;
}

function mitarbeiterZelle(l, teamMembers) {
  const namen = (l.employee_services || []).map(es => {
    const m = teamMembers.find(tm => tm.id === es.employee_id);
    return m ? (m.business_name || m.email?.split('@')[0]) : null;
  }).filter(Boolean);
  // Keine Zuordnung heißt in dieser Anwendung „alle dürfen" — das muss dastehen,
  // sonst liest man es als „niemand".
  return namen.length ? escapeHtml(namen.join(', ')) : '<span class="srv-alle">Alle</span>';
}

/**
 * Filtert Leistungen nach Suchbegriff (Name, Kürzel, GKV-Position) und
 * optionalem Kostenträgertyp ('alle' lässt alle durch).
 */
export function filtereLeistungen(leistungen = [], { suche = '', typ = 'alle' } = {}) {
  const q = String(suche || '').trim().toLowerCase();
  const t = String(typ || 'alle').trim().toLowerCase();
  return (leistungen || []).filter(l => {
    if (t && t !== 'alle' && kostentraegerTyp(l) !== t) return false;
    if (!q) return true;
    const felder = [l.title, l.code, l.gkv_position_nr];
    return felder.some(f => f && String(f).toLowerCase().includes(q));
  });
}

/**
 * Zeichnet die Übersicht.
 *
 * @param {object} o
 * @param {Element}  o.container
 * @param {Array}    o.leistungen
 * @param {Array}    o.teamMembers
 * @param {function} o.formatEur
 * @param {function} o.onBearbeiten (id) => void
 * @param {function} o.onLoeschen   (id) => void
 * @param {function} o.onNeu        () => void
 */
export function renderLeistungenListe({
  container,
  leistungen = [],
  teamMembers = [],
  formatEur = (v) => String(v),
  onBearbeiten,
  onLoeschen,
  onNeu,
}) {
  if (!container) return;

  // Kopf-Knopf und Formular-Schließen-Knopf einmalig anbinden, ohne dashboard.js zu vergrößern.
  const panelNeuBtn = typeof document !== 'undefined' ? document.getElementById('panelServicesNeuBtn') : null;
  if (panelNeuBtn) {
    panelNeuBtn.onclick = () => onNeu && onNeu();
  }
  const formCloseBtn = typeof document !== 'undefined' ? document.getElementById('srvFormCloseBtn') : null;
  if (formCloseBtn && !formCloseBtn.dataset.bound) {
    formCloseBtn.dataset.bound = '1';
    formCloseBtn.addEventListener('click', () => {
      document.getElementById('srvCancelBtn')?.click();
    });
  }

  const neuKnopf = '<button type="button" class="btn-primary btn-sm" id="srvNeuBtn">+ Neue Leistung</button>';

  if (!leistungen.length) {
    container.innerHTML = `<div class="srv-leer">Noch keine Leistungen angelegt.${neuKnopf}</div>`;
    container.querySelector('#srvNeuBtn')?.addEventListener('click', () => onNeu && onNeu());
    return;
  }

  const verfuegbareTypen = TYP_GRUPPEN.filter(g => leistungen.some(l => kostentraegerTyp(l) === g.typ));
  let aktiverTyp = 'alle';
  let suchText = '';

  const chipKurzLabel = {
    gkv: 'GKV',
    privat: 'Privat',
    selbstzahler: 'Selbstzahler',
    bg: 'BG',
    intern: 'Intern',
  };

  container.innerHTML = `
    <div class="srv-liste-kopf">
      <span class="srv-liste-anzahl" id="srvListeAnzahl">${leistungen.length === 1 ? '1 Leistung' : `${leistungen.length} Leistungen`}</span>
      ${neuKnopf}
    </div>
    <div class="srv-toolbar">
      <input type="search" class="form-input srv-suche" id="srvSucheInput" placeholder="Leistung, Kürzel oder Position suchen…" aria-label="Leistungen durchsuchen" />
      ${verfuegbareTypen.length > 1 ? `
        <div class="srv-filter-chips" role="group" aria-label="Nach Abrechnungsart filtern">
          <button type="button" class="srv-filter-chip is-active" data-srv-typ="alle">Alle (${leistungen.length})</button>
          ${verfuegbareTypen.map(g => {
            const count = leistungen.filter(l => kostentraegerTyp(l) === g.typ).length;
            return `<button type="button" class="srv-filter-chip" data-srv-typ="${g.typ}">${escapeHtml(chipKurzLabel[g.typ] || g.label)} (${count})</button>`;
          }).join('')}
        </div>
      ` : ''}
    </div>
    <div id="srvGruppenHost"></div>
  `;

  container.querySelector('#srvNeuBtn')?.addEventListener('click', () => onNeu && onNeu());

  const host = container.querySelector('#srvGruppenHost');
  const anzahlEl = container.querySelector('#srvListeAnzahl');

  function zeichneGruppen() {
    const gefiltert = filtereLeistungen(leistungen, { suche: suchText, typ: aktiverTyp });
    if (anzahlEl) {
      anzahlEl.textContent = gefiltert.length === leistungen.length
        ? (leistungen.length === 1 ? '1 Leistung' : `${leistungen.length} Leistungen`)
        : `${gefiltert.length} von ${leistungen.length} Leistungen`;
    }
    if (!gefiltert.length) {
      host.innerHTML = `<div class="srv-leer">Keine passenden Leistungen gefunden.</div>`;
      return;
    }

    const gruppen = gruppiereLeistungen(gefiltert);
    host.innerHTML = gruppen.map(g => `
      <section class="srv-gruppe" data-typ="${g.typ}">
        <header class="srv-gruppe-kopf">
          <h4>${escapeHtml(g.label)}</h4>
          <span class="srv-gruppe-hinweis">${escapeHtml(g.hinweis)}</span>
          <span class="srv-gruppe-zahl">${g.leistungen.length}</span>
        </header>
        <table class="srv-tabelle">
          <thead>
            <tr>
              <th>Leistung</th>
              <th>Kürzel</th>
              <th>GKV-Position</th>
              <th>Dauer &amp; Preis</th>
              <th>Mitarbeiter</th>
              <th><span class="srv-sr">Aktionen</span></th>
            </tr>
          </thead>
          <tbody>
            ${g.leistungen.map(l => `
              <tr data-srv-id="${escapeHtml(l.id)}" tabindex="0">
                <td class="srv-td-name">
                  <span class="srv-farbpunkt" style="background:${escapeHtml(l.color || '#22c55e')}"></span>
                  ${escapeHtml(l.title)}
                </td>
                <td>${l.code ? `<span class="srv-code-badge">${escapeHtml(l.code)}</span>` : '—'}</td>
                <td>${l.gkv_position_nr ? `<span class="gkv-pos-badge">${escapeHtml(l.gkv_position_nr)}</span>` : '—'}</td>
                <td>${dauerZelle(l, formatEur)}</td>
                <td class="srv-td-emp">${mitarbeiterZelle(l, teamMembers)}</td>
                <td class="srv-td-akt">
                  <button type="button" class="srv-edit-btn" data-srv-edit="${escapeHtml(l.id)}" title="Bearbeiten" aria-label="Bearbeiten">Bearbeiten</button>
                  <button type="button" class="srv-del-btn" data-srv-del="${escapeHtml(l.id)}" title="Löschen" aria-label="Löschen">✕</button>
                </td>
              </tr>
            `).join('')}
          </tbody>
        </table>
      </section>
    `).join('');

    host.querySelectorAll('tr[data-srv-id]').forEach(zeile => {
      const oeffne = (ev) => {
        if (ev.target.closest('[data-srv-del]')) return;
        if (onBearbeiten) onBearbeiten(zeile.dataset.srvId);
      };
      zeile.addEventListener('click', oeffne);
      // Eine Tabellenzeile ist kein Knopf — ohne das käme man mit der Tastatur
      // nicht in die Bearbeitung.
      zeile.addEventListener('keydown', (ev) => {
        if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); oeffne(ev); }
      });
    });

    host.querySelectorAll('[data-srv-edit]').forEach(knopf => {
      knopf.addEventListener('click', (ev) => {
        ev.stopPropagation();
        if (onBearbeiten) onBearbeiten(knopf.dataset.srvEdit);
      });
    });

    host.querySelectorAll('[data-srv-del]').forEach(knopf => {
      knopf.addEventListener('click', (ev) => {
        ev.stopPropagation();
        if (onLoeschen) onLoeschen(knopf.dataset.srvDel);
      });
    });
  }

  container.querySelector('#srvSucheInput')?.addEventListener('input', (ev) => {
    suchText = ev.target.value || '';
    zeichneGruppen();
  });

  container.querySelectorAll('[data-srv-typ]').forEach(btn => {
    btn.addEventListener('click', () => {
      aktiverTyp = btn.dataset.srvTyp || 'alle';
      container.querySelectorAll('[data-srv-typ]').forEach(b => b.classList.toggle('is-active', b === btn));
      zeichneGruppen();
    });
  });

  zeichneGruppen();
}

/**
 * Der GKV-Standardkatalog — die Liste, aus der man Leistungen einrichtet.
 *
 * Das war bis zum 25.08.2026 die zweite Kachelwand auf dieser Seite: eine Karte
 * je Katalogeintrag, bei Podologie und Physio jeweils ein Bildschirm voll. Jetzt
 * eine Tabelle mit derselben Information, nur lesbar in einer Zeile.
 *
 * Der Hinweistext (`hinweis`) bleibt sichtbar, auch nach dem Einrichten: er
 * trägt Abrechnungsregeln — Höchstmengen, Ausschlüsse —, die dauerhaft gelten.
 * Ihn nach dem Einrichten auszublenden wäre der bequemere, aber falsche Weg.
 *
 * @param {object} o
 * @param {Element}  o.container
 * @param {Element}  [o.dividerEl]  Trenner vor den eigenen Leistungen
 * @param {Array}    o.katalog      GKV_LEISTUNGSKATALOG[sector]
 * @param {Array}    o.leistungen   servicesCache
 * @param {function} o.formatEur
 * @param {function} o.onEinrichten (katalogCode) => void
 */
export function renderGkvKatalog({
  container,
  dividerEl,
  katalog = [],
  leistungen = [],
  formatEur = (v) => String(v),
  onEinrichten,
}) {
  if (!container) return;

  if (!katalog.length) {
    container.style.display = 'none';
    if (dividerEl) dividerEl.hidden = true;
    return;
  }
  container.style.display = '';

  const zeilen = katalog.map(k => {
    const vorhanden = leistungen.find(l => l.gkv_position_nr === k.code);
    const eingerichtet = !!vorhanden;
    const spanne = k.price_min !== k.price_max;

    // Bei Podologie ist die Regelleistungszeit nicht die Zeit am Patienten.
    // Beides zu zeigen verhindert, dass jemand den Terminslot zu lang plant.
    const dauer = k.duration == null
      ? '—'
      : (k.duration_label || k.duration) + ' Min'
        + (k.therapiezeit ? ` · davon ${k.therapiezeit} Min am Patienten` : '');

    const preis = eingerichtet
      ? formatEur(parseFloat(vorhanden.price || k.price))
      : formatEur(k.price) + (spanne ? ` (${formatEur(k.price_min)}–${formatEur(k.price_max)})` : '');

    return `
      <tr class="${eingerichtet ? 'gkv-zeile--aktiv' : ''}">
        <td class="srv-td-name">${escapeHtml(k.title)}</td>
        <td><span class="gkv-pos-badge">${escapeHtml(k.code)}</span></td>
        <td><span class="srv-code-badge">${escapeHtml(k.kuerzel)}</span></td>
        <td class="${k.locked ? 'gkv-td-fix' : ''}">${escapeHtml(dauer)}</td>
        <td>${escapeHtml(preis)}</td>
        <td class="srv-td-akt">
          <button type="button" class="${eingerichtet ? 'btn-gkv-edit' : 'btn-gkv-setup'}" data-gkv="${escapeHtml(k.code)}">
            ${eingerichtet ? 'Bearbeiten' : '+ Einrichten'}
          </button>
        </td>
      </tr>
      ${k.hinweis ? `<tr class="gkv-hinweis-zeile"><td colspan="6">${escapeHtml(k.hinweis)}</td></tr>` : ''}
    `;
  }).join('');

  const anzahlAktiv = katalog.filter(k => leistungen.some(l => l.gkv_position_nr === k.code)).length;

  container.innerHTML = `
    <div class="srv-gruppe-kopf">
      <h4>GKV-Standardleistungen</h4>
      <span class="srv-gruppe-hinweis">§125 SGB V · bundeseinheitliche Vergütung 2026</span>
      <span class="srv-gruppe-zahl">${anzahlAktiv} von ${katalog.length} eingerichtet</span>
    </div>
    <div class="srv-gruppe">
      <table class="srv-tabelle">
        <thead>
          <tr>
            <th>Leistung</th><th>Position</th><th>Kürzel</th>
            <th>Dauer</th><th>Vergütung</th><th><span class="srv-sr">Aktion</span></th>
          </tr>
        </thead>
        <tbody>${zeilen}</tbody>
      </table>
    </div>
  `;

  container.querySelectorAll('[data-gkv]').forEach(knopf => {
    knopf.addEventListener('click', (ev) => {
      ev.stopPropagation();
      if (onEinrichten) onEinrichten(knopf.dataset.gkv);
    });
  });

  if (dividerEl) dividerEl.hidden = false;
}

/**
 * Die vier abrechenbaren Typen — dieselbe Liste, die das DB-CHECK erlaubt.
 * `intern` fehlt hier bewusst: darueber entscheidet `is_internal`, nicht diese
 * Spalte. Zwei Spalten, die dasselbe behaupten koennen, widersprechen sich
 * irgendwann.
 */
export const ABRECHENBARE_TYPEN = TYP_GRUPPEN
  .filter(g => g.typ !== 'intern')
  .map(g => g.typ);

/**
 * Macht aus dem Wert des Auswahlfeldes entweder einen erlaubten Typ oder
 * `null` ("automatisch bestimmen").
 *
 * Warum nicht einfach der Feldwert: das DB-CHECK laesst nur die vier Typen zu.
 * Kaeme aus einem veralteten DOM irgendetwas anderes, wiese PostgREST das
 * ganze Speichern ab — und der Anwender saehe nur "Fehler", ohne zu erfahren,
 * welches Feld schuld ist. Lieber hier still auf `null` fallen: die Leistung
 * wird dann hergeleitet statt gar nicht gespeichert.
 */
export function normalisiereTyp(wert) {
  const w = String(wert ?? '').trim().toLowerCase();
  return ABRECHENBARE_TYPEN.includes(w) ? w : null;
}
