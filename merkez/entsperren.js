// Gesperrte Box (iptal) zurückholen — ein Weg für CLI (admin.js) und Ops (admin-bridge.js).
// Der Code hebt die Sperre nicht selbst auf; das tut erst /v1/register mit neuem Schlüssel (server.js, db.boxRebind).
import { generateSetupCode, formatSetupCode, hashCode, FORMAT_KUTU } from '../api-backend/routes/mitarbeiter-zugang-code.js';

const GUELTIG_SEK = 3 * 86400;

export const ENTSPERR_FEHLER = Object.freeze({
  box_nicht_gefunden: 'Unbekannte Box',
  box_nicht_gesperrt: 'Box ist nicht gesperrt — für aktive Boxen gibt es "kod-rebind"',
  adresse_geloescht: 'Adresse wurde gelöscht — dieser Name wird nie neu vergeben, Box neu einrichten',
});

/**
 * @param {{ db: any, name: string, jetzt: number, akteur: string, quelle?: string }} o
 * @returns {{ ok: true, code: string, gueltigBis: number } | { ok: false, fehler: keyof typeof ENTSPERR_FEHLER }}
 */
export function entsperrCodeErzeugen({ db, name, jetzt, akteur, quelle }) {
  return db.tx(() => {
    const box = db.boxNachName(name);
    if (!box) return { ok: false, fehler: 'box_nicht_gefunden' };
    if (box.status !== 'iptal') return { ok: false, fehler: 'box_nicht_gesperrt' };
    if (db.hatGrabstein(name)) return { ok: false, fehler: 'adresse_geloescht' };
    const code = generateSetupCode(10, FORMAT_KUTU);
    const gueltigBis = jetzt + GUELTIG_SEK;
    db.rebindCodesBeenden(name, jetzt); // höchstens ein gültiger Entsperr-Code je Box
    db.codeAnlegen({ codeHash: hashCode(code, FORMAT_KUTU), art: 'rebind', boxName: name, gueltigBis, jetzt, entsperren: true });
    db.adminLog(akteur, 'entsperr-code', name, { gueltig_stunden: 72, ...(quelle ? { quelle } : {}) }, jetzt);
    return { ok: true, code: formatSetupCode(code, FORMAT_KUTU), gueltigBis };
  });
}
