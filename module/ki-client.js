/** Local authenticated KI client. Default off; server capabilities remain authoritative. */
import { attachDiktatToMailInputs, setzeDiktatLokal, setzeNotizHaken } from './diktat.js?v=20261231k2';
import { zeigeKiVorschauDialog, schliesseKiVorschauDialog, zeigeKiVorschauErfolg } from './ki-vorschau-dialog.js?v=20261231k3';
export { attachDiktatToMailInputs, zeigeKiVorschauDialog, schliesseKiVorschauDialog };
export const CURRENT_EINWILLIGUNG_VERSION = '2026-12-13-v2';
const TASKS = new Set(['b2c-draft', 'b2b-draft', 'appointment-confirm-draft', 'mail-assist', 'notiz-korrektur', 'series-rank', 'series_meta']);
const MAIL = new Set(['b2c-draft', 'b2b-draft', 'mail-assist']);
const DEFAULT_AI_BASE = '/api/ai';
const fail = (code, message, status = 400) => Object.assign(new Error(message), { code, status, kiClientError:true });
const offline = () => ({ effective:false, mode:'aus', operatorReady:false, ownerActive:false, neuzustimmungErforderlich:false, mailReady:false, freeText:false, diktat_verfuegbar:false, diktat_lokal:false, diktat_lokal_eingebaut:false,
  capabilities:{mailDraft:false,mailAssist:false,appointmentDraft:false,freeText:false}, disabledReason:'KI_DEAKTIVIERT',
  disabledReasonText:'KI-Unterstützung ist deaktiviert oder derzeit nicht erreichbar.', informationVersion:null, decidedAt:null });

// Only our own constant messages reach the UI, never server/provider error text.
function mailDisabledReason({mode, effective, operatorReady, ownerActive, neuzustimmungErforderlich, mailReady, capabilities}, employee) {
  if (mode === 'aus') return ['KI_DEAKTIVIERT', 'KI-Dienst ist ausgeschaltet oder nicht eingerichtet. Bitte technische Freigabe prüfen lassen.'];
  if (!employee && !operatorReady) return ['KI_BETREIBER_FREIGABE_FEHLT', 'Technische KI-Freigabe fehlt. Bitte Praxisadministrator kontaktieren.'];
  if (neuzustimmungErforderlich) return ['KI_NEUZUSTIMMUNG_ERFORDERLICH', 'Die KI-Hinweise wurden aktualisiert — bitte unter Einstellungen → KI-Unterstützung einmal neu zustimmen.'];
  if (!employee && !ownerActive) return ['KI_EINWILLIGUNG_FEHLT', 'KI-Freischaltung fehlt. Der Praxisinhaber kann sie unter Einstellungen → KI-Unterstützung erteilen.'];
  if (!effective) return ['KI_NICHT_BEREIT', 'KI-Dienst ist derzeit nicht bereit. Manuelles Schreiben bleibt verfügbar.'];
  if (!mailReady) return ['KI_MAIL_NICHT_FREIGEGEBEN', 'KI-Mail-Assistent ist technisch noch nicht freigegeben. Eine Gmail-Verbindung allein genügt nicht.'];
  if (!capabilities.freeText) return ['KI_FREITEXT_NICHT_FREIGEGEBEN', 'KI-Textentwürfe sind technisch noch nicht freigegeben. Bitte Praxisadministrator kontaktieren.'];
  if (!capabilities.mailDraft) return ['KI_MAIL_NICHT_FREIGEGEBEN', 'KI-Mail-Assistent ist technisch noch nicht freigegeben. Manuelles Schreiben bleibt verfügbar.'];
  return [null, null];
}

