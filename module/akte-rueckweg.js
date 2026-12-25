/**
 * akte-rueckweg.js — „Zurück zur Akte: Name“ über dem Bereich (beide Designs, Kemal 25.12.2026).
 * „+ Hinzufügen“ in der Akte schließt die Akte und öffnet eine Maske oder einen anderen Bereich. Danach war der
 * Patient weg. Die Leiste steht, bis die Akte wieder offen ist oder jemand in einen dritten Bereich geht.
 * Keine Abfrage, kein Schreibweg; Rückfragen bei ungespeicherten Eingaben stellt switchPanel wie immer.
 *
 * @param {{ wechsle: (panel: string) => unknown, getAktiv: () => string, oeffneAkte: (leadId: string) => unknown,
 *           panelVerlauf?: { onAenderung?: (cb: () => void) => unknown }, doc?: Document }} o
 */
export function erstelleAkteRueckweg({ wechsle, getAktiv, oeffneAkte, panelVerlauf, doc = document }) {
  /** @type {{ leadId: string, start: string, erlaubt: Set<string>, unterwegs: boolean } | null} */
  let merk = null;
  /** @type {HTMLElement | null} */
  let leiste = null;

  const leere = () => { merk = null; if (leiste) leiste.hidden = true; };

  const zurueck = async () => {
    if (!merk) return;
    const { leadId, start } = merk;
    if (getAktiv() !== start) await wechsle(start);
    // Wechsel abgelehnt („Ungespeicherte Änderungen“ → bleiben): Eingaben stehen lassen, Leiste behalten.
    if (getAktiv() !== start) return;
    leere();
    await oeffneAkte(leadId);
  };

  const zeichne = (/** @type {string} */ name) => {
    if (!leiste) {
      const main = doc.getElementById('mainArea');
      if (!main) return;
      leiste = doc.createElement('div');
      leiste.id = 'akteRueckweg';
      leiste.className = 'akte-rueckweg';
      const b = doc.createElement('button');
      b.type = 'button';
      b.className = 'btn-ghost btn-sm';
      b.addEventListener('click', () => { void zurueck(); });
      leiste.append(b);
      main.prepend(leiste);
    }
    const knopf = leiste.firstElementChild;
    if (knopf) knopf.textContent = name ? `‹ Zurück zur Akte: ${name}` : '‹ Zurück zur Akte';
    leiste.hidden = false;
  };

  panelVerlauf?.onAenderung?.(() => {
    if (!merk) return;
    const jetzt = getAktiv();
    if (merk.unterwegs) merk.erlaubt.add(jetzt);
    else if (!merk.erlaubt.has(jetzt)) leere();
  });

  return {
    leere,
    zurueck,
    /** Aktion aus der Akte ausführen und sich merken, woher sie kam. @param {string} leadId @param {string} name @param {() => unknown} tun */
    async fuehreAus(leadId, name, tun) {
      const start = getAktiv();
      const meins = { leadId, start, erlaubt: new Set([start]), unterwegs: true };
      merk = meins;
      zeichne(name);
      try { await tun(); } finally { meins.unterwegs = false; }
    },
  };
}
