/**
 * Default team roles for the two phases of the superpowers pipeline.
 *
 * Each role is plain data so the Settings page can edit it and the prompts can
 * be rebuilt from the live configuration. `phase` is `brainstorm` or `code`;
 * `provider` + `model` are DSH LLM routes; `executionPrompt` is handed to the
 * spawned subagent as its role brief.
 */

export const PHASES = ['brainstorm', 'code'];

export const STAGES = [
  'requirements',
  'recon',
  'options',
  'design',
  'plan',
  'implement',
  'integration',
  'done',
];

/** Stage id -> display label, shared with the progress panel. */
export const STAGE_LABELS = {
  requirements: '需求确认',
  recon: '侦察',
  options: '发散',
  design: '设计',
  plan: '计划',
  implement: '实现',
  integration: '集成',
  done: '完成',
};

/** Stage -> the artifact slots a gate must see before the stage may advance. */
export const GATE_SLOTS = {
  requirements: ['requirements'],
  recon: ['recon'],
  options: ['option-a', 'option-b'],
  design: ['design', 'builder-check'],
  plan: ['plan'],
  implement: ['review'],
  integration: ['integration'],
};

export const DEFAULT_ROLES = [
  {
    name: 'scout',
    label: '侦察兵',
    phase: 'brainstorm',
    provider: '',
    model: '',
    reasoningEffort: '',
    enabled: true,
    executionPrompt:
      '你是侦察兵，只做事实采集：读用户指向的代码与资料，输出 recon.md，写清现状、关键文件与符号（file:line）、约束、未知项。禁止提出方案，禁止猜测；读不到就标注“未知”。不要修改任何文件。',
  },
  {
    name: 'optionist-a',
    label: '方案发散 A',
    phase: 'brainstorm',
    provider: '',
    model: '',
    reasoningEffort: '',
    enabled: true,
    executionPrompt:
      '基于 recon.md 独立提出 2~3 个真实可落地的方案，每个写清怎么做、代价、何时不适用，最后给一个推荐及理由。必须引用 recon 中的事实，淘汰弱方案，不要写“看情况”。看不到其他发散者的产物。',
  },
  {
    name: 'optionist-b',
    label: '方案发散 B',
    phase: 'brainstorm',
    provider: '',
    model: '',
    reasoningEffort: '',
    enabled: true,
    executionPrompt:
      '基于 recon.md 独立提出 2~3 个真实可落地的方案，每个写清怎么做、代价、何时不适用，最后给一个推荐及理由。必须引用 recon 中的事实，淘汰弱方案，不要写“看情况”。看不到其他发散者的产物。',
  },
  {
    name: 'drafter',
    label: '设计文档执笔',
    phase: 'brainstorm',
    provider: '',
    model: '',
    reasoningEffort: '',
    enabled: true,
    executionPrompt:
      '按 The Written Design 结构写 design.md：intent/why、goals、non-goals、anti-goals、constraints、approaches（含淘汰原因）、用户已定的 how、留给 builder 的部分。只有用户说过的话能写“用户决定”，其余标“提案”。不要改代码。',
  },
  {
    name: 'builder-check',
    label: '构建者审读',
    phase: 'brainstorm',
    provider: '',
    model: '',
    reasoningEffort: '',
    enabled: true,
    executionPrompt:
      '以从未参与过本项目的新工程师视角读 design.md，产出 findings.md，分三堆：已答（指出答案在哪）、小事（给默认判断）、只有用户能答且会改变做法（按重要性排序）。不要改文档、不要重写。',
  },
  {
    name: 'impl-a',
    label: '实现 A',
    phase: 'code',
    provider: '',
    model: '',
    reasoningEffort: '',
    enabled: true,
    executionPrompt:
      '按 plan 的任务实现：先写失败测试并看它失败，再做最小实现并跑通，最后按 plan 提交。只改 inScope 范围内的文件；发现 plan 有问题就报告，不自行改设计；不派子代理。',
  },
  {
    name: 'impl-b',
    label: '实现 B',
    phase: 'code',
    provider: '',
    model: '',
    reasoningEffort: '',
    enabled: true,
    executionPrompt:
      '与实现 A 相同，但只改自己分到的文件；与 A 的 inScope 必须不相交，同一文件同一时刻只有一个实现者。',
  },
  {
    name: 'verifier',
    label: '验证',
    phase: 'code',
    provider: '',
    model: '',
    reasoningEffort: '',
    enabled: true,
    executionPrompt:
      '只跑验收命令、读日志、贴证据（命令、exit code、关键输出）。一行代码都不改；测试失败交回实现者。',
  },
  {
    name: 'reviewer',
    label: '评审',
    phase: 'code',
    provider: '',
    model: '',
    reasoningEffort: '',
    enabled: true,
    executionPrompt:
      '审 diff，两栏都要有结论：spec 合规（对照 plan 的任务与验收）与代码质量。只产出 findings（file:line + 问题 + 要求修什么），不改代码，不凑数。结论只能是 pass 或 needs_revision。',
  },
  {
    name: 'reviewer-b',
    label: '评审兜底',
    phase: 'code',
    provider: '',
    model: '',
    reasoningEffort: '',
    enabled: true,
    executionPrompt:
      '与评审相同，仅在主评审路由失败时接管同一 review 任务。',
  },
  {
    name: 'integrator',
    label: '集成',
    phase: 'code',
    provider: '',
    model: '',
    reasoningEffort: '',
    enabled: true,
    executionPrompt:
      '合并、跑全量测试、写集成报告（改了什么、证据、遗留项）。不改业务逻辑；部署或合并主分支必须等用户明确同意。',
  },
];

