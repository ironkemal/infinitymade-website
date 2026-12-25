// Praxura Cockpit — Box-Praxen im Tab „Praxen“: Behandler-Plätze, Standorte und Laufzeit je Box freigeben.
// Lesen: GET /api/cockpit/merkez/status (Lizenz je Box, founder + tech) und ops_customers.box_name (Praxisname).
// Schreiben: POST /api/cockpit/merkez/boxes/:name/lizenz (nur founder). Merkez prüft, signiert neu (lizenz_nr + 1);
// die Box übernimmt die Lizenz beim nächsten Abruf. Gezählt werden Behandler:innen inkl. Inhaber:in, Empfang ist frei.
// Die Grenze gehört allein nach Merkez (LIZENZ-VERTRAG.md §5) — hier wird nichts gespeichert.
import { sb, $, esc, toast, openModal, myRole } from './app.js?v=20261225b';
import { t, extendDict } from './i18n.js?v=20261225b';
import { cockpitFetch, merkezStatus } from './cockpit-api.js?v=20261225b';

/** Standardplätze je Box-Paket (Gleichlauf mit api-backend/lib/pakete.js, Test tools/ops-praxen-box.test.js). */
export const BOX_PAKET_PLAETZE = Object.freeze({ solo: 1, praxis: 5, team: 10 });
const MAX_PLAETZE = 500;     // wie MAX_BEHANDLER_OBERGRENZE in merkez/lizenz.js (Tippfehler-Schutz)
const MAX_STANDORTE = 50;    // wie MAX_STANDORTE_OBERGRENZE in merkez/lizenz.js

