/**
 * beleg-druck.js — Belege (Rechnung / Zuzahlungsrechnung) zum Drucken öffnen,
 * und zwar erst dann, wenn der Beleg auch gültig werden kann.
 *
 * Der Fehler, der das ausgelöst hat
 * ─────────────────────────────────
 * Fehlten IBAN oder Steuernummer im Praxisprofil, hat der Server den Druck
 * abgelehnt und die Ablehnung als **komplette HTML-Seite** ausgeliefert
 * (`pflichtangabenHinweisHtml`, `api-backend/billing/api/abrechnung.routes.js`).
 * Der Anwender klickte im Seitenbereich auf „Drucken", bekam einen fremden Tab
 * auf einer fremden Domain (`n8n.infinitymade.de`), las dort einen Hinweis,
 * musste den Tab schliessen, im Dashboard die Einstellungen suchen, die Angabe
 * nachtragen und den ganzen Weg noch einmal gehen. Der Hinweistext nannte
 * ausserdem eine Stelle, die es nicht gibt („Einstellungen → Praxisdaten" —
 * die Felder stehen unter Einstellungen → Finanzen → Rechnungsdaten).
 *
 * Die Regel daraus
 * ────────────────
 * **Eine Bedingung, die der Anwender im Dashboard erfüllen muss, wird im
 * Dashboard geprüft und im Dashboard gemeldet — mit dem Weg dorthin als Knopf.**
 * Ein fremder Tab kann nicht navigieren, nicht fokussieren und nichts
 * nachtragen; er kann nur ein Text sein. Serverseitige Prüfungen bleiben
 * bestehen, aber als Netz, nicht als Benutzerführung.
 *
 * Die Prüfregel ist wörtlich die des Servers (`fehlendePflichtangaben`,
 * seit 21.10.2026 § 33 UStDV): Name + Anschrift der Praxis; IBAN und Steuernummer
 * sind für den Zuzahlungsbeleg keine Pflicht (legal-de). Weichen die beiden Seiten voneinander ab, blockiert entweder der
 * Server einen Druck, den das Dashboard durchgelassen hat (der alte Zustand),
 * oder das Dashboard warnt grundlos — beides schlimmer als keine Prüfung.
 *
 * Warum die Angaben nicht aus `currentProfile` kommen
 * ───────────────────────────────────────────────────
 * `currentProfile` ist die Zeile des **angemeldeten** Nutzers. Bankverbindung
 * und Steuernummer gehören der Praxis, also dem Inhaber. Bei einem Mitarbeiter
 * sind sie dort leer — die Prüfung würde jeden Druck blockieren, obwohl der
 * Server ihn zulässt (der lädt sie über `owner_id` nach).
 */
import { druckeLeistungsnachweis } from './logo-leistungsnachweis.js?v=20261227s10';

/**
 * Nur noch die Zuzahlungsrechnung (quittung_zuzahlung) unterliegt der Vorprüfung;
 * die alten RE-<uuid>-Rechnungsarten (rechnung_*) wurden stillgelegt (gkv-302, 09.10.2026).
 */
/**
 * Nur noch die Zuzahlungsrechnung (quittung_zuzahlung) unterliegt der Vorprüfung;
 * die alten RE-<uuid>-Rechnungsarten (rechnung_*) wurden stillgelegt (gkv-302, 09.10.2026).
 * @param {string} [typ]
 * @returns {boolean}
 */
export function istRechnungsartig(typ) {
  return typ === 'quittung_zuzahlung';
}

/**
 * Pflichtangaben des Zuzahlungsbelegs. Rückgabe: fehlende Angaben in Klartext, leer = alles da.
 * legal-de 21.10.2026: der Zuzahlungsbeleg ist eine Kleinbetragsrechnung (§ 33 UStDV, bis 250 €) —
 * Pflicht sind Name und vollständige Anschrift der Praxis; Steuernummer und IBAN gehören NICHT
 * dazu (IBAN ist nach F7 ohnehin nur „Soll"). Über 250 € kommt Steuernummer/USt-IdNr. dazu.
 * Vorher blockierte die Regel jede Quittung ohne IBAN/Steuernummer.
 * Identisch mit `fehlendePflichtangaben()` im Backend — beim Ändern beide.
 * @param {Record<string, any> | null | undefined} profil
 * @param {{betrag?:?number}} [o]  Belegbetrag, falls bekannt
 * @returns {string[]}
 */
export function fehlendePflichtangaben(profil, { betrag = null } = {}) {
  const fehlend = [];
  if (!profil?.business_name) fehlend.push('Praxisname');
  if (!profil?.street || !profil?.zip || !profil?.city) fehlend.push('Praxisanschrift (Straße, PLZ, Ort)');
  if (Number(betrag) > 250 && !profil?.steuernummer && !profil?.ust_id) fehlend.push('Steuernummer oder USt-IdNr. (Beleg über 250 €)');
  return fehlend;
}

// Modulweiter Cache: die Angaben ändern sich einmal im Jahr, der Druck wird
// zwanzigmal am Tag geöffnet. `null` = noch nie geladen.
/** @type {Record<string, any> | null} */
let _profilCache = null;
/** @type {string | null} */
let _profilCacheOwner = null;

