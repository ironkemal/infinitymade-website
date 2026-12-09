// Zentrale Stelle fuer Berechtigungen: Paket, Behandler-/Mitarbeitergrenze, Standorte.
// ONPREM_MIGRATION_PLAYBOOK Faz 3.3, O-31/O-33, Konsey 05.12.2026.
//
// Ersetzt die doppelte Plan-Tabelle (dashboard.js + routes/mitarbeiter-zugang.js).
// Reine Funktion: kein Datenbank- und kein Netzzugriff; die Lizenz (Box) kommt als Argument
// (Schritt 4 liest die signierte Lizenzdatei und uebergibt sie hier).
//
// VERHALTEN HEUTE (bewusst unveraendert, nur zentralisiert):
//   SaaS: Mitarbeitergrenze nach profiles.plan, gezaehlt werden Mitarbeiter ohne Inhaber:in.
//   Box ohne Lizenz: keine Grenze (Modus 'ohne_lizenz'), Standorte frei. Die Grenze darf NIE
//   aus einer Umgebungsvariable kommen (onprem 06.12.2026: Praxis koennte sie selbst anheben).
//
// Daten werden nie gesperrt: dieses Modul kennt nur "neue Konten/Standorte dazu", nie Lesen/Export.

/** SaaS-Mitarbeitergrenzen je Plan (einzige Tabelle). Infinity = unbegrenzt. */
export const SAAS_MITARBEITER_LIMITS = Object.freeze({
  starter: 2,
  professional: 8,
  klinik: 15,
  enterprise: Infinity,
});

const MEHRERE_STANDORTE_PLAENE = new Set(['enterprise']);
const STANDORT_STATUS = new Set(['trial', 'active', 'past_due']);
/** SaaS-Plaene mit §302-Abrechnung (S-80, Spiegel der frueheren Frontend-Regel has302Access). */
const ABRECHNUNG_302_PLAENE = new Set(['professional', 'klinik', 'enterprise']);

/**
 * @typedef {object} Lizenz
 * @property {string} paket            'solo' | 'praxis' | 'team' (LIZENZ-VERTRAG.md)
 * @property {number} max_behandler
 * @property {number} [max_standorte]  fehlt = 1 (Vertrag: mehrere Standorte nur individuell)
 * @property {string} [stand]          'aktiv' | 'mahnung' | 'beendet'
 */

/**
 * Betreiber-Ausnahme je SaaS-Praxis (Tabelle praxis_ueberschreibung, Migration 0152).
 * @typedef {object} Ueberschreibung
 * @property {number|null} [max_mitarbeiter]       null/fehlt = Plan-Grenze
 * @property {boolean} [mitarbeiter_unbegrenzt]    true = keine Mitarbeitergrenze
 * @property {boolean} [mehrere_standorte]         true = Standorte freigegeben
 */

/**
 * @typedef {object} Entitlements
 * @property {'plan'|'ohne_lizenz'|'lizenz'} quelle
 * @property {string} paket
 * @property {'voll'|'ohne_lizenz'|'ohne_neue'|'nur_lesen'} modus
 * @property {number|null} max_mitarbeiter   Mitarbeitergrenze (SaaS-Altlogik, ohne Inhaber:in); null = unbegrenzt
 * @property {number|null} max_behandler     Behandlergrenze inkl. Inhaber:in (Box-Lizenz); null = keine
 * @property {number|null} max_standorte     null = unbegrenzt
 * @property {boolean} mehrere_standorte
 * @property {boolean} abrechnung302   Neue §302-Abrechnung erstellen/einreichen (Lesen und Export nie gesperrt)
 * @property {boolean} [ausnahme]   true = Betreiber-Ausnahme wirkt (nur SaaS)
 */

/**
 * @param {object} p
 * @param {boolean} p.istKutu
 * @param {string} [p.plan]         profiles.plan der Praxis (Inhaber:in)
 * @param {string} [p.planStatus]   profiles.plan_status der Praxis
 * @param {Lizenz|null} [p.lizenz]  verifizierte Lizenz (nur Box)
 * @param {Ueberschreibung|null} [p.ueberschreibung]  Betreiber-Ausnahme (nur SaaS, Box ignoriert sie)
 * @returns {Entitlements}
 */