const DE = {
  'pbx.title': 'Box-Praxen: Plätze & Lizenz',
  'pbx.sub': 'Hier gibst du frei, wie viele Behandler:innen (Inhaber:in eingeschlossen) und Standorte eine Box-Praxis anlegen darf. Empfangskonten sind frei.',
  'pbx.col.praxis': 'Praxis', 'pbx.col.box': 'Box', 'pbx.col.paket': 'Paket', 'pbx.col.plaetze': 'Behandler-Plätze',
  'pbx.col.standorte': 'Standorte', 'pbx.col.bis': 'Gültig bis', 'pbx.col.abruf': 'Von der Box abgerufen',
  'pbx.none': 'keine Lizenz', 'pbx.never': 'noch nie', 'pbx.iptal': 'gekündigt', 'pbx.empty': 'Keine Box gefunden.',
  'pbx.zeigeIptal': 'Gekündigte anzeigen ({n})', 'pbx.verbergeIptal': 'Gekündigte ausblenden',
  'pbx.ohnePraxis': 'Praxisname fehlt bei {n} Box(en): unter Kunden → Kunde bearbeiten → „Box-Name“ den Box-Namen eintragen.',
  'pbx.err': 'Boxen konnten nicht geladen werden ({reason}).', 'pbx.notConfigured': 'Merkez-Verbindung ist auf dem Server nicht eingerichtet.',
  'pbx.edit': 'Plätze freigeben: {name}',
  'pbx.hint': 'Die Box übernimmt die Änderung beim nächsten Abruf: nachts, sofort über „Lizenz aktualisieren“ in der Box, ohne Lizenz alle 30 Minuten.',
  'pbx.f.paket': 'Paket', 'pbx.f.plaetze': 'Behandler-Plätze (inkl. Inhaber:in)', 'pbx.f.standorte': 'Standorte', 'pbx.f.bis': 'Gültig bis',
  'pbx.f.paketHint': 'Mehr als 10 Plätze: Paket „Team“ lassen und die Zahl direkt eintragen.',
  'pbx.weniger': 'Weniger Plätze als vorher: Bestehende Behandler:innen arbeiten weiter, gesperrt wird nur das Hinzufügen (neu anlegen, reaktivieren, Empfang → Behandlung). Ausnahme: Vertretungskonten und abgelaufene Azubi-Konten bekommen über der Grenze keine neuen Termine. Daten werden nie gesperrt.',
  'pbx.save': 'Freigeben', 'pbx.cancel': 'Abbrechen', 'pbx.ok': 'Gespeichert: {n} Behandler-Plätze. Die Box übernimmt sie beim nächsten Abruf.',
  'pbx.bad.paket': 'Wähle ein Paket.', 'pbx.bad.plaetze': 'Behandler-Plätze: ganze Zahl von 1 bis 500.',
  'pbx.bad.standorte': 'Standorte: ganze Zahl von 1 bis 50.', 'pbx.bad.bis': 'Gib ein Datum für „Gültig bis“ an, frühestens heute.',
  'pbx.bad.server': 'Nicht gespeichert: {reason}',
  'pbx.ende.btn': 'Vertrag beenden …', 'pbx.ende.title': 'Vertrag beenden: {name}',
  'pbx.ende.desc': 'Setzt das Vertragsende in der Lizenz. Bis zu diesem Tag (Ende des Tages, Berlin) läuft alles normal; danach wechselt die Box in den Lesemodus: Daten ansehen und exportieren bleiben möglich, neue Behandlungen, Abrechnung und KI nicht. Zertifikat und Sicherheitsupdates laufen weiter. Kein Missbrauchs-Sperren: die Box wird nicht abgeschnitten.',
  'pbx.ende.f.datum': 'Vertragsende (letzter Tag)', 'pbx.ende.ausKuendigung': 'Aus der Kündigung im Kundenbereich: Vertragsende {datum}.', 'pbx.ende.hint': 'Vorschlag: Ende des nächsten Monats (AGB § 6: einen Monat zum Monatsende).',
  'pbx.ende.go': 'Vertragsende speichern', 'pbx.ende.ok': 'Vertragsende gespeichert: {datum}. Die Box übernimmt es beim nächsten Abruf.',
  'pbx.ende.keineLizenz': 'Diese Box hat noch keine Lizenz — erst Plätze freigeben, dann Vertragsende setzen.',
};
const EN = {
  'pbx.title': 'Box practices: seats & licence',
  'pbx.sub': 'Set how many practitioners (owner included) and locations a box practice may add. Reception accounts are free.',
  'pbx.col.praxis': 'Practice', 'pbx.col.box': 'Box', 'pbx.col.paket': 'Package', 'pbx.col.plaetze': 'Practitioner seats',
  'pbx.col.standorte': 'Locations', 'pbx.col.bis': 'Valid until', 'pbx.col.abruf': 'Fetched by box',
  'pbx.none': 'no licence', 'pbx.never': 'never', 'pbx.iptal': 'cancelled', 'pbx.empty': 'No box found.',
  'pbx.zeigeIptal': 'Show cancelled ({n})', 'pbx.verbergeIptal': 'Hide cancelled',
  'pbx.ohnePraxis': 'Practice name missing for {n} box(es): enter the box name under Customers → edit customer → “Box name”.',
  'pbx.err': 'Boxes could not be loaded ({reason}).', 'pbx.notConfigured': 'Merkez bridge is not configured on the server.',
  'pbx.edit': 'Release seats: {name}',
  'pbx.hint': 'The box applies the change on its next fetch: nightly, immediately via “Update licence” on the box, every 30 minutes without a licence.',
  'pbx.f.paket': 'Package', 'pbx.f.plaetze': 'Practitioner seats (incl. owner)', 'pbx.f.standorte': 'Locations', 'pbx.f.bis': 'Valid until',
  'pbx.f.paketHint': 'More than 10 seats: keep package “Team” and enter the number directly.',
  'pbx.weniger': 'Fewer seats than before: existing practitioners keep working; only adding is blocked (new, reactivate, reception → treatment). Exception: substitute accounts and expired trainee accounts get no new appointments above the limit. Data is never locked.',
  'pbx.save': 'Release', 'pbx.cancel': 'Cancel', 'pbx.ok': 'Saved: {n} practitioner seats. The box applies them on its next fetch.',
  'pbx.bad.paket': 'Choose a package.', 'pbx.bad.plaetze': 'Practitioner seats: whole number from 1 to 500.',
  'pbx.bad.standorte': 'Locations: whole number from 1 to 50.', 'pbx.bad.bis': 'Enter a “valid until” date, today or later.',
  'pbx.bad.server': 'Not saved: {reason}',
  'pbx.ende.btn': 'End contract …', 'pbx.ende.title': 'End contract: {name}',
  'pbx.ende.desc': 'Sets the contract end in the licence. Until that day (end of day, Berlin) everything runs normally; afterwards the box switches to read-only mode: viewing and exporting data stay possible, new treatments, billing and AI do not. Certificate and security updates continue. This is not an abuse block: the box is not cut off.',
  'pbx.ende.f.datum': 'Contract end (last day)', 'pbx.ende.ausKuendigung': 'From the cancellation in the customer area: contract ends {datum}.', 'pbx.ende.hint': 'Suggestion: end of next month (terms § 6: one month to month end).',
  'pbx.ende.go': 'Save contract end', 'pbx.ende.ok': 'Contract end saved: {datum}. The box applies it on its next fetch.',
  'pbx.ende.keineLizenz': 'This box has no licence yet — release seats first, then set the contract end.',
};
const TR = {
  ...EN,
  'pbx.title': 'Kutu muayenehaneleri: kontenjan ve lisans', 'pbx.col.box': 'Kutu', 'pbx.col.paket': 'Paket', 'pbx.err': 'Kutular yüklenemedi ({reason}).', 'pbx.notConfigured': 'Merkez bağlantısı sunucuda ayarlı değil.', 'pbx.f.paket': 'Paket',
  'pbx.hint': 'Kutu değişikliği bir sonraki alımda uygular: her gece, kutuda „Lizenz aktualisieren“ düğmesiyle hemen, lisans yoksa 30 dakikada bir.', 'pbx.f.paketHint': '10 kontenjandan fazlaysa paket „Team“ kalsın, sayıyı doğrudan yaz.',
  'pbx.weniger': 'Eskisinden az kontenjan: var olan terapistler çalışmaya devam eder, yalnız yenisi eklenemez. İstisna: vekil hesaplar ve süresi dolmuş stajyer hesapları sınırın üstünde yeni randevu alamaz. Veri hiç kilitlenmez.',
  'pbx.bad.paket': 'Bir paket seç.', 'pbx.bad.plaetze': 'Terapist kontenjanı: 1 ile 500 arasında tam sayı.', 'pbx.bad.standorte': 'Şube: 1 ile 50 arasında tam sayı.', 'pbx.bad.bis': 'Bugün ya da sonrası için bir geçerlilik tarihi gir.', 'pbx.bad.server': 'Kaydedilmedi: {reason}',
  'pbx.sub': 'Bir kutu muayenehanesinin kaç terapist (sahibi dahil) ve şube ekleyebileceğini buradan verirsin. Resepsiyon hesapları serbest.',
  'pbx.col.praxis': 'Muayenehane', 'pbx.col.plaetze': 'Terapist kontenjanı', 'pbx.col.standorte': 'Şubeler', 'pbx.col.bis': 'Geçerlilik',
  'pbx.col.abruf': 'Box en son aldı', 'pbx.none': 'lisans yok', 'pbx.never': 'hiç', 'pbx.iptal': 'iptal', 'pbx.empty': 'Box bulunamadı.',
  'pbx.zeigeIptal': 'İptal edilenleri göster ({n})', 'pbx.verbergeIptal': 'İptal edilenleri gizle',
  'pbx.ohnePraxis': '{n} kutu için muayenehane adı yok: Müşteriler → müşteriyi düzenle → „Kutu Adı“ alanına box adını yaz.',
  'pbx.edit': 'Kontenjan ver: {name}', 'pbx.f.plaetze': 'Terapist kontenjanı (sahibi dahil)', 'pbx.f.standorte': 'Şubeler',
  'pbx.f.bis': 'Geçerlilik', 'pbx.save': 'Kaydet', 'pbx.cancel': 'Vazgeç',
  'pbx.ok': 'Kaydedildi: {n} terapist kontenjanı. Box bir sonraki alımda uygular.',
  'pbx.ende.btn': 'Sözleşmeyi bitir …', 'pbx.ende.title': 'Sözleşmeyi bitir: {name}',
  'pbx.ende.desc': 'Lisansa sözleşme sonunu yazar. O güne kadar (gün sonu, Berlin) her şey normal çalışır; sonra kutu salt-okunur moda geçer: veriyi görme ve dışa aktarma sürer, yeni tedavi, faturalama ve YZ kapanır. Sertifika ve güvenlik güncellemeleri sürer. Kötüye kullanım engeli değildir: kutu kesilmez.',
  'pbx.ende.f.datum': 'Sözleşme sonu (son gün)', 'pbx.ende.ausKuendigung': 'Müşteri panelindeki fesihten: sözleşme sonu {datum}.', 'pbx.ende.hint': 'Öneri: gelecek ayın sonu (AGB § 6: bir ay önceden, ay sonuna).',
  'pbx.ende.go': 'Sözleşme sonunu kaydet', 'pbx.ende.ok': 'Sözleşme sonu kaydedildi: {datum}. Kutu bir sonraki alımda uygular.',
  'pbx.ende.keineLizenz': 'Bu kutunun henüz lisansı yok — önce kontenjan ver, sonra sözleşme sonunu yaz.',
};
extendDict('de', DE); extendDict('en', EN); extendDict('tr', TR);

