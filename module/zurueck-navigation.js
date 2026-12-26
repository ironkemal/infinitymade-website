/**
 * module/zurueck-navigation.js — Einheitliche Zurück-Navigation im Dashboard.
 *
 * Arbeitet stufenweise (höchste Priorität zuerst):
 * 1. Geöffnete dynamische Overlays / Modals / Kalender-Seitenpanel schließen
 * 2. Geöffnete Detailblöcke im aktiven Panel schließen (Team-Detail, Rechnungs-Ansicht/-Editor,
 *    Abrechnungs-Detail/-Unteransicht, Patienten-Rezept-Detail, Befund-Detail)
 * 3. Vorherigen Block im aktiven Panel wiederherstellen (Einstellungen-Kategorie, Überblick-Segment)
 * 4. Vorheriges Dashboard-Panel über `panelVerlauf` (synchron mit Browser-Zurück / `popstate`)
 */

export const PANEL_NAMEN = Object.freeze({
  overview: 'Überblick',
  ueberblick: 'Überblick',
  calendar: 'Kalender',
  kunden: 'Patienten',
  services: 'Leistungen',
  hours: 'Verfügbarkeit',
  team: 'Team',
  b2b: 'Zuweiser',
  b2c: 'Patientenpost',
  rechnungen: 'Rechnungen',
  verordnungen: 'Verordnungen',
  'abrechnung-start': 'Abrechnung',
  abrechnung: 'Krankenkasse (§302)',
  belegliste: 'Zahlungsjournal',
  mahnwesen: 'Mahnwesen',
  'podologie-billing': 'Behandlungen',
  fussstatus: 'Fußbefund',
  warteliste: 'Warteliste',
  anfragen: 'Anfragen',
  statistik: 'Auswertungen',
  notizen: 'Notizen',
  fahrtenbuch: 'Fahrtenbuch',
  doctors: 'Ärzte',
  anamnese: 'Anamnese',
  beispielmodus: 'Anatomiekarten',
  feedback: 'Feedback',
  vorlagen: 'Vorlagen',
  settings: 'Einstellungen',
});

/** Gibt den lesbaren deutschen Namen eines Panels zurück. */
export function panelName(id) {
  const sauber = String(id || '').trim().toLowerCase();
  return PANEL_NAMEN[sauber] || sauber || 'Überblick';
}

/** Prüft, ob ein Element im DOM aktuell sichtbar ist. */
export function istElementSichtbar(el, win = typeof window !== 'undefined' ? window : null) {
  if (!el || el.hidden) return false;
  if (el.style && el.style.display === 'none') return false;
  if (typeof win?.getComputedStyle === 'function') {
    try {
      const cs = win.getComputedStyle(el);
      if (cs && (cs.display === 'none' || cs.visibility === 'hidden')) return false;
    } catch { /* JSDOM/Mock ohne vollständigen Style */ }
  }
  return true;
}

const DYNAMISCHE_OVERLAYS = [
  { id: '_anfDocModal', closeSel: 'button[data-close], .modal-close, button', label: 'Dokument schließen' },
  { id: 'vorlagenAnsichtModal', closeSel: '#vorlagenAnsichtCloseBtn, #vorlagenAnsichtCloseBtn2', label: 'Vorlagen-Vorschau schließen' },
  { id: '_peZkPromptModal', closeSel: '[data-pe-zk-spaeter]', label: 'Dialog schließen' },
  { id: '_peOffenModal', closeSel: '[data-pe-offen-schliessen]', label: 'Dialog schließen' },
  { id: '_peModal', closeSel: '[data-pe-cancel]', label: 'Dialog schließen' },
];

/** Schließt ein Modal über seinen vorgesehenen Schließen-Button oder Fallback `hidden = true`. */
function schliesseModalElement(modal, doc) {
  if (!modal) return;
  const id = modal.id;
  const closeBtn = (id && doc.querySelector(`.modal-close[data-modal="${id}"]`))
    || modal.querySelector('.modal-close')
    || (id && doc.querySelector(`[data-modal="${id}"]`));
  if (closeBtn && typeof closeBtn.click === 'function') {
    closeBtn.click();
    return;
  }
  modal.hidden = true;
  if (modal.style && modal.style.display && modal.style.display !== 'none') {
    modal.style.display = 'none';
  }
}

