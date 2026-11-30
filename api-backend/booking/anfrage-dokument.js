/**
 * Validierung und Pfadbau für freiwillig hochgeladene Arztmeldungen / Verordnungen
 * im öffentlichen Termin-Anfrage-Formular (`POST /api/booking-request/create`).
 *
 * Sicherheit (Art. 9 DSGVO):
 *  - Niemals dem Client-MIME vertrauen — strenge Magic-Bytes-Prüfung (PDF, JPEG, PNG, WebP).
 *  - Maximale Dateigröße: 5 MB (dekodiert).
 *  - Privater Bucket `patient-documents`, Tenant-Präfix `${ownerId}/anfragen/${requestId}.${ext}`
 *    (wird von `api-backend/dsgvo/loeschen.js` über `listRekursiv(ownerId)` miterfasst).
 */

export const MAX_DOKUMENT_BYTES = 5 * 1024 * 1024; // 5 MB
export const DOKUMENT_BUCKET = 'patient-documents';

/**
 * Erkennt den echten Dateityp anhand der Magic Bytes.
 * @param {Buffer} buf
 * @returns {{ ext: 'pdf'|'jpg'|'png'|'webp', contentType: string } | null}
 */
export function erkenneDokumentTyp(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 12) return null;
  // PDF: %PDF-
  if (buf[0] === 0x25 && buf[1] === 0x50 && buf[2] === 0x44 && buf[3] === 0x46 && buf[4] === 0x2D) {
    return { ext: 'pdf', contentType: 'application/pdf' };
  }
  // JPEG: FF D8 FF
  if (buf[0] === 0xFF && buf[1] === 0xD8 && buf[2] === 0xFF) {
    return { ext: 'jpg', contentType: 'image/jpeg' };
  }
  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4E && buf[3] === 0x47 &&
    buf[4] === 0x0D && buf[5] === 0x0A && buf[6] === 0x1A && buf[7] === 0x0A
  ) {
    return { ext: 'png', contentType: 'image/png' };
  }
  // WebP: RIFF....WEBP
  if (
    buf[0] === 0x52 && buf[1] === 0x49 && buf[2] === 0x46 && buf[3] === 0x46 &&
    buf[8] === 0x57 && buf[9] === 0x45 && buf[10] === 0x42 && buf[11] === 0x50
  ) {
    return { ext: 'webp', contentType: 'image/webp' };
  }
  return null;
}

/**
 * Bereinigt einen benutzerdefinierten Dateinamen für die sichere Anzeige.
 * @param {unknown} name
 * @param {string} ext
 * @returns {string}
 */
export function bereinigeDateiname(name, ext) {
  const roh = String(name || '')
    .replace(/^.*[\\/]/, '')
    .replace(/[\u0000-\u001F\u007F<>:"|?*]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!roh) return `arztmeldung.${ext}`;
  return roh.slice(0, 120);
}

/**
 * Prüft ein optionales Base64-Dokument aus der Termin-Anfrage.
 * @param {unknown} dok
 * @returns {{ ok: true, leer: true } | { ok: true, leer: false, buffer: Buffer, ext: 'pdf'|'jpg'|'png'|'webp', contentType: string, dateiname: string } | { ok: false, error: string }}
 */
export function pruefeAnfrageDokument(dok) {
  if (dok == null) return { ok: true, leer: true };
  if (typeof dok !== 'object') return { ok: false, error: 'Ungültiges Dokumentformat.' };
  const raw = /** @type {{ dataBase64?: unknown, filename?: unknown }} */ (dok);
  if (typeof raw.dataBase64 !== 'string' || !raw.dataBase64.trim()) {
    return { ok: false, error: 'Dokumentinhalt fehlt.' };
  }
  // Optionales Data-URL-Präfix entfernen
  const b64 = raw.dataBase64.replace(/^data:[^;]+;base64,/, '').replace(/\s+/g, '');
  if (!/^[A-Za-z0-9+/=]+$/.test(b64)) {
    return { ok: false, error: 'Dokument ist nicht gültig kodiert.' };
  }
  // Grobe Vorprüfung vor Allokation
  if (b64.length > Math.ceil((MAX_DOKUMENT_BYTES * 4) / 3) + 16) {
    return { ok: false, error: 'Datei ist zu groß (maximal 5 MB erlaubt).' };
  }
  const buffer = Buffer.from(b64, 'base64');
  if (buffer.length === 0) {
    return { ok: false, error: 'Die hochgeladene Datei ist leer.' };
  }
  if (buffer.length > MAX_DOKUMENT_BYTES) {
    return { ok: false, error: 'Datei ist zu groß (maximal 5 MB erlaubt).' };
  }
  const typ = erkenneDokumentTyp(buffer);
  if (!typ) {
    return { ok: false, error: 'Nur PDF, JPG, PNG oder WebP werden als Dokument akzeptiert.' };
  }
  return {
    ok: true,
    leer: false,
    buffer,
    ext: typ.ext,
    contentType: typ.contentType,
    dateiname: bereinigeDateiname(raw.filename, typ.ext),
  };
}

/**
 * Baut den privaten Storage-Pfad mit Mandanten-Präfix.
 * @param {string} ownerId
 * @param {string} requestId
 * @param {string} ext
 * @returns {string}
 */
export function anfrageDokumentPfad(ownerId, requestId, ext) {
  return `${ownerId}/anfragen/${requestId}.${ext}`;
}