let boxState = { res: null, kunden: new Map() };
let zeigeGekuendigte = false;   // gekündigte Boxen (status iptal) erst auf Klick

/** Unix-Sekunden → JJJJ-MM-TT in Europe/Berlin (Merkez speichert „gültig bis“ als Tagesende Berlin). */
export function datumBerlin(sek) {
  if (!Number.isFinite(sek) || sek <= 0) return '';
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Berlin', year: 'numeric', month: '2-digit', day: '2-digit' })
    .format(new Date(sek * 1000));
}
const anzeigeDatum = (sek) => {
  const d = datumBerlin(sek);
  return d ? d.split('-').reverse().join('.') : '';
};

/**
 * Tabellenzeilen: Boxen aus /status, Praxisname aus ops_customers.box_name. Aktive Boxen zuerst.
 * @param {Array<any>} boxes
 * @param {Map<string, string>} kunden box_name → Praxisname
 */
export function boxPraxenZeilen(boxes, kunden) {
  return (Array.isArray(boxes) ? boxes : [])
    .filter((b) => b && typeof b.name === 'string')
    .map((b) => ({ name: b.name, praxis: kunden.get(b.name) || '', status: b.status, lizenz: b.lizenz || null }))
    .sort((a, b) => (a.status === 'iptal') - (b.status === 'iptal') || (a.praxis || a.name).localeCompare(b.praxis || b.name, 'de'));
}