/**
 * Ermittelt den nächsten sinnvollen Zurück-Schritt für den aktuellen Zustand der Oberfläche.
 *
 * @param {{
 *   doc: Document,
 *   win?: Window | null,
 *   panelVerlauf?: { kannZurueck?: () => boolean, vorherigesPanel?: () => string | null, geheZurueck?: () => Promise<boolean> | boolean },
 *   blockVerlauf?: { aktuellerSchritt?: (aktivPanel: string) => { label: string, ausfuehren: () => void } | null },
 * }} ctx
 * @returns {{ art: 'modal' | 'drawer' | 'detail' | 'block' | 'panel', label: string, ausfuehren: () => Promise<boolean> | boolean } | null}
 */
export function ermittleZurueckSchritt({ doc, win = typeof window !== 'undefined' ? window : null, panelVerlauf = null, blockVerlauf = null } = {}) {
  if (!doc) return null;

  // 1. Dynamische Overlays (höchste Ebene)
  for (const ov of DYNAMISCHE_OVERLAYS) {
    const el = doc.getElementById(ov.id);
    if (!istElementSichtbar(el, win)) continue;
    return {
      art: 'modal',
      label: ov.label,
      ausfuehren: () => {
        const closeBtn = el.querySelector(ov.closeSel);
        if (closeBtn && typeof closeBtn.click === 'function') closeBtn.click();
        else el.remove?.();
        return true;
      },
    };
  }

  // 2. Geöffnete Standard-Modals (.modal-overlay:not([hidden])) — oberstes zuerst
  const overlays = [...doc.querySelectorAll('.modal-overlay:not([hidden])')].filter((el) => istElementSichtbar(el, win));
  if (overlays.length > 0) {
    const oberstes = overlays[overlays.length - 1];
    const titel = oberstes.querySelector('.modal-title')?.textContent?.trim();
    return {
      art: 'modal',
      label: titel ? `Zurück (${titel} schließen)` : 'Dialog schließen',
      ausfuehren: () => {
        schliesseModalElement(oberstes, doc);
        return true;
      },
    };
  }

  // 3. Geöffnetes Kalender-Seitenpanel (#bkActionModal)
  const bkDrawer = doc.getElementById('bkActionModal');
  if (istElementSichtbar(bkDrawer, win)) {
    return {
      art: 'drawer',
      label: 'Zurück zum Kalender',
      ausfuehren: () => {
        const closeBtn = bkDrawer.querySelector('.modal-close[data-modal="bkActionModal"]') || bkDrawer.querySelector('[data-modal="bkActionModal"]');
        if (closeBtn && typeof closeBtn.click === 'function') closeBtn.click();
        else bkDrawer.style.display = 'none';
        return true;
      },
    };
  }

  // 4. Geöffnete Detailblöcke im aktiven Panel
  const aktivesPanelEl = doc.querySelector('.panel.active');
  const aktivesPanelId = aktivesPanelEl?.id?.replace(/^panel-/, '') || '';

  // Geteilte Seiten (module/geteilte-ansicht.js): auf dem Handy zurück zur Liste. Der sichtbare
  // Zurück-Knopf der Seite entscheidet selbst, was er schließt (z. B. Rückfrage bei Änderungen).
  const listenZurueck = [...(aktivesPanelEl?.querySelectorAll?.('.ga--auf .ga-zurueck') || [])].find((el) => istElementSichtbar(el, win) && el.getClientRects?.().length);
  if (listenZurueck) {
    return { art: 'detail', label: 'Zurück zur Liste', ausfuehren: () => { listenZurueck.click(); return true; } };
  }

  if (aktivesPanelId === 'team') {
    const teamDetail = doc.getElementById('teamDetailView');
    const backBtn = doc.getElementById('empDetailBack');
    if (istElementSichtbar(teamDetail, win) && backBtn) {
      return { art: 'detail', label: 'Zurück zur Teamliste', ausfuehren: () => { backBtn.click(); return true; } };
    }
  }

  if (aktivesPanelId === 'rechnungen') {
    const invView = doc.getElementById('invView');
    const invvBack = doc.getElementById('invvBackBtn');
    if (istElementSichtbar(invView, win) && invvBack) {
      return { art: 'detail', label: 'Zurück zur Rechnungsliste', ausfuehren: () => { invvBack.click(); return true; } };
    }
    const invEditor = doc.getElementById('invEditor');
    const invCancel = doc.getElementById('invCancelBtn');
    if (istElementSichtbar(invEditor, win) && invCancel) {
      return { art: 'detail', label: 'Zurück zur Rechnungsliste', ausfuehren: () => { invCancel.click(); return true; } };
    }
  }

  if (aktivesPanelId === 'abrechnung') {
    const abDetail = doc.getElementById('abDetailPanel');
    const abDetailClose = doc.getElementById('abDetailClose');
    const hatAktiveZeile = !!aktivesPanelEl.querySelector('#abVerlaufTbody [aria-current="true"]');
    if (istElementSichtbar(abDetail, win) && istElementSichtbar(abDetailClose, win) && hatAktiveZeile) {
      return { art: 'detail', label: 'Zurück zur Abrechnungsliste', ausfuehren: () => { abDetailClose.click(); return true; } };
    }
    const abBack = [...aktivesPanelEl.querySelectorAll('[data-ab-goto="einstieg"]')].find((el) => istElementSichtbar(el, win));
    if (abBack) {
      return { art: 'detail', label: 'Zurück zur Abrechnung', ausfuehren: () => { abBack.click(); return true; } };
    }
  }

  if (aktivesPanelId === 'kunden') {
    const patRxDetail = doc.getElementById('patRxDetailPanel');
    const patRxClose = doc.getElementById('patRxDetailClose');
    if (istElementSichtbar(patRxDetail, win) && patRxClose) {
      return { art: 'detail', label: 'Zurück zur Patientenliste', ausfuehren: () => { patRxClose.click(); return true; } };
    }
  }

  if (aktivesPanelId === 'fussstatus') {
    const befundBack = doc.getElementById('btnZurueckZurListe');
    if (istElementSichtbar(befundBack, win)) {
      return { art: 'detail', label: 'Zurück zur Befund-Übersicht', ausfuehren: () => { befundBack.click(); return true; } };
    }
  }

  // 5. Vorheriger Block innerhalb des aktiven Panels (z. B. Einstellungen-Kategorie, Überblick-Segment)
  const blockSchritt = blockVerlauf?.aktuellerSchritt?.(aktivesPanelId);
  if (blockSchritt) {
    return {
      art: 'block',
      label: blockSchritt.label,
      ausfuehren: () => { blockSchritt.ausfuehren(); return true; },
    };
  }

  // 6. Vorheriges Dashboard-Panel (synchron mit Browser-Verlauf)
  if (panelVerlauf?.kannZurueck?.()) {
    const vorher = panelVerlauf.vorherigesPanel?.();
    return {
      art: 'panel',
      label: vorher ? `Zurück zu ${panelName(vorher)}` : 'Zurück',
      ausfuehren: () => panelVerlauf.geheZurueck(),
    };
  }

  return null;
}

