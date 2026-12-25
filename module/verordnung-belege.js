// @ts-check
/**
 * verordnung-belege.js — die Dokumente einer Verordnung zeigen, öffnen, ergänzen.
 *
 * Zwei Orte, eine Liste: in der gespeicherten Verordnung (Maske unten in der Seite) und in der Patientenakte
 * unter „Dokumente“. Gezeigt werden alle Einträge aus `prescription_documents`, also auch die
 * LHB-Genehmigung, die bis zum 25.12.2026 zwar hochgeladen, aber nirgends geöffnet werden konnte.
 *
 * Gesucht wird immer über die Verordnung, nie über `prescription_documents.patient_id`: Der Patient einer
 * Verordnung lässt sich später ändern, die Spalte am Dokument bleibt stehen (guvenlik + db-ustasi 25.12.2026).
 */

// @ts-ignore TS2307: tsc löst Import mit ?v=-Query nicht auf
import { oeffneDatei } from './patient-dokumente.js?v=20261225bt2';
// @ts-ignore TS2307
import { BELEG_ART, belegAusLeinwand, speichereBeleg } from './rezept-beleg.js?v=20261225rb1';

/** @type {Record<string, string>} */
export const ART_TEXT = {
  verordnung_scan: 'Scan der Verordnung',
  lhb_genehmigung: 'LHB-Genehmigung',
  befreiungsausweis: 'Befreiungsausweis',
  korrigierte_verordnung: 'Korrigierte Verordnung',
  therapiebericht: 'Therapiebericht',
  berichtsanforderung: 'Berichtsanforderung',
  sonstiges: 'Sonstiges',
};
const GRUENDE = [
  ['falscher_patient', 'Gehört zu einem anderen Patienten'],
  ['falsche_verordnung', 'Gehört zu einer anderen Verordnung'],
  ['unlesbar', 'Unlesbar oder doppelt'],
];
const SPALTEN = 'id, art, storage_path, created_at, uploaded_by, prescription_id';

/**
 * @typedef {{
 *   supabase: any, apiBasis: string, ownerId: string, userId: string | null,
 *   showToast: (text: string, art?: string) => void,
 * }} Umgebung
 */

/**
 * @param {any} supabase
 * @param {{ ownerId: string, prescriptionId?: string, patientId?: string }} wofuer
 * @returns {Promise<any[]>}
 */
export async function ladeBelege(supabase, { ownerId, prescriptionId, patientId }) {
  let frage = supabase.from('prescription_documents')
    .select(patientId ? `${SPALTEN}, prescriptions!inner(patient_id, ausstellungsdatum, heilmittel)` : SPALTEN)
    .eq('owner_id', ownerId);
  frage = patientId ? frage.eq('prescriptions.patient_id', patientId) : frage.eq('prescription_id', prescriptionId);
  const { data, error } = await frage.order('created_at', { ascending: false }).order('id', { ascending: false });
  if (error) throw error;
  return data || [];
}

/** @param {string | null | undefined} iso */
const datum = (iso) => {
  if (!iso) return '';
  const d = new Date(/^\d{4}-\d{2}-\d{2}$/.test(iso) ? `${iso}T12:00:00` : iso);
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleDateString('de-DE');
};

/** @param {string} text @param {() => void | Promise<void>} tun */
function knopf(text, tun) {
  const b = document.createElement('button');
  b.type = 'button'; b.className = 'btn btn-secondary btn-sm'; b.textContent = text;
  b.style.cssText = 'min-height:44px;padding:0 14px;cursor:pointer;';
  b.addEventListener('click', async () => {
    if (b.disabled) return;
    b.disabled = true;
    try { await tun(); } finally { b.disabled = false; }
  });
  return b;
}

/**
 * @param {any} zeile @param {Umgebung} u @param {() => Promise<void>} neuLaden
 */