/**
 * Formular → Body für POST /boxes/:name/lizenz. Prüft wie Merkez, damit keine vermeidbare 400 entsteht.
 * Ein Datum vor heute (Berlin) wird abgelehnt: ein Ablauf ist eine Sperr-Entscheidung (onprem O-282, Auflage 3)
 * und gehört nicht in diesen Dialog.
 * @param {{ paket: string, plaetze: string, standorte: string, bis: string }} f
 * @param {string} [heute] JJJJ-MM-TT (Europe/Berlin), Standard: jetzt
 * @returns {{ ok: true, body: { paket: string, max_behandler: number, max_standorte: number, gueltig_bis: string } } | { ok: false, fehler: string }}
 */
export function lizenzBody(f, heute = datumBerlin(Math.floor(Date.now() / 1000))) {
  const paket = String(f.paket || '');
  if (!Object.hasOwn(BOX_PAKET_PLAETZE, paket)) return { ok: false, fehler: 'pbx.bad.paket' };
  const plaetze = Number(f.plaetze);
  if (!/^\d+$/.test(String(f.plaetze).trim()) || plaetze < 1 || plaetze > MAX_PLAETZE) return { ok: false, fehler: 'pbx.bad.plaetze' };
  const standorte = Number(f.standorte);
  if (!/^\d+$/.test(String(f.standorte).trim()) || standorte < 1 || standorte > MAX_STANDORTE) return { ok: false, fehler: 'pbx.bad.standorte' };
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(f.bis || '')) || f.bis < heute) return { ok: false, fehler: 'pbx.bad.bis' };
  return { ok: true, body: { paket, max_behandler: plaetze, max_standorte: standorte, gueltig_bis: f.bis } };
}

/** Vorschlag Vertragsende: letzter Tag des nächsten Monats (AGB § 6: einen Monat zum Monatsende). heute = JJJJ-MM-TT. */
export function vertragsendeVorschlag(heute = datumBerlin(Math.floor(Date.now() / 1000))) {
  const [j, m] = heute.split('-').map(Number);
  const d = new Date(Date.UTC(j, m + 1, 0)); // m ist 1-basiert → Monat m+1 (0-basiert m) endet bei Tag 0 von m+2
  return d.toISOString().slice(0, 10);
}

