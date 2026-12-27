/**
 * dsh-superpowers-teams — host plugin.
 *
 * Registers:
 *  - the bundled superpowers skills as a lower-precedence provider;
 *  - a captain-facing prompt section with the configured role roster;
 *  - a lightweight pipeline state machine (`pipeline_*` tools) whose gates
 *    refuse to advance until the required artifacts exist on disk.
 *
 * Members are spawned by the captain with the built-in `subagent` tool; this
 * plugin never spawns or schedules agents itself.
 */

import { fileURLToPath } from 'node:url';
import { isAbsolute } from 'node:path';
import { buildPromptSection, DEFAULT_ROLES, normalizeRoles, roleRouteText, withFallbackRoute } from './lib/roles.js';
import { checkGate, describeGate, nextStage } from './lib/gates.js';
import {
  inspectFile,
  isInsideWorkspace,
  loadState,
  resolveArtifactPath,
  saveState,
  withStateLock,
} from './lib/state.js';
import { blockingPipeline, clearRegistry, loadRegistry, saveRegistry } from './lib/global.js';
import { createSkillProvider } from './lib/skills.js';
import { buildStatus, clearSnapshot, readSnapshot, writeSnapshot } from './lib/progress.js';

let Schema = null;
try {
  Schema = (await import('@deepseek-ai/schemastery')).default;
} catch {
  // The settings form needs Schemastery; the pipeline tools still work without it.
  Schema = null;
}


export const name = 'superpowers-teams';
export const inject = ['tools', 'systemPrompt'];

const roleSchema = Schema
  ? Schema.object({
      name: Schema.string().required().description('成员标识（如 scout、impl-a）'),
      label: Schema.string().default('').description('界面显示名'),
      phase: Schema.string().default('code').description('阶段：brainstorm 或 code'),
      provider: Schema.string().required().description('LLM provider，如 deepseek-official'),
      model: Schema.string().required().description('模型 id，如 deepseek-flash'),
      reasoningEffort: Schema.string().default('').description('思考强度，留空用模型默认'),
      enabled: Schema.boolean().default(true).description('是否启用该角色'),
      executionPrompt: Schema.string().default('').description('派发时交给成员的职责说明'),
    })
  : null;

export const Config =
  Schema && roleSchema
    ? Schema.object({
        roles: Schema.array(roleSchema)
          .default(DEFAULT_ROLES)
          .volatile()
          .description('团队角色表（brainstorm + code 两阶段）'),
        registerSkills: Schema.boolean().default(true).description('是否注册自带的 superpowers 技能'),
        skillProviderName: Schema.string().default('superpowers-teams').description('技能 provider 名'),
        skillDir: Schema.string().default('').description('技能目录；留空用包内 skills/'),
        defaultProvider: Schema.string().default('').description('角色未设置 provider 时的兜底 provider（留空=继承队长模型）'),
        defaultModel: Schema.string().default('').description('角色未设置 model 时的兜底 model'),
        defaultReasoningEffort: Schema.string().default('').description('兜底思考强度；角色自己的设置优先'),
        stateDir: Schema.string().default('.superpowers-teams').description('pipeline 状态目录（相对工作区，不允许 ..）'),
      }).description('Superpowers Teams 配置')
    : undefined;

const TOOL_OUTPUT = { schema: { type: 'object', additionalProperties: true } };

/** Volatile Config fields arrive as refs; read the current value either way. */
function readSetting(value) {
  return value !== null && typeof value === 'object' && typeof value.get === 'function'
    ? value.get()
    : value;
}

function textRender(_args, value) {
  return [{ type: 'text', text: JSON.stringify(value, null, 2) }];
}

function cwdOf(ctx, exec) {
  try {
    const agents = ctx.get('agents');
    const agent = exec?.agent;
    const session = agent && agents ? agents.get(agent.id) : undefined;
    const cwd = session?.session?.header?.cwd;
    if (typeof cwd === 'string' && cwd !== '') return cwd;
  } catch {
    // fall through to process cwd
  }
  return process.cwd();
}

function nowIso() {
  return new Date().toISOString();
}

function enabledRoles(roles) {
  return normalizeRoles(roles).filter((role) => role.enabled);
}

function requireState(state, cwd) {
  if (!state) {
    throw new Error(
      `no active pipeline in ${cwd}; call pipeline_start first`,
    );
  }
  return state;
}

/** Keep the state directory relative and inside the workspace. */
function safeStateDir(value) {
  const raw = String(value ?? '').trim();
  if (!raw) return '.superpowers-teams';
  if (isAbsolute(raw) || raw.split(/[\\/]/).includes('..')) return '.superpowers-teams';
  return raw;
}

