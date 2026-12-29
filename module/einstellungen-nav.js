/**
 * einstellungen-nav.js — Abschnittsnavigation der Einstellungen im neuen Design (PLAN-V2 V4.02,
 * Archetyp „Formular mit Abschnittsnavigation“).
 *
 * Nur im neuen Design (geladen über module/shell-neu.js). Liest die vorhandenen
 * .settings-group / .settings-section aus #panel-settings und baut links eine mitlaufende Liste.
 * Nur sichtbare Abschnitte (dashboard.js blendet je Rolle/Plan/Fachbereich per hidden bzw.
 * style.display aus) — die Liste wird bei jedem Öffnen des Bereichs neu gebaut. Klick scrollt zum
 * Abschnitt; der gerade sichtbare Abschnitt wird markiert. Inhalte und Speichern bleiben unverändert.
 */

import { einrichtungFortschritt } from './einrichtung-fortschritt.js?v=20261123sp1';

/** Reine Hilfe (testbar): Einträge aus { gruppe, id, titel, sichtbar }-Zeilen; leere Gruppen fallen weg. */
export function navEintraege(zeilen) {
  const out = [];
  let letzteGruppe = null;
  for (const z of zeilen || []) {
    if (!z?.sichtbar || !z.id || !String(z.titel || '').trim()) continue;
    if (z.gruppe && z.gruppe !== letzteGruppe) { out.push({ art: 'gruppe', titel: z.gruppe }); letzteGruppe = z.gruppe; }
    out.push({ art: 'abschnitt', id: z.id, titel: String(z.titel).trim() });
  }
  return out;
}

const sichtbar = (el) => !!el && !el.hidden && el.style.display !== 'none' && getComputedStyle(el).display !== 'none';

function lesen(panel) {
  const zeilen = [];
  panel.querySelectorAll('.settings-section[id]').forEach((sek) => {
    const gruppe = sek.closest('.settings-group')?.querySelector('.settings-group-label')?.textContent?.trim() || '';
    const titel = sek.querySelector('.settings-section-title')?.textContent || '';
    zeilen.push({ gruppe, id: sek.id, titel, sichtbar: sichtbar(sek) && sichtbar(sek.closest('.settings-group') || sek) });
  });
  return navEintraege(zeilen);
}

let nav = null;
let beobachter = null;
let festBis = 0; // nach Klick die Markierung kurz halten (Beobachter zieht sonst nach)

function markiere(id) {
  nav?.querySelectorAll('.px-abschnitt').forEach((a) => {
    const aktiv = a.dataset.ziel === id;
    a.classList.toggle('aktiv', aktiv);
    if (aktiv) a.setAttribute('aria-current', 'true'); else a.removeAttribute('aria-current');
  });
}

/** Navigation (neu) aufbauen; bei jedem Öffnen der Einstellungen aufrufen. */
export function einstellungenNavAufbauen() {
  const panel = document.getElementById('panel-settings');
  const inhalt = panel?.querySelector('.settings-sections');
  if (!panel || !inhalt) return;
  if (!nav) {
    nav = document.createElement('nav');
    nav.className = 'px-abschnitte';
    nav.setAttribute('aria-label', 'Abschnitte der Einstellungen');
    inhalt.before(nav);
    panel.classList.add('px-mit-abschnitten');
    nav.addEventListener('click', (e) => {
      const a = e.target.closest('.px-abschnitt');
      if (!a) return;
      e.preventDefault();
      const ziel = document.getElementById(a.dataset.ziel);
      if (!ziel) return;
      const ruhig = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      ziel.scrollIntoView({ behavior: ruhig ? 'auto' : 'smooth', block: 'start' });
      markiere(a.dataset.ziel);
      festBis = Date.now() + 1200;
      ziel.setAttribute('tabindex', '-1');
      ziel.focus({ preventScroll: true });
    });
  }
  const eintraege = lesen(panel);
  nav.innerHTML = eintraege.map((e) => (e.art === 'gruppe'
    ? `<div class="px-abschnitt-gruppe">${e.titel.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]))}</div>`
    : `<a href="#${e.id}" class="px-abschnitt" data-ziel="${e.id}">${e.titel.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]))}</a>`)).join('');

  beobachter?.disconnect();
  beobachter = new IntersectionObserver((liste) => {
    const sichtbare = liste.filter((x) => x.isIntersecting).sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top);
    if (sichtbare[0] && Date.now() > festBis) markiere(sichtbare[0].target.id);
  }, { rootMargin: '-80px 0px -60% 0px' });
  eintraege.filter((e) => e.art === 'abschnitt').forEach((e) => { const el = document.getElementById(e.id); if (el) beobachter.observe(el); });
  const erster = eintraege.find((e) => e.art === 'abschnitt');
  if (erster) markiere(erster.id);
}

