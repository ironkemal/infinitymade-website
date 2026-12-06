import { rechnungsSummen, summenAnzeige } from './rechnung-summen.js?v=20261118s1';
import { berechneSteuer, editorLeistungsartVorschlag, mountLeistungsart, steuerStatusVon, zeilenSteuerVon } from './rechnung-steuer.js?v=20261207rechnungscent1';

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

export function rechnungspositionenFehler(zeilen) {
  for (const [i, zeile] of zeilen.entries()) {
    const menge = Number(zeile.quantity ?? 1);
    if (!Number.isFinite(menge) || menge <= 0) return `Position ${i + 1} braucht eine Menge größer als 0.`;
    const preis = Number(zeile.netto_einzelpreis ?? zeile.unit_price ?? 0);
    if (!Number.isFinite(preis) || preis < 0) return `Position ${i + 1} braucht einen Einzelpreis ab 0,00 €.`;
  }
  return '';
}

/** Neue Positionen übernehmen die aktive Wahl. Bereits klassifizierte Positionen bleiben beim Neuberechnen erhalten. */
export function ergaenzePositionssteuer(zeilen, art) {
  if (art !== 'kosmetisch' && art !== 'medizinisch') return zeilen;
  const steuer = zeilenSteuerVon(art);
  return zeilen.map(z => z.ust_satz == null ? { ...z, ...steuer } : z);
}

/** Bruttowerte bleiben die Grundlage für Beleg, Zahlung und Export. */
export function aktualisiereNettoPositionen(zeilen, profil) {
  const regel = steuerStatusVon(profil) === 'regel';
  return zeilen.map(zeile => {
    if (zeile.netto_einzelpreis == null) return zeile;
    const netto = Number(zeile.netto_einzelpreis);
    const satz = regel ? Number(zeile.ust_satz) || 0 : 0;
    // Erst die Steuergruppe auf Cent runden. Drei Einheiten zu 0,03 € netto
    // kosten zusammen 0,11 € brutto (nicht drei vorgerundete 0,04 €).
    const unit_price = netto * (100 + satz) / 100;
    return { ...zeile, unit_price };
  });
}

export function rechnungEditorSummen(zeilen, typ, eigen, kasse, opts) {
  const summen = rechnungsSummen(zeilen, typ, eigen, kasse, opts);
  if (!['privat', 'selbstzahler', 'bg'].includes(typ) || !zeilen.some(z => z.netto_einzelpreis != null)) return summen;
  const { brutto } = berechneSteuer(zeilen, steuerStatusVon(opts.profil));
  return { ...summen, sub: brutto, total: brutto };
}

export function zeigeEditorBetraege({ typ, zeilen, profil, rezeptId, rezeptPositionen, patientId, formatEur }) {
  const el = id => document.getElementById(id);
  const r = rechnungEditorSummen(zeilen, typ, el('invEigenPct').value, el('invKasse').value, { mitRezept: !!rezeptId, profil });
  const positionsfehler = rechnungspositionenFehler(zeilen);
  const fehler = rechnungsartFehler(typ, rezeptId, rezeptPositionen) || positionsfehler;
  const zahler = el('invZahlerSelect');
  zahler.value = typ || '';
  zahler.disabled = !patientId || ((!!rezeptId || !!rezeptPositionen) && abrechnungsarten.includes(typ)) || typ === 'zuzahlung';
  el('invZahlerHinweis').textContent = patientId ? fehler : '';
  el('invSubtotal').textContent = positionsfehler ? '—' : formatEur(r.sub);
  el('invZuzahlungRow').style.display = !fehler && r.zuzahlungAktiv ? '' : 'none';
  el('invEigenEur').textContent = formatEur(r.eigenEur);
  el('invKasseDisplay').textContent = formatEur(r.kasse);
  el('invTotalPatient').textContent = fehler ? '—' : formatEur(r.total);
  el('invZahlbetragLabel').textContent = typ ? summenAnzeige({ invoice_type: typ }).label : 'Rechnungsbetrag';

  const mitSteuer = ['privat', 'selbstzahler', 'bg'].includes(typ) && zeilen.length > 0;
  const status = steuerStatusVon(profil);
  el('invSteuerZeile').hidden = !mitSteuer || status === 'kleinunternehmer';
  if (mitSteuer && status !== 'kleinunternehmer') {
    const vollstaendig = !positionsfehler && zeilen.every(z => z.ust_satz != null);
    const steuer = berechneSteuer(zeilen, status);
    el('invNettoBetrag').textContent = vollstaendig ? formatEur(steuer.netto) : '—';
    el('invSteuerBetrag').textContent = positionsfehler ? '—' : vollstaendig ? formatEur(steuer.steuer) : 'Leistungsart wählen';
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