function pushHistory(state, action, detail) {
  state.history = Array.isArray(state.history) ? state.history : [];
  state.history.push({ at: nowIso(), action, detail });
  state.updatedAt = nowIso();
}

function sendJson(res, status, payload) {
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
  });
  res.end(JSON.stringify(payload));
}

function readJsonBody(req, limit = 64 * 1024) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > limit) {
        reject(new Error('body too large'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      try {
        resolve(chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {});
      } catch {
        reject(new Error('invalid json'));
      }
    });
    req.on('error', reject);
  });
}

const SUBAGENT_SETTINGS_NS = 'subagent-model-selection-settings';

/**
 * Ensure every enabled role route is present in the subagent allow-list, so a
 * model picked in the role card can actually be spawned in a new session.
 */
async function syncSubagentAllowlist(settings, roles) {
  const entry = settings
    .describe({ redactSecrets: true })
    .find((item) => item.ns === SUBAGENT_SETTINGS_NS);
  if (!entry) return { added: [], skipped: 'subagent settings entry not found' };
  const current = Array.isArray(entry.value?.allowedModels) ? entry.value.allowedModels : [];
  const seen = new Set(current.map((item) => `${item?.provider ?? ''}\u0000${item?.model ?? ''}`));
  const added = [];
  for (const role of Array.isArray(roles) ? roles : []) {
    if (!role || role.enabled === false) continue;
    const provider = String(role.provider ?? '').trim();
    const model = String(role.model ?? '').trim();
    if (!provider || !model) continue;
    const key = `${provider}\u0000${model}`;
    if (seen.has(key)) continue;
    seen.add(key);
    added.push({ provider, model });
  }
  if (added.length === 0) return { added: [] };
  await settings.mutate(
    SUBAGENT_SETTINGS_NS,
    [{ op: 'set', path: ['allowedModels'], value: [...current, ...added] }],
    entry.revision,
  );
  return { added };
}