/** Formular → Body für POST /boxes/:name/lizenz: nur gueltig_bis, Lizenz-Stand bleibt aktiv (Konsey 21.12.2026). */
export function vertragsendeBody(bis, heute = datumBerlin(Math.floor(Date.now() / 1000))) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(bis || '')) || bis < heute) return { ok: false, fehler: 'pbx.bad.bis' };
  return { ok: true, body: { gueltig_bis: bis } };
}

const darfLesen = () => ['founder', 'tech'].includes(myRole());

/** Lädt Boxen und Praxisnamen. Für support/sales nichts (Merkez-Status ist founder/tech). */
export async function ladeBoxPraxen() {
  if (!darfLesen()) { boxState = { res: null, kunden: new Map() }; return; }
  const [res, kundenRes] = await Promise.all([
    merkezStatus(),
    sb.from('ops_customers').select('display_name, box_name').not('box_name', 'is', null)
      .then((r) => r, () => ({ data: null })),
  ]);
  const kunden = new Map();
  for (const k of kundenRes?.data || []) if (k.box_name) kunden.set(k.box_name, k.display_name || '');
  boxState = { res, kunden };
}

/** HTML-Abschnitt für den Tab „Praxen“; leer, wenn die Rolle keine Boxen sehen darf. */
export function renderBoxPraxen(suche = '') {
  const res = boxState.res;
  if (!res || !darfLesen()) return '';
  const kopf = `<div class="ck-panel-head"><h3>${esc(t('pbx.title'))}</h3></div><p class="hint">${esc(t('pbx.sub'))}</p>`;
  if (!res.ok) {
    const msg = res.reason === 'MERKEZ_BRIDGE_NOT_CONFIGURED' ? t('pbx.notConfigured') : t('pbx.err', { reason: res.reason || 'error' });
    return `<section class="ck-panel" id="pbxPanel">${kopf}<div class="ck-banner ck-banner-info">${esc(msg)}</div></section>`;
  }
  const q = String(suche || '').trim().toLowerCase();
  const alle = boxPraxenZeilen(res.data?.boxes, boxState.kunden)
    .filter((z) => !q || z.name.toLowerCase().includes(q) || z.praxis.toLowerCase().includes(q));
  const anzahlGekuendigt = alle.filter((z) => z.status === 'iptal').length;
  const zeilen = zeigeGekuendigte ? alle : alle.filter((z) => z.status !== 'iptal');
  const ohnePraxis = alle.filter((z) => z.status !== 'iptal' && !z.praxis).length;
  const founder = myRole() === 'founder';
  const zelle = (z) => {
    const l = z.lizenz;
    const iptal = z.status === 'iptal' ? ` <span class="ck-badge sev-warn">${esc(t('pbx.iptal'))}</span>` : '';
    const anklick = founder && z.status !== 'iptal';
    return `<tr${anklick ? ` data-pbx-box="${esc(z.name)}" tabindex="0" style="cursor:pointer"` : ''}>
      <td>${esc(z.praxis || '—')}${iptal}</td><td><code>${esc(z.name)}</code></td>
      <td>${l ? esc(l.paket) : `<span class="ck-badge sev-info">${esc(t('pbx.none'))}</span>`}${l && l.stand && l.stand !== 'aktiv' ? ` <span class="ck-badge sev-warn">${esc(l.stand)}</span>` : ''}</td>
      <td>${l ? `<strong>${esc(l.max_behandler)}</strong>` : '—'}</td><td>${l ? esc(l.max_standorte) : '—'}</td>
      <td>${l ? esc(anzeigeDatum(l.gueltig_bis)) : '—'}</td>
      <td>${l ? esc(l.abgerufen_am ? anzeigeDatum(l.abgerufen_am) : t('pbx.never')) : '—'}</td></tr>`;
  };
  return `<section class="ck-panel" id="pbxPanel">${kopf}
    <div class="ck-table-wrap" style="overflow:auto"><table class="ck-table"><thead><tr>
      <th>${esc(t('pbx.col.praxis'))}</th><th>${esc(t('pbx.col.box'))}</th><th>${esc(t('pbx.col.paket'))}</th><th>${esc(t('pbx.col.plaetze'))}</th>
      <th>${esc(t('pbx.col.standorte'))}</th><th>${esc(t('pbx.col.bis'))}</th><th>${esc(t('pbx.col.abruf'))}</th></tr></thead><tbody>
      ${zeilen.length ? zeilen.map(zelle).join('') : `<tr><td colspan="7" class="empty">${esc(t('pbx.empty'))}</td></tr>`}
    </tbody></table></div>
    ${ohnePraxis ? `<p class="hint">${esc(t('pbx.ohnePraxis', { n: ohnePraxis }))}</p>` : ''}
    ${anzahlGekuendigt ? `<button type="button" class="btn btn-ghost" id="pbxIptalToggle">${esc(zeigeGekuendigte ? t('pbx.verbergeIptal') : t('pbx.zeigeIptal', { n: anzahlGekuendigt }))}</button>` : ''}
    </section>`;
}