function belegZeile(zeile, u, neuLaden) {
  const el = document.createElement('div');
  el.dataset.beleg = String(zeile.id);
  el.style.cssText = 'padding:10px 12px;border:1px solid var(--border);border-radius:8px;background:var(--bg-card-solid);margin-top:8px;';
  const reihe = document.createElement('div');
  reihe.style.cssText = 'display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;';
  const text = document.createElement('div'); text.style.cssText = 'min-width:0;overflow-wrap:anywhere;';
  const titel = document.createElement('strong');
  titel.textContent = ART_TEXT[zeile.art] || ART_TEXT.sonstiges;
  titel.style.cssText = 'font-size:14px;color:var(--text-main);';
  const unter = document.createElement('div'); unter.style.cssText = 'font-size:13px;color:var(--text-muted);';
  const vo = zeile.prescriptions;
  unter.textContent = [
    vo && `Verordnung vom ${datum(vo.ausstellungsdatum) || '—'}`, vo?.heilmittel, `abgelegt am ${datum(zeile.created_at)}`,
  ].filter(Boolean).join(' · ');
  text.append(titel, unter);
  const tasten = document.createElement('div'); tasten.style.cssText = 'display:flex;gap:8px;flex-wrap:wrap;';
  tasten.append(knopf('Öffnen', async () => {
    try { await oeffneDatei(u.supabase, zeile.storage_path); }
    catch { u.showToast('Das Dokument konnte nicht geöffnet werden. Bitte erneut versuchen.', 'error'); }
  }));
  reihe.append(text, tasten); el.append(reihe);
  if (zeile.art === BELEG_ART && (u.userId === u.ownerId || zeile.uploaded_by === u.userId)) {
    const frage = document.createElement('div'); frage.hidden = true; frage.style.cssText = 'margin-top:10px;';
    const satz = document.createElement('p'); satz.style.cssText = 'font-size:13px;color:var(--text-main);margin:0 0 8px;';
    satz.textContent = 'Warum soll der Scan entfernt werden? Er wird endgültig gelöscht. Die Verordnung bleibt.';
    const wahl = document.createElement('div'); wahl.style.cssText = 'display:flex;gap:8px;flex-wrap:wrap;';
    for (const [grund, name] of GRUENDE) wahl.append(knopf(name, async () => {
      try {
        await entferneScan(u, zeile.id, grund);
        u.showToast('Scan entfernt.', 'success');
        await neuLaden();
      } catch (e) { u.showToast(e instanceof Error ? e.message : 'Der Scan konnte nicht entfernt werden.', 'error'); }
    }));
    wahl.append(knopf('Abbrechen', () => { frage.hidden = true; }));
    frage.append(satz, wahl); el.append(frage);
    tasten.append(knopf('Entfernen', () => { frage.hidden = !frage.hidden; }));
  }
  return el;
}

