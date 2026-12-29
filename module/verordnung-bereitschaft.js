import { kasseAbrechnungsbereit } from './krankenkasse-suche.js?v=20261226e6f';
import { regelsatzLaden } from './verordnung-regelsatz-cache.js?v=20261227e6e';
import { ladeFolgeTermin } from './verordnung-fristen-laden.js?v=20261227e8a';
import { pruefeVerordnung, voAusGespeicherterVerordnung } from './verordnung-pruefung.js?v=20261227e8a';

export async function bereitschaftsFehler(sb, rx) {
  if (!kasseAbrechnungsbereit(rx)) return 'Bitte Krankenkasse und Karten-IK ergänzen, bevor Sie die Verordnung als bereit markieren.';
  const vo = voAusGespeicherterVerordnung({ ...rx, folge_letzter_termin: await ladeFolgeTermin(sb, rx) });
  const regeln = await regelsatzLaden(sb, vo.bereich);
  if (!regeln) return 'Prüfdaten konnten nicht geladen werden. Bitte erneut versuchen.';
  const blocker = pruefeVerordnung(vo, regeln).befunde.filter(b => b.schwere === 'blocker');
  return blocker.length ? 'Bitte Verordnung korrigieren: ' + blocker.map(b => b.text).join(' ') : '';
}