/* ──────────────────────────────────────────────────────────────────────────────────────────────
 * Kategorie-Modus (altes Design auf main, Pflichtpunkt 8, Box-Test 22.11.2026 — Melih: „übersichtlich
 * wie die Einstellungen der Claude-Desktop-App“). Ergänzt die Datei aus redesign/praxura-v9-abnahme,
 * ohne einstellungenNavAufbauen() zu verändern (shell-neu.js ruft weiter ohne Argument auf).
 *
 * - Bereiche = .settings-group[data-einst] in dashboard.html (dort umgehängt). Links die Bereiche, rechts
 *   NUR der gewählte Bereich. Bereiche ohne sichtbaren Abschnitt (Rolle/Box/Fachbereich blenden per
 *   hidden bzw. style.display aus) erscheinen nicht — „System“ also nur für Inhaber auf der Box.
 * - Suche „Einstellungen durchsuchen“ filtert über alle Bereiche nach Abschnittstitel.
 * - Deep-Link #settings/<bereich> (fügt sich ins Panel-Routing ein); im schmalen Fenster Knopf „Bereiche“ mit
 *   ausfahrender Leiste von links (CSS .einst-*, Melih 21.12.2026).
 * - Per JS angehängte Abschnitte werden ihrem Bereich zugeordnet (DOM-Umzug, Handler bleiben).
 * ────────────────────────────────────────────────────────────────────────────────────────────── */

/** Per JS erzeugte Abschnitte → Bereich (die erzeugenden Module hängen sie an alte Anker). */
export const NACHGELADEN = {
  settingsRechtslinksSection: 'termine',
  settingsMitarbeiterAppSection: 'team',
  settingsFaxSection: 'kommunikation',
  settingsMailversandSection: 'kommunikation',
  settingsMeinProfilSection: 'konto',
};

/** Alte Bereichsnamen (75c28550, bis Phase 7b) → neue; gespeicherte Links und Lesezeichen landen richtig. */
export const ALT_BEREICH = { allgemein: 'praxis', recht: 'datenschutz', standorte: 'praxis', dokumente: 'kommunikation', datev: 'buchhaltung', abrechnung: 'kasse' };

/** Reine Hilfe: alten Bereichsnamen auf den neuen abbilden. */
export function bereichNormal(slug) {
  return slug && Object.prototype.hasOwnProperty.call(ALT_BEREICH, slug) ? ALT_BEREICH[slug] : (slug || null);
}

/**
 * „Auch hier einstellen“: Einstellungen, die in ihrem Arbeitsbereich bleiben (Melih 23.11.2026: verlinken, nicht
 * umhängen). Ein Knopf springt per wechslePanel dorthin; switchPanel prüft die Rechte selbst.
 */
export const VERWEISE = {
  termine: [{ panel: 'hours', label: 'Öffnungszeiten, Pausen & Räume' }, { panel: 'anfragen', label: 'Termin-Anfragen automatisch annehmen' }],
  leistungen: [{ panel: 'services', label: 'Leistungen verwalten' }],
  briefkopf: [{ panel: 'vorlagen', label: 'Dokument-Vorlagen' }],
  team: [{ panel: 'team', label: 'Mitarbeiter, Rechte & Zertifikate' }],
  kommunikation: [{ panel: 'b2c', label: 'Absender für Patientenpost' }],
};
/**
 * Mitarbeiter sehen nur persönliche Abschnitte (Melih 23.11.2026: „Mitarbeiter in die Einstellungen
 * einbeziehen“). Alles andere sind Praxisdaten des Inhabers (Profil, Bank, Branding, DSGVO, Paket …),
 * deren Formulare keine eigene Rollenprüfung haben — hier zentral ausgeblendet. Schlüssel = Abschnitts-ID
 * oder 'i18n:<data-i18n des Titels>' für Abschnitte ohne ID.
 */