/** @param {Umgebung} u @param {number | string} id @param {string} grund */
export async function entferneScan(u, id, grund) {
  const { data: { session } } = await u.supabase.auth.getSession();
  if (!session?.access_token) throw new Error('Bitte neu anmelden.');
  const antwort = await fetch(`${u.apiBasis}/verordnung-scan/${encodeURIComponent(String(id))}/entfernen`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session.access_token}` },
    body: JSON.stringify({ grund }),
  });
  const json = await antwort.json().catch(() => null);
  if (!antwort.ok || !json?.ok) throw new Error(json?.error || 'Der Scan konnte nicht entfernt werden.');
}

/**
 * Die Liste zeichnen. `ids.prescriptionId` für die Maske, `ids.patientId` für die Akte.
 * @param {HTMLElement} host @param {Umgebung} u
 * @param {{ prescriptionId?: string, patientId?: string }} ids
 * @returns {Promise<void>}
 */
export async function zeigeBelege(host, u, ids) {
  const marke = JSON.stringify(ids);
  host.dataset.fuer = marke;
  const nochAktuell = () => host.isConnected && host.dataset.fuer === marke;
  try {
    const zeilen = await ladeBelege(u.supabase, { ownerId: u.ownerId, ...ids });
    if (!nochAktuell()) return;   // inzwischen steht ein anderer Patient oder eine andere Verordnung da
    host.replaceChildren(...zeilen.map((z) => belegZeile(z, u, () => zeigeBelege(host, u, ids))));
    if (!zeilen.length) {
      const leer = document.createElement('p'); leer.style.cssText = 'font-size:13px;color:var(--text-muted);margin:8px 0 0;';
      leer.textContent = 'Noch keine Dokumente zu einer Verordnung.'; host.append(leer);
    }
  } catch {
    if (!nochAktuell()) return;
    const p = document.createElement('p'); p.style.cssText = 'font-size:13px;color:var(--text-main);margin:8px 0;';
    p.textContent = 'Dokumente zur Verordnung konnten nicht geladen werden.';
    host.replaceChildren(p, knopf('Erneut versuchen', () => zeigeBelege(host, u, ids)));
  }
}

/** @param {string} titel @param {string} hinweis */
function rahmen(titel, hinweis) {
  const el = document.createElement('section');
  el.style.cssText = 'margin:0 0 14px;padding:12px;border:1px solid var(--border);border-radius:10px;background:var(--bg-card-solid);color:var(--text-main);';
  const kopf = document.createElement('div');
  kopf.style.cssText = 'display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;';
  const name = document.createElement('strong'); name.textContent = titel; name.style.fontSize = '14px';
  kopf.append(name);
  const p = document.createElement('p'); p.textContent = hinweis; p.style.cssText = 'font-size:13px;color:var(--text-muted);margin:4px 0 0;';
  const liste = document.createElement('div');
  el.append(kopf, p, liste);
  return { el, kopf, liste };
}

export const KOPIE_HINWEIS = 'Kopie für die Patientenakte. Die Papierverordnung wird für die Abrechnung weiterhin benötigt.';

/** Den Kasten aus der Maske nehmen (neue Verordnung, andere Verordnung). */
export function entferneBelegeAusMaske() { document.getElementById('rzBelegeKasten')?.remove(); }

/**
 * Kasten in der gespeicherten Verordnung: Dokumente ansehen, Scan nachreichen.
 * @param {HTMLElement} wrap `#rzMaskeWrap`
 * @param {Umgebung} u
 * @param {{ id: string, patient_id?: string | null }} rx
 */
export function zeigeBelegeInMaske(wrap, u, rx) {
  entferneBelegeAusMaske();
  if (!u?.supabase || !u.ownerId || !rx?.id) return;
  const { el, kopf, liste } = rahmen('Dokumente zur Verordnung', KOPIE_HINWEIS);
  el.id = 'rzBelegeKasten';
  const patientId = rx.patient_id;
  if (patientId) {
    // Das Dateifeld hängt nicht in der Maske: Seine Ereignisse zählten dort als Änderung der Verordnung.
    const feld = document.createElement('input');
    feld.type = 'file'; feld.accept = 'image/*,application/pdf,.pdf';
    const taste = knopf('Scan hinzufügen', () => feld.click());
    feld.addEventListener('change', async () => {
      const datei = feld.files?.[0]; feld.value = '';
      if (!datei) return;
      taste.disabled = true; taste.textContent = 'Wird gespeichert…';
      try {
        // @ts-ignore TS2307
        const { seiteAlsLeinwand } = await import('./rezept-barcode-scan.js?v=20261225rb1');
        const seite = await seiteAlsLeinwand(datei);
        const beleg = await belegAusLeinwand(seite); seite.width = seite.height = 0;
        if (!beleg) throw new Error('Aus dieser Datei ließ sich kein Scan erstellen. Bitte ein anderes Bild wählen.');
        await speichereBeleg(u.supabase, { ownerId: u.ownerId, patientId, prescriptionId: rx.id, userId: u.userId }, beleg);
        u.showToast('Scan gespeichert.', 'success');
        if (el.isConnected) await zeigeBelege(liste, u, { prescriptionId: rx.id });
      } catch (e) {
        // Eigene Meldungen sind Error-Objekte ohne Code; Fehler der Datenbank oder Ablage bekommen einen festen Satz.
        const eigene = e instanceof Error && e.name === 'Error' && !('code' in e) && !('statusCode' in e);
        u.showToast(eigene ? e.message : 'Der Scan konnte nicht gespeichert werden. Bitte erneut versuchen.', 'error');
      } finally { taste.disabled = false; taste.textContent = 'Scan hinzufügen'; }
    });
    kopf.append(taste);
  }
  wrap.prepend(el);
  void zeigeBelege(liste, u, { prescriptionId: rx.id });
}

/**
 * Abschnitt in der Patientenakte unter „Dokumente“.
 * @param {HTMLElement} host `#pdDokListeHost` @param {Umgebung} u @param {string} patientId
 */
export function zeigeBelegeInAkte(host, u, patientId) {
  let el = /** @type {HTMLElement | null} */ (host.querySelector('#pdVoBelege'));
  if (!el) {
    const r = rahmen('Zu Verordnungen', KOPIE_HINWEIS);
    el = r.el; el.id = 'pdVoBelege'; el.style.marginTop = '16px';
    r.liste.className = 'pd-vo-liste';
    host.append(el);
  }
  const liste = /** @type {HTMLElement} */ (el.querySelector('.pd-vo-liste'));
  if (liste.dataset.fuer !== JSON.stringify({ patientId })) liste.replaceChildren();
  return zeigeBelege(liste, u, { patientId });
}
