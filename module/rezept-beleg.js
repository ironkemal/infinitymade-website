// @ts-check
/**
 * rezept-beleg.js — der Scan einer Verordnung als Kopie in der Patientenakte.
 *
 * Bis zum 25.12.2026 wurde ein gescanntes Muster 13 nur gelesen; das Bild war nach dem Speichern weg.
 * Jetzt hängt es an der gespeicherten Verordnung (`prescription_documents`, Bucket `patient-documents`).
 *
 * Reihenfolge ist Pflicht (Konsey 30.11.2026): Bis jemand die Angaben geprüft und die Verordnung gespeichert
 * hat, bleibt der Scan im Arbeitsspeicher dieses Browsers. Wer abbricht, hinterlässt nichts.
 *
 * Abgelegt wird immer ein neu gezeichnetes JPEG genau der gelesenen Seite, nie die Quelldatei: Aufnahmeort,
 * Gerätedaten, aktive PDF-Inhalte und fremde Seiten eines Stapel-Scans kommen so gar nicht erst in die Akte.
 */

export const BELEG_ART = 'verordnung_scan';
const BUCKET = 'patient-documents';
/** Grenze des Buckets (Migration 0093). */
export const MAX_BELEG_BYTES = 10 * 1024 * 1024;
/** Lange Kante in Pixeln, solange noch gelesen und verglichen wird: A4 bei rund 250 dpi. */
const MAX_KANTE = 3000;
/** Lange Kante der Kopie, die in die Akte geht: A4 bei rund 190 dpi. Lesbar, aber nur etwa ein Drittel so groß. */
export const AKTE_KANTE = 2200;
const AKTE_GUETE = 0.72;

/** @typedef {{ blob: Blob, kennung: string }} Beleg */

/** @type {Beleg | null} */
let _beleg = null;

/** @param {Beleg | null | undefined} beleg */
export function merkeBeleg(beleg) { _beleg = beleg || null; }
export function verwerfeBeleg() { _beleg = null; }
export function belegVorgemerkt() { return _beleg; }

/**
 * @param {number} breite @param {number} hoehe
 * @returns {{ breite: number, hoehe: number }}
 */
export function belegMass(breite, hoehe) {
  const f = Math.min(1, MAX_KANTE / Math.max(breite, hoehe, 1));
  return { breite: Math.max(1, Math.round(breite * f)), hoehe: Math.max(1, Math.round(hoehe * f)) };
}

/**
 * Aus der gezeichneten Seite den Beleg machen. Wirft nicht: Ein Beleg, der sich nicht herstellen lässt,
 * darf das Lesen der Verordnung nicht verhindern. Dann `null`, und die Vorschau sagt es.
 *
 * @param {HTMLCanvasElement} seite
 * @returns {Promise<Beleg | null>}
 */
export async function belegAusLeinwand(seite) {
  if (!seite?.width || !seite?.height) return null;
  const mass = belegMass(seite.width, seite.height);
  const canvas = document.createElement('canvas');
  try {
    canvas.width = mass.breite; canvas.height = mass.hoehe;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, mass.breite, mass.hoehe);   // durchsichtige PNGs würden sonst schwarz
    ctx.drawImage(seite, 0, 0, mass.breite, mass.hoehe);
    for (const guete of [0.85, 0.7, 0.5]) {
      const blob = /** @type {Blob | null} */ (await new Promise((fertig) => canvas.toBlob(fertig, 'image/jpeg', guete)));
      // Kann ein Browser kein JPEG, liefert er PNG — das nehmen wir nicht.
      if (blob?.type === 'image/jpeg' && blob.size <= MAX_BELEG_BYTES) return { blob, kennung: crypto.randomUUID() };
    }
    return null;
  } catch (e) {
    console.warn('[rezept-beleg] Beleg nicht herstellbar:', e instanceof Error ? e.name : 'Fehler');
    return null;
  } finally { canvas.width = canvas.height = 0; }
}

/** @type {WeakMap<Beleg, Promise<Blob>>} Ein zweiter Speicherversuch lädt genau dieselbe Datei hoch. */
const kleine = new WeakMap();

/**
 * Erst ganz am Ende verkleinern (Kemal 30.12.2026): Lesen, Zuschneiden und Vergleichen laufen in voller Güte, nur die Kopie
 * in der Akte ist klein. Geht das nicht oder bringt es nichts, wird das Original abgelegt; ein Beleg geht deshalb nie verloren.
 * @param {Beleg} beleg @returns {Promise<Blob>}
 */