export async function getKiConfig(deps = {}) {
  try {
    const token = await deps.getToken?.();
    if (typeof token !== 'string' || !token) return offline();
    const employee = deps.isOwner?.() === false || (deps.getRole && deps.getRole() !== 'owner');
    const res = await (deps.fetchImpl || globalThis.fetch)(`${deps.apiBase || DEFAULT_AI_BASE}/${employee ? '_healthstate' : '_config'}`, {
      method:'GET',headers:{Authorization:`Bearer ${token}`}
    });
    if (!res.ok) return offline();
    const data = await res.json();
    if (!data || (employee ? data.ok !== true : data.success !== true)) return offline();
    const mode = ['aus','direkt','jeton'].includes(data.mode) ? data.mode : 'aus';
    const valid = (employee ? data.ok === true : data.success === true) && ['direkt','jeton'].includes(mode);
    const effective = valid && data.active === true && (employee || (data.operatorReady === true && data.ownerActive === true));
    // Lokales Diktat der Box hängt nicht an der Cloud-KI; der Server hat die Sperre der Praxis schon eingerechnet.
    const diktat_lokal = data.diktat_lokal === true;
    const diktat_verfuegbar = diktat_lokal || (effective && data.diktat_verfuegbar === true);
    const capabilities = {
      freeText:effective && data.capabilities?.freeText === true,
      mailDraft:effective && data.capabilities?.freeText === true && data.capabilities?.mailDraft === true,
      mailAssist:effective && data.capabilities?.freeText === true && (data.capabilities?.mailAssist === true || data.capabilities?.mailDraft === true),
      appointmentDraft:effective && data.capabilities?.appointmentDraft === true,
      ...(effective && data.capabilities?.freeText === true && data.capabilities?.notizKorrektur === true ? { notizKorrektur:true, ...(data.capabilities?.notizGliedern === true ? { notizGliedern:true } : {}) } : {})
    };
    const config = { ...offline(), mode,effective,operatorReady:data.operatorReady === true,ownerActive:data.ownerActive === true,
      neuzustimmungErforderlich:data.neuzustimmungErforderlich === true,
      mailReady:data.mailReady === true || (employee && capabilities.appointmentDraft),freeText:capabilities.freeText,capabilities,
      diktat_verfuegbar, diktat_lokal, diktat_lokal_eingebaut: data.diktat_lokal_eingebaut === true,
      aufgaben: Array.isArray(data.aufgaben) ? data.aufgaben.filter(a => a && /^[a-z]{2,20}$/.test(a.id) && typeof a.label === 'string').slice(0, 10).map(a => ({ id: a.id, label: a.label.slice(0, 80), gesperrt: a.gesperrt === true })) : [],
      anbieter: data.anbieter && typeof data.anbieter.name === 'string' ? { name: data.anbieter.name.slice(0, 60), region: typeof data.anbieter.region === 'string' ? data.anbieter.region.slice(0, 40) : null, euRegion: data.anbieter.euRegion === true, eigener: data.anbieter.eigener === true } : null,
      informationVersion:typeof data.optIn?.informationVersion === 'string' ? data.optIn.informationVersion : null,
      decidedAt:typeof data.optIn?.decidedAt === 'string' && Number.isFinite(Date.parse(data.optIn.decidedAt)) ? data.optIn.decidedAt : null };
    [config.disabledReason, config.disabledReasonText] = mailDisabledReason(config, employee);
    return config;
  } catch { return offline(); }
}
export async function isKiEffectivelyEnabled(deps = {}) { return (await getKiConfig(deps)).effective === true; }
export async function isKiMailEnabled(deps = {}) { return (await getKiConfig(deps)).capabilities.mailDraft === true; }

export async function updateOwnerOptIn(options, deps = {}) {
  if (!options || Object.keys(options).some(k => !['enabled','informationVersion'].includes(k)) || typeof options.enabled !== 'boolean')
    throw fail('KI_CONFIG_INVALID','Ungültige KI-Einstellung.');
  if (deps.isOwner?.() === false) throw fail('KI_OWNER_REQUIRED','Nur der Praxisinhaber darf die KI-Freischaltung verwalten.',403);
  const informationVersion = options.informationVersion ?? CURRENT_EINWILLIGUNG_VERSION;
  if (informationVersion !== CURRENT_EINWILLIGUNG_VERSION) throw fail('KI_CONFIG_INVALID','Bitte aktuelle Information zur KI-Nutzung lesen.');
  const token = await deps.getToken?.();
  if (typeof token !== 'string' || !token) throw fail('KI_AUTH_REQUIRED','Keine gültige Sitzung vorhanden.',401);
  let res,data;
  try {
    res = await (deps.fetchImpl || globalThis.fetch)(`${deps.apiBase || DEFAULT_AI_BASE}/_config`, {method:'PATCH',headers:{'Content-Type':'application/json',Authorization:`Bearer ${token}`},
      body:JSON.stringify({enabled:options.enabled,informationVersion})});
    data = await res.json();
  } catch { throw fail('KI_CONFIG_SAVE_FAILED','KI-Einstellung konnte nicht gespeichert werden.',503); }
  if (!res.ok || data.success !== true) throw fail('KI_CONFIG_SAVE_FAILED','KI-Einstellung konnte nicht gespeichert werden.',res.status || 503);
  return data;
}