/**
 * Erstellt einen kleinen Verlauf-Speicher für Unterblöcke innerhalb eines Panels
 * (Einstellungen-Kategorien und Überblick-Segmente).
 */
export function erstelleBlockVerlauf({ doc }) {
  const einstellungenStack = [];
  let aktuelleEinstellung = null;
  const ueberblickStack = [];
  let aktuellesSegment = null;
  let blockAusVerlauf = false;

  const merkeEinstellung = (slug) => {
    const sauber = String(slug || '').trim();
    if (!sauber) return;
    if (blockAusVerlauf) { aktuelleEinstellung = sauber; return; }
    if (aktuelleEinstellung && aktuelleEinstellung !== sauber) {
      einstellungenStack.push(aktuelleEinstellung);
      if (einstellungenStack.length > 20) einstellungenStack.shift();
    }
    aktuelleEinstellung = sauber;
  };

  const merkeUeberblickSegment = (seg) => {
    const sauber = String(seg || '').trim();
    if (!sauber) return;
    if (blockAusVerlauf) { aktuellesSegment = sauber; return; }
    if (aktuellesSegment && aktuellesSegment !== sauber) {
      ueberblickStack.push(aktuellesSegment);
      if (ueberblickStack.length > 10) ueberblickStack.shift();
    }
    aktuellesSegment = sauber;
  };

  const leerePanelBlöcke = (panelId) => {
    if (panelId !== 'settings') einstellungenStack.length = 0;
    if (panelId !== 'overview') ueberblickStack.length = 0;
  };

  const aktuellerSchritt = (aktivPanel) => {
    // Am Handy führt der Pfeil aus der Liste der Bereiche hinaus, nicht in den Bereich davor (module/einstellungen-mobil.js).
    if (aktivPanel === 'settings' && einstellungenStack.length > 0 && !doc?.documentElement?.dataset?.pxMobil) {
      const zielSlug = einstellungenStack[einstellungenStack.length - 1];
      const zielBtn = doc?.querySelector?.(`.einst-nav-eintrag[data-bereich="${zielSlug}"]`);
      const zielTitel = zielBtn?.textContent?.trim() || zielSlug;
      return {
        label: `Zurück zu ${zielTitel}`,
        ausfuehren: () => {
          const slug = einstellungenStack.pop();
          if (!slug) return;
          blockAusVerlauf = true;
          try {
            const btn = doc?.querySelector?.(`.einst-nav-eintrag[data-bereich="${slug}"]`);
            if (btn) btn.click();
          } finally {
            blockAusVerlauf = false;
          }
        },
      };
    }

    if (aktivPanel === 'overview' && ueberblickStack.length > 0) {
      const zielSeg = ueberblickStack[ueberblickStack.length - 1];
      const segLabel = zielSeg === 'steuerung' ? 'Praxis-Steuerung' : 'Heute';
      return {
        label: `Zurück zu ${segLabel}`,
        ausfuehren: () => {
          const seg = ueberblickStack.pop();
          if (!seg) return;
          blockAusVerlauf = true;
          try {
            const segBtn = doc?.querySelector?.(`#panel-overview button[data-ubl-seg="${seg}"]`);
            if (segBtn) segBtn.click();
          } finally {
            blockAusVerlauf = false;
          }
        },
      };
    }

    return null;
  };

  return {
    merkeEinstellung,
    merkeUeberblickSegment,
    leerePanelBlöcke,
    aktuellerSchritt,
  };
}