export const MITARBEITER_ABSCHNITTE = new Set(['settingsMeinProfilSection', 'settingsPasswortSection', 'settingsKioskPinSection', 'settingsGoogleSection', 'settingsQuellenSection']);

/** Reine Hilfe: darf diese Rolle den Abschnitt sehen? */
export function abschnittFuerRolle(schluessel, istOwner) {
  return !!istOwner || MITARBEITER_ABSCHNITTE.has(schluessel);
}

const abschnittSchluessel = (sec) => sec.id || ('i18n:' + (sec.querySelector('.settings-section-title')?.getAttribute('data-i18n') || ''));

const HASH = '#settings/'; // Panel-Routing (panel-verlauf.js) nutzt den Teil vor „/“
/** Kein Bereich gewählt: die Startseite mit allen Bereichen und dem, was noch fehlt (Melih, 27.12.2026). Sie kommt beim
 *  ersten Öffnen; danach bleibt bis zum Neuladen der zuletzt offene Bereich stehen, damit eine Unterbrechung nichts kostet. */
export const START = '';

/** Reine Hilfe: sichtbare Bereiche aus { slug, titel, sichtbareAbschnitte }-Zeilen. */
export function bereicheAus(zeilen) {
  return (zeilen || []).filter((z) => z?.slug && z.sichtbareAbschnitte > 0).map((z) => ({ slug: z.slug, titel: String(z.titel || z.slug).trim(), ...(z.ober ? { ober: String(z.ober).trim() } : {}) }));
}

/** Reine Hilfe: Bereiche nach Obergruppe zusammenfassen, Reihenfolge bleibt. @returns {Array<[string, any[]]>} */
export function nachOber(bereiche) {
  const out = [];
  for (const b of bereiche || []) {
    const o = b.ober || '';
    if (!out.length || out[out.length - 1][0] !== o) out.push([o, []]);
    out[out.length - 1][1].push(b);
  }
  return out;
}

/** Reine Hilfe: gewünschten Bereich nur, wenn sichtbar; sonst der erste. */
export function bereichWaehlen(wunsch, bereiche) {
  return (wunsch && bereiche.some((b) => b.slug === wunsch)) ? wunsch : (bereiche[0]?.slug || null);
}

/** Reine Hilfe: passt der Abschnittstitel zur Suche? (Groß/klein, Umlaute egal) */
export function trifftSuche(titel, suche) {
  const norm = (t) => String(t || '').toLocaleLowerCase('de-DE').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/ß/g, 'ss').trim();
  const q = norm(suche);
  return !q || norm(titel).includes(q);
}

/** @param {string} h */
export function bereichAusHash(h) {
  return typeof h === 'string' && h.startsWith(HASH) ? bereichNormal(decodeURIComponent(h.slice(HASH.length)).replace(/[^a-z0-9-]/g, '') || null) : null;
}

let kat = null; // Zustand des Kategorie-Modus
/** @type {((slug: string) => void) | null} */
let nachBereich = null;
/** @type {(() => void) | null} */
let nachAufbau = null;
/** Am Handy ist jeder Bereich eine eigene Seite (module/einstellungen-mobil.js): meldet jedes gewollte Öffnen und jeden Aufbau.
 * @param {(slug: string) => void} fn @param {() => void} aufbau */
export function beiBereich(fn, aufbau) { nachBereich = fn; nachAufbau = aufbau; }

/** Suchtext eines Abschnitts: Titel + Feldbeschriftungen (label/.form-label), ohne Werte der Felder. @param {Element} sec */
function suchText(sec) {
  const teile = [sec.querySelector('.settings-section-title')?.textContent || ''];
  for (const l of sec.querySelectorAll('label, .form-label')) teile.push(l.textContent || '');
  return teile.join(' ');
}

