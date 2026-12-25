// Praxura Cockpit — Ticketkarte im Posteingang: Verlauf, Antwort, Status. Die Liste zeichnet posteingang.js.
import { sb, state, $, esc, toast, fail, fmtDateTime, openModal, confirmDialog, showView, memberById, myRole } from './app.js?v=20261225a';
import { t } from './i18n.js?v=20261225a';
import { cockpitApi } from './cockpit-api.js?v=20261225a';
import { oeffneKontakt } from './crm.js?v=20261225a';
import { planAnfrageHtml, bindePlanAnfrage } from './plan-anfrage.js?v=20261225a';

const STATUSES = ['neu', 'in_arbeit', 'wartet', 'geloest'];
const PRIORITIES = ['kritisch', 'hoch', 'normal', 'niedrig'];
const SOURCES = ['portal', 'saas', 'box', 'manual'];
const CATEGORIES = ['support', 'bug', 'abrechnung', 'box', 'feature', 'sonstiges'];

const canManageTickets = (role = myRole()) => role === 'founder' || role === 'tech' || role === 'support';
const canDeleteTickets = (role = myRole()) => role === 'founder';

let tickets = [];
let customers = [];
let todosMap = new Map();
let messagesByTicket = new Map();
let selectedTicketId = null;
/** Wo die Karte steht und wer nach einer Änderung die Liste auffrischt (posteingang.js). */
let ziel = null;
let nachher = (_weg) => {};
let replyMode = 'reply'; // 'reply' | 'internal'
let entwurf = { id: '', reply: '', internal: '' }; // Umschalten zeichnet neu; der Text je Art bleibt (nie von intern nach „Antwort“)

function isMissingTableError(err) {
  if (!err) return false;
  return err.code === '42P01' || err.code === 'PGRST205' || /does not exist|could not find the table/i.test(err.message || '');
}

function statusBadgeClass(st) {
  if (st === 'neu') return 'sev-critical';
  if (st === 'in_arbeit') return 'sev-info';
  if (st === 'wartet') return 'sev-warn';
  if (st === 'geloest') return 'sev-ok';
  return '';
}

function prioBadgeClass(pr) {
  if (pr === 'kritisch' || pr === 'hoch') return 'sev-critical';
  if (pr === 'normal') return 'sev-info';
  return '';
}

export async function ladeTickets() {
  const [tktRes, custRes, todoRes] = await Promise.all([
    sb.from('ops_tickets').select('*').order('created_at', { ascending: false }),
    sb.from('ops_customers').select('id, display_name, tenant_id, box_name, deployment_mode, contact_email').order('display_name'),
    sb.from('ops_todos').select('id, title, done'),
  ]);

  if (tktRes.error && !isMissingTableError(tktRes.error)) fail('Tickets laden', tktRes.error);
  if (custRes.error && !isMissingTableError(custRes.error)) fail('Kunden laden', custRes.error);
  if (todoRes.error && !isMissingTableError(todoRes.error)) fail('Aufgaben laden', todoRes.error);

  tickets = tktRes.data || [];
  customers = custRes.data || [];
  todosMap = new Map((todoRes.data || []).map((td) => [td.id, td]));
  return tickets;
}

async function loadTicketMessages(ticketId) {
  if (!ticketId) return [];
  const { data, error } = await sb
    .from('ops_ticket_messages')
    .select('*')
    .eq('ticket_id', ticketId)
    .order('created_at', { ascending: true });
  if (error) {
    fail('Ticket-Verlauf laden', error);
    return messagesByTicket.get(ticketId) || [];
  }
  const rows = data || [];
  messagesByTicket.set(ticketId, rows);
  return rows;
}

function closeTicketDrawer() {
  selectedTicketId = null;
  nachher(true);
}

/** @param {HTMLElement} el @param {string} ticketId @param {(weg: boolean) => void} nach */
export function zeigeTicket(el, ticketId, nach) {
  ziel = el; nachher = nach;
  return openTicketDrawer(ticketId, true);
}

