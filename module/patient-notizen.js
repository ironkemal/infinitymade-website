/**
 * @typedef {Object} NotizenControllerOptionen
 * @property {Document} document
 * @property {{ from: (table: string) => any }} supabase
 * @property {() => string | null | undefined} getOwnerId
 * @property {(msg: string, typ?: string) => void} showToast
 * @property {() => void} [onSaved]
 * @property {() => string} [getSector]
 */

/**
 * Patient-bound loading and mutations: stale responses never become editable.
 * @param {NotizenControllerOptionen} param0
 */
export function erstelleNotizenController({ document, supabase, getOwnerId, showToast, onSaved = () => {}, getSector = () => '' }) {
  /** @param {string} id */
  const el = id => /** @type {any} */ (document.getElementById(id));
  let generation = 0;
  /** @type {{ leadId: string, ownerId: string | null | undefined } | null} */
  let loaded = null;
  let busy = false;
  /** Geladener bzw. zuletzt gespeicherter Text, für geaendert(). */
  let grundlage = { arzt: '', therapie: '' };
  const merke = () => { grundlage = { arzt: el('notesDoctor').value.trim(), therapie: el('notesTherapist').value.trim() }; };
  function sync() {
    const ready = Boolean(loaded && loaded.leadId === el('notesPatient').value && loaded.ownerId === getOwnerId());
    for (const id of ['notesDoctor', 'notesTherapist', 'notesSaveBtn', 'aiGenBtn', 'notesSendBtn']) el(id).disabled = !ready || busy;
  }
  function invalidate() {
    generation++; loaded = null;
    el('notesDoctor').value = ''; el('notesTherapist').value = '';
    el('aiReportBox').textContent = ''; el('aiReportBox').style.display = 'none';
    const stammWrap = el('notesStammdatenWrap'), stammText = el('notesStammdaten');
    if (stammText) stammText.textContent = '';
    if (stammWrap) stammWrap.hidden = true;
    el('notesForm').hidden = true; el('notesEmpty').hidden = false;
    sync(); return generation;
  }
  function ready(leadId = el('notesPatient').value) {
    return Boolean(!busy && loaded && loaded.leadId === leadId && loaded.ownerId === getOwnerId() && el('notesPatient').value === leadId);
  }
  /** @param {string} leadId */
  async function load(leadId) {
    const token = invalidate(), ownerId = getOwnerId();
    el('notesForm').hidden = false; el('notesEmpty').hidden = true;
    try {
      const { data, error } = await supabase.from('patient_notes').select('*').eq('lead_id', leadId).eq('owner_id', ownerId).maybeSingle();
      if (token !== generation || el('notesPatient').value !== leadId || getOwnerId() !== ownerId) return false;
      if (error) throw error;
      el('notesDoctor').value = data?.doctor_notes || ''; el('notesTherapist').value = data?.therapist_notes || '';
      merke();
      el('aiReportBox').textContent = data?.ai_summary || '';
      el('aiReportBox').style.display = data?.ai_summary ? 'block' : 'none';
      const stammWrap = el('notesStammdatenWrap'), stammText = el('notesStammdaten');
      if (stammWrap && stammText) {
        Promise.resolve(supabase.from('leads').select('notes').eq('id', leadId).eq('owner_id', ownerId).maybeSingle())
          .then((res) => {
            if (token !== generation || el('notesPatient').value !== leadId || getOwnerId() !== ownerId) return;
            const stammNote = String(res?.data?.notes || '').trim();
            stammText.textContent = stammNote;
            stammWrap.hidden = !stammNote;
          })
          .catch(() => {});
      }
      loaded = { leadId, ownerId }; sync(); return true;
    } catch {
      if (token === generation) { invalidate(); showToast('Notizen konnten nicht geladen werden. Bitte Patient erneut auswählen.', 'error'); }
      return false;
    }
  }
  async function save(summaryOnly = false) {
    // § 630f BGB: In der Logopädie gehört Neues in die Zeitleiste „Dokumentation“, nie in den Sammeltext (S11).
    if (getSector() === 'logopaedie') { showToast('Bitte in der Patientenakte unter „Dokumentation“ eintragen.', 'error'); return false; }
    if (!ready() || !loaded) { showToast('Bitte Patient auswählen und Notizen vollständig laden.', 'error'); return false; }
    const { leadId, ownerId } = loaded, token = generation;
    const notes = el('notesTherapist').value.trim();
    if (summaryOnly && !notes) { showToast('Therapeutennotizen eingeben', 'error'); return false; }
    const gesendet = { arzt: el('notesDoctor').value.trim(), therapie: notes };
    const payload = summaryOnly ? { ai_summary: notes } : {
      owner_id: ownerId, lead_id: leadId, doctor_notes: el('notesDoctor').value.trim(), therapist_notes: notes,
    };
    busy = true; sync();
    try {
      const { data: existing, error: lookupError } = await supabase.from('patient_notes').select('id').eq('lead_id', leadId).eq('owner_id', ownerId).maybeSingle();
      if (lookupError) throw lookupError;
      if (summaryOnly && !existing) { if (token === generation) showToast('Bitte Notizen zuerst speichern.', 'error'); return false; }
      const { data: saved, error } = existing
        ? await supabase.from('patient_notes').update(payload).eq('id', existing.id).eq('owner_id', ownerId).eq('lead_id', leadId).select('id')
        : await supabase.from('patient_notes').insert(payload).select('id');
      if (error || saved?.length !== 1) throw error || new Error('No notes row saved');
      if (token === generation) {
        if (summaryOnly) {
          el('aiReportBox').textContent = notes; el('aiReportBox').style.display = 'block';
          showToast('Therapeutennotiz als Bericht übernommen.', 'info');
        } else { grundlage = gesendet; showToast('Gespeichert'); onSaved(); }
      }
      return true;
    } catch { if (token === generation) showToast('Notizen konnten nicht gespeichert werden.', 'error'); return false; }
    finally { busy = false; sync(); }
  }
  /** Steht Text da, der noch nicht gespeichert ist? */
  const geaendert = () => Boolean(loaded) && (el('notesDoctor').value.trim() !== grundlage.arzt || el('notesTherapist').value.trim() !== grundlage.therapie);
  return { invalidate, load, ready, save, geaendert, version: () => generation, isCurrent: (/** @type {number} */ token) => token === generation };
}

/** Öffnet den Praxisabschnitt bei einem Sprung aus den Einstellungen. */
export function oeffneNotizenDokumentation(doc = document) {
  if (doc.defaultView?.location.hash !== '#notizen/dokumentation') return;
  const bereich = doc.getElementById('notizenDokumentation');
  if (!(bereich instanceof HTMLDetailsElement) || bereich.hidden) return;
  bereich.open = true;
  bereich.querySelector('summary')?.focus();
}
