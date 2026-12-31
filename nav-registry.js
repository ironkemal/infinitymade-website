// ============================================================
// NAV REGISTRY — tek doğruluk kaynağı (single source of truth)
// ============================================================
// Dashboard sidebar'ında hangi modülün hangi sektör + rol için
// VAR olduğunu tanımlar. Hem dashboard.js hem admin.js buradan okur.
//
// KURAL: Buradan bir satır silmek modülü HERKESTEN kaldırır ve
// admin panelde "Im Code verschwunden" uyarısı tetikler
// (module_visibility tablosunda yetim satır kalır).
// Bir modülü gizlemek için satırı SİLME — admin paneldeki
// Sichtbarkeit toggle'ını kullan (module_visibility tablosu).
//
// roles: kod-default'u. Gerçek görünürlük module_visibility
// tablosundaki toggle'dan gelir; DB satırı yoksa buraya düşülür.
//
// ── Cache-Busting: hier steht KEINE Versionsnummer ──────────────────────────
// Bis zum 03.09.2026 stand hier `export const REGISTRY_VERSION`. Sie wurde bei
// jeder Aenderung brav hochgezaehlt — und von niemandem gelesen. Sie KONNTE
// auch nichts bewirken: der Cache-Buster steht im Import-Pfad
//
//     import { NAV_REGISTRY } from './nav-registry.js?v=20261231kim2';
//
// und ein Import-Pfad ist ein statischer String. Er kann unmoeglich eine
// Konstante aus genau der Datei benutzen, die er erst laedt.
//
// Wer diese Datei aendert, zieht deshalb die ganze KETTE hoch, nicht ein Glied.
// Sie ist bei einem der vier Importeure drei Glieder lang:
//   1. `?v=` an jedem Import von nav-registry.js — dashboard.js:5, admin.js:3,
//      module/fussbefund.js:92, komponenten.html:167
//   2. `?v=` an den Dateien, die DIESE importieren — dashboard.js:18 laedt
//      module/fussbefund.js. Wird das vergessen, holt der Browser die alte
//      fussbefund.js und kommt nie zur neuen Registry-Zeile darin.
//   3. `?v=` am aeussersten Glied — dashboard.html:5703 (dashboard.js) und
//      admin.html:183 (admin.js).
//
// Am 03.09.2026 waren Glied 2 und ein Teil von Glied 3 vergessen worden. Ohne
// Folgen, weil vercel.json alle `.js` mit `max-age=0, must-revalidate`
// ausliefert und der Registry-INHALT in dem Commit gleich blieb — beim
// naechsten echten Umbau waere es aufgefallen.

