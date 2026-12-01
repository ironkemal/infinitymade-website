/** @param {any} s */
const escapeHtml = s => String(s ?? '').replace(/[&<>"']/g, c => (/** @type {Record<string, string>} */ ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
})[c] ?? c));

/**
 * @param {any} sb
 * @param {{ ownerId: string, lead?: { id?: string, phone?: string } | null, patientName?: string | null, mitAbgesagten?: boolean }} opts
 */
export async function ladePatientTermine(sb, { ownerId, lead, patientName, mitAbgesagten = false }) {
  let query = sb.from('bookings')
    .select('id,start_time,end_time,status,cancellation_reason,cancelled_at,customer_name,services(title,code)')
    .eq('owner_id', ownerId)
    .order('start_time', { ascending: false });
  if (!mitAbgesagten) query = query.neq('status', 'cancelled');
  // canli-test P2 30.09: zuerst über `lead_id` (die Akte gehört zu genau diesem Patienten);
  // Telefon nur zusätzlich für Alttermine ohne `lead_id`. Vorher fehlten 14 von 16 Terminen.
  const tel = String(lead?.phone || '').replace(/["\\]/g, '');
  if (lead?.id && tel) query = query.or(`lead_id.eq.${lead.id},and(lead_id.is.null,customer_phone.eq."${tel}")`);
  else if (lead?.id) query = query.eq('lead_id', lead.id);
  else if (tel) query = query.eq('customer_phone', tel);
  else if (patientName) query = query.eq('customer_name', patientName);
  else return [];
  const { data, error } = await query;
  if (error) throw error;
  return data || [];
}

/**
 * Termine (ohne Abgesagte) je Patient für die Patientenliste: per POST an die RPC 0139
 * `termine_je_patient`. Befund A1 (01.12.2026): vorher standen alle Telefonnummern als
 * `customer_phone_normalized=in.(…)` in der GET-URL. Im Request stehen jetzt nur Patienten-IDs;
 * Alttermine ohne `lead_id` ordnet die Datenbank weiter über die Nummer zu (`via_telefon`).
 * Blöcke zu 200 Patienten, je Block seitenweise (max_rows). RLS gilt (SECURITY INVOKER).
 * @param {any} sb
 * @param {{ ownerId: string, leadIds: (string | null | undefined)[], businessId?: string | null }} opts
 * @returns {Promise<Map<string, { id: string, start_time: string, status: string, via_telefon: boolean }[]>>}
 */
export async function ladeTermineJePatient(sb, { ownerId, leadIds, businessId = null }) {
  /** @type {Map<string, { id: string, start_time: string, status: string, via_telefon: boolean }[]>} */
  const karte = new Map();
  const ids = /** @type {string[]} */ ([...new Set((leadIds || []).filter((id) => typeof id === 'string' && id))]);
  if (!ownerId || !ids.length) return karte;
  /** @param {string} leadId @param {any} z @param {boolean} viaTelefon */
  const merke = (leadId, z, viaTelefon) => {
    if (!karte.has(leadId)) karte.set(leadId, []);
    karte.get(leadId)?.push({ id: z.id, start_time: z.start_time, status: z.status, via_telefon: viaTelefon });
  };
  // PostgREST kappt auch RPC-Ergebnisse (max_rows, 1000): volle Seite -> weiterblättern (Review 01.12.2026).
  const SEITE = 1000;
  for (let i = 0; i < ids.length; i += 200) {
    const teil = ids.slice(i, i + 200);
    for (let von = 0; ; von += SEITE) {
      const { data, error } = await sb.rpc('termine_je_patient', { p_owner_id: ownerId, p_lead_ids: teil, p_business_id: businessId || null })
        .range(von, von + SEITE - 1);
      if (error) {
        if (rpcFehlt(error)) return ladeTermineOhneRpc(sb, { ownerId, ids, businessId });
        throw error;
      }
      for (const z of data || []) merke(z.lead_id, { id: z.booking_id, start_time: z.start_time, status: z.status }, !!z.via_telefon);
      if (!data || data.length < SEITE) break;
    }
  }
  return karte;
}

/** RPC 0139 noch nicht angewandt (Frontend vor Migration live, Box vor Update). @param {any} e */
const rpcFehlt = (e) => e?.code === 'PGRST202' || e?.code === '42883';

/**
 * Ausweichweg ohne RPC: nur über `lead_id` (UUIDs in der URL, keine Telefonnummer). Alttermine ohne
 * `lead_id` fehlen dann, bis 0139 angewandt ist — lieber unvollständig als Nummern in der URL.
 * @param {any} sb @param {{ ownerId: string, ids: string[], businessId?: string | null }} o
 */
async function ladeTermineOhneRpc(sb, { ownerId, ids, businessId }) {
  console.warn('[patient-termine] RPC termine_je_patient fehlt (Migration 0139) — Ausweichweg über lead_id');
  /** @type {Map<string, { id: string, start_time: string, status: string, via_telefon: boolean }[]>} */
  const karte = new Map();
  for (let i = 0; i < ids.length; i += 100) {
    for (let von = 0; ; von += 1000) {
      let q = sb.from('bookings').select('id,lead_id,start_time,status')
        .eq('owner_id', ownerId).in('lead_id', ids.slice(i, i + 100)).neq('status', 'cancelled');
      if (businessId) q = q.or(`business_id.eq.${businessId},business_id.is.null`);
      const { data, error } = await q.order('start_time', { ascending: true }).order('id', { ascending: true }).range(von, von + 999);
      if (error) throw error;
      for (const z of data || []) {
        if (!karte.has(z.lead_id)) karte.set(z.lead_id, []);
        karte.get(z.lead_id)?.push({ id: z.id, start_time: z.start_time, status: z.status, via_telefon: false });
      }
      if (!data || data.length < 1000) break;
    }
  }
  return karte;
}

/** @type {Record<string, string>} */
const STATUS_DE ={ confirmed: 'Bestätigt', completed: 'Erledigt', pending: 'Offen', no_show: 'Nicht erschienen' };

/**
 * @param {any} b
 * @param {{ fmtDate: (v: any) => string, fmtTime: (v: any) => string }} fmt
 */
export function patientTerminZeile(b, { fmtDate, fmtTime }) {
  const datum = b.start_time ? `${fmtDate(b.start_time)} · ${fmtTime(b.start_time)}` : '—';
  const dauer = b.end_time && b.start_time ? `${Math.round((new Date(b.end_time).getTime() - new Date(b.start_time).getTime()) / 60000)} min` : '';
  const abgesagt = b.status === 'cancelled';
  const klasse = b.status === 'confirmed' ? 'badge-green' : (abgesagt || b.status === 'no_show') ? 'badge-red' : 'badge-gray';
  return `<div class="pd-term-item">
    <div class="pd-term-row"><span class="pd-term-date">${escapeHtml(datum)}</span>
      <span class="badge ${klasse}">${escapeHtml(abgesagt ? 'Abgesagt' : (STATUS_DE[b.status] || b.status || '—'))}</span></div>
    <div class="pd-term-service">${escapeHtml(b.services?.title || '—')} ${escapeHtml(b.services?.code || '')} ${escapeHtml(dauer)}</div>
    ${abgesagt ? `<div class="form-hint">${b.cancelled_at ? `Abgesagt am ${escapeHtml(fmtDate(b.cancelled_at))} · ` : ''}${escapeHtml(b.cancellation_reason || 'Kein Grund angegeben')}</div>` : ''}
  </div>`;
}

// Der Umschalter lebt nur in der Patientenakte. Kalender und Kennzahlen bleiben
// auf aktive Termine beschränkt; historische Einträge haben hier keine Aktionen.
/**
 * @param {{ sb: any, ownerId: string, lead?: any, patientName?: string | null, content: HTMLElement, loading: HTMLElement, fmtDate: (v: any) => string, fmtTime: (v: any) => string }} opts
 */
export async function zeigePatientTermine({ sb, ownerId, lead, patientName, content, loading, fmtDate, fmtTime }) {
  let mitAbgesagten = false;
  let version = 0;
  content.innerHTML = '<label class="form-hint"><input type="checkbox" data-stornos> Abgesagte Termine anzeigen</label><div data-termine></div>';
  const liste = content.querySelector('[data-termine]');
  const lade = async () => {
    const lauf = ++version;
    try {
      const rows = await ladePatientTermine(sb, { ownerId, lead, patientName, mitAbgesagten });
      if (lauf !== version || !liste) return;
      liste.innerHTML = rows.length ? rows.map((/** @type {any} */ b) => patientTerminZeile(b, { fmtDate, fmtTime })).join('')
        : '<div class="pd-empty">Keine Termine vorhanden.</div>';
    } catch {
      if (lauf === version && liste) liste.innerHTML = '<div class="pd-empty">Termine konnten nicht geladen werden.</div>';
    } finally {
      if (lauf === version) loading.hidden = true;
    }
  };
  content.querySelector('[data-stornos]')?.addEventListener('change', event => {
    mitAbgesagten = (/** @type {HTMLInputElement} */ (event.target)).checked;
    lade();
  });
  await lade();
}
