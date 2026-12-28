// @ts-check
/**
 * Positionen der Liste, die Praxura noch nicht abrechnet. Warum: Ohne Sperre liefen sie mit vollem Preis in die
 * Kassendatei. Zuerst benutzt: resolvePreis(); die Oberfläche zeigt dieselben Sätze (module/ergo-logo-gkv-katalog.js).
 * @param {any} position  Katalogposition
 * @returns {{ code: string, message: string } | null}
 */
export function logoSperre(position) {
  if (position?.telemed) {
    return { code: 'TELEMEDIZIN_NICHT_ABRECHENBAR', message: 'Telemedizin kann in der Logopädie noch nicht abgerechnet werden: Praxura prüft die Bedingungen dafür noch nicht. Bitte nicht als normale Behandlung eintragen.' };
  }
  if (position?.hpnr === '33303') {
    return { code: 'BERICHT_33303_GESPERRT', message: 'Der Bericht auf besondere Anforderung (33303) ist noch gesperrt: Praxura prüft die schriftliche Anforderung (Anhang B) noch nicht und zählt noch nicht, ob in diesem Kalenderjahr schon ein Bericht angefordert wurde.' };
  }
  return null;
}