export function apply(ctx, config) {
  const resolved = {
    registerSkills: config?.registerSkills ?? true,
    skillProviderName: String(config?.skillProviderName ?? 'superpowers-teams'),
    skillDir: String(config?.skillDir ?? '').trim(),
    defaultProvider: String(config?.defaultProvider ?? '').trim(),
    defaultModel: String(config?.defaultModel ?? '').trim(),
    defaultReasoningEffort: String(config?.defaultReasoningEffort ?? '').trim(),
    stateDir: safeStateDir(config?.stateDir),
  };
  const currentRoles = () =>
    withFallbackRoute(readSetting(config?.roles) ?? DEFAULT_ROLES, {
      provider: resolved.defaultProvider,
      model: resolved.defaultModel,
      reasoningEffort: resolved.defaultReasoningEffort,
    });

  const publish = async (state) => {
    try {
      await writeSnapshot({ ...state, syncedAt: nowIso() });
    } catch (error) {
      // The sidebar snapshot is best-effort; never fail a pipeline action on it.
      ctx.logger?.warn?.(`superpowers-teams: progress snapshot write failed: ${error}`);
    }
  };

  /** Mark a pipeline as cancelled in its own workspace and drop the lock it owns. */
  const cancelAt = async (workspace, reason) => {
    const state = await loadState(workspace, resolved.stateDir).catch(() => undefined);
    if (!state) {
      const registry = await loadRegistry().catch(() => undefined);
      if (registry && registry.workspace === workspace) await clearRegistry().catch(() => undefined);
      return { cancelled: false, workspace };
    }
    if (state.stage !== 'done') {
      state.stage = 'done';
      state.cancelledAt = nowIso();
      state.cancelReason = String(reason ?? '');
      pushHistory(state, 'cancel', String(reason ?? ''));
      await saveState(workspace, state, resolved.stateDir);
      await publish(state);
    }
    const registry = await loadRegistry().catch(() => undefined);
    if (registry && registry.teamId === state.teamId) await clearRegistry().catch(() => undefined);
    return { cancelled: true, workspace, teamId: state.teamId };
  };

  // --- progress page route ------------------------------------------------
  // A plain same-origin GET works from the Web page through the authenticated
  // webserver, so the panel does not depend on the typert remote namespace.
  let progressRoute = false;
  let progressRouteError = '';
  const modelCache = new Map();
  const MODEL_CACHE_MS = 5 * 60 * 1000;
  // DSH 0.4 moved route admission into the webserver (`auth: 'required'` by
  // default) and removed connection.requestRejection(). Older hosts still
  // expose it; only consult it when present. DSH 0.4's webserver also no
  // longer filters a named route by `method`, so handlers check it themselves.
  const legacyRejection = (req) => {
    let connection;
    try {
      connection = ctx.get('connection');
    } catch {
      connection = undefined;
    }
    if (connection === undefined) return 503;
    if (typeof connection.requestRejection !== 'function') return undefined;
    try {
      return connection.requestRejection(req);
    } catch {
      return 503;
    }
  };
  const methodNotAllowed = (req, res, method) => {
    if (req.method === method) return false;
    sendJson(res, 405, { error: 'method not allowed' });
    return true;
  };
  // Routes go on the host webServer. On a cold start this plugin can load
  // before that service exists, so when ctx.get() is empty we defer through
  // ctx.inject instead of silently skipping registration forever.
  const registerRoutes = (webServer) => {
    try {
      ctx.effect(
        () =>
          webServer.register({
            kind: 'exact',
            method: 'GET',
            path: '/plugins/superpowers-teams/status',
            handler: async (req, res) => {
              if (methodNotAllowed(req, res, 'GET')) return;
              const rejection = legacyRejection(req);
              if (rejection !== undefined) {
                sendJson(res, rejection, { error: 'unauthorized' });
                return;
              }
              try {
                sendJson(res, 200, buildStatus(await readSnapshot()));
              } catch (error) {
                sendJson(res, 500, { error: String(error && error.message ? error.message : error) });
              }
            },
          }),
        'superpowers-teams: status route',
      );
      progressRoute = true;

      ctx.effect(
        () =>
          webServer.register({
            kind: 'exact',
            method: 'POST',
            path: '/plugins/superpowers-teams/roles',
            handler: async (req, res) => {
              if (methodNotAllowed(req, res, 'POST')) return;
              const rejection = legacyRejection(req);
              if (rejection !== undefined) {
                sendJson(res, rejection, { error: 'unauthorized' });
                return;
              }

              let body;
              try {
                body = await readJsonBody(req);
              } catch (error) {
                sendJson(res, 400, { error: String(error && error.message ? error.message : error) });
                return;
              }
              const ops = Array.isArray(body?.ops) ? body.ops : undefined;
              if (!ops) {
                sendJson(res, 400, { error: 'ops must be an array' });
                return;
              }

              const fields = new Set(['name', 'label', 'provider', 'model', 'reasoningEffort', 'executionPrompt', 'enabled']);
              const clean = [];
              for (const op of ops) {
                const path = op && Array.isArray(op.path) ? op.path : [];
                const index = path[1];
                if (path[0] !== 'roles' || !Number.isInteger(index) || index < 0 || index > 500) {
                  sendJson(res, 400, { error: 'invalid roles path' });
                  return;
                }
                if (op.op === 'unset' && path.length === 2) {
                  clean.push({ op: 'unset', path: ['roles', index] });
                  continue;
                }
                if (op.op === 'set' && path.length === 2) {
                  if (!op.value || typeof op.value !== 'object' || Array.isArray(op.value)) {
                    sendJson(res, 400, { error: 'invalid role value' });
                    return;
                  }
                  const value = {};
                  for (const [key, item] of Object.entries(op.value)) if (fields.has(key)) value[key] = item;
                  clean.push({ op: 'set', path: ['roles', index], value });
                  continue;
                }
                if (op.op === 'set' && path.length === 3 && fields.has(path[2])) {
                  clean.push({ op: 'set', path: ['roles', index, path[2]], value: op.value });
                  continue;
                }
                sendJson(res, 400, { error: 'invalid op' });
                return;
              }

              try {
                const settings = ctx.get('settings');
                if (!settings) throw new Error('settings service unavailable');
                const readEntry = () =>
                  settings.describe({ redactSecrets: true }).find((item) => item.ns === 'superpowers-teams');
                const entry = readEntry();
                if (!entry) throw new Error('settings entry "superpowers-teams" not found');
                await settings.mutate('superpowers-teams', clean, entry.revision);
                const after = readEntry();

                // Keep the subagent allow-list in step with the saved roles so a
                // model picked here is spawnable in new sessions without hand-editing
                // the profile patch.
                let allowlist = { added: [] };
                try {
                  allowlist = await syncSubagentAllowlist(settings, after?.value?.roles);
                } catch (error) {
                  allowlist = { added: [], error: String(error && error.message ? error.message : error) };
                }

                sendJson(res, 200, {
                  ok: true,
                  revision: after?.revision,
                  roles: after?.value?.roles,
                  allowlist,
                });
              } catch (error) {
                const code = error && error.code === 'SETTINGS_CONFLICT' ? 409 : 400;
                sendJson(res, code, {
                  error: String(error && error.message ? error.message : error),
                  revision: error && error.actual,
                });
              }
            },
          }),
        'superpowers-teams: roles route',
      );

      ctx.effect(
        () =>
          webServer.register({
            kind: 'exact',
            method: 'GET',
            path: '/plugins/superpowers-teams/models',
            handler: async (req, res) => {
              if (methodNotAllowed(req, res, 'GET')) return;
              const rejection = legacyRejection(req);
              if (rejection !== undefined) {
                sendJson(res, rejection, { error: 'unauthorized' });
                return;
              }
              let provider = '';
              let refresh = false;
              try {
                const url = new URL(req.url ?? '', 'http://127.0.0.1');
                provider = url.searchParams.get('provider') ?? '';
                refresh = url.searchParams.get('refresh') === '1';
              } catch {
                provider = '';
              }
              if (!provider) {
                sendJson(res, 400, { error: 'provider is required' });
                return;
              }
              try {
                const llm = ctx.get('llm');
                if (!llm || typeof llm.listModels !== 'function') throw new Error('llm service unavailable');
                const cached = modelCache.get(provider);
                let models;
                if (!refresh && cached && Date.now() - cached.at < MODEL_CACHE_MS) {
                  models = cached.models;
                } else {
                  models = await llm.listModels(provider);
                  modelCache.set(provider, { at: Date.now(), models });
                }
                sendJson(res, 200, {
                  ok: true,
                  provider,
                  cached: !refresh && Boolean(cached && Date.now() - cached.at < MODEL_CACHE_MS),
                  models: models.map((model) => ({
                    id: String(model.id),
                    name: String(model.name ?? model.id),
                    ...(model.context?.contextWindow ? { contextWindow: model.context.contextWindow } : {}),
                  })),
                });
              } catch (error) {
                sendJson(res, 400, {
                  error: String(error && error.message ? error.message : error),
                });
              }
            },
          }),
        'superpowers-teams: models route',
      );

      ctx.effect(
        () =>
          webServer.register({
            kind: 'exact',
            method: 'POST',
            path: '/plugins/superpowers-teams/status/clear',
            handler: async (req, res) => {
              if (methodNotAllowed(req, res, 'POST')) return;
              const rejection = legacyRejection(req);
              if (rejection !== undefined) {
                sendJson(res, rejection, { error: 'unauthorized' });
                return;
              }
              try {
                const removed = await clearSnapshot();
                sendJson(res, 200, { ok: true, removed });
              } catch (error) {
                sendJson(res, 500, { error: String(error && error.message ? error.message : error) });
              }
            },
          }),
        'superpowers-teams: status clear route',
      );
    } catch (error) {
      progressRouteError = error && error.message ? error.message : String(error);
      ctx.logger?.warn?.(`superpowers-teams: status route failed: ${error}`);
    }
  };

  const immediateWebServer = (() => {
    try {
      return ctx.get('webServer') ?? ctx.get('httpServer');
    } catch {
      return undefined;
    }
  })();
  if (immediateWebServer) {
    registerRoutes(immediateWebServer);
  } else {
    try {
      ctx.effect(
        () =>
          ctx.inject(['webServer'], (scoped) => {
            try {
              registerRoutes(scoped.webServer);
              progressRouteError = '';
            } catch (error) {
              progressRouteError = error && error.message ? error.message : String(error);
              ctx.logger?.warn?.(`superpowers-teams: deferred route registration failed: ${error}`);
            }
          }),
        'superpowers-teams: routes when webServer is ready',
      );
      progressRouteError = '等待 webServer 就绪';
    } catch (error) {
      progressRouteError = `webServer 注入失败: ${error && error.message ? error.message : String(error)}`;
    }
  }

  // --- bundled skills -----------------------------------------------------
  const skills = ctx.get('skills');
  if (skills && resolved.registerSkills) {
    const dir = resolved.skillDir || fileURLToPath(new URL('./skills/', import.meta.url));
    try {
      ctx.effect(
        () =>
          skills.registerProvider(() =>
            createSkillProvider({
              skillDir: dir,
              providerName: resolved.skillProviderName,
              rank: 560,
            }),
          ),
        'superpowers-teams: bundled skills',
      );
    } catch (error) {
      ctx.logger?.warn?.(`superpowers-teams: skill provider registration failed: ${error}`);
    }
  }

  // --- captain prompt -----------------------------------------------------
  try {
    ctx.effect(
      () =>
        ctx.systemPrompt.section({
          name: 'superpowers-teams',
          order: 118,
          text: () => buildPromptSection(currentRoles()),
        }),
      'superpowers-teams: prompt section',
    );
  } catch (error) {
    ctx.logger?.warn?.(`superpowers-teams: prompt section registration failed: ${error}`);
  }

  // --- settings page ------------------------------------------------------
  // Opt this instance into the Settings auto page so the role array is
  // editable without a custom client half.
  const settings = ctx.get('settings');
  if (settings) {
    try {
      ctx.effect(() => settings.configure({ auto: true }, ctx.fiber), 'superpowers-teams: settings page');
    } catch (error) {
      ctx.logger?.warn?.(`superpowers-teams: settings page registration failed: ${error}`);
    }
  }

  // --- pipeline tools -----------------------------------------------------
  const tools = [
    {
      name: 'pipeline_start',
      description:
        'Open a Superpowers Teams pipeline in the current workspace and snapshot the configured roles. Refuses to clobber an unfinished pipeline unless restart is true; restart also supersedes a pipeline left active in another workspace.',
      parameters: {
        type: 'object',
        properties: {
          topic: { type: 'string', description: '本次议题（一句话）' },
          mode: {
            type: 'string',
            enum: ['full', 'brainstorm'],
            description: 'full = 设计到编码全流程；brainstorm = 只做设计与计划',
          },
          restart: { type: 'boolean', description: '放弃未完成的 pipeline 并重新开始' },
        },
        required: ['topic'],
      },
      async execute(args, exec) {
        const cwd = cwdOf(ctx, exec);
        return withStateLock(cwd, async () => {
          const restart = args?.restart === true;
          const existing = await loadState(cwd, resolved.stateDir);
          if (existing && existing.stage !== 'done' && !restart) {
            throw new Error(
              `pipeline ${existing.teamId} is still at stage "${existing.stage}"; pass restart: true to abandon it`,
            );
          }
          if (existing && existing.stage !== 'done') {
            await cancelAt(cwd, `superseded by restart: ${String(args?.topic ?? '')}`);
          }
          const registry = await loadRegistry().catch(() => undefined);
          if (registry && registry.workspace !== cwd) {
            const other = await loadState(registry.workspace, resolved.stateDir).catch(() => undefined);
            const blocking = blockingPipeline(registry, {
              cwd,
              isActive: Boolean(other && other.stage !== 'done'),
            });
            if (blocking) {
              if (!restart) {
                throw new Error(
                  `another pipeline ${blocking.teamId} is active in ${blocking.workspace} (stage "${blocking.stage ?? 'unknown'}"); finish it, run pipeline_cancel, or pass restart: true to supersede it`,
                );
              }
              await cancelAt(blocking.workspace, `superseded by restart in ${cwd}`);
            }
          }
          const now = nowIso();
          const state = {
            teamId: `t-${Date.now().toString(36)}`,
            topic: String(args?.topic ?? '').trim(),
            mode: args?.mode === 'brainstorm' ? 'brainstorm' : 'full',
            stage: 'requirements',
            createdAt: now,
            updatedAt: now,
            roles: enabledRoles(currentRoles()),
            artifacts: {},
            gates: {},
            members: [],
            history: [{ at: now, action: 'start', detail: String(args?.topic ?? '') }],
          };
          if (state.topic === '') throw new Error('topic must not be empty');
          if (state.roles.length === 0) {
            throw new Error('no enabled roles configured; enable at least one role before pipeline_start');
          }
          await saveState(cwd, state, resolved.stateDir);
          await publish(state);
          await saveRegistry({
            workspace: cwd,
            teamId: state.teamId,
            stage: state.stage,
            updatedAt: now,
          }).catch(() => undefined);
          return {
            teamId: state.teamId,
            stage: state.stage,
            mode: state.mode,
            roles: state.roles.map((role) => ({
              name: role.name,
              label: role.label,
              phase: role.phase,
              route: roleRouteText(role),
              reasoningEffort: role.reasoningEffort || '',
            })),
            nextGate: 'requirements',
            gateHint: describeGate('requirements', state),
            statePath: `${cwd}/${resolved.stateDir}/state.json`.replace(/\\/g, '/'),
          };
        });
      },
    },
    {
      name: 'pipeline_cancel',
      description:
        'Cancel an unfinished pipeline (current workspace by default, or another workspace by path), mark it done with a reason, clear the global lock and refresh the progress snapshot.',
      parameters: {
        type: 'object',
        properties: {
          workspace: {
            type: 'string',
            description: '要取消的流水线所在工作区；留空=当前工作区。可写相对当前工作区的路径或绝对路径',
          },
          reason: { type: 'string', description: '取消原因（写入历史）' },
        },
      },
      async execute(args, exec) {
        const cwd = cwdOf(ctx, exec);
        const target = String(args?.workspace ?? '').trim()
          ? resolveArtifactPath(cwd, String(args.workspace).trim())
          : cwd;
        const reason = String(args?.reason ?? '').trim() || 'cancelled by captain';
        const result = await withStateLock(target, () => cancelAt(target, reason));
        return { ...result, reason };
      },
    },
    {
      name: 'pipeline_status',
      description:
        'Read the active pipeline: stage, recorded artifacts, passed gates, role roster, and what the current gate still needs.',
      parameters: { type: 'object', properties: {} },
      async execute(_args, exec) {
        const cwd = cwdOf(ctx, exec);
        const state = await loadState(cwd, resolved.stateDir);
        if (!state) return { active: false, cwd };
        return {
          active: state.stage !== 'done',
          teamId: state.teamId,
          topic: state.topic,
          mode: state.mode,
          stage: state.stage,
          gatesPassed: Object.keys(state.gates ?? {}),
          artifacts: Object.entries(state.artifacts ?? {}).map(([slot, record]) => ({
            slot,
            path: record.path,
            bytes: record.bytes,
          })),
          members: state.members ?? [],
          currentGate: state.stage === 'done' ? null : state.stage,
          gateHint: state.stage === 'done' ? 'pipeline finished' : describeGate(state.stage, state),
          roles: Array.isArray(state.roles) ? state.roles : [],
          rosterDrift: (() => {
            const snapshotRoute = (role) => `${role.name}:${roleRouteText(role)}`;
            const current = enabledRoles(currentRoles()).map(snapshotRoute).sort().join('|');
            const snapshotted = (Array.isArray(state.roles) ? state.roles : [])
              .filter((role) => role && role.enabled !== false)
              .map(snapshotRoute)
              .sort()
              .join('|');
            return current !== snapshotted;
          })(),
        };
      },
    },
    {
      name: 'pipeline_settings',
      description:
        'Inspect how this plugin appears in Settings (auto-generated form, role count, editable fields) and how the bundled skills show up in the live catalog.',
      parameters: {
        type: 'object',
        properties: {
          probe: {
            type: 'string',
            description: '可选只读自检：models = 读取 antigravity-acp 的实时模型目录',
          },
        },
      },
      async execute(args) {
        const settings = ctx.get('settings');
        let settingsReport = { available: false };
        if (settings) {
          try {
            const descriptors = settings.describe();
            const entry = descriptors.find((item) => String(item.ns).includes('superpowers-teams'));
            const selection = descriptors.find((item) => String(item.ns).includes('subagent-model-selection-settings'));
            const allowedModels = selection && selection.value && Array.isArray(selection.value.allowedModels)
              ? selection.value.allowedModels
              : [];
            settingsReport = entry
              ? {
                  available: true,
                  found: true,
                  ns: String(entry.ns),
                  autoGenerate: entry.autoGenerate === true,
                  fields: Object.keys(entry.schema?.dict ?? entry.schema?.properties ?? {}),
                  roleCount: Array.isArray(entry.value?.roles) ? entry.value.roles.length : 0,
                  revision: entry.revision,
                  allowedModels,
                }
              : {
                  available: true,
                  found: false,
                  count: descriptors.length,
                  autoGenerate: descriptors.filter((item) => item.autoGenerate === true).length,
                  namespaces: descriptors.map((item) => String(item.ns)).slice(0, 40),
                };
          } catch (error) {
            settingsReport = { available: true, error: String(error) };
          }
        }

        let skillsReport = { available: false };
        const skills = ctx.get('skills');
        if (skills) {
          try {
            const list = await skills.list({});
            skillsReport = {
              available: true,
              total: list.length,
              provider: resolved.skillProviderName,
              ours: list.filter((item) => item.provider === resolved.skillProviderName).length,
              bundled: list.filter((item) => item.name.startsWith('superpower-')).map((item) => item.name),
            };
          } catch (error) {
            skillsReport = { available: true, error: String(error) };
          }
        }

        let probeReport;
        if (args?.probe === 'models') {
          const provider = 'antigravity-acp';
          try {
            const llm = ctx.get('llm');
            if (!llm || typeof llm.listModels !== 'function') throw new Error('llm service unavailable');
            const models = await llm.listModels(provider);
            probeReport = { provider, count: models.length, models: models.map((model) => model.id) };
          } catch (error) {
            probeReport = { error: String(error && error.message ? error.message : error) };
          }
        }

        const result = {
          settings: settingsReport,
          skills: skillsReport,
          progress: { route: progressRoute, error: progressRouteError },
        };
        if (probeReport !== undefined) result.probe = probeReport;
        return result;
      },
    },
    {
      name: 'pipeline_artifact',
      description:
        'Record an artifact after writing it (or after a member produced it). Evidence slots must point to a non-empty file; member:<role> slots only record the spawned agent name.',
      parameters: {
        type: 'object',
        properties: {
          slot: {
            type: 'string',
            description: '证据槽：requirements / recon / option-a / option-b / design / builder-check / plan / review / integration / member:<role>',
          },
          path: { type: 'string', description: '文件路径（相对工作区或绝对路径）；member 槽填 agent 名' },
          note: { type: 'string', description: '可选备注' },
        },
        required: ['slot', 'path'],
      },
      async execute(args, exec) {
        const cwd = cwdOf(ctx, exec);
        return withStateLock(cwd, async () => {
          const state = requireState(await loadState(cwd, resolved.stateDir), cwd);
          const slot = String(args?.slot ?? '').trim();
          const raw = String(args?.path ?? '').trim();
          if (slot === '' || raw === '') throw new Error('slot and path are required');
          if (slot.startsWith('member:')) {
            const role = slot.slice('member:'.length);
            state.members = Array.isArray(state.members) ? state.members : [];
            const existing = state.members.find((member) => member && member.role === role);
            if (existing) {
              existing.agent = raw;
              existing.at = nowIso();
            } else {
              state.members.push({ role, agent: raw, at: nowIso() });
            }
            pushHistory(state, 'member', `${role} -> ${raw}`);
            await saveState(cwd, state, resolved.stateDir);
            await publish(state);
            return { slot, agent: raw, members: state.members.length };
          }
          const absolute = resolveArtifactPath(cwd, raw);
          if (!isInsideWorkspace(cwd, absolute)) {
            throw new Error(`artifact must live inside the workspace ${cwd}: ${absolute}`);
          }
          const info = inspectFile(absolute, { read: false });
          if (!info.exists) throw new Error(`artifact file does not exist: ${absolute}`);
          if (info.size === 0) throw new Error(`artifact file is empty: ${absolute}`);
          if (state.artifacts?.[slot]) {
            throw new Error(
              `artifact slot "${slot}" is already recorded (${state.artifacts[slot].path}); use pipeline_amend to replace it`,
            );
          }
          state.artifacts = state.artifacts ?? {};
          state.artifacts[slot] = { path: absolute, bytes: info.size, note: String(args?.note ?? ''), at: nowIso() };
          pushHistory(state, 'artifact', `${slot} -> ${absolute}`);
          await saveState(cwd, state, resolved.stateDir);
          await publish(state);
          return { slot, path: absolute, bytes: info.size };
        });
      },
    },
    {
      name: 'pipeline_amend',
      description:
        'Replace an already-recorded artifact after fixing it (for example a wrong evidence path or an outdated review). Preserves the stage and every other artifact.',
      parameters: {
        type: 'object',
        properties: {
          slot: { type: 'string', description: '已存在的证据槽（不可是 member:<role>）' },
          path: { type: 'string', description: '新的文件路径（相对工作区或绝对路径）' },
          reason: { type: 'string', description: '为什么要替换（写入历史）' },
        },
        required: ['slot', 'path'],
      },
      async execute(args, exec) {
        const cwd = cwdOf(ctx, exec);
        return withStateLock(cwd, async () => {
          const state = requireState(await loadState(cwd, resolved.stateDir), cwd);
          const slot = String(args?.slot ?? '').trim();
          const raw = String(args?.path ?? '').trim();
          if (slot === '' || raw === '') throw new Error('slot and path are required');
          if (slot.startsWith('member:')) throw new Error('member slots are recorded with pipeline_artifact, not amended');
          if (!state.artifacts?.[slot]) {
            throw new Error(`artifact slot "${slot}" is not recorded yet; use pipeline_artifact first`);
          }
          const absolute = resolveArtifactPath(cwd, raw);
          if (!isInsideWorkspace(cwd, absolute)) {
            throw new Error(`artifact must live inside the workspace ${cwd}: ${absolute}`);
          }
          const info = inspectFile(absolute, { read: false });
          if (!info.exists) throw new Error(`artifact file does not exist: ${absolute}`);
          if (info.size === 0) throw new Error(`artifact file is empty: ${absolute}`);
          const previous = state.artifacts[slot].path;
          state.artifacts[slot] = {
            path: absolute,
            bytes: info.size,
            note: String(args?.reason ?? ''),
            at: nowIso(),
          };
          pushHistory(state, 'amend', `${slot}: ${previous} -> ${absolute}`);
          await saveState(cwd, state, resolved.stateDir);
          await publish(state);
          return { slot, path: absolute, previous, bytes: info.size };
        });
      },
    },
    {
      name: 'pipeline_gate',
      description:
        'Advance past the current stage after its gate requirements are met. Refuses with the exact missing evidence; the requirements and design gates additionally require userConfirmed: true.',
      parameters: {
        type: 'object',
        properties: {
          gate: { type: 'string', description: '要通过的闸门：requirements / recon / options / design / plan / implement / integration' },
          userConfirmed: { type: 'boolean', description: 'requirements 与 design 闸门必须为 true（用户已确认需求 / 批准设计文档）' },
          note: { type: 'string', description: '备注；requirements 闸门必填，写用户确认那句话（≥8 字），用于审计' },
        },
        required: ['gate'],
      },
      async execute(args, exec) {
        const cwd = cwdOf(ctx, exec);
        return withStateLock(cwd, async () => {
          const state = requireState(await loadState(cwd, resolved.stateDir), cwd);
          const gate = String(args?.gate ?? '').trim();
          const note = String(args?.note ?? '').trim();
          const result = checkGate({
            gate,
            state,
            userConfirmed: args?.userConfirmed === true,
            note,
            inspect: (path) => inspectFile(path),
          });
          if (!result.ok) {
            throw new Error(`gate "${gate}" refused:\n- ${result.problems.join('\n- ')}`);
          }
          state.gates = state.gates ?? {};
          state.gates[gate] = { at: nowIso(), note };
          state.stage = result.next;
          pushHistory(state, 'gate', gate);
          await saveState(cwd, state, resolved.stateDir);
          await publish(state);
          await loadRegistry()
            .then((current) =>
              current?.teamId === state.teamId
                ? saveRegistry({ ...current, stage: state.stage, updatedAt: nowIso() })
                : undefined,
            )
            .catch(() => undefined);
          return {
            passed: gate,
            stage: state.stage,
            nextGate: state.stage === 'done' ? null : state.stage,
            gateHint:
              state.stage === 'done'
                ? 'pipeline finished; call pipeline_finish'
                : describeGate(state.stage, state),
          };
        });
      },
    },
    {
      name: 'pipeline_finish',
      description:
        'Close a pipeline that reached the integration gate and record the final summary.',
      parameters: {
        type: 'object',
        properties: {
          summary: { type: 'string', description: '最终交付摘要（改了什么、证据、遗留项）' },
        },
        required: ['summary'],
      },
      async execute(args, exec) {
        const cwd = cwdOf(ctx, exec);
        return withStateLock(cwd, async () => {
          const state = requireState(await loadState(cwd, resolved.stateDir), cwd);
          if (state.stage !== 'done') {
            throw new Error(
              `pipeline is at stage "${state.stage}"; finish the remaining gates or use pipeline_cancel to abandon it`,
            );
          }
          const summary = String(args?.summary ?? '').trim();
          if (summary === '') throw new Error('summary must not be empty');
          state.finishedAt = nowIso();
          state.summary = summary;
          pushHistory(state, 'finish', summary.slice(0, 200));
          await saveState(cwd, state, resolved.stateDir);
          await publish(state);
          const registry = await loadRegistry().catch(() => undefined);
          if (registry && registry.teamId === state.teamId) await clearRegistry().catch(() => undefined);
          return { teamId: state.teamId, finishedAt: state.finishedAt, stage: state.stage };
        });
      },
    },
  ];

  for (const tool of tools) {
    try {
      ctx.effect(
        () =>
          ctx.tools.register({
            name: tool.name,
            description: tool.description,
            parameters: tool.parameters,
            output: { schema: TOOL_OUTPUT.schema, render: textRender },
            execute: tool.execute,
          }),
        `superpowers-teams: ${tool.name}`,
      );
    } catch (error) {
      // One failed tool registration must not take the whole profile down.
      ctx.logger?.warn?.(`superpowers-teams: ${tool.name} registration failed: ${error}`);
    }
  }
}