/**
 * KI-Aufgaben ein-/ausschalten (nur Inhaber, Phase 7b). Server prüft Rolle und feste Gruppen.
 * @param {string[]} gesperrt @param {{ apiBase?: string, getToken?: () => Promise<string|null|undefined>, fetchImpl?: typeof fetch, isOwner?: () => boolean }} [deps]
 */
export async function setzeKiAufgaben(gesperrt, deps = {}) {
  if (!Array.isArray(gesperrt) || gesperrt.some(g => typeof g !== 'string')) throw fail('KI_CONFIG_INVALID','Ungültige Aufgabenliste.');
  if (deps.isOwner?.() === false) throw fail('KI_OWNER_REQUIRED','Nur der Praxisinhaber darf KI-Aufgaben ein- oder ausschalten.',403);
  const token = await deps.getToken?.();
  if (typeof token !== 'string' || !token) throw fail('KI_AUTH_REQUIRED','Keine gültige Sitzung vorhanden.',401);
  let res,data;
  try {
    res = await (deps.fetchImpl || globalThis.fetch)(`${deps.apiBase || DEFAULT_AI_BASE}/_aufgaben`, {method:'PATCH',headers:{'Content-Type':'application/json',Authorization:`Bearer ${token}`},body:JSON.stringify({gesperrt})});
    data = await res.json();
  } catch { throw fail('KI_CONFIG_SAVE_FAILED','KI-Aufgaben konnten nicht gespeichert werden.',503); }
  if (!res.ok || data.success !== true) throw fail('KI_CONFIG_SAVE_FAILED', typeof data?.error === 'string' ? data.error.slice(0, 160) : 'KI-Aufgaben konnten nicht gespeichert werden.', res.status || 503);
  return data;
}

/** Verständliche Meldung zum Verbindungstest (Konsey 24.11.2026, Option D). @param {string} code */
export function verbindungstestText(code) {
  /** @type {Record<string, string>} */
  const T = {
    AI_MODE_AUS: 'Die KI ist auf diesem Server ausgeschaltet.',
    NUR_DIREKT: 'Der Test ist nur für einen eigenen bzw. direkt eingerichteten Zugang vorgesehen.',
    AI_HOST_NOT_ALLOWED: 'Die eingetragene Adresse ist nicht erlaubt — Admin-Konfiguration prüfen.',
    AI_INVALID_REGION: 'Region fehlt oder liegt nicht in der EU — Admin-Konfiguration prüfen.',
    AI_NOT_ACTIVATED: 'Der Betreiber hat die KI noch nicht freigegeben.',
    AI_HTTP_401: 'Der Schlüssel wurde abgelehnt.', AI_HTTP_403: 'Der Schlüssel wurde abgelehnt.',
    AI_HTTP_404: 'Das Modell bzw. Deployment wurde nicht gefunden.',
  };
  return T[code] || 'Die Verbindung konnte nicht hergestellt werden.';
}

/** POST /_verbindungstest — nur ok/Code, nie Text des Anbieters. @param {{ apiBase?: string, getToken?: () => Promise<string|null|undefined>, fetchImpl?: typeof fetch }} [deps] */
export async function testeKiVerbindung(deps = {}) {
  const token = await deps.getToken?.();
  if (typeof token !== 'string' || !token) return { ok: false, code: 'KI_AUTH_REQUIRED' };
  try {
    const res = await (deps.fetchImpl || globalThis.fetch)(`${deps.apiBase || DEFAULT_AI_BASE}/_verbindungstest`, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }, body: '{}' });
    const data = await res.json();
    if (data?.success === true && data.ok === true) return { ok: true };
    return { ok: false, code: typeof data?.code === 'string' ? data.code.slice(0, 60) : 'AI_VERBINDUNG_FEHLGESCHLAGEN' };
  } catch { return { ok: false, code: 'AI_VERBINDUNG_FEHLGESCHLAGEN' }; }
}