const modulSichtbar = (el) => !!el && !el.hidden && el.style.display !== 'none' && !el.hasAttribute('data-einst-rolle-aus');

/**
 * Kategorie-Modus aufbauen bzw. aktualisieren. Bei jedem Öffnen der Einstellungen aufrufen.
 * @param {{ istOwner?: () => boolean, wechslePanel?: (id: string) => unknown, doc?: Document }} [o]
 */
export function einstellungenKategorienAufbauen(o = {}) {
  const doc = o.doc || document;
  const panel = doc.getElementById('panel-settings');
  const inhalt = panel?.querySelector('.settings-sections');
  if (!panel || !inhalt) return null;
  const gruppe = (slug) => inhalt.querySelector(`.settings-group[data-einst="${slug}"]`);

  if (!kat) {
    // „Auch hier einstellen“: Verweise in Arbeitsbereiche (kein zweites Formular, Melih 23.11.2026).
    if (o.wechslePanel) {
      for (const [slug, ziele] of Object.entries(VERWEISE)) {
        const g = gruppe(slug);
        const da = ziele.filter((z) => doc.getElementById('panel-' + z.panel));
        if (!g || !da.length || doc.getElementById('settingsVerweis-' + slug)) continue;
        const sec = doc.createElement('div');
        sec.className = 'settings-section einst-verweis'; sec.id = 'settingsVerweis-' + slug;
        const titel = doc.createElement('div'); titel.className = 'settings-section-title'; titel.textContent = 'Auch hier einstellen';
        const body = doc.createElement('div'); body.className = 'settings-section-body einst-verweis-liste';
        for (const z of da) {
          const b = doc.createElement('button');
          b.type = 'button'; b.className = 'einst-verweis-knopf'; b.dataset.panel = z.panel;
          b.textContent = z.label; b.setAttribute('aria-label', `${z.label} öffnen`);
          const pfeil = doc.createElement('span'); pfeil.setAttribute('aria-hidden', 'true'); pfeil.textContent = '↗';
          b.append(pfeil);
          b.addEventListener('click', () => { void o.wechslePanel?.(z.panel); });
          body.append(b);
        }
        sec.append(titel, body);
        g.append(sec);
      }
    }
    const layout = doc.createElement('div'); layout.className = 'einst-layout';
    const nav = doc.createElement('nav'); nav.className = 'einst-nav'; nav.setAttribute('aria-label', 'Bereiche der Einstellungen');
    const suche = doc.createElement('input');
    suche.type = 'search'; suche.className = 'form-input einst-suche'; suche.placeholder = 'Einstellungen suchen'; // kurz: 210 px Spalte schnitt „…durchsuchen“ ab
    suche.setAttribute('aria-label', 'Einstellungen durchsuchen');
    const liste = doc.createElement('div'); liste.className = 'einst-nav-liste';
    const schublade = baueSchublade(doc, liste, nav);
    const leer = doc.createElement('p'); leer.className = 'form-hint einst-leer'; leer.hidden = true;
    leer.textContent = 'Keine Einstellung passt zur Suche.';
    nav.append(schublade.knopf, suche, liste, schublade.dialog);
    inhalt.before(layout); layout.append(nav, inhalt); inhalt.before(leer);
    inhalt.classList.add('einst-filter-aktiv');
    const start = doc.createElement('div'); start.className = 'einst-start'; start.hidden = true;
    inhalt.prepend(start);
    start.addEventListener('click', (e) => {
      const b = e.target.closest('[data-einst-ziel],[data-einst-feld]');
      if (!b) return;
      if (b.dataset.einstZiel) zeigeBereich(b.dataset.einstZiel, { fokus: true });
      else void globalThis.gehZuEinstellung?.(b.dataset.einstAbschnitt, b.dataset.einstFeld || undefined);
    });
    doc.addEventListener?.('praxis-profil:geaendert', () => anwenden());
    kat = { istOwner: o.istOwner || (() => true), confirm: o.confirm || null, doc, inhalt, liste, schublade, suche, leer, start, profil: o.profil || (() => null), aktiv: bereichAusHash(globalThis.location?.hash) || START, signatur: '', geplant: false, dirty: false };
    // Q-01 / K-6 (#419): ungespeicherte Änderungen im aktiven Einstellungsbereich erkennen
    const markiereDirty = (e) => {
      const t = e.target;
      if (!kat || !t || t === suche || t.closest?.('[data-ignore-dirty]')) return;
      if (t.closest?.(`.settings-group[data-einst="${kat.aktiv}"]`)) kat.dirty = true;
    };
    inhalt.addEventListener('input', markiereDirty);
    inhalt.addEventListener('change', markiereDirty);
    inhalt.addEventListener('submit', () => { if (kat) kat.dirty = false; });
    inhalt.addEventListener('click', (e) => {
      const b = e.target?.closest?.('button');
      if (!kat || !b || !b.closest?.(`.settings-group[data-einst="${kat.aktiv}"]`)) return;
      if (b.type === 'submit' || b.hasAttribute('data-einst-save') || /speichern|übernehmen|aktualisieren/i.test(b.textContent || '')) kat.dirty = false;
    });
    liste.addEventListener('click', (e) => { const b = e.target.closest('[data-bereich]'); if (!b) return; schublade.zu(); zeigeBereich(b.dataset.bereich, { fokus: true }); });
    suche.addEventListener('input', () => { kat.signatur = ''; anwenden(); });
    globalThis.addEventListener?.('hashchange', () => { const h = bereichAusHash(globalThis.location?.hash); if (h) zeigeBereich(h); });
    const beob = new (doc.defaultView || globalThis).MutationObserver(() => {
      if (kat.geplant) return; kat.geplant = true;
      queueMicrotask(() => { kat.geplant = false; anwenden(); });
    });
    beob.observe(inhalt, { subtree: true, childList: true, attributes: true, attributeFilter: ['hidden', 'style'] });
  }
  // Rolle bei jedem Aufruf übernehmen (erster Aufruf ohne Argumente darf Mitarbeitern nicht dauerhaft alles zeigen).
  if (typeof o.istOwner === 'function') kat.istOwner = o.istOwner;
  if (typeof o.profil === 'function') kat.profil = o.profil;
  anwenden();
  nachAufbau?.();
  return kat;
}