/** Klick/Enter auf eine Box-Zeile öffnet die Freigabe (nur founder); Schalter blendet gekündigte Boxen ein/aus. */
export function bindBoxPraxen(root, nachSpeichern) {
  $('#pbxIptalToggle', root)?.addEventListener('click', () => { zeigeGekuendigte = !zeigeGekuendigte; nachSpeichern?.(); });
  root.querySelectorAll('tr[data-pbx-box]').forEach((tr) => {
    const oeffnen = () => openLizenz(tr.getAttribute('data-pbx-box'), nachSpeichern);
    tr.addEventListener('click', oeffnen);
    tr.addEventListener('keydown', (e) => { if (e.key === 'Enter') oeffnen(); });
  });
}

function vorschlagBis() {
  const d = new Date();
  d.setFullYear(d.getFullYear() + 1);
  return datumBerlin(Math.floor(d.getTime() / 1000));
}

function openLizenz(name, nachSpeichern) {
  if (myRole() !== 'founder' || !boxState.res?.ok) return;
  const box = (boxState.res.data?.boxes || []).find((b) => b.name === name);
  if (!box) return;
  const l = box.lizenz;
  const praxis = boxState.kunden.get(name) || name;
  const paket = l?.paket || '';
  const vorher = l?.max_behandler ?? null;
  const paketOpts = `<option value=""${paket ? '' : ' selected'}>—</option>`
    + Object.keys(BOX_PAKET_PLAETZE).map((p) => `<option value="${p}"${p === paket ? ' selected' : ''}>${p}</option>`).join('');
  openModal({
    title: t('pbx.edit', { name: praxis }),
    bodyHTML: `<div style="display:grid;gap:10px">
      <p class="hint">${esc(t('pbx.hint'))}</p>
      <label>${esc(t('pbx.f.paket'))} <select id="pbxPaket">${paketOpts}</select></label>
      <p class="hint">${esc(t('pbx.f.paketHint'))}</p>
      <div><span>${esc(t('pbx.f.plaetze'))}</span>
        <div style="display:flex;gap:6px;align-items:center;margin-top:4px">
          <button type="button" class="btn" id="pbxMinus" aria-label="−1">−1</button>
          <input type="number" id="pbxPlaetze" min="1" max="${MAX_PLAETZE}" step="1" value="${esc(vorher ?? '')}" aria-label="${esc(t('pbx.f.plaetze'))}" style="width:7em">
          <button type="button" class="btn" id="pbxPlus" aria-label="+1">+1</button>
        </div></div>
      <label>${esc(t('pbx.f.standorte'))} <input type="number" id="pbxStandorte" min="1" max="${MAX_STANDORTE}" step="1" value="${esc(l?.max_standorte ?? 1)}"></label>
      <label>${esc(t('pbx.f.bis'))} <input type="date" id="pbxBis" min="${esc(datumBerlin(Math.floor(Date.now() / 1000)))}" value="${esc(l ? datumBerlin(l.gueltig_bis) : vorschlagBis())}"></label>
      <div class="ck-banner ck-banner-warn" id="pbxWeniger" hidden>${esc(t('pbx.weniger'))}</div></div>`,
    onOpen: (body) => {
      const feld = $('#pbxPlaetze', body);
      const warnen = () => { $('#pbxWeniger', body).hidden = !(vorher != null && Number(feld.value) < vorher); };
      const schritt = (n) => {
        const jetzt = Number.parseInt(feld.value, 10);
        feld.value = String(Math.min(MAX_PLAETZE, Math.max(1, (Number.isFinite(jetzt) ? jetzt : (vorher ?? 0)) + n)));
        warnen();
      };
      $('#pbxPlus', body).addEventListener('click', () => schritt(1));
      $('#pbxMinus', body).addEventListener('click', () => schritt(-1));
      feld.addEventListener('input', warnen);
      $('#pbxPaket', body).addEventListener('change', (e) => {
        const std = BOX_PAKET_PLAETZE[e.target.value];
        if (std) { feld.value = String(std); warnen(); }
      });
    },
    actions: [
      { label: t('pbx.cancel'), onClick: () => true },
      { label: t('pbx.ende.btn'), kind: 'danger', onClick: () => { setTimeout(() => openVertragsende(name, praxis, nachSpeichern), 0); return true; } },
      { label: t('pbx.save'), kind: 'primary', onClick: async () => {
        const geprueft = lizenzBody({
          paket: $('#pbxPaket').value, plaetze: $('#pbxPlaetze').value,
          standorte: $('#pbxStandorte').value, bis: $('#pbxBis').value,
        });
        if (!geprueft.ok) { toast(t(geprueft.fehler), true); return false; }
        const res = await cockpitFetch(`/api/cockpit/merkez/boxes/${encodeURIComponent(name)}/lizenz`, { method: 'POST', body: geprueft.body });
        if (!res.ok) {
          toast(t('pbx.bad.server', { reason: res.data?.detail || res.reason || 'error' }), true);
          return false;
        }
        toast(t('pbx.ok', { n: res.data?.lizenz?.max_behandler ?? geprueft.body.max_behandler }));
        await ladeBoxPraxen();
        nachSpeichern?.();
        return true;
      } },
    ],
  });
}