export function fuerAkte(beleg) {
  let klein = kleine.get(beleg);
  if (!klein) { klein = verkleinert(beleg.blob).catch(() => beleg.blob); kleine.set(beleg, klein); }
  return klein;
}
/** @param {Blob} blob */
async function verkleinert(blob) {
  if (typeof createImageBitmap !== 'function' || typeof document === 'undefined') return blob;
  const bild = await createImageBitmap(blob), canvas = document.createElement('canvas');
  try {
    const f = Math.min(1, AKTE_KANTE / Math.max(bild.width, bild.height));
    canvas.width = Math.round(bild.width * f); canvas.height = Math.round(bild.height * f);
    const ctx = canvas.getContext('2d');
    if (!ctx) return blob;
    ctx.imageSmoothingQuality = 'high'; ctx.drawImage(bild, 0, 0, canvas.width, canvas.height);
    const klein = /** @type {Blob | null} */ (await new Promise((fertig) => canvas.toBlob(fertig, 'image/jpeg', AKTE_GUETE)));
    return klein?.type === 'image/jpeg' && klein.size < blob.size ? klein : blob;
  } finally { bild.close(); canvas.width = canvas.height = 0; }
}

/** @param {{ ownerId: string, patientId: string, prescriptionId: string }} ids @param {Beleg} beleg */
export function belegPfad({ ownerId, patientId, prescriptionId }, beleg) {
  return `${ownerId}/${patientId}/rezept/${prescriptionId}/${BELEG_ART}_${beleg.kennung}.jpg`;
}

/** @param {unknown} e */
const istSchonDa = (e) => {
  const f = /** @type {{ statusCode?: string | number, status?: number, message?: string } | null} */ (e);
  return !!f && (String(f.statusCode ?? '') === '409' || f.status === 409 || /already exists/i.test(f.message || ''));
};

/**
 * Einen Beleg ablegen und eintragen. Der Pfad hängt an der Kennung des Scans: Ein zweiter Versuch nach
 * verlorener Antwort legt deshalb nichts doppelt an.
 *
 * @param {any} supabase
 * @param {{ ownerId: string, patientId: string, prescriptionId: string, userId?: string | null }} ids
 * @param {Beleg} beleg
 */
export async function speichereBeleg(supabase, ids, beleg) {
  const pfad = belegPfad(ids, beleg), blob = await fuerAkte(beleg);
  const ablage = supabase.storage.from(BUCKET);
  const { error: ablageFehler } = await ablage.upload(pfad, blob, { contentType: 'image/jpeg', upsert: false });
  if (ablageFehler && !istSchonDa(ablageFehler)) throw ablageFehler;
  if (ablageFehler) {
    const { data, error } = await supabase.from('prescription_documents').select('id').eq('owner_id', ids.ownerId).eq('storage_path', pfad).limit(1);
    if (error) throw error;
    if (data?.length) return;
  }
  const { error: zeilenFehler } = await supabase.from('prescription_documents').insert({
    owner_id: ids.ownerId,
    prescription_id: ids.prescriptionId,
    patient_id: ids.patientId,
    art: BELEG_ART,
    storage_path: pfad,
    dateiname: `Verordnung_${new Date().toLocaleDateString('sv-SE')}.jpg`,   // nie der Originalname: darin steht oft der Patient
    mime_type: 'image/jpeg',
    groesse_bytes: blob.size,
    uploaded_by: ids.userId || null,
  });
  if (!zeilenFehler) return;
  // Ohne Eintrag findet die Datei niemand. Steht der Eintrag doch, lehnt die Datenbank das Entfernen ab (0191).
  try { await ablage.remove([pfad]); } catch { /* bleibt als Rest ohne Eintrag liegen */ }
  throw zeilenFehler;
}

/**
 * Den vorgemerkten Scan an die eben gespeicherte Verordnung hängen. Wirft nicht: Die Verordnung ist schon
 * gespeichert. Erst zwei stille Versuche (kurze Sperre oder Aussetzer), dann entscheidet `nochmal`.
 *
 * @param {any} supabase
 * @param {{ ownerId?: string, patientId?: string | null, prescriptionId?: string, userId?: string | null }} ids
 * @param {() => Promise<boolean>} [nochmal]
 * @param {number} [pauseMs]
 * @returns {Promise<boolean>} false: Es gab einen Scan, er liegt aber nicht in der Akte.
 */
export async function haengeBelegAn(supabase, ids, nochmal = async () => false, pauseMs = 700) {
  const beleg = _beleg;
  if (!beleg) return true;
  const { ownerId, patientId, prescriptionId, userId } = ids;
  if (!supabase || !ownerId || !patientId || !prescriptionId) return false;
  for (let versuch = 1; ; versuch++) {
    try {
      await speichereBeleg(supabase, { ownerId, patientId, prescriptionId, userId }, beleg);
      if (_beleg === beleg) _beleg = null;
      return true;
    } catch (e) {
      const f = /** @type {{ code?: string, statusCode?: string, name?: string } | null} */ (e);
      console.warn('[rezept-beleg] Ablegen fehlgeschlagen:', f?.code || f?.statusCode || f?.name || 'Fehler');   // nie Pfad oder Name
      if (versuch % 3) await new Promise((r) => setTimeout(r, pauseMs));
      else if (!(await nochmal())) return false;
    }
  }
}