/**
 * Schmales Fenster: Knopf „Bereiche“ öffnet eine Leiste, die von links nach rechts ausfährt und nach links wieder
 * einfährt. Es ist dieselbe Liste wie am Desktop — sie zieht beim Öffnen in den Dialog um und danach zurück.
 * Natives <dialog>: Fokus, Tab und Escape übernimmt der Browser. @param {Document} doc
 */
function baueSchublade(doc, liste, nav) {
  const neu = (tag, klasse, text) => { const e = doc.createElement(tag); if (klasse) e.className = klasse; if (text) e.textContent = text; return e; };
  const knopf = neu('button', 'einst-schublade-knopf'); knopf.type = 'button';
  knopf.setAttribute('aria-haspopup', 'dialog'); knopf.setAttribute('aria-expanded', 'false');
  const symbol = neu('span', 'einst-schublade-symbol'); symbol.setAttribute('aria-hidden', 'true');
  const text = neu('span', 'einst-schublade-text');
  const titel = neu('strong');
  text.append(neu('small', '', 'Alle Einstellungen'), titel); knopf.append(symbol, text);

  const dialog = neu('dialog', 'einst-schublade'); dialog.setAttribute('aria-label', 'Bereiche der Einstellungen');
  const kopf = neu('div', 'einst-schublade-kopf');
  const schliessen = neu('button', 'einst-schublade-zu', '‹ Einklappen'); schliessen.type = 'button';
  kopf.append(neu('span', '', 'Einstellungen'), schliessen); dialog.append(kopf);

  const fenster = doc.defaultView || globalThis;
  const aufraeumen = () => {
    dialog.classList.remove('einst-schublade--zu');
    if (liste.parentElement === dialog) nav.insertBefore(liste, dialog);
    knopf.setAttribute('aria-expanded', 'false');
  };
  dialog.addEventListener('close', aufraeumen);
  /** Sofort schließen (nach Auswahl: ein Rückfragefenster darf nicht unter dem Dialog liegen). */
  const zu = () => { if (dialog.open) { dialog.close(); aufraeumen(); } };
  const einfahren = () => {
    if (!dialog.open || dialog.classList.contains('einst-schublade--zu')) return;
    if (fenster.matchMedia?.('(prefers-reduced-motion: reduce)').matches) { zu(); return; }
    dialog.classList.add('einst-schublade--zu');
    fenster.setTimeout(zu, 200); // Dauer wie die CSS-Animation
  };
  knopf.addEventListener('click', () => {
    if (dialog.open) return;
    dialog.append(liste); dialog.showModal(); knopf.setAttribute('aria-expanded', 'true');
    const aktiv = liste.querySelector('[aria-current="page"]'); aktiv?.scrollIntoView({ block: 'nearest' }); aktiv?.focus({ preventScroll: true });
  });
  schliessen.addEventListener('click', einfahren);
  dialog.addEventListener('click', (e) => { if (e.target === dialog) einfahren(); }); // Klick auf den Hintergrund
  dialog.addEventListener('cancel', (e) => { e.preventDefault(); einfahren(); });
  dialog.addEventListener('keydown', (e) => { if (e.key === 'Escape') e.stopPropagation(); }); // nicht zusätzlich die Seite dahinter
  fenster.matchMedia?.('(min-width: 769px)').addEventListener?.('change', (e) => { if (e.matches) zu(); });
  return { knopf, dialog, titel, zu };
}

