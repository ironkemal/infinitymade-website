// Praxura Cockpit — Dynamischer Onboarding-Baum & Gate-Validator (5C)
// Rein funktionales Modul (keine DOM-/Netzwerk-Abhängigkeiten)

export const SETUP_VARIANTS = ['kutu_cloud', 'kutu_fiziksel', 'kutu_kendi_pc', 'saas'];

export const STEP_STATUSES = ['offen', 'aktiv', 'erledigt', 'uebersprungen'];

const COMMON_START = [
  {
    id: 'erstgespraech',
    titleKey: 'ob.step.erstgespraech.title',
    descKey: 'ob.step.erstgespraech.desc',
    gateFields: [
      { key: 'meeting_date', target: 'step', labelKey: 'ob.field.meetingDate', type: 'date', required: true },
    ],
  },
  {
    id: 'test_konto',
    titleKey: 'ob.step.test_konto.title',
    descKey: 'ob.step.test_konto.desc',
    optional: true,
    infoField: 'trial_ends_at',
    gateFields: [],
  },
  {
    id: 'abschluss_zahlung',
    titleKey: 'ob.step.abschluss_zahlung.title',
    descKey: 'ob.step.abschluss_zahlung.desc',
    gateFields: [
      { key: 'billing_start_date', target: 'customer', labelKey: 'ob.field.billingStartDate', type: 'date', required: true },
    ],
  },
  {
    id: 'avv_vertrag',
    titleKey: 'ob.step.avv_vertrag.title',
    descKey: 'ob.step.avv_vertrag.desc',
    gateFields: [
      { key: 'avv_signed', target: 'customer', labelKey: 'ob.field.avvSigned', type: 'checkbox', required: true },
      { key: 'avv_signed_at', target: 'customer', labelKey: 'ob.field.avvSignedAt', type: 'date', required: true },
    ],
  },
];

const STEP_KUTU_KURULUM = {
  id: 'kutu_kurulum',
  titleKey: 'ob.step.kutu_kurulum.title',
  descKey: 'ob.step.kutu_kurulum.desc',
  gateFields: [
    { key: 'box_name', target: 'customer', labelKey: 'ob.field.boxName', type: 'text', required: true },
    { key: 'health_ok', target: 'step', labelKey: 'ob.field.healthOk', type: 'checkbox', required: true },
  ],
};

const STEP_UEBERGABE = {
  id: 'uebergabe_schulung',
  titleKey: 'ob.step.uebergabe_schulung.title',
  descKey: 'ob.step.uebergabe_schulung.desc',
  gateFields: [
    { key: 'training_date', target: 'step', labelKey: 'ob.field.trainingDate', type: 'date', required: true },
    { key: 'vertrag_uebergabe_am', target: 'customer', labelKey: 'ob.field.vertragUebergabe', type: 'date', required: true },
  ],
};

const VARIANT_MIDDLE = {
  kutu_cloud: [
    {
      id: 'cloud_server',
      titleKey: 'ob.step.cloud_server.title',
      descKey: 'ob.step.cloud_server.desc',
      gateFields: [
        { key: 'provider', target: 'infra', labelKey: 'ob.field.provider', type: 'text', required: true },
        { key: 'host_or_ip', target: 'infra', labelKey: 'ob.field.hostOrIp', type: 'text', required: true },
        { key: 'ssh_user', target: 'infra', labelKey: 'ob.field.sshUser', type: 'text', required: true },
        { key: 'vault_ref', target: 'infra', labelKey: 'ob.field.vaultRef', type: 'text', required: true },
      ],
    },
    STEP_KUTU_KURULUM,
  ],
  kutu_fiziksel: [
    {
      id: 'hardware_versand',
      titleKey: 'ob.step.hardware_versand.title',
      descKey: 'ob.step.hardware_versand.desc',
      gateFields: [
        { key: 'hardware_serial', target: 'infra', labelKey: 'ob.field.hardwareSerial', type: 'text', required: true },
        { key: 'tracking_no', target: 'infra', labelKey: 'ob.field.trackingNo', type: 'text', required: true },
        { key: 'vault_ref', target: 'infra', labelKey: 'ob.field.vaultRef', type: 'text', required: true },
      ],
    },
    STEP_KUTU_KURULUM,
  ],
  kutu_kendi_pc: [
    {
      id: 'hardware_check',
      titleKey: 'ob.step.hardware_check.title',
      descKey: 'ob.step.hardware_check.desc',
      gateFields: [
        { key: 'os_info', target: 'infra', labelKey: 'ob.field.osInfo', type: 'text', required: true },
        { key: 'remote_tool_ref', target: 'infra', labelKey: 'ob.field.remoteToolRef', type: 'text', required: true },
        { key: 'vault_ref', target: 'infra', labelKey: 'ob.field.vaultRef', type: 'text', required: true },
      ],
    },
    STEP_KUTU_KURULUM,
  ],
  saas: [
    {
      id: 'praxis_setup',
      titleKey: 'ob.step.praxis_setup.title',
      descKey: 'ob.step.praxis_setup.desc',
      gateFields: [
        { key: 'ik_ok', target: 'step', labelKey: 'ob.field.ikOk', type: 'checkbox', required: true },
        { key: 'itsg_ok', target: 'step', labelKey: 'ob.field.itsgOk', type: 'checkbox', required: true },
        { key: 'test302_ok', target: 'step', labelKey: 'ob.field.test302Ok', type: 'checkbox', required: true },
      ],
    },
  ],
};

