/**
 * module/panel-verlauf.js — Hash-Routing und Browser-Verlauf für Dashboard-Panels (F-08).
 *
 * Grundsätze (Option A):
 * - Einstieg ins Dashboard (`overview`) bleibt sauber ohne Hash (`pathname + search`).
 * - Alle anderen erlaubten Panels (insb. `#ueberblick`) erhalten `#<panelId>`
 *   über `history.pushState`, sodass Neuladen und Browser-Zurück/Vorwärts zuverlässig
 *   funktionieren.
 * - Schleifenschutz (`ausVerlauf`) verhindert doppelte History-Einträge bei
 *   `popstate` / `hashchange`.
 */

const PANEL_ID_RE = /^[a-z0-9-]+$/;

/**
 * Löst einen URL-Hash (z. B. `#ueberblick`) sicher auf eine gültige Panel-ID auf.
 * Ungültige, unbekannte oder leere Hashes fallen auf `'overview'` zurück.
 *
 * @param {string | null | undefined} hash
 * @param {{ existiert?: (id: string) => boolean }} [opts]
 * @returns {string}
 */
export function panelAusHash(hash, { existiert } = {}) {
  // Unterpfad (z. B. #settings/konto = Bereich der Einstellungen, 23.11.2026) gehört dem Panel selbst.
  const roh = String(hash || '').replace(/^#/, '').trim().toLowerCase().split('/')[0];
  if (!roh || roh === 'overview') return 'overview';
  if (!PANEL_ID_RE.test(roh)) return 'overview';
  if (typeof existiert === 'function' && !existiert(roh)) return 'overview';
  return roh;
}

/**
 * Baut die Ziel-URL für ein Panel. Für `'overview'` entfällt der Hash,
 * sodass der Dashboard-Einstieg unverändert bleibt.
 *
 * @param {string | null | undefined} id
 * @param {{ pathname?: string, search?: string }} [loc]
 * @returns {string}
 */
export function urlFuerPanel(id, { pathname = '/', search = '' } = {}) {
  const basis = `${pathname || '/'}${search || ''}`;
  const sauber = String(id || '').trim().toLowerCase();
  if (!sauber || sauber === 'overview' || !PANEL_ID_RE.test(sauber)) return basis;
  return `${basis}#${sauber}`;
}

/**
 * Erstellt den Verlauf-Controller für `switchPanel()`.
 *
 * @param {{
 *   wechslePanel: (id: string) => Promise<void> | void,
 *   getAktiv: () => string,
 *   existiert?: (id: string) => boolean,
 *   win?: any,
 * }} opts
 */
export function erstellePanelVerlauf({
  wechslePanel,
  getAktiv,
  existiert,
  win = typeof window !== 'undefined' ? window : null,
}) {
  let ausVerlauf = false;
  let verdrahtet = false;
  /** Laufende Synchronisierung: Zurück löst `popstate` UND `hashchange` aus, die zweite darf keine zweite Rückfrage öffnen. */
  let laufend = null;
  const verlaufStack = [getAktiv() || 'overview'];
  let verlaufIndex = 0;
  const zuhoerer = new Set();

  const melde = () => {
    for (const fn of zuhoerer) {
      try { fn(); } catch { /* Listener-Fehler isolieren */ }
    }
  };

  const merkePanel = (id) => {
    const sauber = id || 'overview';
    if (ausVerlauf) { melde(); return; }
    if (!win?.history || !win?.location) return;
    const zielUrl = urlFuerPanel(sauber, win.location);
    const aktuellUrl = `${win.location.pathname || '/'}${win.location.search || ''}${win.location.hash || ''}`;
    if (String(win.location.hash || '').toLowerCase().startsWith(`#${sauber}/`)) {
      if (verlaufStack[verlaufIndex] !== sauber) {
        verlaufStack.splice(verlaufIndex + 1);
        verlaufStack.push(sauber);
        verlaufIndex = verlaufStack.length - 1;
      }
      melde();
      return; // Unterpfad des Panels behalten
    }
    if (zielUrl !== aktuellUrl) {
      verlaufStack.splice(verlaufIndex + 1);
      verlaufStack.push(sauber);
      verlaufIndex = verlaufStack.length - 1;
      win.history.pushState({ panel: sauber, pxIdx: verlaufIndex }, '', zielUrl);
    } else if (verlaufStack[verlaufIndex] !== sauber) {
      verlaufStack[verlaufIndex] = sauber;
    }
    melde();
  };

  const synchronisiereAusUrl = async () => {
    if (!win?.location) return 'overview';
    const ziel = panelAusHash(win.location.hash, { existiert });
    if (laufend && laufend.ziel === ziel) return laufend.ergebnis;
    const eintrag = { ziel, ergebnis: null };
    laufend = eintrag;
    eintrag.ergebnis = synchronisiere(ziel).finally(() => { if (laufend === eintrag) laufend = null; });
    return eintrag.ergebnis;
  };
  const synchronisiere = async (ziel) => {
    const stateIdx = win.history?.state?.pxIdx;
    const vorherIndex = verlaufIndex;
    const neuerEintrag = !(typeof stateIdx === 'number' && stateIdx >= 0 && stateIdx < verlaufStack.length && verlaufStack[stateIdx] === ziel)
      && !(verlaufIndex > 0 && verlaufStack[verlaufIndex - 1] === ziel)
      && !(verlaufIndex + 1 < verlaufStack.length && verlaufStack[verlaufIndex + 1] === ziel);
    if (typeof stateIdx === 'number' && stateIdx >= 0 && stateIdx < verlaufStack.length && verlaufStack[stateIdx] === ziel) {
      verlaufIndex = stateIdx;
    } else if (verlaufIndex > 0 && verlaufStack[verlaufIndex - 1] === ziel) {
      verlaufIndex -= 1;
    } else if (verlaufIndex + 1 < verlaufStack.length && verlaufStack[verlaufIndex + 1] === ziel) {
      verlaufIndex += 1;
    } else if (verlaufStack[verlaufIndex] !== ziel) {
      verlaufStack.splice(verlaufIndex + 1);
      verlaufStack.push(ziel);
      verlaufIndex = verlaufStack.length - 1;
    }
    if (ziel === getAktiv()) { melde(); return ziel; }
    ausVerlauf = true;
    try {
      await wechslePanel(ziel);
    } finally {
      ausVerlauf = false;
    }
    // Wechsel abgelehnt (Rückfrage „Ungespeicherte Änderungen“ abgebrochen, keine Berechtigung):
    // Adresse zurück auf das sichtbare Panel, sonst zeigt die Leiste eine andere Seite.
    const aktiv = getAktiv();
    if (aktiv !== ziel && win.history) {
      if (neuerEintrag) {
        verlaufStack[verlaufIndex] = aktiv;
        win.history.replaceState?.({ panel: aktiv, pxIdx: verlaufIndex }, '', urlFuerPanel(aktiv, win.location));
      } else if (vorherIndex !== verlaufIndex && typeof win.history.go === 'function') {
        const schritt = vorherIndex - verlaufIndex;
        verlaufIndex = vorherIndex;
        win.history.go(schritt);
      }
      melde();
      return aktiv;
    }
    melde();
    return ziel;
  };

  const verdrahte = () => {
    if (verdrahtet || !win?.addEventListener) return;
    verdrahtet = true;
    const onNav = () => { void synchronisiereAusUrl(); };
    win.addEventListener('popstate', onNav);
    win.addEventListener('hashchange', onNav);
  };

  const startPanelAusUrl = async () => {
    if (!win?.location) return 'overview';
    const ziel = panelAusHash(win.location.hash, { existiert });
    if (verlaufStack.length === 1 && verlaufIndex === 0) {
      verlaufStack[0] = ziel;
    }
    if (ziel !== 'overview' && ziel !== getAktiv()) {
      ausVerlauf = true;
      try {
        await wechslePanel(ziel);
      } finally {
        ausVerlauf = false;
      }
    }
    melde();
    return ziel;
  };

  const vorherigesPanel = () => {
    if (verlaufIndex > 0) return verlaufStack[verlaufIndex - 1];
    const aktiv = getAktiv() || 'overview';
    return aktiv !== 'overview' ? 'overview' : null;
  };

  const kannZurueck = () => vorherigesPanel() !== null;

  const geheZurueck = async () => {
    const ziel = vorherigesPanel();
    if (!ziel) return false;
    if (verlaufIndex > 0 && typeof win?.history?.back === 'function') {
      win.history.back();
      return true;
    }
    if (verlaufIndex > 0) {
      verlaufIndex -= 1;
    } else {
      verlaufStack.splice(0, verlaufStack.length, ziel);
      verlaufIndex = 0;
    }
    ausVerlauf = true;
    try {
      await wechslePanel(ziel);
    } finally {
      ausVerlauf = false;
    }
    melde();
    return true;
  };

  const onAenderung = (cb) => {
    if (typeof cb !== 'function') return () => {};
    zuhoerer.add(cb);
    return () => { zuhoerer.delete(cb); };
  };

  return {
    merkePanel,
    verdrahte,
    startPanelAusUrl,
    synchronisiereAusUrl,
    kannZurueck,
    vorherigesPanel,
    geheZurueck,
    onAenderung,
  };
}