/**
 * Verdrahtet den globalen Zurück-Button in der Topbar (`#pxGlobalBackBtn`),
 * lokale Zurück-Buttons in Detailblöcken und das Tastaturkürzel `Alt + ←`.
 */
export function mountZurueckNavigation({
  panelVerlauf,
  doc = typeof document !== 'undefined' ? document : null,
  win = typeof window !== 'undefined' ? window : null,
} = {}) {
  if (!doc) return null;

  const blockVerlauf = erstelleBlockVerlauf({ doc });
  const globalBtn = doc.getElementById('pxGlobalBackBtn');
  let geplant = false;
  let letztesPanel = doc.querySelector('.panel.active')?.id?.replace(/^panel-/, '') || 'overview';

  const synchronisiereAnfangsBloecke = () => {
    const aktivEinst = doc.querySelector('.einst-nav-eintrag[aria-current="page"]')?.getAttribute('data-bereich');
    if (aktivEinst) blockVerlauf.merkeEinstellung(aktivEinst);
    const aktivSeg = doc.getElementById('panel-overview')?.getAttribute('data-ubl-seg');
    if (aktivSeg) blockVerlauf.merkeUeberblickSegment(aktivSeg);
  };

  const ermittleSchritt = () => ermittleZurueckSchritt({ doc, win, panelVerlauf, blockVerlauf });

  const aktualisiere = () => {
    const aktivesPanel = doc.querySelector('.panel.active')?.id?.replace(/^panel-/, '') || 'overview';
    if (aktivesPanel !== letztesPanel) {
      blockVerlauf.leerePanelBlöcke(aktivesPanel);
      letztesPanel = aktivesPanel;
    }
    synchronisiereAnfangsBloecke();
    if (!globalBtn) return;
    const schritt = ermittleSchritt();
    const aktiv = !!schritt;
    globalBtn.disabled = !aktiv;
    globalBtn.setAttribute('aria-disabled', aktiv ? 'false' : 'true');
    const hinweis = schritt ? schritt.label : 'Keine vorherige Ansicht';
    globalBtn.title = hinweis;
    globalBtn.setAttribute('aria-label', hinweis);
  };

  const planeAktualisierung = () => {
    if (geplant) return;
    geplant = true;
    queueMicrotask(() => {
      geplant = false;
      aktualisiere();
    });
  };

  const geheZurueck = async () => {
    const schritt = ermittleSchritt();
    if (!schritt) return false;
    const ergebnis = await schritt.ausfuehren();
    planeAktualisierung();
    return ergebnis !== false;
  };

  // Globaler Topbar-Button
  const onGlobalClick = () => { void geheZurueck(); };
  globalBtn?.addEventListener('click', onGlobalClick);

  // Delegierte Klicks: lokale Zurück-Buttons + Erfassen von Unterblock-Wechseln
  const onDocClick = (e) => {
    const target = e.target;
    if (!target || typeof target.closest !== 'function') return;

    // Lokaler Zurück-Button im Rechnungs-Editor
    if (target.closest('#invEditorBackBtn')) {
      doc.getElementById('invCancelBtn')?.click();
      planeAktualisierung();
      return;
    }

    // Lokaler Zurück-Button in Modals / Drawer ([data-px-back-modal="<id>"])
    const backModalBtn = target.closest('[data-px-back-modal]');
    if (backModalBtn) {
      const modalId = backModalBtn.getAttribute('data-px-back-modal');
      const modalEl = modalId ? doc.getElementById(modalId) : backModalBtn.closest('.modal-overlay');
      schliesseModalElement(modalEl, doc);
      planeAktualisierung();
      return;
    }

    // Einstellungen-Kategorie-Wechsel merken
    const einstBtn = target.closest('.einst-nav-eintrag[data-bereich]');
    if (einstBtn) {
      blockVerlauf.merkeEinstellung(einstBtn.getAttribute('data-bereich'));
      planeAktualisierung();
      return;
    }

    // Überblick-Segment-Wechsel merken
    const segBtn = target.closest('#panel-overview button[data-ubl-seg]');
    if (segBtn) {
      blockVerlauf.merkeUeberblickSegment(segBtn.getAttribute('data-ubl-seg'));
      planeAktualisierung();
    }
  };
  doc.addEventListener('click', onDocClick);

  // Tastaturkürzel Alt + ←
  const onKeyDown = (e) => {
    if (!e.altKey || e.ctrlKey || e.metaKey || e.shiftKey || e.key !== 'ArrowLeft') return;
    const tag = String(doc.activeElement?.tagName || '').toLowerCase();
    if (tag === 'input' || tag === 'textarea' || tag === 'select' || doc.activeElement?.isContentEditable) return;
    if (!ermittleSchritt()) return;
    e.preventDefault();
    void geheZurueck();
  };
  doc.addEventListener('keydown', onKeyDown);

  const abmeldenPanel = panelVerlauf?.onAenderung?.(planeAktualisierung) || (() => {});

  // DOM-Beobachter für Modals, Drawer und Detailblöcke
  let beobachter = null;
  const MutationObs = win?.MutationObserver || globalThis.MutationObserver;
  if (typeof MutationObs === 'function' && doc.body) {
    beobachter = new MutationObs(planeAktualisierung);
    beobachter.observe(doc.body, {
      subtree: true,
      childList: true,
      attributes: true,
      attributeFilter: ['hidden', 'style', 'class', 'data-ubl-seg'],
    });
  }

  aktualisiere();

  const trennen = () => {
    globalBtn?.removeEventListener('click', onGlobalClick);
    doc.removeEventListener('click', onDocClick);
    doc.removeEventListener('keydown', onKeyDown);
    abmeldenPanel();
    beobachter?.disconnect();
  };

  return { aktualisiere, geheZurueck, ermittleSchritt, trennen };
}