/**
 * Bestimmt die aktive Setup-Variante eines Kunden.
 * @param {object|null|undefined} customer
 * @returns {'kutu_cloud'|'kutu_fiziksel'|'kutu_kendi_pc'|'saas'}
 */
export function resolveSetupVariant(customer) {
  const v = customer?.setup_variant;
  if (SETUP_VARIANTS.includes(v)) return v;
  const mode = customer?.deployment_mode;
  if (mode === 'box' || mode === 'hybrid') return 'kutu_cloud';
  return 'saas';
}

/**
 * Liefert die geordneten Onboarding-Schritte für eine Setup-Variante.
 * @param {string} variant
 * @returns {Array<{id: string, titleKey: string, descKey: string, optional?: boolean, infoField?: string, gateFields: Array}>}
 */
export function getStepsForVariant(variant) {
  const key = SETUP_VARIANTS.includes(variant) ? variant : 'saas';
  const middle = VARIANT_MIDDLE[key] || [];
  return [...COMMON_START, ...middle, STEP_UEBERGABE].map((s) => ({
    ...s,
    gateFields: (s.gateFields || []).map((f) => ({ ...f })),
  }));
}

/**
 * Liest den Wert eines Gate-Feldes aus customer / customer.infra / stepState.
 * @param {object} field
 * @param {object|null|undefined} customer
 * @param {object|null|undefined} stepState
 */
export function readGateFieldValue(field, customer, stepState) {
  if (!field) return undefined;
  if (field.target === 'customer') {
    return customer?.[field.key];
  }
  if (field.target === 'infra') {
    const infra = (customer?.infra_meta && typeof customer.infra_meta === 'object')
      ? customer.infra_meta
      : (customer?.infra && typeof customer.infra === 'object' ? customer.infra : {});
    return infra?.[field.key];
  }
  if (field.target === 'step') {
    return stepState?.data?.[field.key] ?? stepState?.[field.key];
  }
  return undefined;
}

/**
 * Prüft streng alle Pflichtfelder eines Schritts vor Statuswechsel auf "erledigt".
 * @param {object} step
 * @param {object|null|undefined} customer
 * @param {object|null|undefined} stepState
 * @returns {{ ok: boolean, missing: Array<{ key: string, labelKey: string, target: string }> }}
 */
export function validateStepGate(step, customer, stepState) {
  const fields = Array.isArray(step?.gateFields) ? step.gateFields : [];
  const missing = [];

  for (const field of fields) {
    if (field.required === false) continue;
    const val = readGateFieldValue(field, customer, stepState);
    const ok = field.type === 'checkbox'
      ? val === true
      : typeof val === 'string'
        ? val.trim().length > 0
        : Boolean(val);

    if (!ok) {
      missing.push({
        key: field.key,
        labelKey: field.labelKey,
        target: field.target,
      });
    }
  }

  return { ok: missing.length === 0, missing };
}

/**
 * Berechnet den Fortschritt über den aktuellen Onboarding-Baum eines Kunden.
 * @param {object|null|undefined} customer
 * @returns {{ done: number, total: number, pct: number, nextStep: object|null }}
 */
export function computeFlowProgress(customer) {
  const variant = resolveSetupVariant(customer);
  const steps = getStepsForVariant(variant);
  const flow = customer?.onboarding_flow && typeof customer.onboarding_flow === 'object'
    ? customer.onboarding_flow
    : {};

  let done = 0;
  let nextStep = null;

  for (const step of steps) {
    const st = flow[step.id]?.status || 'offen';
    const isFinished = st === 'erledigt' || (step.optional && st === 'uebersprungen');
    if (isFinished) {
      done += 1;
    } else if (!nextStep) {
      nextStep = step;
    }
  }

  const total = steps.length;
  const pct = total > 0 ? Math.round((done / total) * 100) : 0;
  return { done, total, pct, nextStep };
}