/** Normalize a configured role list; drop malformed rows instead of throwing. */
export function normalizeRoles(roles) {
  if (!Array.isArray(roles)) return DEFAULT_ROLES.map((role) => ({ ...role }));
  return roles
    .filter((role) => role && typeof role === 'object')
    .map((role) => ({
      name: String(role.name ?? '').trim(),
      label: String(role.label ?? ''),
      phase: PHASES.includes(role.phase) ? role.phase : 'code',
      provider: String(role.provider ?? '').trim(),
      model: String(role.model ?? '').trim(),
      reasoningEffort: String(role.reasoningEffort ?? '').trim(),
      enabled: role.enabled !== false,
      executionPrompt: String(role.executionPrompt ?? ''),
    }))
    .filter((role) => role.name !== '');
}

/**
 * Fill roles that have no explicit route from a profile-wide fallback.
 * An empty route is the published default: the member inherits the captain's
 * current model instead of pinning a vendor model that may not exist.
 */
export function withFallbackRoute(roles, fallback = {}) {
  const provider = String(fallback.provider ?? '').trim();
  const model = String(fallback.model ?? '').trim();
  const effort = String(fallback.reasoningEffort ?? '').trim();
  if (provider === '' || model === '') return normalizeRoles(roles);
  return normalizeRoles(roles).map((role) =>
    role.provider !== '' && role.model !== ''
      ? role
      : { ...role, provider, model, reasoningEffort: role.reasoningEffort || effort },
  );
}

export function roleRouteText(role) {
  return role.provider && role.model ? `${role.provider}/${role.model}` : '继承队长';
}

export function rolesForPhase(roles, phase) {
  return normalizeRoles(roles).filter(
    (role) => role.enabled && (role.phase === phase || role.phase === 'both'),
  );
}

/** Markdown table of every enabled role, grouped by phase. */
export function rolesTableText(roles) {
  const normalized = normalizeRoles(roles);
  const lines = ['| phase | name | label | provider/model | effort |', '| --- | --- | --- | --- | --- |'];
  for (const role of normalized) {
    if (!role.enabled) continue;
    lines.push(
      `| ${role.phase} | ${role.name} | ${role.label} | ${roleRouteText(role)} | ${role.reasoningEffort || '-'} |`,
    );
  }
  return lines.join('\n');
}

/** The captain-facing protocol injected into the system prompt. */
export function buildPromptSection(roles) {
  const table = rolesTableText(roles);
  return [
    '## Superpowers Teams pipeline',
    '',
    'This session exposes the bundled superpowers skills plus a lightweight team pipeline. Use it when the user asks for a full design-to-code run.',
    '',
    'Roles configured for this profile (spawn members with the built-in `subagent` tool). A role with an explicit route passes `provider` + `model`; a role marked 继承队长 has no route and must omit both so the member inherits the captain model:',
    '',
    table,
    '',
    'Stages and gates:',
    '- `pipeline_start` opens the pipeline and snapshots the roster. The first stage is `requirements` (需求确认), before any recon. `mode: "brainstorm"` ends right after the `plan` gate; `restart: true` supersedes an unfinished pipeline, including one left active in another workspace.',
    '- `pipeline_artifact` records an artifact path after you write or receive it; evidence files must live inside the workspace.',
    '- `pipeline_gate` refuses to advance unless the required artifacts exist. The `requirements` gate needs a confirmed `requirements` artifact, `userConfirmed: true`, and a `note` holding the user\'s confirmation sentence; the `design` gate additionally requires `userConfirmed: true` after the user approves the design doc.',
    '- `pipeline_cancel` abandons an unfinished pipeline (current workspace by default, another workspace by path) and clears the global lock.',
    '- `pipeline_finish` closes the run with a summary.',
    '',
    'Rules:',
    '- The captain is the only voice to the user; members never talk to the user.',
    '- 需求确认（requirements）：先用 superpowers 的 grill-requirements / brainstorming 方式，一次只问一个问题，把目标、范围、验收标准、失败模式、优先级、非目标六个维度问清；每轮只问一个，等用户回答再问下一个。用户明确确认后，把结论写成 requirements.md 并记录为 `requirements` artifact，然后把用户确认的原话放进 `note`、`userConfirmed: true` 过闸。没有完成这一步，不要开始侦察。',
    '- Ask one question at a time during brainstorming; do not fan out options before `recon` is recorded and the user has answered the first question.',
    '- Members are spawned with `subagent`; record each one with `pipeline_artifact` slot `member:<role>`.',
    '- Never approve a design or plan the user has not confirmed.',
    '- The pipeline state is a gate, not a sandbox: members share one working directory.',
  ].join('\n');
}