function nachgeladeneEinordnen() {
  for (const [id, slug] of Object.entries(NACHGELADEN)) {
    const sec = kat.doc.getElementById(id);
    const ziel = kat.inhalt.querySelector(`.settings-group[data-einst="${slug}"]`);
    if (sec && ziel && sec.parentElement !== ziel) ziel.append(sec);
  }
  // „Auch hier einstellen“ immer als letzter Kasten des Bereichs (nachgeladene Abschnitte kommen später an).
  for (const v of kat.inhalt.querySelectorAll('.einst-verweis')) {
    if (v.parentElement && v.parentElement.lastElementChild !== v) v.parentElement.append(v);
  }
}

function anwenden() {
  if (!kat) return;
  nachgeladeneEinordnen();
  const q = kat.suche.value;
  const owner = !!kat.istOwner();
  for (const s of kat.inhalt.querySelectorAll('.settings-section')) s.toggleAttribute('data-einst-rolle-aus', !abschnittFuerRolle(abschnittSchluessel(s), owner));
  const gruppen = [...kat.inhalt.querySelectorAll('.settings-group[data-einst]')];
  const zeilen = gruppen.map((g) => {
    const secs = [...g.querySelectorAll(':scope > .settings-section')];
    return { g, slug: g.dataset.einst, ober: g.dataset.einstOber || '', titel: g.querySelector('.settings-group-label')?.textContent, secs, sichtbareAbschnitte: secs.filter(modulSichtbar).length };
  });
  const bereiche = bereicheAus(zeilen);
  if (kat.aktiv !== START) kat.aktiv = bereiche.some((b) => b.slug === kat.aktiv) ? kat.aktiv : START;
  let treffer = 0;
  for (const z of zeilen) {
    let zeigt = 0;
    for (const s of z.secs) {
      // Verweis-Kästen über ihre Knopftexte finden („Öffnungszeiten“ findet „Auch hier einstellen“).
      // Suche über Titel UND Feldbeschriftungen (Live-Test 23.11.: „iban“ fand „Bank & Steuer“ nicht).
      const titel = s.classList.contains('einst-verweis') ? s.textContent || '' : suchText(s);
      const an = q.trim() ? trifftSuche(titel, q) : z.slug === kat.aktiv;
      s.toggleAttribute('data-einst-aus', !an);
      if (an && modulSichtbar(s)) zeigt++;
    }
    z.g.toggleAttribute('data-einst-leer', zeigt === 0);
    // In der Suche den Bereichsnamen über den Treffern zeigen, sonst nicht (die Navigation nennt ihn).
    z.g.toggleAttribute('data-einst-suche', !!q.trim());
    treffer += zeigt;
  }
  kat.leer.hidden = !q.trim() || treffer > 0;
  // Gefahrenzone ohne Knopf (Box entfernt „Konto löschen“, dsgvo-client.js) nicht als leeren roten Kasten zeigen.
  for (const zone of kat.inhalt.querySelectorAll('.einst-gefahrenzone')) {
    // toggleAttribute ändert nur bei echtem Wechsel — `hidden = true` erzeugt sonst bei jedem Lauf eine Mutation,
    // der Beobachter ruft anwenden() erneut → Endlosschleife, Seite friert ein (Review 23.11.2026, Box ohne Löschknopf).
    zone.toggleAttribute('hidden', ![...zone.querySelectorAll('button')].some((b) => !b.hidden && b.style.display !== 'none'));
  }
  zeichneStartseite(bereiche, !q.trim() && kat.aktiv === START, owner);
  const sig = bereiche.map((b) => b.slug).join(',') + '|' + kat.aktiv + '|' + (q.trim() ? 's' : '');
  if (sig === kat.signatur) return;
  kat.signatur = sig;
  const uebersicht = kat.doc.createElement('a');
  uebersicht.className = 'einst-nav-eintrag'; uebersicht.href = '#settings'; uebersicht.dataset.bereich = START; uebersicht.textContent = 'Übersicht';
  if (!q.trim() && kat.aktiv === START) uebersicht.setAttribute('aria-current', 'page');
  uebersicht.addEventListener('click', (e) => e.preventDefault());
  const knoten = [uebersicht];
  for (const [ober, liste] of nachOber(bereiche)) {
    if (ober) { const h = kat.doc.createElement('div'); h.className = 'einst-nav-ober'; h.textContent = ober; knoten.push(h); }
    for (const b of liste) {
      const el = kat.doc.createElement('a');
      el.className = 'einst-nav-eintrag'; el.href = HASH + b.slug; el.dataset.bereich = b.slug; el.textContent = b.titel;
      if (!q.trim() && b.slug === kat.aktiv) el.setAttribute('aria-current', 'page');
      el.addEventListener('click', (e) => e.preventDefault());
      knoten.push(el);
    }
  }
  kat.liste.replaceChildren(...knoten);
  // Aktiven Eintrag in der (selbst scrollenden) Liste sichtbar halten — ohne die Seite zu bewegen (mobil-ui 23.11.).
  const aktivEl = /** @type {HTMLElement|null} */ (kat.liste.querySelector('[aria-current="page"]'));
  if (aktivEl && kat.liste.scrollHeight > kat.liste.clientHeight) {
    const oben = aktivEl.offsetTop - kat.liste.offsetTop;
    if (oben < kat.liste.scrollTop) kat.liste.scrollTop = Math.max(0, oben - 8);
    else if (oben + aktivEl.offsetHeight > kat.liste.scrollTop + kat.liste.clientHeight) kat.liste.scrollTop = oben + aktivEl.offsetHeight - kat.liste.clientHeight + 8;
  }
  kat.schublade.titel.textContent = q.trim() ? 'Suche' : (bereiche.find((b) => b.slug === kat.aktiv)?.titel || 'Übersicht');
}

