// Parallelbetrieb mit einem anderen Abrechnungssystem, z. B. THEORG (Ops #419, Restplan Schritt 4, Migration 0181).
//
// Zwei Praxiseinstellungen in der profiles-Zeile des INHABERS:
//   kassenabrechnung_extern  Praxura erzeugt und signiert keine Kassenabrechnung, auch keine Testabrechnung (E3).
//   zuzahlung_kasse='extern' Praxura kassiert, bescheinigt, korrigiert und mahnt keine Zuzahlung.
//
// Ein Tor mit Pfadliste (Muster lib/paket302.js) statt einer Prüfung je Route: was gesperrt ist, steht an EINER
// Stelle. Bewusst frei (gkv-302 + guvenlik 14.12.2026): Lesen, Download, Storno, sowie alles, was schon
// Übermitteltes nur festhält — mark-sent, Annahmebestätigung, Kassenrückmeldung, Zahlungseingang, Absetzung.
// Zahlungen auf Zuzahlungsrechnungen sperrt zusätzlich die Datenbank (pruefe_rechnung_zahlung_owner), weil der
// Browser rechnung_zahlungen direkt beschreiben darf.
//
// Nicht lesbare Einstellung = gesperrt (503). Ohne gültige Anmeldung antwortet die Route selbst (401/403).

export const EXTERN_SPALTEN = 'kassenabrechnung_extern, zuzahlung_kasse';

const MELDUNG = {
  kasse: {
    status: 409, code: 'KASSENABRECHNUNG_EXTERN',
    error: 'Die Kassenabrechnung läuft laut Praxiseinstellung in einem anderen System (z. B. THEORG). Praxura erstellt deshalb keine Abrechnungsdatei, auch keine Testdatei.',
  },
  zuzahlung: {
    status: 409, code: 'ZUZAHLUNG_EXTERN',
    error: 'Zuzahlungen werden laut Praxiseinstellung in einem anderen System (z. B. THEORG) kassiert. In Praxura wurde nichts gebucht.',
  },
  unlesbar: {
    status: 503, code: 'EXTERN_NICHT_PRUEFBAR',
    error: 'Die Praxiseinstellung zur Abrechnung konnte gerade nicht gelesen werden. Es wurde nichts ausgeführt, bitte erneut versuchen.',
  },
};

/**
 * @typedef {'kasse' | 'zuzahlung'} Sperre
 * @typedef {{ method: string, pfad: RegExp, sperren: Sperre[], wenn?: (req: any) => boolean }} Regel
 */

/** @type {Regel[]} Pfade relativ zu /api/billing */
const REGELN = [
  { method: 'POST', pfad: /^\/abrechnung\/create$/, sperren: ['kasse'] },
  { method: 'POST', pfad: /^\/abrechnung\/create-podologie$/, sperren: ['kasse'] },
  { method: 'POST', pfad: /^\/abrechnung\/korrektur$/, sperren: ['kasse'] },
  { method: 'POST', pfad: /^\/abrechnung\/zeile\/[^/]+\/nachforderung$/, sperren: ['kasse'] },
  { method: 'POST', pfad: /^\/abrechnung\/[^/]+\/upload-signed$/, sperren: ['kasse'] },
  { method: 'POST', pfad: /^\/abrechnung\/zeile\/[^/]+\/vkz01-ausnahme$/, sperren: ['kasse'] },
  // Forderung gegen die Kasse wegen nicht gezahlter Zuzahlung: ohne eigenes Kassenbuch weiß Praxura nicht, was gezahlt ist.
  { method: 'POST', pfad: /^\/abrechnung\/zuzahlungsforderung$/, sperren: ['kasse', 'zuzahlung'] },
  { method: 'POST', pfad: /^\/belegliste$/, sperren: ['zuzahlung'], wenn: (req) => req.body?.type === 'zuzahlung' },
  { method: 'POST', pfad: /^\/zuzahlung\/korrektur$/, sperren: ['zuzahlung'] },
  { method: 'POST', pfad: /^\/zuzahlung\/guthaben\/[^/]+\/verrechnen$/, sperren: ['zuzahlung'] },
  { method: 'POST', pfad: /^\/mahnwesen\/create$/, sperren: ['zuzahlung'], wenn: (req) => !!req.body?.prescriptionId },
  { method: 'GET', pfad: /^\/prescription\/[^/]+\/zuzahlungsrechnung$/, sperren: ['zuzahlung'] },
  { method: 'GET', pfad: /^\/prescription\/[^/]+\/rechnung$/, sperren: ['zuzahlung'], wenn: (req) => req.query?.type !== undefined && String(req.query.type) === 'rzg_quittung' },
];

