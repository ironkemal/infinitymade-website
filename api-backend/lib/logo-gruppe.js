// SG.1: In der Logopädie werden Gruppen weder online noch über die Warteliste vergeben. Teilnehmerzahl und
// Gruppenposition kann Praxura noch nicht festhalten; die Praxis stellt die Gruppe selbst zusammen.
import { fachbereichKanon } from '../billing/codes/fachbereich.js';

export const LOGO_GRUPPE_ONLINE_TEXT = 'Gruppentermine können nicht online gebucht werden. Bitte rufen Sie die Praxis an.';

/** Gruppenleistung: Schalter der Leistung oder Gruppenposition der Logopädie (X3220, X3222 bis X3224, X3240 ff.).
 *  @param {{ is_group?: boolean | null, gkv_position_nr?: string | null } | null | undefined} service */
export const istGruppenLeistung = (service) => !!service?.is_group || /^[X3]32[24][0234]$/.test(String(service?.gkv_position_nr || ''));

/** @param {any} supabase @param {string} ownerId */
export async function istLogoPraxis(supabase, ownerId) {
  const { data, error } = await supabase.from('profiles').select('sector').eq('id', ownerId).maybeSingle();
  // Unbekannt heißt anhalten: nur bei Gruppen wird überhaupt gefragt.
  if (error) throw error;
  return fachbereichKanon(data?.sector) === 'logo';
}