const h = (/** @type {any} */ s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const ZEILENPFEIL = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m10 6 6 6-6 6"/></svg>';
const startZeile = (daten, titel, text) => `<button type="button" class="ga-start-zeile" ${daten}><span class="ga-start-text"><b>${h(titel)}</b>${text ? `<span>${h(text)}</span>` : ''}</span>${ZEILENPFEIL}</button>`;

/**
 * Reine Hilfe (testbar): Startseite aus Bereichen mit je einem Satz und den offenen Aufgaben der Einrichtung.
 * @param {Array<{ slug: string, titel: string, ober?: string, satz?: string }>} bereiche
 * @param {Array<{ label: string, zielAnsicht: string, feld: string, stufe: string }>} fehlend
 */
export function startseiteHtml(bereiche, fehlend) {
  return `<div class="ga-start"><h2 tabindex="-1">Einstellungen</h2><p class="einst-start-unter">Wählen Sie einen Bereich oder suchen Sie nach einem Wort, zum Beispiel „IBAN“.</p>${
    fehlend.length ? `<h3 class="ga-frage">Was noch fehlt</h3><div class="ga-start-liste">${fehlend.map((x) => startZeile(`data-einst-feld="${h(x.feld)}" data-einst-abschnitt="${h(x.zielAnsicht)}"`, x.label, x.stufe === 'pflicht' ? 'Für Rechnungen nötig' : 'Empfohlen')).join('')}</div>` : ''}${
    nachOber(bereiche).map(([ober, liste]) => `<h3 class="ga-frage">${h(ober ? ober.toLocaleLowerCase('de-DE').replace(/(^|\s)(\p{L})/gu, (_, a, b) => a + b.toLocaleUpperCase('de-DE')) : 'Bereiche')}</h3><div class="ga-start-liste">${
      liste.map((b) => startZeile(`data-einst-ziel="${h(b.slug)}"`, b.titel, b.satz)).join('')}</div>`).join('')}</div>`;
}

/** @param {any[]} bereiche @param {boolean} an @param {boolean} owner */
function zeichneStartseite(bereiche, an, owner) {
  if (kat.start.hidden === an) kat.start.hidden = !an;
  if (!an) return;
  const profil = owner ? kat.profil() : null;   // Mitarbeiter können dort nichts nachtragen
  const html = startseiteHtml(bereiche.map((b) => {
    const g = kat.inhalt.querySelector(`.settings-group[data-einst="${b.slug}"]`);
    const titel = [...(g?.querySelectorAll(':scope > .settings-section > .settings-section-title') || [])].filter((t) => modulSichtbar(t.parentElement)).map((t) => t.textContent.trim()).slice(0, 3).join(', ');
    return { ...b, satz: g?.querySelector('.settings-group-hint')?.textContent.trim() || titel };
  }), profil?.id ? einrichtungFortschritt(profil).fehlend : []);
  if (kat.start.dataset.stand === html) return;   // sonst weckt jede Zeichnung den Beobachter erneut
  kat.start.innerHTML = html;
  kat.start.dataset.stand = html;
}

/** @param {string} slug @param {{ fokus?: boolean, erzwingen?: boolean }} [o] */
function zeigeBereich(slug, o = {}) {
  if (!kat) return;
  if (!o.erzwingen && kat.dirty && slug !== kat.aktiv) {
    const bestaetigen = kat.confirm || globalThis.confirm;
    const ok = typeof bestaetigen === 'function'
      ? bestaetigen('Sie haben ungespeicherte Änderungen in diesem Bereich. Trotzdem wechseln?')
      : true;
    if (!ok) return;
  }
  kat.dirty = false;
  kat.aktiv = slug; kat.suche.value = ''; kat.signatur = '';
  // Am Handy bleibt die Adresse stehen: Die Zurück-Taste führt dort über module/mobil-zurueck.js, ein zweiter Eintrag öffnete den Bereich erneut.
  try { if (!kat.doc.documentElement?.dataset?.pxMobil && globalThis.location && globalThis.history && globalThis.location.hash !== (slug ? HASH + slug : '#settings')) globalThis.history.replaceState(null, '', slug ? HASH + slug : '#settings'); } catch { /* file:// o. ä. */ }
  anwenden();
  if (slug) nachBereich?.(slug); else if (o.fokus) kat.start.querySelector('h2')?.focus({ preventScroll: true });
  if (o.fokus) kat.inhalt.querySelector(`.settings-group[data-einst="${slug}"] .settings-section:not([data-einst-aus]) .settings-section-title`)?.scrollIntoView?.({ block: 'nearest' });
}

/** Setzt den Dirty-Status nach erfolgreichem Speichern zurück (Q-01 / K-6). */
export function einstellungenDirtyZuruecksetzen() { if (kat) kat.dirty = false; }

/** Für gehZuEinstellung (dashboard.js): Bereich des Abschnitts öffnen, bevor gescrollt wird. @param {string} id */
export function einstellungenZeigeAbschnitt(id) {
  if (!kat) return;
  const el = kat.doc.getElementById(id);
  const slug = el?.closest('.settings-group[data-einst]')?.dataset.einst || NACHGELADEN[id];
  if (slug) zeigeBereich(slug);
}

/** Nur für Tests. */
export function _kategorienZuruecksetzen() { kat = null; }
