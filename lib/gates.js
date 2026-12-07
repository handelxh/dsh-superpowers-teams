/**
 * Gate validation for the lightweight pipeline.
 *
 * Pure functions: the caller supplies the current state and a file inspector,
 * which keeps the rules testable without touching the real workspace.
 */

import { GATE_SLOTS, STAGES } from './roles.js';

export const GATE_ORDER = [
  'requirements',
  'recon',
  'options',
  'design',
  'plan',
  'implement',
  'integration',
];

/**
 * Required evidence slots for a gate. The options gate only insists on a second
 * fan-out artifact when the `optionist-b` role is enabled in the run's roster.
 */
export function requiredSlots(gate, state) {
  const base = GATE_SLOTS[gate] ?? [];
  if (gate !== 'options') return base;
  const roles = Array.isArray(state?.roles) ? state.roles : [];
  const secondOpinion = roles.some(
    (role) => role && role.name === 'optionist-b' && role.enabled !== false,
  );
  return secondOpinion ? base : base.filter((slot) => slot !== 'option-b');
}

export function nextStage(gate, state) {
  // Brainstorm-only runs end after the plan gate instead of walking into code.
  if (state?.mode === 'brainstorm' && gate === 'plan') return 'done';
  const index = GATE_ORDER.indexOf(gate);
  if (index < 0) return undefined;
  return GATE_ORDER[index + 1] ?? 'done';
}

/** Artifact slots that must never be treated as pipeline evidence files. */
function isEvidenceSlot(slot) {
  return !slot.startsWith('member:');
}

/**
 * @param {object} input
 * @param {string} input.gate
 * @param {object} input.state
 * @param {boolean} [input.userConfirmed]
 * @param {(path: string) => {exists: boolean, size: number, text?: string}} input.inspect
 * @returns {{ok: boolean, problems: string[], next?: string}}
 */
export function checkGate(input) {
  const { gate, state, userConfirmed, note, inspect } = input;
  const problems = [];

  if (!GATE_ORDER.includes(gate)) {
    return { ok: false, problems: [`unknown gate "${gate}"; expected one of ${GATE_ORDER.join(', ')}`] };
  }
  if (state?.stage !== gate) {
    return {
      ok: false,
      problems: [`gate "${gate}" is not the current stage; current stage is "${state?.stage ?? 'none'}"`],
    };
  }

  const slots = requiredSlots(gate, state);
  const artifacts = state?.artifacts ?? {};
  for (const slot of slots) {
    const record = artifacts[slot];
    if (!record || typeof record.path !== 'string' || record.path === '') {
      problems.push(`missing artifact slot "${slot}" (record one with pipeline_artifact)`);
      continue;
    }
    if (!isEvidenceSlot(slot)) continue;
    const info = inspect(record.path);
    if (!info.exists) problems.push(`artifact "${slot}" points to a missing file: ${record.path}`);
    else if (info.size === 0) problems.push(`artifact "${slot}" is empty: ${record.path}`);
    else if ((gate === 'implement' || gate === 'integration') && typeof info.text === 'string') {
      if (gate === 'implement' && !/VERDICT:\s*pass/i.test(info.text)) {
        problems.push(`review artifact "${record.path}" has no "VERDICT: pass" line`);
      }
      if (gate === 'implement' && /VERDICT:\s*needs_revision/i.test(info.text)) {
        problems.push(`review artifact "${record.path}" still records needs_revision`);
      }
    }
  }

  if (gate === 'requirements' && userConfirmed !== true) {
    problems.push(
      'requirements gate requires userConfirmed: true after the user confirms the requirement spec',
    );
  }
  if (gate === 'requirements' && String(note ?? '').trim().length < 8) {
    problems.push(
      'requirements gate requires note: the user\'s confirmation sentence (at least 8 characters)',
    );
  }
  if (gate === 'design' && userConfirmed !== true) {
    problems.push('design gate requires userConfirmed: true after the user approves the design doc');
  }

  if (problems.length > 0) return { ok: false, problems };
  return { ok: true, problems: [], next: nextStage(gate, state) };
}

/** Human-readable summary of what a gate still needs. */
export function describeGate(gate, state) {
  if (gate === 'plan' && state?.mode === 'brainstorm') {
    return 'gate "plan" requires artifacts: plan (brainstorm mode finishes right after this gate)';
  }
  const slots = requiredSlots(gate, state);
  const base = `gate "${gate}" requires artifacts: ${slots.join(', ')}`;
  if (gate === 'requirements') return `${base}; plus userConfirmed: true and note (user quote)`;
  if (gate === 'design') return `${base}; plus userConfirmed: true`;
  if (gate === 'implement') return `${base}; the review artifact must contain "VERDICT: pass"`;
  return base;
}

export function stageIndex(stage) {
  return STAGES.indexOf(stage);
}