/**
 * Welche Einstellung könnte diese Anfrage sperren? Pfad normalisiert wie Express routet (Groß-/Kleinschreibung, „/“ am Ende).
 * @param {{ method?: string, path?: string, body?: any, query?: any }} req
 * @returns {Sperre[]}
 */
export function sperrenFuer(req) {
  const m = String(req.method || '').toUpperCase() === 'HEAD' ? 'GET' : String(req.method || '').toUpperCase();
  const p = String(req.path || '').toLowerCase().replace(/\/+$/, '');
  const regel = REGELN.find((r) => r.method === m && r.pfad.test(p));
  return regel && (!regel.wenn || regel.wenn(req)) ? regel.sperren : [];
}

/**
 * Einstellung des Inhabers. Wirft bei jedem Lesefehler und bei fehlenden Spalten — der Aufrufer sperrt dann.
 * @param {any} supabase @param {string} tenantId
 * @returns {Promise<{ kasse: boolean, zuzahlung: boolean }>}  true = extern
 */
export async function ladeExternBetrieb(supabase, tenantId) {
  const { data, error } = await supabase.from('profiles').select(EXTERN_SPALTEN).eq('id', tenantId).maybeSingle();
  if (error) throw error;
  if (typeof data?.kassenabrechnung_extern !== 'boolean' || !['praxura', 'extern'].includes(data?.zuzahlung_kasse)) {
    throw new Error('EXTERN_EINSTELLUNG_FEHLT');
  }
  return { kasse: data.kassenabrechnung_extern, zuzahlung: data.zuzahlung_kasse === 'extern' };
}

/** @param {{ supabase: any }} deps */
export function createExternGate({ supabase }) {
  return async (/** @type {any} */ req, /** @type {any} */ res, /** @type {any} */ next) => {
    const sperren = sperrenFuer(req);
    if (!sperren.length) return next();
    const druck = String(req.method).toUpperCase() !== 'POST';
    /** @param {{ status: number, code: string, error: string }} m */
    const ablehnen = (m) => (druck ? res.status(m.status).type('text/plain').send(m.error) : res.status(m.status).json({ error: m.error, code: m.code }));
    try {
      const hdr = String(req.headers?.authorization || '');
      const token = hdr.startsWith('Bearer ') ? hdr.slice(7) : (druck && typeof req.query?.token === 'string' ? req.query.token : null);
      if (!token) return next();
      const { data: u } = await supabase.auth.getUser(token);
      if (!u?.user) return next();
      const { data: ich, error } = await supabase.from('profiles').select('id, role, owner_id').eq('id', u.user.id).maybeSingle();
      if (error) return ablehnen(MELDUNG.unlesbar);
      if (!ich) return next();
      // Immer die Zeile des Inhabers: der gleichnamige Schalter in der Mitarbeiterzeile hat keine Wirkung.
      const extern = await ladeExternBetrieb(supabase, ich.role === 'employee' && ich.owner_id ? ich.owner_id : ich.id);
      const grund = sperren.find((s) => extern[s]);
      return grund ? ablehnen(MELDUNG[grund]) : next();
    } catch (e) {
      console.error('[extern-betrieb]', /** @type {any} */ (e)?.code || /** @type {any} */ (e)?.message || 'Fehler');
      return ablehnen(MELDUNG.unlesbar);
    }
  };
}

/**
 * Enthält die Auswahl eine Verordnung, die schon im anderen System abgerechnet ist? Vor jeder Dateierzeugung prüfen,
 * unabhängig von der Praxiseinstellung (Rückschalten!). Den Wettlauf danach fängt der CHECK der Datenbank.
 * @param {Array<{ id?: string, extern_abgerechnet_am?: string | null }>} zeilen
 * @returns {{ code: string, error: string, verordnungen: string[] } | null}
 */
export function externAbgerechnetKonflikt(zeilen) {
  const treffer = (zeilen || []).filter((z) => z?.extern_abgerechnet_am);
  if (!treffer.length) return null;
  return {
    code: 'VERORDNUNG_EXTERN_ABGERECHNET',
    error: `${treffer.length === 1 ? 'Eine Verordnung ist' : `${treffer.length} Verordnungen sind`} als extern abgerechnet markiert und `
      + 'würden doppelt abgerechnet. Bitte die Auswahl neu laden oder die Markierung zurücknehmen.',
    verordnungen: treffer.map((z) => String(z.id)),
  };
}