export const NAV_REGISTRY = {
  default: [
    { id: 'overview',      key: 'nav_overview',      label: 'Überblick',       roles: ['owner', 'employee'], group: 'uebersicht', sidebarPosition: 'top' },
    { id: 'calendar',      key: 'nav_calendar',      label: 'Terminkalender',  roles: ['owner', 'employee'], group: 'termine' },
    { id: 'anfragen',      key: 'nav_anfragen',      label: 'Termin-Anfragen', roles: ['owner'],             group: 'termine' },
    { id: 'kunden',        key: 'nav_kunden',        label: 'Patienten',       roles: ['owner', 'employee'], group: 'patienten' },
    { id: 'services',      key: 'nav_services',      label: 'Leistungen',      roles: ['owner', 'employee'], group: 'abrechnung' },
    { id: 'hours',         key: 'nav_hours',         label: 'Verfügbarkeit',   roles: ['owner', 'employee'], group: 'team' },
    { id: 'team',          key: 'nav_team',          label: 'Team',            roles: ['owner', 'employee'], group: 'team' },
    { id: 'rechnungen',    key: 'nav_rechnungen',    label: 'Rechnungen',      roles: ['owner', 'employee'], group: 'abrechnung' },
    { id: 'b2b',           key: 'nav_b2b',           label: 'Zuweiser',        roles: ['owner', 'employee'], group: 'einstellungen' },
    { id: 'b2c',           key: 'nav_b2c',           label: 'Patientenpost',   roles: ['owner', 'employee'], group: 'einstellungen' },
    { id: 'feedback',      key: 'nav_feedback',      label: 'Feedback & Support', roles: ['owner', 'employee'], group: 'einstellungen' },
    { id: 'vorlagen',      key: 'nav_vorlagen',      label: 'Vorlagen',        roles: ['owner'],             group: 'einstellungen', sidebarPosition: 'bottom' },
    { id: 'kim', key: 'nav_kim', label: 'KIM', roles: ['owner', 'employee'], group: 'einstellungen', sidebarPosition: 'bottom' },
    { id: 'settings',      key: 'nav_settings',      label: 'Einstellungen',   roles: ['owner', 'employee'], group: 'einstellungen', sidebarPosition: 'bottom' }
  ],
  physiotherapy: [
    { id: 'overview',      key: 'nav_overview',      label: 'Überblick',       roles: ['owner', 'employee'], group: 'uebersicht', sidebarPosition: 'top' },
    { id: 'calendar',      key: 'nav_calendar',      label: 'Terminkalender',  roles: ['owner', 'employee'], group: 'termine' },
    { id: 'anfragen',      key: 'nav_anfragen',      label: 'Termin-Anfragen', roles: ['owner'],             group: 'termine' },
    { id: 'warteliste',    key: 'nav_warteliste',    label: 'Warteliste',      roles: ['owner', 'employee'], group: 'termine' },
    { id: 'kunden',        key: 'nav_kunden',        label: 'Patienten',       roles: ['owner', 'employee'], group: 'patienten' },
    { id: 'notizen',       key: 'nav_notizen',       label: 'Notizen',         roles: ['owner', 'employee'], group: 'patienten' },
    { id: 'fahrtenbuch',   key: 'nav_fahrtenbuch',   label: 'Fahrtenbuch',     roles: ['owner', 'employee'], group: 'patienten' },
    { id: 'anamnese',      key: 'nav_anamnese',      label: 'Anamnese',        roles: ['owner', 'employee'], group: 'patienten' },
    { id: 'services',      key: 'nav_services',      label: 'Leistungen',      roles: ['owner', 'employee'], group: 'abrechnung' },
    { id: 'hours',         key: 'nav_hours',         label: 'Verfügbarkeit',   roles: ['owner', 'employee'], group: 'team' },
    { id: 'team',          key: 'nav_team',          label: 'Team',            roles: ['owner', 'employee'], group: 'team' },
    { id: 'verordnungen',  key: 'nav_verordnungen',  label: 'Verordnungen',    roles: ['owner', 'employee'], group: 'abrechnung' },
    { id: 'rechnungen',    key: 'nav_rechnungen',    label: 'Rechnungen',      roles: ['owner', 'employee'], group: 'abrechnung' },
    { id: 'abrechnung',    key: 'nav_abrechnung',    label: '§302-Abrechnung', roles: ['owner'],             group: 'abrechnung' },
    { id: 'belegliste',    key: 'nav_belegliste',    label: 'Zahlungsjournal', roles: ['owner'],             group: 'abrechnung' },
    { id: 'mahnwesen',     key: 'nav_mahnwesen',     label: 'Mahnwesen',       roles: ['owner'],             group: 'abrechnung' },
    { id: 'statistik',     key: 'nav_statistik',     label: 'Auswertungen',    roles: ['owner'],             group: 'abrechnung' },
    { id: 'b2b',           key: 'nav_b2b',           label: 'Zuweiser',        roles: ['owner', 'employee'], group: 'einstellungen' },
    { id: 'b2c',           key: 'nav_b2c',           label: 'Patientenpost',   roles: ['owner', 'employee'], group: 'einstellungen' },
    { id: 'beispielmodus', key: 'nav_beispielmodus', label: 'Anatomiekarten',      roles: ['owner', 'employee'], group: 'einstellungen' },
    { id: 'feedback',      key: 'nav_feedback',      label: 'Feedback & Support', roles: ['owner', 'employee'], group: 'einstellungen' },
    // Beta-2, 05.09.2026 (Ops #274): Ärzte war unter "Rezepte" — dort sollte
    // nur stehen, was man selbst konfiguriert, nicht die Ärzteverwaltung.
    { id: 'doctors',       key: 'nav_doctors',       label: 'Ärzte',           roles: ['owner', 'employee'], group: 'einstellungen' },
    { id: 'vorlagen',      key: 'nav_vorlagen',      label: 'Vorlagen',        roles: ['owner'],             group: 'einstellungen', sidebarPosition: 'bottom' },
    { id: 'kim', key: 'nav_kim', label: 'KIM', roles: ['owner', 'employee'], group: 'einstellungen', sidebarPosition: 'bottom' },
    { id: 'settings',      key: 'nav_settings',      label: 'Einstellungen',   roles: ['owner', 'employee'], group: 'einstellungen', sidebarPosition: 'bottom' }
  ],
  podologie: [
    { id: 'overview',          key: 'nav_overview',          label: 'Überblick',            roles: ['owner', 'employee'], group: 'uebersicht', sidebarPosition: 'top' },
    { id: 'calendar',          key: 'nav_calendar',          label: 'Terminkalender',       roles: ['owner', 'employee'], group: 'termine' },
    { id: 'anfragen',          key: 'nav_anfragen',          label: 'Termin-Anfragen',      roles: ['owner'],             group: 'termine' },
    { id: 'warteliste',        key: 'nav_warteliste',        label: 'Warteliste',           roles: ['owner', 'employee'], group: 'termine' },
    { id: 'kunden',            key: 'nav_kunden',            label: 'Patienten',            roles: ['owner', 'employee'], group: 'patienten' },
    { id: 'anamnese',          key: 'nav_anamnese',          label: 'Anamnese',             roles: ['owner', 'employee'], group: 'patienten' },
    { id: 'notizen',           key: 'nav_notizen',           label: 'Notizen',              roles: ['owner', 'employee'], group: 'patienten' },
    { id: 'services',          key: 'nav_services',          label: 'Leistungen',           roles: ['owner', 'employee'], group: 'abrechnung' },
    { id: 'fahrtenbuch',       key: 'nav_fahrtenbuch',       label: 'Fahrtenbuch',          roles: ['owner', 'employee'], group: 'team' },
    { id: 'hours',             key: 'nav_hours',             label: 'Verfügbarkeit',        roles: ['owner', 'employee'], group: 'team' },
    { id: 'team',              key: 'nav_team',              label: 'Team',                 roles: ['owner', 'employee'], group: 'team' },
    { id: 'verordnungen',      key: 'nav_verordnungen',      label: 'Verordnungen',         roles: ['owner', 'employee'], group: 'patienten' },
    // Seit 09.09.2026 heisst dieser Bildschirm „Behandlungen" und traegt nur
    // noch Tagesbehandlung + Verordnungsliste. Der §302-Teil ist nach
    // `abrechnung` umgezogen — EIN Abrechnungsbildschirm fuer alle vier
    // Fachbereiche (archive/rapor/ABRECHNUNG_BILDSCHIRM_PLAN.md, Abschnitt 0 Nr. 1).
    { id: 'podologie-billing', key: 'nav_podologie_billing', label: 'Behandlungen',         roles: ['owner'],             group: 'abrechnung' },
    // ⚠️ Mit diesem Eintrag gilt die Planschranke has302Access() (Professional+)
    // ab jetzt auch fuer die Podologie — eine Regel, kein Sonderweg
    // (Kemal, 08.09.2026; geprueft: kein Konto verliert eine genutzte Funktion).
    { id: 'abrechnung',        key: 'nav_abrechnung',        label: '§302-Abrechnung',      roles: ['owner'],             group: 'abrechnung' },
    { id: 'rechnungen',        key: 'nav_rechnungen',        label: 'Rechnungen',           roles: ['owner', 'employee'], group: 'abrechnung' },
    { id: 'fussstatus',        key: 'nav_fussstatus',        label: 'Fußbefund',            roles: ['owner', 'employee'], group: 'patienten' },
    { id: 'belegliste',        key: 'nav_belegliste',        label: 'Zahlungsjournal',      roles: ['owner'],             group: 'abrechnung' },
    { id: 'mahnwesen',         key: 'nav_mahnwesen',         label: 'Mahnwesen',            roles: ['owner'],             group: 'abrechnung' },
    { id: 'statistik',         key: 'nav_statistik',         label: 'Auswertungen',         roles: ['owner'],             group: 'abrechnung' },
    { id: 'b2b',               key: 'nav_b2b',               label: 'Zuweiser',             roles: ['owner', 'employee'], group: 'team' },
    { id: 'b2c',               key: 'nav_b2c',               label: 'Patientenpost',        roles: ['owner', 'employee'], group: 'patienten' },
    { id: 'beispielmodus',     key: 'nav_beispielmodus',     label: 'Anatomiekarten',           roles: ['owner', 'employee'], group: 'einstellungen' },
    { id: 'feedback',          key: 'nav_feedback',          label: 'Feedback & Support',      roles: ['owner', 'employee'], group: 'einstellungen' },
    { id: 'vorlagen',          key: 'nav_vorlagen',          label: 'Vorlagen',             roles: ['owner'],             group: 'einstellungen', sidebarPosition: 'bottom' },
    { id: 'kim', key: 'nav_kim', label: 'KIM', roles: ['owner', 'employee'], group: 'einstellungen', sidebarPosition: 'bottom' },
    { id: 'settings',          key: 'nav_settings',          label: 'Einstellungen',        roles: ['owner', 'employee'], group: 'einstellungen', sidebarPosition: 'bottom' }
  ],
  praxis: [
    { id: 'overview',      key: 'nav_overview',      label: 'Überblick',       roles: ['owner', 'employee'], group: 'uebersicht', sidebarPosition: 'top' },
    { id: 'calendar',      key: 'nav_calendar',      label: 'Terminkalender',  roles: ['owner', 'employee'], group: 'termine' },
    { id: 'anfragen',      key: 'nav_anfragen',      label: 'Termin-Anfragen', roles: ['owner'],             group: 'termine' },
    { id: 'warteliste',    key: 'nav_warteliste',    label: 'Warteliste',      roles: ['owner', 'employee'], group: 'termine' },
    { id: 'kunden',        key: 'nav_kunden',        label: 'Patienten',       roles: ['owner', 'employee'], group: 'patienten' },
    { id: 'notizen',       key: 'nav_notizen',       label: 'Notizen',         roles: ['owner', 'employee'], group: 'patienten' },
    { id: 'services',      key: 'nav_services',      label: 'Leistungen',      roles: ['owner', 'employee'], group: 'abrechnung' },
    { id: 'hours',         key: 'nav_hours',         label: 'Verfügbarkeit',   roles: ['owner', 'employee'], group: 'team' },
    { id: 'team',          key: 'nav_team',          label: 'Team',            roles: ['owner', 'employee'], group: 'team' },
    { id: 'verordnungen',  key: 'nav_verordnungen',  label: 'Verordnungen',    roles: ['owner', 'employee'], group: 'abrechnung' },
    { id: 'rechnungen',    key: 'nav_rechnungen',    label: 'Rechnungen',      roles: ['owner', 'employee'], group: 'abrechnung' },
    { id: 'abrechnung',    key: 'nav_abrechnung',    label: '§302-Abrechnung', roles: ['owner'],             group: 'abrechnung' },
    { id: 'belegliste',    key: 'nav_belegliste',    label: 'Zahlungsjournal', roles: ['owner'],             group: 'abrechnung' },
    { id: 'mahnwesen',     key: 'nav_mahnwesen',     label: 'Mahnwesen',       roles: ['owner'],             group: 'abrechnung' },
    { id: 'statistik',     key: 'nav_statistik',     label: 'Auswertungen',    roles: ['owner'],             group: 'abrechnung' },
    { id: 'b2b',           key: 'nav_b2b',           label: 'Zuweiser',        roles: ['owner', 'employee'], group: 'einstellungen' },
    { id: 'b2c',           key: 'nav_b2c',           label: 'Patientenpost',   roles: ['owner', 'employee'], group: 'einstellungen' },
    { id: 'beispielmodus', key: 'nav_beispielmodus', label: 'Anatomiekarten',      roles: ['owner', 'employee'], group: 'einstellungen' },
    // Beta-2, 05.09.2026 (Ops #274): Ärzte war unter "Rezepte" — dort sollte
    // nur stehen, was man selbst konfiguriert, nicht die Ärzteverwaltung.
    { id: 'doctors',       key: 'nav_doctors',       label: 'Ärzte',           roles: ['owner', 'employee'], group: 'einstellungen' },
    { id: 'vorlagen',      key: 'nav_vorlagen',      label: 'Vorlagen',        roles: ['owner'],             group: 'einstellungen', sidebarPosition: 'bottom' },
    { id: 'kim', key: 'nav_kim', label: 'KIM', roles: ['owner', 'employee'], group: 'einstellungen', sidebarPosition: 'bottom' },
    { id: 'settings',      key: 'nav_settings',      label: 'Einstellungen',   roles: ['owner', 'employee'], group: 'einstellungen', sidebarPosition: 'bottom' }
  ]
};