export function validateKiChallenge(value, now = Date.now()) {
  if (!value || typeof value !== 'object' || typeof value.challengeId !== 'string' || ! /^[a-f0-9]{64}\.\d{13}$/.test(value.challengeId) || Number(value.challengeId.split('.')[1]) !== value.expiresAt ||
      !Number.isSafeInteger(value.expiresAt) || value.expiresAt <= now || value.expiresAt > now + 300000 ||
      !Array.isArray(value.candidates) || value.candidates.length < 1 || value.candidates.length > 5) return false;
  const seen = new Set();
  return value.candidates.every(c => c && typeof c.id === 'string' && /^[A-Za-z0-9_-]{1,80}$/.test(c.id) && !seen.has(c.id) &&
    (seen.add(c.id),true) && typeof c.text === 'string' && c.text.length > 0 && c.text.length <= 200 && typeof c.type === 'string' && /^[A-Z_]{1,30}$/.test(c.type));
}
function validateChoices(challenge, choices) {
  if (!Array.isArray(choices) || choices.length !== challenge.candidates.length) return false;
  const ids = new Set(challenge.candidates.map(c=>c.id));
  return choices.every(c => c && Object.keys(c).length === 2 && ids.delete(c.id) && ['maskieren','kein_name'].includes(c.action)) && ids.size === 0;
}

/** Tracks event edits (including edit then undo) and programmatic source changes. */
export function createKiSourceGuard(elements = [], getValue = () => elements.map(el => el?.value)) {
  const initial = JSON.stringify(getValue());
  let edited = false;
  const mark = () => { edited = true; };
  for (const el of elements) { el?.addEventListener('input',mark);el?.addEventListener('change',mark); }
  return { isSourceEdited:()=>edited || JSON.stringify(getValue()) !== initial,
    dispose:()=>{for(const el of elements) {el?.removeEventListener('input',mark);el?.removeEventListener('change',mark);}} };
}

export function validateKiVorschau(value, now = Date.now()) {
  if (!value || typeof value !== 'object') return false;
  if (typeof value.kennung !== 'string' || !/^[0-9a-f]{64}\.[1-9][0-9]{0,15}\.[0-9a-f]{32}$/.test(value.kennung)) return false;
  // +60 s Puffer gegen harmlose Browser-/Server-Uhrabweichung (Server bleibt allein maßgeblich).
  if (typeof value.expiresAt !== 'number' || !Number.isSafeInteger(value.expiresAt) || value.expiresAt <= now - 30000 || value.expiresAt > now + 360000) return false;
  if (Number(value.kennung.split('.')[1]) !== value.expiresAt) return false;
  if (!Array.isArray(value.nachrichten) || value.nachrichten.length < 1 || value.nachrichten.length > 20) return false;
  if (!value.nachrichten.every(m => m && typeof m === 'object' && ['system','user','assistant'].includes(m.role) && typeof m.content === 'string' && m.content.length <= 100000)) return false;
  if (!value.anbieter || typeof value.anbieter !== 'object' || typeof value.anbieter.name !== 'string' || !['direkt','jeton'].includes(value.anbieter.modus)) return false;
  if (typeof value.hinweis !== 'string' || value.hinweis.length < 1 || value.hinweis.length > 600) return false;
  return true;
}

