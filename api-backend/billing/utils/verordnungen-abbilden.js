// Mehrere Verordnungen für eine Datei abbilden und bei offenen Fragen ALLE betroffenen nennen (E6d, Korrektur 1).
//
// Vorher brach die ganze Abrechnung an der ersten Verordnung ab und sagte nicht, an welcher. Die Meldung trägt den
// Patientennamen: Sie geht nur als Antwort an die angemeldete Praxis, nie in ein Protokoll. Dafür `fehlerFuersLog`.

/** @param {any} rx */
function kennung(rx) {
  const name = [rx?.leads?.last_name, rx?.leads?.first_name].map((t) => String(t ?? '').trim()).filter(Boolean).join(', ');
  const tag = /^(\d{4})-(\d\d)-(\d\d)/.exec(String(rx?.ausstellungsdatum ?? ''));
  const verordnung = tag ? `Verordnung vom ${tag[3]}.${tag[2]}.${tag[1]}` : 'Verordnung ohne Ausstellungsdatum';
  return name ? `${name} (${verordnung})` : verordnung;
}

/** Viele Meldungen beginnen mit „Verordnung 1a2b3c4d (Name): “. Das steht schon in der Kennung. @param {any} rx @param {string} text */
function ohneKurzkennung(rx, text) {
  const kurz = `Verordnung ${String(rx?.id ?? '').slice(0, 8)}`;
  const namen = [rx?.patient_name, [rx?.leads?.first_name, rx?.leads?.last_name].filter(Boolean).join(' ')].filter(Boolean);
  const anfang = [...namen.map((n) => `${kurz} (${n}): `), `${kurz}: `].find((a) => text.startsWith(a));
  return anfang ? text.slice(anfang.length) : text;
}

/**
 * Bildet jede Verordnung ab. Fachliche Fehler (422) werden gesammelt und als EIN 422 geworfen: `code` und `validation` der
 * ersten betroffenen Verordnung, `prescriptionId` dazu, je Verordnung eine Zeile in der Meldung. Andere Fehler gehen
 * unverändert weiter.
 * @template T
 * @param {any[]} verordnungen  Zeilen aus `prescriptions` mit `leads`
 * @param {(rx: any, index: number) => T} abbilden
 * @param {Map<string, { status: number, code: string, message: string }>} [konflikte]  schon bekannte Sperren je Verordnung (id)
 * @returns {T[]}
 */
export function bildeVerordnungenAb(verordnungen, abbilden, konflikte = new Map()) {
  /** @type {T[]} */
  const ergebnis = [];
  /** @type {Array<{ rx: any, fehler: any }>} */
  const offen = [];
  verordnungen.forEach((rx, i) => {
    const konflikt = konflikte.get(rx?.id);
    if (konflikt) { offen.push({ rx, fehler: konflikt }); return; }
    try { ergebnis.push(abbilden(rx, i)); }
    catch (e) {
      const fehler = /** @type {any} */ (e);
      if (fehler?.status !== 422) throw e;
      offen.push({ rx, fehler });
    }
  });
  if (!offen.length) return ergebnis;
  const { rx, fehler } = offen[0];
  throw Object.assign(new Error(offen.map((o) => `${kennung(o.rx)}: ${ohneKurzkennung(o.rx, o.fehler.message)}`).join('\n')), {
    status: 422, prescriptionId: rx?.id,
    ...(fehler.code ? { code: fehler.code } : {}),
    ...(fehler.validation ? { validation: fehler.validation } : {}),
  });
}

/**
 * Was von einem Fehler ins Protokoll darf. Fachliche Meldungen (422) können Patientennamen tragen, auch im Stack.
 * @param {any} e
 */
export function fehlerFuersLog(e) {
  return e?.status === 422 ? `422 ${e.code || 'ohne Code'}${e.prescriptionId ? ` Verordnung ${e.prescriptionId}` : ''}` : e;
}