async function openTicketDrawer(ticketId, erstes = false) {
  const tkt = tickets.find((x) => x.id === ticketId);
  if (!tkt) return;
  selectedTicketId = ticketId;
  if (!erstes) nachher(false);
  const hier = ziel;

  const role = myRole();
  const editable = canManageTickets(role);
  const canDel = canDeleteTickets(role);
  if (!editable) replyMode = 'internal';

  const msgs = await loadTicketMessages(ticketId);
  if (hier !== ziel || !hier?.isConnected || selectedTicketId !== ticketId) return; // inzwischen etwas anderes geöffnet
  // Die Art gilt für genau diese Zeichnung: replyMode wechselt schon beim Klick, die alte Schublade steht aber noch, bis geladen ist.
  // Sonst landet eine interne Notiz bei Doppelklick oder langsamem Netz in der Antwort an den Kunden.
  const modus = replyMode;
  const linkedTodo = tkt.linked_todo_id ? todosMap.get(tkt.linked_todo_id) : null;
  const techEntries = Object.entries(tkt.tech_context && typeof tkt.tech_context === 'object' ? tkt.tech_context : {})
    .filter(([, v]) => v !== null && v !== undefined && String(v).trim() !== '');

  const back = document.createElement('div');
  back.innerHTML = `
    <div class="tkt-karte">
      <header class="kt-kopf">
        <div class="kt-name">
          <h2>${esc(tkt.subject)}</h2>
          <div class="hint">#${esc(tkt.ticket_no)} · ${esc([tkt.practice_name || tkt.box_name, tkt.contact_email, t(`tkt.cat.${tkt.category}`), fmtDateTime(tkt.created_at)].filter(Boolean).join(' · '))}</div>
        </div>
        ${tkt.customer_id ? `<div class="kt-tun"><button type="button" class="btn" id="tktKontakt">${esc(t('pe.contact'))}</button></div>` : ''}
      </header>

      <div class="tkt-inhalt">
        ${!editable ? `<div class="ck-banner ck-banner-info">${esc(t('tkt.readOnlyHint'))}</div>` : ''}
        ${planAnfrageHtml(tkt, role)}

        <div class="ck-drawer-sec">
          ${techEntries.length ? `
            <div class="tkt-tech-chips">
              ${techEntries.map(([k, v]) => `<span class="ck-badge">${esc(k)}: ${esc(v)}</span>`).join('')}
            </div>
          ` : ''}

          <div class="tkt-controls-grid">
            <label class="fld">
              <span>${esc(t('tkt.field.status'))}</span>
              <select id="tktEditStatus" ${editable ? '' : 'disabled'}>
                ${STATUSES.map((st) => `<option value="${esc(st)}" ${tkt.status === st ? 'selected' : ''}>${esc(t(`tkt.status.${st}`))}</option>`).join('')}
              </select>
            </label>
            <label class="fld">
              <span>${esc(t('tkt.field.priority'))}</span>
              <select id="tktEditPriority" ${editable ? '' : 'disabled'}>
                ${PRIORITIES.map((pr) => `<option value="${esc(pr)}" ${tkt.priority === pr ? 'selected' : ''}>${esc(t(`tkt.prio.${pr}`))}</option>`).join('')}
              </select>
            </label>
            <label class="fld">
              <span>${esc(t('tkt.field.assignee'))}</span>
              <select id="tktEditAssignee" ${editable ? '' : 'disabled'}>
                <option value="">${esc(t('tkt.unassigned'))}</option>
                ${state.members.filter((m) => m.is_active !== false).map((m) =>
                  `<option value="${esc(m.id)}" ${tkt.assigned_to === m.id ? 'selected' : ''}>${esc(m.display_name)}</option>`
                ).join('')}
              </select>
            </label>
          </div>

          <div class="tkt-meta-actions">
            ${linkedTodo ? `
              <span class="ck-badge ${linkedTodo.done ? 'sev-ok' : 'sev-info'}">
                ${esc(t('tkt.todoLinked'))}: ${esc(linkedTodo.done ? t('tkt.todoDone') : t('tkt.todoPending'))}
              </span>
              <button type="button" class="btn btn-ghost ck-btn-sm" id="tktOpenTodoBtn">${esc(t('tkt.todoOpen'))}</button>
            ` : (editable ? `
              <button type="button" class="btn btn-ghost ck-btn-sm" id="tktMakeTodoBtn">${esc(t('tkt.makeTodo'))}</button>
            ` : '')}
            <div class="spacer"></div>
            ${canDel ? `<button type="button" class="btn btn-danger ck-btn-sm" id="tktDeleteBtn">${esc(t('tkt.deleteBtn'))}</button>` : ''}
          </div>
        </div>

        <div class="ck-drawer-sec">
          <h4>${esc(t('tkt.timeline'))} (${esc(msgs.length)})</h4>
          <div class="tkt-timeline">
            ${msgs.map((m) => {
              const isInternal = m.is_internal_note === true;
              const cls = isInternal ? 'msg-internal' : `msg-${m.sender_type || 'staff'}`;
              const senderRoleLabel = isInternal
                ? t('tkt.internalBadge')
                : m.sender_type === 'praxis'
                  ? t('tkt.senderPraxis')
                  : m.sender_type === 'system'
                    ? t('tkt.senderSystem')
                    : t('tkt.senderStaff');
              return `
                <div class="tkt-msg ${esc(cls)}">
                  <div class="tkt-msg-head">
                    <div class="tkt-msg-who">
                      <strong>${esc(m.sender_name || senderRoleLabel)}</strong>
                      <span class="ck-badge ${isInternal ? 'sev-warn' : ''}">${esc(isInternal ? t('tkt.internalBadge') : senderRoleLabel)}</span>
                      ${m.emailed_at ? `<span class="ck-badge sev-ok">${esc(t('tkt.emailedBadge', { dt: fmtDateTime(m.emailed_at) }))}</span>` : ''}
                    </div>
                    <span class="hint">${esc(fmtDateTime(m.created_at))}</span>
                  </div>
                  <div class="tkt-msg-body">${esc(m.body)}</div>
                </div>
              `;
            }).join('')}
          </div>
        </div>

        <div class="ck-drawer-sec">
          <h4>${esc(t('tkt.replyTitle'))}</h4>
          <div class="tkt-mode-switch">
            ${editable ? `
              <button type="button" class="fb-sub-tab-btn ${modus === 'reply' ? 'active' : ''}" data-tkt-mode="reply">${esc(t('tkt.modeReply'))}</button>
            ` : ''}
            <button type="button" class="fb-sub-tab-btn ${modus === 'internal' ? 'active' : ''}" data-tkt-mode="internal">${esc(t('tkt.modeInternal'))}</button>
          </div>

          <div class="tkt-reply-box">
            <textarea id="tktReplyBody" rows="4" placeholder="${esc(t('tkt.replyPlaceholder'))}">${esc(entwurf.id === tkt.id ? entwurf[modus] : '')}</textarea>

            ${modus === 'reply' && editable ? `
              <div class="tkt-reply-options">
                <label class="chk-inline">
                  <input type="checkbox" id="tktSendEmailChk" ${tkt.contact_email ? 'checked' : 'disabled'}>
                  <span>${esc(t('tkt.sendEmailChk'))}${tkt.contact_email ? ` (${esc(tkt.contact_email)})` : ''}</span>
                </label>
                <select id="tktReplyStatus" class="search f-filter-select" style="max-width:190px;">
                  <option value="">${esc(t('tkt.field.status'))}: ${esc(t(`tkt.status.${tkt.status}`))}</option>
                  ${STATUSES.map((st) => `<option value="${esc(st)}" ${st === 'wartet' && tkt.status !== 'wartet' ? 'selected' : ''}>${esc(t('tkt.then', { s: t(`tkt.status.${st}`) }))}</option>`).join('')}
                </select>
              </div>
              ${!tkt.contact_email ? `<p class="hint" style="margin:0;">${esc(t('tkt.noContactEmail'))}</p>` : ''}
            ` : ''}

            <div style="display:flex;justify-content:flex-end;gap:8px;">
              <button type="button" class="btn btn-primary" id="tktSendReplyBtn">
                ${esc(modus === 'internal' ? t('tkt.saveNoteBtn') : t('tkt.sendReplyBtn'))}
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  `;

  hier.replaceChildren(back);

  $('#tktKontakt', back)?.addEventListener('click', () => oeffneKontakt(tkt.customer_id));
  bindePlanAnfrage(back, tkt, { nachFreigabe: () => openTicketDrawer(tkt.id) });
  const patchTicketField = async (patch) => {
    const { data, error } = await sb
      .from('ops_tickets')
      .update(patch)
      .eq('id', tkt.id)
      .select('*')
      .single();
    if (error) return fail('Ticket aktualisieren', error);
    const idx = tickets.findIndex((x) => x.id === tkt.id);
    if (idx >= 0 && data) tickets[idx] = data;
    toast(t('tkt.updatedToast'));
    await openTicketDrawer(tkt.id);
  };

  $('#tktEditStatus', back)?.addEventListener('change', (e) => {
    const val = e.target.value;
    void patchTicketField({
      status: val,
      resolved_at: val === 'geloest' ? new Date().toISOString() : null,
    });
  });

  $('#tktEditPriority', back)?.addEventListener('change', (e) => {
    void patchTicketField({ priority: e.target.value });
  });

  $('#tktEditAssignee', back)?.addEventListener('change', (e) => {
    void patchTicketField({ assigned_to: e.target.value || null });
  });

  $('#tktOpenTodoBtn', back)?.addEventListener('click', () => {
    showView('todo');
  });

  $('#tktMakeTodoBtn', back)?.addEventListener('click', async (e) => {
    const btn = e.currentTarget;
    btn.disabled = true;
    const mappedPrio = (tkt.priority === 'kritisch' || tkt.priority === 'hoch')
      ? 'hoch'
      : tkt.priority === 'niedrig'
        ? 'niedrig'
        : 'normal';

    const { data: createdTodo, error: tdErr } = await sb
      .from('ops_todos')
      .insert({
        title: `[Ticket #${tkt.ticket_no}] ${tkt.subject}`,
        notes: [
          `Praxis: ${tkt.practice_name || tkt.box_name || '—'}`,
          `Quelle: ${tkt.source} · Kategorie: ${tkt.category}`,
          tkt.contact_email ? `Kontakt: ${tkt.contact_email}` : null,
        ].filter(Boolean).join('\n'),
        assignee: tkt.assigned_to || null,
        priority: mappedPrio,
        category: 'support',
        source: 'manuell',
        created_by: state.me?.id || null,
      })
      .select('id, title, done')
      .single();

    if (tdErr || !createdTodo) {
      btn.disabled = false;
      return fail('Aufgabe anlegen', tdErr);
    }

    const { data: updTkt, error: upErr } = await sb
      .from('ops_tickets')
      .update({ linked_todo_id: createdTodo.id })
      .eq('id', tkt.id)
      .select('*')
      .single();

    if (upErr) {
      btn.disabled = false;
      return fail('Ticket verknüpfen', upErr);
    }

    todosMap.set(createdTodo.id, createdTodo);
    const idx = tickets.findIndex((x) => x.id === tkt.id);
    if (idx >= 0 && updTkt) tickets[idx] = updTkt;
    toast(t('tkt.todoCreatedToast'));
    await openTicketDrawer(tkt.id);
  });

  $('#tktDeleteBtn', back)?.addEventListener('click', () => {
    confirmDialog(t('tkt.deleteBtn'), t('tkt.deleteConfirm', { no: tkt.ticket_no }), async () => {
      const { error } = await sb.from('ops_tickets').delete().eq('id', tkt.id);
      if (error) { fail('Ticket löschen', error); return false; }
      tickets = tickets.filter((x) => x.id !== tkt.id);
      toast(t('tkt.deletedToast'));
      closeTicketDrawer();
      return true;
    });
  });

  back.querySelectorAll('[data-tkt-mode]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const m = btn.getAttribute('data-tkt-mode');
      if (m === 'reply' && !editable) return;
      if (entwurf.id !== tkt.id) entwurf = { id: tkt.id, reply: '', internal: '' };
      entwurf[modus] = $('#tktReplyBody', back)?.value || '';
      replyMode = m === 'internal' ? 'internal' : 'reply';
      void openTicketDrawer(tkt.id);
    });
  });

  $('#tktSendReplyBtn', back)?.addEventListener('click', async (e) => {
    const btn = e.currentTarget;
    const bodyEl = $('#tktReplyBody', back);
    const body = (bodyEl?.value || '').trim();
    if (!body) {
      bodyEl?.focus();
      return;
    }

    const isInternal = modus === 'internal' || !editable;
    if (entwurf.id === tkt.id) entwurf[modus] = body; // schlägt das Senden fehl, ist der Text noch da
    const sendEmail = !isInternal && Boolean($('#tktSendEmailChk', back)?.checked) && Boolean(tkt.contact_email);
    const newStatus = (!isInternal && $('#tktReplyStatus', back)?.value) || undefined;

    btn.disabled = true;
    try {
      // Für echte Antworten (oder wenn Backend aktiv): Backend-Endpunkt mit SMTP-Versand aufrufen.
      // Bei Sales oder interner Notiz oder Offline-API: sauber auf direkten Ops-DB-Insert zurückfallen.
      let usedApi = false;
      let apiRes = null;
      if (editable) {
        apiRes = await cockpitApi(`/api/support/cockpit/tickets/${encodeURIComponent(tkt.id)}/reply`, {
          method: 'POST',
          body: {
            body,
            isInternalNote: isInternal,
            sendEmail,
            ...(newStatus ? { newStatus } : {}),
          },
        });
        if (apiRes.ok) {
          usedApi = true;
          if (apiRes.data?.ticket) {
            const idx = tickets.findIndex((x) => x.id === tkt.id);
            if (idx >= 0) tickets[idx] = apiRes.data.ticket;
          }
          if (isInternal) toast(t('tkt.noteSaved'));
          else if (apiRes.data?.emailed) toast(t('tkt.replySentEmail'));
          else toast(t('tkt.replySavedNoEmail'));
        } else if (!apiRes.offline && apiRes.reason !== 'NOT_CONFIGURED') {
          toast(`API: ${apiRes.reason || 'Fehler'}`, true);
          return;
        }
      }

      if (!usedApi) {
        const { error: mErr } = await sb.from('ops_ticket_messages').insert({
          ticket_id: tkt.id,
          sender_type: 'staff',
          sender_name: state.me?.display_name || state.me?.email || 'Team',
          sender_member_id: state.me?.id || null,
          body,
          is_internal_note: isInternal,
        });
        if (mErr) {
          fail('Nachricht speichern', mErr);
          return;
        }

        if (!isInternal && editable) {
          const patch = {};
          if (!tkt.first_response_at) patch.first_response_at = new Date().toISOString();
          if (newStatus) {
            patch.status = newStatus;
            patch.resolved_at = newStatus === 'geloest' ? new Date().toISOString() : null;
          }
          if (Object.keys(patch).length > 0) {
            const { data: upd } = await sb.from('ops_tickets').update(patch).eq('id', tkt.id).select('*').single();
            const idx = tickets.findIndex((x) => x.id === tkt.id);
            if (idx >= 0 && upd) tickets[idx] = upd;
          }
        }
        toast(isInternal ? t('tkt.noteSaved') : t('tkt.replySavedOffline'));
      }

      if (entwurf.id === tkt.id) entwurf[modus] = '';
      await openTicketDrawer(tkt.id);
    } finally {
      btn.disabled = false;
    }
  });
}