export async function requestKiTask(task, payload, deps = {}) {
  if (!TASKS.has(task)) throw fail('KI_TASK_INVALID','Unbekannte KI-Aktion.');
  if (!payload || typeof payload !== 'object' || Array.isArray(payload) || Object.keys(payload).some(k=>['tenantId','tenant_id','ki_confirmation','ki_vorschau'].includes(k)))
    throw fail('KI_PAYLOAD_INVALID','Ungültige KI-Eingabe.');
  const snapshot = JSON.parse(JSON.stringify(payload));
  const fingerprint = JSON.stringify(payload);
  const edited = () => deps.isSourceEdited?.() === true || JSON.stringify(payload) !== fingerprint;
  const cfg = await (deps.getKiConfig || getKiConfig)(deps);
  if (cfg.effective !== true || !['direkt','jeton'].includes(cfg.mode)) throw fail('AI_MODE_AUS','KI-Unterstützung ist deaktiviert. Manuelle Funktionen bleiben verfügbar.',503);
  if (task === 'mail-assist' && !(cfg.capabilities?.freeText === true && (cfg.capabilities?.mailAssist === true || cfg.capabilities?.mailDraft === true)))
    throw fail('AI_MAIL_NOT_READY','E-Mail-Assistent ist derzeit deaktiviert.',503);
  if (MAIL.has(task) && task !== 'mail-assist' && !(cfg.capabilities?.freeText === true && cfg.capabilities?.mailDraft === true))
    throw fail('AI_MAIL_NOT_READY','E-Mail-Assistent ist derzeit deaktiviert.',503);
  if (task === 'notiz-korrektur' && cfg.capabilities?.notizKorrektur !== true)
    throw fail('AI_NICHT_FREIGESCHALTET','Die Überarbeitung von Notizen ist für diese Praxis nicht freigeschaltet.',503);
  if (task === 'appointment-confirm-draft' && !(cfg.capabilities?.appointmentDraft === true && cfg.mailReady === true))
    throw fail('AI_MAIL_NOT_READY','Termin-E-Mail-Assistent ist derzeit deaktiviert.',503);
  const fetchImpl = deps.fetchImpl || globalThis.fetch;
  const post = async body => {
    const token = await deps.getToken?.();
    if (typeof token !== 'string' || !token) throw fail('KI_AUTH_REQUIRED','Keine gültige Sitzung vorhanden.',401);
    if (edited()) throw fail('KI_SOURCE_EDITED','Eingabe wurde geändert. Bitte Aktion neu starten.');
    return fetchImpl(`${deps.apiBase || DEFAULT_AI_BASE}/${task}`, {method:'POST',headers:{'Content-Type':'application/json',Authorization:`Bearer ${token}`},body:JSON.stringify(body)});
  };
  const decode = async res => {try {return await res.json();} catch {return {};}};
  const success = (res,data) => {
    if (!res.ok || data.success !== true) {
      if (res.status === 403 && data.code === 'KI_REST_BLOCKIERT') {
        throw fail('KI_REST_BLOCKIERT','Sensible Angaben konnten nicht vollständig maskiert werden — Vorgang blockiert. Bitte manuell formulieren.',403);
      }
      if (res.status === 429) {
        throw fail('AI_RATE_LIMIT_EXCEEDED','Zu viele KI-Anfragen in kurzer Zeit. Bitte einen Moment warten.',429);
      }
      throw fail('KI_TASK_FAILED','KI-Verarbeitung fehlgeschlagen. Bitte manuell fortfahren.',res.status || 503);
    }
    return data;
  };
  let res;
  try {res = await post(snapshot);} catch (err) {if (err.kiClientError === true) throw err;throw fail('KI_NETWORK_ERROR','KI-Dienst derzeit nicht erreichbar.',503);}
  let data = await decode(res);
  // Einmal wiederholen, wenn die Modellantwort das Schema verfehlt (nur für Nicht-Vorschau-Schritt 1 ohne verbrauchte Einmal-Kennung).
  if (res.status === 502 && data.code === 'KI_ANTWORT_UNGUELTIG') {
    try {res = await post(snapshot);} catch (err) {if (err.kiClientError === true) throw err;throw fail('KI_NETWORK_ERROR','KI-Dienst derzeit nicht erreichbar.',503);}
    data = await decode(res);
  }
  if (res.ok) return success(res,data);

  // Teil B1/B3: Serverseitige Pflichtvorschau (409 KI_VORSCHAU_ERFORDERLICH) inkl. Nachschwärzungs-Schleife
  if (res.status === 409 && data.code === 'KI_VORSCHAU_ERFORDERLICH') {
    const zeigeVorschau = typeof deps.zeigeKiVorschauDialog === 'function' ? deps.zeigeKiVorschauDialog : zeigeKiVorschauDialog;
    let aktuell = data.vorschau;
    let gezeigt = '';
    // Nur das eigene Fenster schließen, nie die Vorschau eines anderen Vorgangs.
    const schliesse = () => { if (gezeigt) schliesseKiVorschauDialog(deps.document, gezeigt); };
    for (let runde = 0; runde < 8; runde++) {
      if (!validateKiVorschau(aktuell)) {
        schliesse();
        throw fail('KI_VORSCHAU_UNGUELTIG','Vorschau ist ungültig oder abgelaufen. Bitte Aktion neu starten.',409);
      }
      if (edited()) {
        schliesse();
        throw fail('KI_SOURCE_EDITED','Eingabe wurde geändert. Bitte Aktion neu starten.');
      }
      gezeigt = aktuell.kennung;
      const entscheidung = await zeigeVorschau(aktuell, { ...deps, isSourceEdited: edited });
      if (!entscheidung) {
        schliesse();
        throw Object.assign(fail('KI_VORSCHAU_ABGEBROCHEN','Vorgang abgebrochen. Es wurden keine Daten an den KI-Dienst übertragen.'), { canceled: true });
      }
      const schwaerzungen = Array.isArray(entscheidung.schwaerzungen) ? entscheidung.schwaerzungen : [];
      const naechsterBody = entscheidung.action === 'repreview'
        ? { ...snapshot, ki_vorschau: { schwaerzungen } }
        : { ...snapshot, ki_vorschau: { kennung: entscheidung.kennung, ...(schwaerzungen.length ? { schwaerzungen } : {}) } };

      if (entscheidung.action === 'confirm') { try { deps.onKiGesendet?.(); } catch {} }
      try { res = await post(naechsterBody); } catch (err) {
        schliesse();
        if (err.kiClientError === true) throw err;
        throw fail('KI_NETWORK_ERROR','KI-Dienst derzeit nicht erreichbar.',503);
      }
      data = await decode(res);
      if (res.ok) {
        if (data.success === true) zeigeKiVorschauErfolg(deps.document, gezeigt);
        else schliesse();
        return success(res, data);
      }
      if (res.status === 409 && data.code === 'KI_VORSCHAU_ERFORDERLICH' && data.vorschau) {
        aktuell = data.vorschau;
        continue;
      }
      schliesse();
      return success(res, data);
    }
    schliesse();
    throw fail('KI_RETRY_LIMIT','Vorschau konnte nicht bestätigt werden. Bitte Aktion neu starten.',409);
  }

  if (res.status !== 409 || data.code !== 'KI_RUECKFRAGE') return success(res,data);
  const challenge = data.challenge || data;
  if (!validateKiChallenge(challenge)) throw fail('KI_CHALLENGE_INVALID','Rückfrage ist ungültig oder abgelaufen.');
  if (edited()) throw fail('KI_SOURCE_EDITED','Eingabe wurde geändert. Bitte Aktion neu starten.');
  if (typeof deps.zeigeKiRueckfrageDialog !== 'function') throw fail('KI_RUECKFRAGE_HANDLER_MISSING','Rückfrage kann derzeit nicht angezeigt werden.',409);
  const decision = await deps.zeigeKiRueckfrageDialog(challenge,{...deps,isSourceEdited:edited});
  if (!decision) throw Object.assign(fail('KI_RUECKFRAGE_ABGEBROCHEN','Rückfrage abgebrochen. Kein weiterer KI-Aufruf.'),{canceled:true});
  if (!validateChoices(challenge,decision.choices)) throw fail('KI_CHOICES_INVALID','Bitte vollständige Rückfrage beantworten.');
  // Fresh session retrieval may itself overlap expiry or source edits.
  const token = await deps.getToken?.();
  if (typeof token !== 'string' || !token) throw fail('KI_AUTH_REQUIRED','Keine gültige Sitzung vorhanden.',401);
  if (edited()) throw fail('KI_SOURCE_EDITED','Eingabe wurde geändert. Bitte Aktion neu starten.');
  if (!validateKiChallenge(challenge)) throw fail('KI_CHALLENGE_EXPIRED','Rückfrage ist abgelaufen. Bitte Aktion neu starten.');
  try {res = await fetchImpl(`${deps.apiBase || DEFAULT_AI_BASE}/${task}`, {method:'POST',headers:{'Content-Type':'application/json',Authorization:`Bearer ${token}`},body:JSON.stringify({...snapshot,ki_confirmation:{challengeId:challenge.challengeId,choices:decision.choices}})});}
  catch {throw fail('KI_NETWORK_ERROR','KI-Dienst derzeit nicht erreichbar.',503);}
  if (res.status === 409) throw fail('KI_RETRY_LIMIT','Rückfrage konnte nicht bestätigt werden.',409);
  return success(res,await decode(res));
}

