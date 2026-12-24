// Belegnummer der eingereichten Verordnungen festschreiben, ein Weg für /abrechnung/create und /abrechnung/create-podologie.
//
// Geschrieben wird erst nach Datei und Verknüpfung. Scheitert es, bleibt die Datei gültig, aber die Verordnung wäre abgerechnet und
// noch änderbar (die Datenbank sperrt sie erst mit der Belegnummer). Deshalb: begrenzt wiederholen, sonst melden und beim nächsten
// Öffnen der Abrechnung nachtragen. Eine vorhandene Belegnummer wird nie geändert (Anlage 1 TP5 V21, Kap. 7.3).

/** @typedef {{ id: string, felder: { belegnummer: string, zuzahlung_eur?: number } }} BelegEintrag */

const VERSUCHE = 3;
const PAUSE_MS = 150;

/**
 * Wiederholt werden nur die gescheiterten Einträge, alle gemeinsam: Die Wartezeit wächst nicht mit ihrer Zahl. Der Filter auf „noch
 * ohne Belegnummer" macht jeden Versuch wiederholbar, auch wenn nur die Antwort des vorigen verloren ging.
 * @param {any} supabase @param {string} ownerId @param {BelegEintrag[]} eintraege
 * @returns {Promise<BelegEintrag[]>} was auch nach dem letzten Versuch offen ist
 */
export async function schreibeBelegnummernFest(supabase, ownerId, eintraege) {
  let offen = eintraege;
  for (let versuch = 1; offen.length && versuch <= VERSUCHE; versuch++) {
    if (versuch > 1) await new Promise(ok => setTimeout(ok, PAUSE_MS * (versuch - 1)));
    /** @type {BelegEintrag[]} */ const gescheitert = [];
    for (const e of offen) {
      const { error } = await supabase.from('prescriptions').update(e.felder)
        .eq('id', e.id).eq('owner_id', ownerId).is('belegnummer', null);
      if (!error) continue;
      gescheitert.push(e);
      console.warn('[abrechnung] Belegnummer nicht gespeichert, Versuch', versuch, e.id, error.message);
    }
    offen = gescheitert;
  }
  return offen;
}

/**
 * Meldung für die Antwort des Erstellens. Ohne eingefrorene Zeilen gibt es keine Nummer zum Nachtragen, dann hilft nur der Support.
 * @param {BelegEintrag[]} offen @param {number} gesamt @param {boolean} zeilenGespeichert
 * @returns {Array<{ code: string, text: string }>}
 */
export function belegnummerWarnung(offen, gesamt, zeilenGespeichert) {
  if (!offen.length) return [];
  const belege = offen.slice(0, 5).map(e => e.felder.belegnummer).join(', ') + (offen.length > 5 ? ' …' : '');
  return [{
    code: 'BELEGNUMMER_OFFEN',
    text: `Die Abrechnungsdatei ist erstellt und gültig. Bei ${offen.length} von ${gesamt} Verordnungen wurde die Belegnummer noch nicht gespeichert (${belege}). `
      + (zeilenGespeichert
        ? 'Bitte die Abrechnung unter „Bisherige Abrechnungen" öffnen und „Belegnummer nachtragen" wählen. Bis dahin die Verordnung nicht ändern.'
        : 'Bitte beim Support melden und die Verordnung bis dahin nicht ändern.'),
  }];
}

/**
 * Welche Verordnungen dieser Abrechnung haben noch keine Belegnummer? Nachgetragen wird die eingereichte Nummer aus der
 * eingefrorenen Zeile, nie eine neu gebildete. `ohneZeile`: dafür fehlt auch die Zeile, oder sie hat keine Belegnummer.
 * @param {any} supabase @param {string} ownerId @param {string} abrechnungId @param {any[]} zeilen Zeilen dieser Abrechnung
 * @returns {Promise<{ nachholbar: BelegEintrag[], ohneZeile: number }>}
 */
export async function offeneBelegnummern(supabase, ownerId, abrechnungId, zeilen) {
  const { data, error } = await supabase.from('prescriptions').select('id')
    .eq('abrechnung_id', abrechnungId).eq('owner_id', ownerId).is('belegnummer', null);
  if (error) throw error;
  const zeileVon = new Map(zeilen.map(z => [z.prescription_id, z]));
  /** @type {BelegEintrag[]} */ const nachholbar = [];
  let ohneZeile = 0;
  for (const { id } of data || []) {
    const z = zeileVon.get(id);
    if (!z?.belegnummer) ohneZeile++;
    // Wie beim Erstellen: Die Podologie schreibt die Zuzahlung mit (Ops #247), die anderen Bereiche nicht.
    else nachholbar.push({ id, felder: { belegnummer: z.belegnummer, ...(z.therapie_bereich === 'podo' ? { zuzahlung_eur: Number(z.zuzahlung_eur) } : {}) } });
  }
  return { nachholbar, ohneZeile };
}