// Ergotherapie (E3): eigener Menüplan = physiotherapy ohne die aufgeführten Module. Die Schalter in
// module_visibility bleiben unter 'physiotherapy' (SECTOR_ALIASES). Logopädie bekommt hier später
// ihren eigenen Eintrag.
export const MENUE_OHNE = Object.freeze({ ergotherapie: Object.freeze(['beispielmodus']) });

/**
 * @template {{ id: string }} T
 * @param {string | null | undefined} sector
 * @param {T[]} items
 * @returns {T[]}
 */
export function menueFuerFachbereich(sector, items) {
  const ohne = /** @type {Record<string, readonly string[]>} */ (MENUE_OHNE)[String(sector)];
  return ohne ? items.filter((e) => !ohne.includes(e.id)) : items;
}

// Logopädie/Ergotherapie physiotherapy setini kullanır (dashboard.js getSidebarItems ile aynı mantık)
export const SECTOR_ALIASES = { logopaedie: 'physiotherapy', ergotherapie: 'physiotherapy' };

/**
 * @param {string | null | undefined} sector
 * @returns {string}
 */
export function resolveSector(sector) {
  if (!sector) return 'default';
  if (Object.prototype.hasOwnProperty.call(NAV_REGISTRY, sector)) return sector;
  if (Object.prototype.hasOwnProperty.call(SECTOR_ALIASES, sector)) return /** @type {Record<string, string>} */ (SECTOR_ALIASES)[sector];
  const praxisSectors = ['physiotherapy', 'logopaedie', 'ergotherapie', 'podologie', 'praxis'];
  return praxisSectors.includes(sector) ? 'physiotherapy' : 'default';
}