export async function runMailDraftInUi({task='b2c-draft',intent,contacts=[],ownerInfo={},containerId='aiMessages',aiAddMsg,openComposeModal},deps={}) {
  aiAddMsg?.(intent,'user',containerId);
  const msgs = globalThis.document?.getElementById(containerId);
  const loading = msgs ? document.createElement('div') : null;
  if (loading) {loading.className='msg-bubble ai';loading.textContent='KI bereitet E-Mail vor…';msgs.appendChild(loading);}
  try {
    const result=await requestKiTask(task,{intent,contacts:contacts.slice(0,30),owner_info:ownerInfo},deps);
    if (!result.draft) throw fail('KI_TASK_FAILED','Kein E-Mail-Entwurf verfügbar.');
    aiAddMsg?.('Entwurf erstellt — bitte prüfen und manuell senden.','ai',containerId);
    try { attachDiktatToMailInputs(deps); } catch {}
    openComposeModal?.(result.draft);return result.draft;
  } catch(err) {aiAddMsg?.(err.canceled ? 'Vorgang abgebrochen.' : 'KI-Entwurf derzeit nicht verfügbar. Bitte manuell schreiben.','ai',containerId);throw err;}
  finally {loading?.remove();}
}

/** Dashboard seam: shared modal handlers and current form generation. */
export function makeKiUiDependencies(deps, sourceId, getSource = () => null) {
  const doc = deps.document || globalThis.document;
  const source = doc?.getElementById(sourceId);
  const guard = createKiSourceGuard(source ? [source] : [], () => [source?.value,getSource()]);
  return {...deps,...guard};
}
const controlRefreshes = new WeakMap();
export async function refreshKiControls(deps = {}) {
  const doc = deps.document || globalThis.document;
  const generation = doc ? (controlRefreshes.get(doc) || 0) + 1 : 0;
  if (doc) controlRefreshes.set(doc, generation);
  const ids = ['aiInput','aiSendBtn','aiVoiceBtn','b2cAiInput','b2cAiSendBtn','b2cAiVoiceBtn'];
  ids.forEach(id=>{const el=doc?.getElementById(id);if(el) el.disabled=true;});
  const cfg = await getKiConfig(deps);
  if (doc && controlRefreshes.get(doc) !== generation) return cfg;
  ids.forEach(id=>{const el=doc?.getElementById(id);if(el) {el.disabled=id.endsWith('VoiceBtn') || cfg.capabilities.mailDraft !== true;el.title=el.disabled ? cfg.disabledReasonText || 'KI-E-Mail-Assistent derzeit deaktiviert. Manuelles Schreiben bleibt verfügbar.' : '';}});
  for (const inputId of ['aiInput', 'b2cAiInput']) {
    const input = doc?.getElementById(inputId);
    if (!input?.parentElement?.parentElement) continue;
    const statusId = `${inputId}Status`;
    let status = doc.getElementById(statusId);
    if (!status) {
      status = doc.createElement('div');
      status.id = statusId;
      status.className = 'form-hint';
      status.setAttribute('role', 'status');
      status.style.cssText = 'padding:10px 16px;line-height:1.5;';
      input.parentElement.parentElement.insertBefore(status, input.parentElement);
    }
    input.setAttribute('aria-describedby', statusId);
    status.textContent = cfg.capabilities.mailDraft === true
      ? 'KI-Mail-Assistent bereit. Entwürfe werden vor dem Versand von Ihnen geprüft.'
      : `${cfg.disabledReasonText || offline().disabledReasonText} `;
    if (cfg.capabilities.mailDraft !== true) {
      const button = doc.createElement('button');
      button.type = 'button';
      button.className = 'btn-outline-sm';
      button.textContent = 'KI-Einstellungen';
      button.addEventListener('click', () => {
        if (deps.openSettings) deps.openSettings();
        else doc.querySelector('[data-panel="settings"]')?.click();
      });
      status.appendChild(button);
    }
  }
  if (cfg.capabilities.notizKorrektur) {
    try { const { haengeNotizKiAn } = await import('./notiz-ki.js?v=20261231k3'); setzeNotizHaken((feld, zielSchluessel) => haengeNotizKiAn(feld, { ...deps, zielSchluessel, darfGliedern: cfg.capabilities.notizGliedern === true })); } catch { setzeNotizHaken(null); }
  } else setzeNotizHaken(null);
  const diktat = { ...deps, diktat_verfuegbar: cfg.diktat_verfuegbar, diktat_lokal: cfg.diktat_lokal };
  try { attachDiktatToMailInputs(diktat); setzeDiktatLokal(diktat); } catch {}
  return cfg;
}