export function entitlementsFuer({ istKutu, plan, planStatus, lizenz = null, ueberschreibung = null }) {
  if (istKutu) {
    if (!lizenz) {
      // Noch kein Lizenzpruefer: nichts sperren (Pilot-Boxen bleiben arbeitsfaehig).
      return {
        quelle: 'ohne_lizenz',
        paket: 'ohne_lizenz',
        modus: 'ohne_lizenz',
        max_mitarbeiter: null,
        max_behandler: null,
        max_standorte: null,
        mehrere_standorte: true,
        abrechnung302: true,
      };
    }
    const standorte = Number.isInteger(lizenz.max_standorte) ? /** @type {number} */ (lizenz.max_standorte) : 1;
    return {
      quelle: 'lizenz',
      paket: lizenz.paket,
      modus: lizenz.stand === 'mahnung' ? 'ohne_neue' : lizenz.stand === 'beendet' ? 'nur_lesen' : 'voll',
      max_mitarbeiter: null,
      max_behandler: lizenz.max_behandler,
      max_standorte: standorte,
      mehrere_standorte: standorte > 1,
      abrechnung302: true,
    };
  }

  const p = String(plan || 'starter').toLowerCase();
  let limit = /** @type {Record<string, number>} */ (SAAS_MITARBEITER_LIMITS)[p] ?? SAAS_MITARBEITER_LIMITS.starter;
  let ausnahme = false;
  if (ueberschreibung) {
    if (ueberschreibung.mitarbeiter_unbegrenzt === true) { limit = Infinity; ausnahme = true; }
    else if (Number.isInteger(ueberschreibung.max_mitarbeiter) && /** @type {number} */ (ueberschreibung.max_mitarbeiter) >= 0) {
      limit = /** @type {number} */ (ueberschreibung.max_mitarbeiter); ausnahme = true;
    }
  }
  const standortFrei = ueberschreibung?.mehrere_standorte === true;
  return {
    quelle: 'plan',
    paket: p,
    modus: 'voll',
    max_mitarbeiter: Number.isFinite(limit) ? limit : null,
    max_behandler: null,
    max_standorte: null,
    mehrere_standorte: standortFrei || (MEHRERE_STANDORTE_PLAENE.has(p) && STANDORT_STATUS.has(String(planStatus || ''))),
    // Nur der Plan entscheidet. canceled/expired/pending sperren NICHT: Restforderungen bleiben 9 Monate nach Planende
    // abrechenbar (Entscheidung gkv-302, docs/ENTSCHEIDUNG-S68-S80.md); ohne Planende-Datum im Server keine Trennung moeglich.
    abrechnung302: ABRECHNUNG_302_PLAENE.has(p),
    ausnahme: ausnahme || standortFrei,
  };
}

/**
 * Grenze fuer die RPC mitarbeiter_zuordnen (p_limit): null = unbegrenzt.
 * @param {Entitlements} e
 */
export function mitarbeiterLimitFuerRpc(e) {
  return e.max_mitarbeiter ?? null;
}

export const VERTRETUNG_JE_JAHR = 2;

/**
 * Anzeige- und Prüfstand der Vertretung aus box_lizenz_status (0176). Zeit: nie hinter dem Uhr-Hochwasserstand.
 * @param {{ paket?: string, modus?: string, uhr_stand?: string|null, vertretung_bis?: string|null, vertretung_jahr?: number|null, vertretung_anzahl?: number|null }|null|undefined} zeile
 * @param {number} [jetztMs]
 */
export function vertretungStand(zeile, jetztMs = Date.now()) {
  const jetzt = Math.max(jetztMs, Date.parse(zeile?.uhr_stand ?? '') || 0);
  const bisMs = Date.parse(zeile?.vertretung_bis ?? '') || 0;
  const jahr = Number(new Intl.DateTimeFormat('de-DE', { timeZone: 'Europe/Berlin', year: 'numeric' }).format(jetzt));
  const genutzt = zeile?.vertretung_jahr === jahr ? Number(zeile?.vertretung_anzahl ?? 0) : 0;
  const aktiv = bisMs > jetzt;
  const lizenziert = !!zeile && zeile.paket !== 'vorlaeufig' && (zeile.modus === 'voll' || zeile.modus === 'toleranz');
  return { aktiv, bis: aktiv ? zeile?.vertretung_bis ?? null : null, genutzt, je_jahr: VERTRETUNG_JE_JAHR, moeglich: lizenziert && !aktiv && genutzt < VERTRETUNG_JE_JAHR };
}

/**
 * Darf ein weiteres zaehlendes Konto (Behandler:in) angelegt/aktiviert werden?
 * Spiegel der DB-Regel profiles_behandler_grenze (0147) fuer eine fruehe, klare Antwort.
 * Die DB bleibt die Instanz, die wirklich sperrt.
 * @param {object} p
 * @param {{ max_behandler: number, modus: string, paket?: string, uhr_stand?: string|null, vertretung_bis?: string|null } | null | undefined} p.zeile  Zeile aus box_lizenz_status; keine = keine Grenze
 * @param {number} p.anzahl                                   aktuell zaehlende Behandler:innen inkl. Inhaber:in
 * @param {number} [p.jetzt]                                  ms (Tests)
 * @returns {null | { code: 'LIZENZ_GESPERRT' | 'PLAN_LIMIT', text: string }}
 */
export function neuerBehandlerBlockiert({ zeile, anzahl, jetzt = Date.now() }) {
  if (!zeile) return null;
  if (zeile.modus === 'ohne_neue' || zeile.modus === 'nur_lesen') {
    return {
      code: 'LIZENZ_GESPERRT',
      text: 'Die Lizenz erlaubt derzeit keine neuen Behandler:innen. Bestehende Konten und alle Daten bleiben unverändert nutzbar. Bitte Lizenz prüfen.',
    };
  }
  if (anzahl >= zeile.max_behandler + (vertretungStand(zeile, jetzt).aktiv ? 1 : 0)) {
    return {
      code: 'PLAN_LIMIT',
      // Vorläufige Grenze (noch keine Lizenz abgerufen): es gibt kein Paket, auf das man verweisen könnte.
      text: zeile.paket === 'vorlaeufig'
        ? `Behandler-Limit erreicht: Die Lizenz wurde noch nicht abgerufen, bis dahin bleibt es bei ${zeile.max_behandler} Behandler:innen. Bitte unter „Paket & Abo“ die Lizenz aktualisieren. Mitarbeitende ohne Behandlung (z. B. Empfang) sind unbegrenzt möglich.`
        : `Behandler-Limit erreicht: Ihr Paket umfasst ${zeile.max_behandler} Behandler:innen (Inhaber:in eingeschlossen). Mitarbeitende ohne Behandlung (z. B. Empfang) sind unbegrenzt möglich.`,
    };
  }
  return null;
}
