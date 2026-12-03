import { rechnungsSummen, summenAnzeige } from './rechnung-summen.js?v=20261118s1';
import { berechneSteuer, editorLeistungsartVorschlag, mountLeistungsart, steuerStatusVon, zeilenSteuerVon } from './rechnung-steuer.js?v=20261203rechnung1';

const abrechnungsarten = ['gkv', 'privat', 'selbstzahler', 'bg', 'zuzahlung'];

export function rechnungsartFehler(typ, rezeptId, rezeptPositionen = 0) {
  if (rezeptPositionen && !rezeptId) return 'Bitte pro Rechnung eine einzelne Verordnung auswählen.';
  if (!abrechnungsarten.includes(typ)) return 'Bitte die Rechnungsart wählen.';
  if (typ === 'gkv' && !rezeptId) return 'Für die GKV-Zuzahlung bitte eine Verordnung auswählen.';
  return '';
}

export function aktualisiereLeistungsart({ typ, profil, rezeptId, getLines, onChange, zuruecksetzen }) {
  const wrap = document.getElementById('invLeistungsartWrap');
  const radio = wrap.querySelector('input:checked');
  if (zuruecksetzen && radio) radio.checked = false;
  if (!['privat', 'selbstzahler', 'bg'].includes(typ)) {
    wrap.hidden = true;
    return;
  }
  mountLeistungsart({
    profile: profil, getLines, onChange,
    vorschlag: editorLeistungsartVorschlag({
      gewaehlt: !zuruecksetzen && radio?.value, zeilen: getLines(), hatVerordnung: !!rezeptId,
    }),
  });
}

/** Neue Positionen übernehmen die aktive Wahl. Bereits klassifizierte Positionen bleiben beim Neuberechnen erhalten. */
export function ergaenzePositionssteuer(zeilen, art) {
  if (art !== 'kosmetisch' && art !== 'medizinisch') return zeilen;
  const steuer = zeilenSteuerVon(art);
  return zeilen.map(z => z.ust_satz == null ? { ...z, ...steuer } : z);
}

export function zeigeEditorBetraege({ typ, zeilen, profil, rezeptId, rezeptPositionen, patientId, formatEur }) {
  const el = id => document.getElementById(id);
  const r = rechnungsSummen(zeilen, typ, el('invEigenPct').value, el('invKasse').value, { mitRezept: !!rezeptId });
  const fehler = rechnungsartFehler(typ, rezeptId, rezeptPositionen);
  const zahler = el('invZahlerSelect');
  zahler.value = typ || '';
  zahler.disabled = !patientId || ((!!rezeptId || !!rezeptPositionen) && abrechnungsarten.includes(typ)) || typ === 'zuzahlung';
  el('invZahlerHinweis').textContent = patientId ? fehler : '';
  el('invSubtotal').textContent = formatEur(r.sub);
  el('invZuzahlungRow').style.display = !fehler && r.zuzahlungAktiv ? '' : 'none';
  el('invEigenEur').textContent = formatEur(r.eigenEur);
  el('invKasseDisplay').textContent = formatEur(r.kasse);
  el('invTotalPatient').textContent = fehler ? '—' : formatEur(r.total);
  el('invZahlbetragLabel').textContent = typ ? summenAnzeige({ invoice_type: typ }).label : 'Rechnungsbetrag';

  const mitSteuer = ['privat', 'selbstzahler', 'bg'].includes(typ) && zeilen.length > 0;
  const status = steuerStatusVon(profil);
  el('invSteuerZeile').hidden = !mitSteuer || status === 'kleinunternehmer';
  if (mitSteuer && status !== 'kleinunternehmer') {
    el('invSteuerBetrag').textContent = zeilen.every(z => z.ust_satz != null)
      ? formatEur(berechneSteuer(zeilen, status).steuer) : 'Leistungsart wählen';
  }
}

/** Hält den sichtbaren Entwurf während der asynchronen Prüfung und Speicherung stabil. */
export async function mitGesperrtemRechnungseditor(speichern) {
  const editor = document.getElementById('invEditor');
  const vorher = editor?.inert;
  if (editor) editor.inert = true;
  try {
    return await speichern();
  } finally {
    if (editor) editor.inert = vorher;
  }
}