/** Nach dem Speichern der Rechnungsdaten aufrufen, sonst blockiert der Druck
 *  weiter mit dem alten Stand. */
export function abrechnungsprofilCacheLeeren() {
  _profilCache = null;
  _profilCacheOwner = null;
}

/**
 * Rechnungsrelevante Stammdaten der Praxis (nicht des angemeldeten Nutzers).
 * @param {{ supabase: any, ownerId: string }} params
 * @returns {Promise<Record<string, any>|null>} `null`, wenn nicht ladbar — dann NICHT blockieren.
 */
export async function ladePraxisAbrechnungsProfil({ supabase, ownerId }) {
  if (!ownerId) return null;
  if (_profilCache && _profilCacheOwner === ownerId) return _profilCache;
  try {
    const { data, error } = await supabase
      .from('profiles')
      .select('iban, bic, bank_name, steuernummer, ust_id, business_name, street, zip, city')
      .eq('id', ownerId)
      .maybeSingle();
    if (error || !data) return null;
    _profilCache = data;
    _profilCacheOwner = ownerId;
    return data;
  } catch {
    return null;
  }
}

/**
 * URL des Druckbelegs. Zwei Server-Routen, eine Stelle die sie kennt.
 * @param {{ api: string, rxId: string, typ: string, token?: string, drucken?: boolean }} params
 * @returns {string}
 */
export function belegDruckUrl({ api, rxId, typ, token, drucken = false }) {
  const tk = encodeURIComponent(token || '');
  if (typ === 'quittung_zuzahlung') {
    return `${api}/billing/prescription/${rxId}/zuzahlungsrechnung?token=${tk}${drucken ? '&print=1' : ''}`;
  }
  return `${api}/billing/prescription/${rxId}/rechnung?type=${encodeURIComponent(typ)}&token=${tk}${drucken ? '&print=1' : ''}`;
}

/**
 * @param {string[]} fehlend
 * @returns {string}
 */
function hinweisHtml(fehlend) {
  return `
    <p style="margin:0 0 12px;color:var(--text-main);line-height:1.55;">
      Für den Zuzahlungsbeleg sind diese Angaben vorgeschrieben
      (§ 33 UStDV), fehlen aber in Ihren Praxisdaten:
    </p>
    <ul style="margin:0 0 14px;padding-left:20px;color:var(--text-main);">
      ${fehlend.map(f => `<li style="margin-bottom:4px;font-weight:600;">${f}</li>`).join('')}
    </ul>
`;
}

/**
 * Öffnet den Druckbeleg — nach der Vorprüfung.
 *
 * @param {object} o
 * @param {string} o.rxId
 * @param {string} [o.typ='quittung_zuzahlung']  Belegart
 * @param {boolean} [o.drucken=false]            Druckdialog gleich mit öffnen
 * @param {boolean} [o.stillBeiFehler=false]     Popup-Blocker still hinnehmen
 * @param {any} deps
 * @returns {Promise<?boolean>} ob das Fenster aufging; `null` = Hinweis auf fehlende
 *          Rechnungsdaten gezeigt (kein Popup-Problem — canli-test 21.10.2026)
 */
export async function oeffneBelegDruck(
  { rxId, typ = 'quittung_zuzahlung', drucken = false, stillBeiFehler = false },
  deps
) {
  const { supabase, api, ownerId, showHtmlModal, showToast, gehZuEinstellung, popupFehlerText } = deps;

  // Kein Beleg vom Server: Das Blatt entsteht im Browser und hat eigene Prüfungen (S10, nur Logopädie).
  if (typ === 'leistungsnachweis') return druckeLeistungsnachweis({ supabase, rxId, toast: showToast });

  if (istRechnungsartig(typ)) {
    const profil = await ladePraxisAbrechnungsProfil({ supabase, ownerId });
    // Nur blockieren, wenn wir das Profil tatsächlich gesehen haben. Konnten
    // wir es nicht laden, entscheidet der Server — lieber ein Hinweis zu wenig
    // als ein Druck, der ohne Grund verweigert wird.
    if (profil) {
      const fehlend = fehlendePflichtangaben(profil);
      if (fehlend.length > 0) {
        showHtmlModal({
          title: 'Beleg kann noch nicht gedruckt werden',
          html: hinweisHtml(fehlend),
          confirmText: 'Zu den Rechnungsdaten',
          onConfirm: () => { gehZuEinstellung('settingsBillingSection', 'setIban'); },
        });
        return null;
      }
    }
  }

  try {
    const { data: { session } } = await supabase.auth.getSession();
    const url = belegDruckUrl({ api, rxId, typ, token: session?.access_token, drucken });
    // Kein Zugriff auf das geöffnete Fenster: das Dokument liegt auf einer
    // anderen Domain, schon das Setzen von onload kann einen SecurityError
    // werfen. Gedruckt wird im geöffneten Tab.
    if (window.open(url, '_blank')) return true;
  } catch (e) {
    console.error('[beleg-druck]', e);
  }
  if (!stillBeiFehler) showToast(popupFehlerText || 'Popup wurde blockiert.', 'error');
  return false;
}