/** Vertragsende aus der Kündigung im Kundenbereich zu dieser Box; null, wenn keine da ist oder das Ende offen ist. @param {string} name */
async function endeAusKuendigung(name) {
  const { data: k } = await sb.from('ops_customers').select('id').eq('box_name', name).limit(1).maybeSingle();
  if (!k) return null;
  const { data } = await sb.from('ops_kunden_kuendigungen').select('berechnetes_ende').eq('customer_id', k.id).neq('status', 'einvernehmlich_fortgesetzt').order('eingegangen_at', { ascending: false }).limit(1);
  return data?.[0]?.berechnetes_ende || null;
}

/** „Vertrag beenden“: schreibt nur gueltig_bis; die Box wechselt am Tag selbst in den Lesemodus. */
async function openVertragsende(name, praxis, nachSpeichern) {
  if (myRole() !== 'founder') return;
  const box = (boxState.res?.data?.boxes || []).find((b) => b.name === name);
  if (!box?.lizenz) { toast(t('pbx.ende.keineLizenz'), true); return; }
  const heute = datumBerlin(Math.floor(Date.now() / 1000));
  const gekuendigtZum = await endeAusKuendigung(name);
  openModal({
    title: t('pbx.ende.title', { name: praxis }),
    bodyHTML: `<div style="display:grid;gap:10px">
      <p class="hint">${esc(t('pbx.ende.desc'))}</p>
      <label>${esc(t('pbx.ende.f.datum'))} <input type="date" id="pbxEnde" min="${esc(heute)}" value="${esc(gekuendigtZum ? (gekuendigtZum < heute ? heute : gekuendigtZum) : vertragsendeVorschlag())}"></label>
      <p class="hint">${esc(gekuendigtZum ? t('pbx.ende.ausKuendigung', { datum: gekuendigtZum.split('-').reverse().join('.') }) : t('pbx.ende.hint'))}</p></div>`,
    actions: [
      { label: t('pbx.cancel'), onClick: () => true },
      { label: t('pbx.ende.go'), kind: 'danger', onClick: async () => {
        const geprueft = vertragsendeBody($('#pbxEnde').value);
        if (!geprueft.ok) { toast(t(geprueft.fehler), true); return false; }
        const res = await cockpitFetch(`/api/cockpit/merkez/boxes/${encodeURIComponent(name)}/lizenz`, { method: 'POST', body: geprueft.body });
        if (!res.ok) { toast(t('pbx.bad.server', { reason: res.data?.detail || res.reason || 'error' }), true); return false; }
        toast(t('pbx.ende.ok', { datum: geprueft.body.gueltig_bis.split('-').reverse().join('.') }));
        await ladeBoxPraxen();
        nachSpeichern?.();
        return true;
      } },
    ],
  });
}