export function openNewTicketModal() {
  const role = myRole();
  const bodyHTML = `
    <div class="fld">
      <span>${esc(t('tkt.field.customer'))}</span>
      <select id="ntCustomer">
        <option value="">${esc(t('tkt.field.customerNone'))}</option>
        ${customers.map((c) => `<option value="${esc(c.id)}">${esc(c.display_name)} (${esc(c.deployment_mode || 'saas')})</option>`).join('')}
      </select>
    </div>
    <div class="ck-two-col">
      <label class="fld">
        <span>${esc(t('tkt.field.practiceName'))}</span>
        <input id="ntPractice" type="text" placeholder="Praxisname …">
      </label>
      <label class="fld">
        <span>${esc(t('tkt.field.contactEmail'))}</span>
        <input id="ntEmail" type="email" placeholder="kontakt@praxis.de">
      </label>
    </div>
    <div class="ck-two-col">
      <label class="fld">
        <span>${esc(t('tkt.field.source'))}</span>
        <select id="ntSource">
          <option value="manual" selected>${esc(t('tkt.src.manual'))}</option>
          <option value="saas">${esc(t('tkt.src.saas'))}</option>
          <option value="box">${esc(t('tkt.src.box'))}</option>
        </select>
      </label>
      <label class="fld">
        <span>${esc(t('tkt.field.category'))}</span>
        <select id="ntCategory">
          ${CATEGORIES.map((c) => `<option value="${esc(c)}">${esc(t(`tkt.cat.${c}`))}</option>`).join('')}
        </select>
      </label>
    </div>
    <label class="fld">
      <span>${esc(t('tkt.field.priority'))}</span>
      <select id="ntPriority">
        ${PRIORITIES.slice().reverse().map((p) => `<option value="${esc(p)}" ${p === 'normal' ? 'selected' : ''}>${esc(t(`tkt.prio.${p}`))}</option>`).join('')}
      </select>
    </label>
    <label class="fld">
      <span>${esc(t('tkt.field.subject'))}</span>
      <input id="ntSubject" type="text" maxlength="200" required>
    </label>
    <label class="fld">
      <span>${esc(t('tkt.field.description'))}</span>
      <textarea id="ntBody" rows="4" maxlength="5000" required></textarea>
    </label>
  `;

  openModal({
    title: t('tkt.createTitle'),
    bodyHTML,
    onOpen(bodyEl) {
      const custSel = $('#ntCustomer', bodyEl);
      custSel?.addEventListener('change', () => {
        const cust = customers.find((c) => c.id === custSel.value);
        if (!cust) return;
        $('#ntPractice', bodyEl).value = cust.display_name || '';
        if (cust.contact_email) $('#ntEmail', bodyEl).value = cust.contact_email;
        if (cust.deployment_mode === 'box') $('#ntSource', bodyEl).value = 'box';
        else if (cust.deployment_mode === 'saas') $('#ntSource', bodyEl).value = 'saas';
      });
    },
    actions: [
      { label: t('common.cancel'), onClick: () => true },
      {
        label: t('tkt.createBtn'),
        kind: 'primary',
        onClick: async () => {
          const subject = $('#ntSubject').value.trim();
          const body = $('#ntBody').value.trim();
          if (!subject || !body) {
            toast('Betreff und Beschreibung erforderlich', true);
            return false;
          }
          const custId = $('#ntCustomer').value || null;
          const cust = custId ? customers.find((c) => c.id === custId) : null;

          const { data: created, error: tErr } = await sb
            .from('ops_tickets')
            .insert({
              customer_id: custId,
              tenant_id: cust?.tenant_id || null,
              box_name: cust?.box_name || null,
              source: $('#ntSource').value || 'manual',
              practice_name: $('#ntPractice').value.trim() || cust?.display_name || '',
              contact_email: $('#ntEmail').value.trim() || null,
              category: $('#ntCategory').value || 'support',
              priority: $('#ntPriority').value || 'normal',
              status: 'neu',
              subject,
            })
            .select('*')
            .single();

          if (tErr || !created) {
            fail('Ticket anlegen', tErr);
            return false;
          }

          // Sales darf per RLS ausschließlich interne Notizen einfügen
          const isSalesOnlyInternal = role === 'sales';
          const { error: mErr } = await sb
            .from('ops_ticket_messages')
            .insert({
              ticket_id: created.id,
              sender_type: 'staff',
              sender_name: state.me?.display_name || state.me?.email || 'Team',
              sender_member_id: state.me?.id || null,
              body,
              is_internal_note: isSalesOnlyInternal,
            });

          if (mErr) fail('Erste Nachricht speichern', mErr);

          tickets.unshift(created);
          toast(t('tkt.createdToast', { no: created.ticket_no }));
          globalThis.__praxuraOpenTicket(created.id);
          return true;
        },
      },
    ],
  });
}
