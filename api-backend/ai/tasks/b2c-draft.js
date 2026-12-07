// Task: b2c-draft — draft a German B2C email from a free-text intent.
//
// M4 Gateway Integration:
// - Server-auth context verified ({ tenantId, userId, role })
// - Routes exclusively via executeKiTask (never directly calls Azure driver)
// - Strict closed output schema validation ({ to_name, to_email, subject, body })
// - Values unmasked strictly after parse/schema/scan
// - Mail assistant does NOT send email itself (draft generation only)

import { executeKiTask } from '../ki-gateway.js';

const SYSTEM = `Du bist ein hilfreicher Assistent für eine deutsche Heilmittelpraxis.
Du verfasst kurze, höfliche, professionelle E-Mail-Entwürfe auf Deutsch (Sie-Form).
Antworte AUSSCHLIESSLICH als JSON mit den Feldern:
{
  "to_name": string|null,
  "to_email": string|null,
  "subject": string,
  "body": string
}
Keine Erklärungen, keine Code-Fences, nur das JSON-Objekt.`;

const TERMINREGEL_MIT_SLOTS = 'Terminregel: Im Auftrag steht eine Liste geprüfter freier Termine. Wenn du Termine anbietest, verwende nur Einträge aus dieser Liste und übernimm sie wörtlich und biete höchstens vier davon an. Andere Tage oder Uhrzeiten nennst du nicht.';
const TERMINREGEL_OHNE_SLOTS = 'Terminregel: Es liegen keine geprüften freien Termine vor. Nenne keinen konkreten Tag und keine Uhrzeit, bitte stattdessen um Rückmeldung, welche Zeiten passen.';

/**
 * System-Prompt, bei Terminanfragen (slots als Array, auch leer) mit Terminregel.
 * slots === undefined: freier Mail-Assistent ohne Terminregel.
 * @param {unknown} slots
 */
function systemFuer(slots) {
  if (!Array.isArray(slots)) return SYSTEM;
  return `${SYSTEM}\n${slots.length ? TERMINREGEL_MIT_SLOTS : TERMINREGEL_OHNE_SLOTS}`;
}

/**
 * Feste Vorlagentexte dieser Aufgabe (Terminregel, Überschrift, geprüfte Slot-Labels). Nie Nutzerdaten:
 * Die Labels sind in ki-schema.js strikt auf "Wochentag, TT.MM., HH:MM Uhr" geprüft.
 * @param {unknown} slots
 * @returns {string[]}
 */
function vertrauteTexte(slots) {
  if (!Array.isArray(slots)) return [];
  const labels = slots.map(s => /** @type {{label?: unknown}} */ (s)?.label).filter(l => typeof l === 'string');
  return [TERMINREGEL_MIT_SLOTS, TERMINREGEL_OHNE_SLOTS, 'Geprüfte freie Termine:', ...labels];
}

/** @param {import('../ki-gateway.js').GatewayPayload} payload */
function buildUserMessage({ intent, contacts = [], owner_info = {}, slots }) {
  const contactsBlock = Array.isArray(contacts) && contacts.length
    ? `Verfügbare Kunden (max. 30):\n${contacts.slice(0, 30).map(c =>
        `- id=${c.id} name="${c.name || c.contact_name || ''}" email="${c.email || ''}" notizen="${(c.notes || '').slice(0, 120)}"`
      ).join('\n')}`
    : 'Keine Kundenliste mitgegeben.';

  const ownerBlock = [
    owner_info?.business_name && `Praxis: ${owner_info.business_name}`,
    owner_info?.sender_name   && `Absender: ${owner_info.sender_name}`,
    owner_info?.city          && `Stadt: ${owner_info.city}`,
    owner_info?.behandler     && `Behandler: ${owner_info.behandler}`,
    owner_info?.sector        && `Branche: ${owner_info.sector}`,
    owner_info?.extra_context && `Kontext: ${owner_info.extra_context}`
  ].filter(Boolean).join('\n');

  // Regeln zu Terminen stehen im System-Prompt (systemFuer). Hier nur die Daten.
  let slotsBlock = '';
  if (Array.isArray(slots) && slots.length) {
    slotsBlock = `\nGeprüfte freie Termine:\n${slots.map(s => `- ${s.label}`).join('\n')}\n`;
  }

  return `Auftrag des Nutzers:
"""${intent}"""

${ownerBlock}
${slotsBlock}
${contactsBlock}

Wähle ggf. den passenden Kunden aus der Liste (id, name, email). Falls die Anfrage einen einzelnen Empfänger meint, gib dessen Daten zurück; sonst lasse to_name/to_email leer und entwirf eine Vorlage.`;
}

/** @param {unknown} parsed @returns {boolean} */
function validateDraftOutput(parsed) {
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return false;
  const rec = /** @type {Record<string, unknown>} */ (parsed);
  const allowedKeys = new Set(['to_name', 'to_email', 'subject', 'body']);
  for (const k of Object.keys(rec)) {
    if (!allowedKeys.has(k)) return false;
  }
  if (!('to_name' in rec) || !('to_email' in rec) || !('subject' in rec) || !('body' in rec)) return false;
  if (rec.to_name !== null && (typeof rec.to_name !== 'string' || rec.to_name.length > 200)) return false;
  if (rec.to_email !== null && (typeof rec.to_email !== 'string' || rec.to_email.length > 200)) return false;
  if (typeof rec.subject !== 'string' || !rec.subject.trim() || rec.subject.length > 200) return false;
  if (typeof rec.body !== 'string' || !rec.body.trim() || rec.body.length > 8000) return false;
  return true;
}

/**
 * @param {import('../ki-gateway.js').GatewayPayload} payload
 * @param {import('../ki-gateway.js').GatewayContext} [context={}]
 */
export async function run(payload, context = {}) {
  const { output, meta } = await executeKiTask({
    task: 'b2c-draft',
    payload,
    context,
    buildMessages: (p) => [
      { role: 'system', content: systemFuer(p.slots) },
      { role: 'user', content: buildUserMessage(p) }
    ],
    validateOutput: validateDraftOutput,
    chatOptions: {
      responseFormat: { type: 'json_object' },
      temperature: 0.5,
      maxTokens: 1500
    },
    dependencies: context?.dependencies || {},
    vertrauteTexte: vertrauteTexte(payload.slots)
  });

  return {
    draft: output,
    _meta: meta
  };
}
