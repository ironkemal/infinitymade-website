/**
 * Behandlungszeit in der Logopädie: eine Stelle für alle Speicherwege (Maske, Barcode, Foto, Import).
 * Die Regel selbst steht in ai/validators/logoZeilenRegeln.js.
 */
import { logoPosition, logoZeile } from '../ai/validators/logoZeilenRegeln.js';
import { fachbereichKanon } from '../billing/codes/fachbereich.js';
import { hatGesetzlicheZuzahlung } from './rezept-felder.js';

/** @param {any} it */
function mitPosition(it) {
  if (!it || typeof it !== 'object' || Array.isArray(it)) return it;
  const { minuten_angenommen: _alt, ...rest } = it;
  const z = logoZeile(it);
  if (!z) return rest;
  // Ohne Position keinen Text im Nummernfeld stehen lassen: Die Zeile wird gespeichert, abgerechnet wird sie so nicht.
  return { ...rest, code: z.position, bezeichnung: rest.bezeichnung || it.code, ...(z.angenommen ? { minuten_angenommen: true } : {}) };
}

/**
 * Heilmittelangaben einer Logopädie-Verordnung vor Prüfung und Speichern vervollständigen: Position aus Zeit und Text,
 * bei Einzeltherapie ohne Zeit 30 Minuten mit der Marke `minuten_angenommen`. Gruppen ohne Zeit bleiben ohne Position.
 * Warum: Die Kassendatei braucht eine Position, und die Praxis muss später noch sehen, dass die Zeit nicht verordnet war.
 * Zuerst benutzt: POST /api/rezept/confirm und PATCH /api/rezept/:id.
 * @template {Record<string, any>} R
 * @param {R} rezept
 * @param {Record<string, any> | null} [gespeichert]  Zeile aus `prescriptions` beim Ändern
 * @returns {R}  andere Fachbereiche und Verordnungen ohne Kassenregeln unverändert
 */
export function mitLogoZeiten(rezept, gespeichert = null) {
  const bereich = rezept.therapiebereich || rezept.therapie_bereich || gespeichert?.therapie_bereich;
  if (fachbereichKanon(bereich) !== 'logo' || rezept.is_blanko) return rezept;
  if (!hatGesetzlicheZuzahlung({ rezeptart: rezept.rezeptart ?? gespeichert?.rezeptart })) return rezept;

  const items = rezept.heilmittel_items;
  if (Array.isArray(items) && items.some((it) => it?.einheiten != null)) {
    const neu = items.map(mitPosition);
    return { ...rezept, heilmittel_items: neu, heilmittel_position: neu[0]?.code ?? null };
  }
  // Schickt der Aufrufer keine Zeilen, gilt die gespeicherte Marke, solange die Position dieselbe ist.
  const alt = items === undefined && gespeichert?.heilmittel_items?.length === 1 ? gespeichert.heilmittel_items[0] : null;
  const marke = !!alt?.minuten_angenommen && logoPosition(alt.code) === logoPosition(rezept.heilmittel_position);
  const z = logoZeile({ code: rezept.heilmittel_position, bezeichnung: rezept.heilmittel, minuten_angenommen: marke });
  if (!z) return rezept;
  const anzahl = Number(rezept.anzahl_einheiten);
  return {
    ...rezept,
    heilmittel_position: z.position,
    ...(z.angenommen && Number.isInteger(anzahl) && anzahl > 0 ? {
      heilmittel_items: [{ code: z.position, bezeichnung: rezept.heilmittel || undefined, einheiten: anzahl, doppelbehandlung: !!rezept.doppelbehandlung, minuten_angenommen: true }],
    } : {}),
  };
}
