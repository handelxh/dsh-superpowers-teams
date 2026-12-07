// Client half: a role definition card on this bundle's plugin page.
// Talks to the Host through the generated `ctx.remote.settings` namespace
// (describe / mutate) so edits go through the same config editor the flat
// settings form uses.
window.__ModuleLoader__.load({
  id: 'dsh-superpowers-teams',
  factory(require) {
    const React = require('react');
    const h = React.createElement;

    const NS = 'superpowers-teams';
    const PHASES = [
      { id: 'brainstorm', label: 'Brainstorm 阶段' },
      { id: 'code', label: 'Code 阶段' },
    ];
    const STAGES = [
      'requirements',
      'recon',
      'options',
      'design',
      'plan',
      'implement',
      'integration',
      'done',
    ];
    const STAGE_LABELS = {
      requirements: '需求确认',
      recon: '侦察',
      options: '发散',
      design: '设计',
      plan: '计划',
      implement: '实现',
      integration: '集成',
      done: '完成',
    };
    const NEW_ROLE = {
      name: 'new-role',
      label: '新角色',
      phase: 'code',
      provider: 'deepseek-official',
      model: 'deepseek-flash',
      reasoningEffort: '',
      enabled: true,
      executionPrompt: '',
    };

    const cardStyle = {
      border: '1px solid var(--dsw-alias-border-l2)',
      borderRadius: 12,
      background: 'var(--dsw-alias-bg-layer-1)',
      padding: 14,
      margin: '12px 0',
      color: 'var(--dsw-alias-label-primary)',
      fontSize: 13,
    };
    const inputStyle = {
      width: '100%',
      boxSizing: 'border-box',
      background: 'var(--dsw-alias-bg-layer-2)',
      color: 'inherit',
      border: '1px solid var(--dsw-alias-border-l2)',
      borderRadius: 6,
      padding: '4px 6px',
      font: 'inherit',
    };
    const rowStyle = {
      border: '1px solid var(--dsw-alias-border-l2)',
      borderRadius: 10,
      padding: 10,
      marginTop: 8,
    };
    const btnStyle = {
      font: 'inherit',
      padding: '4px 10px',
      borderRadius: 6,
      border: '1px solid var(--dsw-alias-border-l3)',
      background: 'var(--dsw-alias-bg-layer-2)',
      color: 'inherit',
      cursor: 'pointer',
    };
    const dangerStyle = { ...btnStyle, color: 'var(--dsw-alias-state-error-primary, #d9534f)' };

    return {
      inject: ['slots'],
      apply(ctx) {
        const getRemote = () => {
          try {
            if (ctx.remote && ctx.remote.settings) return ctx.remote.settings;
          } catch {
            // fall through to ctx.get
          }
          try {
            const service = ctx.get && ctx.get('remote.settings');
            if (service) return service;
          } catch {
            // unavailable
          }
          return undefined;
        };

        const fetchStatus = async () => {
          const response = await fetch('/plugins/superpowers-teams/status', {
            headers: { accept: 'application/json' },
            cache: 'no-store',
          });
          if (!response.ok) throw new Error(`HTTP ${response.status}`);
          return response.json();
        };

        const fetchModels = async (provider) => {
          const response = await fetch(
            `/plugins/superpowers-teams/models?provider=${encodeURIComponent(provider)}`,
            { headers: { accept: 'application/json' }, cache: 'no-store' },
          );
          if (!response.ok) throw new Error(`HTTP ${response.status}`);
          return response.json();
        };

        const ALL_FIELDS = ['name', 'label', 'provider', 'model', 'reasoningEffort', 'executionPrompt', 'enabled'];
        const EFFORT_OPTIONS = [['', '默认'], ['low', 'low'], ['medium', 'medium'], ['high', 'high'], ['xhigh', 'xhigh'], ['max', 'max']];

        function RoleRow(props) {
          const { role, index, disabled, onSave, onDelete } = props;
          const allowed = Array.isArray(props.allowed) ? props.allowed : [];
          const [draft, setDraft] = React.useState(role);
          React.useEffect(() => {
            setDraft(role);
          }, [role]);
          const set = (key, value) => setDraft((current) => ({ ...current, [key]: value }));

          const providers = React.useMemo(() => {
            const list = [];
            for (const item of allowed) if (!list.includes(item.provider)) list.push(item.provider);
            if (draft.provider && !list.includes(draft.provider)) list.push(draft.provider);
            return list;
          }, [allowed, draft.provider]);

          const models = React.useMemo(() => {
            if (!draft.provider) return [''];
            const list = [];
            for (const item of allowed) {
              if (item.provider === draft.provider && !list.includes(item.model)) list.push(item.model);
            }
            const live = Array.isArray(props.providerModels && props.providerModels[draft.provider])
              ? props.providerModels[draft.provider]
              : [];
            for (const item of live) if (item && item.id && !list.includes(item.id)) list.push(item.id);
            if (draft.model && !list.includes(draft.model)) list.push(draft.model);
            return list;
          }, [allowed, props.providerModels, draft.provider, draft.model]);

          const changeProvider = (value) => {
            if (!value) {
              setDraft((current) => ({ ...current, provider: '', model: '' }));
              return;
            }
            const allowedModels = allowed.filter((item) => item.provider === value).map((item) => item.model);
            const liveModels = Array.isArray(props.providerModels && props.providerModels[value])
              ? props.providerModels[value].map((item) => item.id)
              : [];
            const next = allowedModels.length > 0 ? allowedModels : liveModels;
            const model = next.includes(draft.model) ? draft.model : next[0] || draft.model;
            setDraft((current) => ({ ...current, provider: value, model }));
          };

          const dirty = ALL_FIELDS.some((key) => {
            if (key === 'enabled') return (draft.enabled !== false) !== (role.enabled !== false);
            return String(draft[key] ?? '') !== String(role[key] ?? '');
          });

          const cell = (label, key, control, grow) =>
            h('label', { key, style: { flex: grow ? '2 1 160px' : '1 1 140px', minWidth: 130 } }, [
              h('span', { key: 'l', style: { display: 'block', opacity: 0.7, fontSize: 11 } }, label),
              control,
            ]);

          return h('div', { style: rowStyle }, [
            h('div', { key: 'head', style: { display: 'flex', alignItems: 'center', gap: 10 } }, [
              h('strong', { key: 'name' }, role.name || `role-${index}`),
              h('label', { key: 'enabled', style: { display: 'flex', alignItems: 'center', gap: 4 } }, [
                h('input', {
                  key: 'cb',
                  type: 'checkbox',
                  checked: draft.enabled !== false,
                  onChange: (event) => set('enabled', event.target.checked),
                }),
                '启用',
              ]),
            ]),
            h('div', { key: 'fields', style: { display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 6 } }, [
              cell(
                '名称',
                'name',
                h('input', {
                  key: 'i',
                  value: String(draft.name ?? ''),
                  onChange: (event) => set('name', event.target.value.trim()),
                  style: inputStyle,
                }),
              ),
              cell(
                '显示名',
                'label',
                h('input', {
                  key: 'i',
                  value: String(draft.label ?? ''),
                  onChange: (event) => set('label', event.target.value),
                  style: inputStyle,
                }),
              ),
              cell(
                'Provider',
                'provider',
                h(
                  'select',
                  { key: 's', value: String(draft.provider ?? ''), onChange: (event) => changeProvider(event.target.value), style: inputStyle },
                  [
                    h('option', { key: 'inherit', value: '' }, '（继承队长）'),
                    ...providers.map((item) => h('option', { key: item, value: item }, item)),
                  ],
                ),
              ),
              cell(
                'Model',
                'model',
                h(
                  'select',
                  {
                    key: 's',
                    value: String(draft.model ?? ''),
                    disabled: !draft.provider,
                    onChange: (event) => set('model', event.target.value),
                    style: { ...inputStyle, opacity: draft.provider ? 1 : 0.6 },
                  },
                  models.map((item) => h('option', { key: item || 'inherit', value: item }, item || '（继承队长）')),
                ),
              ),
              cell(
                'Effort',
                'effort',
                h(
                  'select',
                  { key: 's', value: String(draft.reasoningEffort ?? ''), onChange: (event) => set('reasoningEffort', event.target.value), style: inputStyle },
                  EFFORT_OPTIONS.map(([value, text]) => h('option', { key: value || 'default', value }, text)),
                ),
              ),
            ]),
            h('label', { key: 'prompt', style: { display: 'block', marginTop: 6 } }, [
              h('span', { key: 'l', style: { display: 'block', opacity: 0.7, fontSize: 11 } }, '执行提示词'),
              h('textarea', {
                key: 't',
                rows: 2,
                value: String(draft.executionPrompt ?? ''),
                onChange: (event) => set('executionPrompt', event.target.value),
                style: { ...inputStyle, resize: 'vertical' },
              }),
            ]),
            h('div', { key: 'actions', style: { display: 'flex', gap: 8, marginTop: 8 } }, [
              dirty
                ? h('button', { key: 'save', disabled, onClick: () => onSave(index, draft), style: btnStyle }, '保存')
                : h('span', { key: 'clean', style: { fontSize: 11, opacity: 0.5, alignSelf: 'center' } }, '无未保存改动'),
              h('button', { key: 'del', disabled, onClick: () => onDelete(index), style: dangerStyle }, '删除'),
            ]),
          ]);
        }

        function RoleCard(props) {
          if (props && props.view === 'summary') {
            return h('span', null, '管理团队角色定义（brainstorm 5 + code 6）');
          }
          const [state, setState] = React.useState({ status: 'loading', roles: [], allowed: [], providerModels: {}, revision: 0, error: '', notice: '', saving: false });
          const [reloadKey, setReloadKey] = React.useState(0);

          React.useEffect(() => {
            let alive = true;
            (async () => {
              const service = getRemote();
              if (!service) {
                if (alive) setState((s) => ({ ...s, status: 'error', error: 'settings remote 不可用（远端命名空间未加载）' }));
                return;
              }
              try {
                // The generated client API declares describe() with no arguments
                // and resolves a RemoteResult envelope: { ok, value } | { ok: false, error }.
                const raw = await service.describe();
                const envelope = raw && typeof raw === 'object' && ('ok' in raw || 'error' in raw)
                  ? raw
                  : { ok: true, value: raw };
                if (envelope.ok === false) {
                  const detail = envelope.error && (envelope.error.message || envelope.error.code)
                    ? envelope.error.message || envelope.error.code
                    : 'remote rejected';
                  throw new Error(`settings/describe 失败：${detail}`);
                }
                const payload = envelope.value;
                const list = Array.isArray(payload)
                  ? payload
                  : payload && Array.isArray(payload.namespaces)
                    ? payload.namespaces
                    : [];
                const entry = list.find((item) => item && item.ns === NS);
                if (!entry) {
                  const seen = list.map((item) => item && item.ns).filter(Boolean).slice(0, 6).join('、') || '空';
                  throw new Error(`settings 中没有找到 ${NS} 条目（现有：${seen}）`);
                }
                const selection = list.find((item) => item && item.ns === 'subagent-model-selection-settings');
                const allowed = selection && selection.value && Array.isArray(selection.value.allowedModels)
                  ? selection.value.allowedModels.filter((item) => item && typeof item.provider === 'string' && typeof item.model === 'string')
                  : [];
                if (alive) {
                  setState({
                    status: 'ready',
                    roles: Array.isArray(entry.value && entry.value.roles) ? entry.value.roles : [],
                    allowed,
                    providerModels: {},
                    revision: typeof entry.revision === 'number' ? entry.revision : 0,
                    error: '',
                    notice: '',
                    saving: false,
                  });

                  // Offer the provider's live model catalog in the Model dropdown,
                  // not only the subagent allow-list captured above.
                  const providers = Array.from(new Set(allowed.map((item) => item.provider)));
                  void Promise.all(
                    providers.map(async (provider) => {
                      try {
                        const payload = await fetchModels(provider);
                        return [provider, Array.isArray(payload && payload.models) ? payload.models : []];
                      } catch {
                        return [provider, []];
                      }
                    }),
                  ).then((entries) => {
                    if (!alive) return;
                    setState((s) => ({ ...s, providerModels: Object.fromEntries(entries) }));
                  });
                }
              } catch (error) {
                if (alive) {
                  setState((s) => ({
                    ...s,
                    status: 'error',
                    error: `读取角色失败：${error && error.message ? error.message : String(error)}`,
                  }));
                }
              }
            })();
            return () => {
              alive = false;
            };
          }, [reloadKey]);

          const runOps = async (ops) => {
            setState((s) => ({ ...s, saving: true, notice: '' }));
            try {
              const response = await fetch('/plugins/superpowers-teams/roles', {
                method: 'POST',
                headers: { 'content-type': 'application/json' },
                body: JSON.stringify({ ops }),
              });
              const payload = await response.json().catch(() => ({}));
              if (!response.ok) {
                const failure = new Error(payload && payload.error ? payload.error : `HTTP ${response.status}`);
                failure.status = response.status;
                throw failure;
              }
              const added = payload && payload.allowlist && Array.isArray(payload.allowlist.added)
                ? payload.allowlist.added.length
                : 0;
              setState((s) => ({
                ...s,
                saving: false,
                notice: added > 0 ? `已保存（允许列表 +${added}）` : '已保存',
              }));
              setReloadKey((key) => key + 1);
              return payload;
            } catch (error) {
              const message = error && error.message ? error.message : String(error);
              const conflict =
                (error && error.status === 409) || message.includes('changed since it was read');
              if (typeof console !== 'undefined' && console.warn) console.warn('[superpowers-teams] save failed', message);
              setState((s) => ({
                ...s,
                saving: false,
                notice: conflict
                  ? '保存失败：配置已被外部修改，正在重新读取，请再点一次保存'
                  : `保存失败：${message}`,
              }));
              setReloadKey((key) => key + 1);
              return false;
            }
          };

          const saveRole = async (index, draft) => {
            const name = String(draft.name ?? '').trim();
            if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(name)) {
              setState((s) => ({ ...s, notice: '保存失败：角色名只能是小写字母/数字/连字符' }));
              return;
            }
            const duplicated = state.roles.some(
              (role, position) => position !== index && role && String(role.name ?? '') === name,
            );
            if (duplicated) {
              setState((s) => ({ ...s, notice: `保存失败：角色名 "${name}" 已存在` }));
              return;
            }
            const fields = ['name', 'label', 'provider', 'model', 'reasoningEffort', 'executionPrompt', 'enabled'];
            const result = await runOps(
              fields.map((key) => ({ op: 'set', path: ['roles', index, key], value: key === 'name' ? name : draft[key] })),
            );
            if (result !== false) {
              // Optimistic local patch so the row becomes clean even before the reload lands.
              setState((s) => ({
                ...s,
                roles: s.roles.map((role, position) => (position === index ? { ...role, ...draft, name } : role)),
              }));
            }
          };

          const deleteRole = (index) => runOps([{ op: 'unset', path: ['roles', index] }]);

          const nextRoleName = () => {
            const used = new Set(state.roles.map((role) => role && role.name));
            let index = 1;
            while (used.has(`new-role-${index}`)) index += 1;
            return `new-role-${index}`;
          };

          const addRole = () =>
            runOps([
              {
                op: 'set',
                path: ['roles', state.roles.length],
                value: { ...NEW_ROLE, name: nextRoleName(), label: '新角色' },
              },
            ]);

          const body = [];
          if (state.status === 'loading') body.push(h('div', { key: 'loading' }, '读取角色中…'));
          if (state.status === 'error') body.push(h('div', { key: 'error', style: { color: 'var(--dsw-alias-state-error-primary, #d9534f)' } }, state.error));
          if (state.status === 'ready') {
            for (const phase of PHASES) {
              const rows = state.roles
                .map((role, index) => ({ role, index }))
                .filter((item) => item.role && item.role.phase === phase.id);
              body.push(
                h('div', { key: phase.id, style: { marginTop: 10 } }, [
                  h('div', { key: 'title', style: { fontWeight: 600, opacity: 0.8 } }, `${phase.label}（${rows.length}）`),
                  ...rows.map((item) =>
                    h(RoleRow, {
                      key: `${phase.id}-${item.index}`,
                      role: item.role,
                      index: item.index,
                      allowed: state.allowed,
                      providerModels: state.providerModels,
                      disabled: state.saving,
                      onSave: saveRole,
                      onDelete: deleteRole,
                    }),
                  ),
                ]),
              );
            }
            body.push(
              h('div', { key: 'footer', style: { display: 'flex', alignItems: 'center', gap: 10, marginTop: 12 } }, [
                h('button', { key: 'add', disabled: state.saving, onClick: addRole, style: btnStyle }, '新增角色'),
                state.notice
                  ? h('span', { key: 'notice', style: { fontSize: 12, opacity: 0.85 } }, state.notice)
                  : null,
              ]),
            );
          }

          return h('section', { style: cardStyle }, [
            h('div', { key: 'head', style: { display: 'flex', alignItems: 'baseline', gap: 8 } }, [
              h('strong', { key: 'title', style: { fontSize: 14 } }, '角色定义'),
              h('span', { key: 'hint', style: { fontSize: 12, opacity: 0.65 } }, '按阶段维护角色名、模型路由与执行提示词；路由留空（继承队长）时不绑定厂商模型'),
            ]),
            state.notice
              ? h(
                  'div',
                  {
                    key: 'notice',
                    style: {
                      marginTop: 8,
                      fontSize: 12,
                      color: state.notice.startsWith('已保存')
                        ? 'var(--dsw-alias-state-success-primary)'
                        : 'var(--dsw-alias-state-error-primary, #d9534f)',
                    },
                  },
                  state.notice,
                )
              : null,
            ...body,
          ]);
        }

        function TeamIcon() {
          return h(
            'svg',
            { viewBox: '0 0 20 20', width: 20, height: 20, 'aria-hidden': true, style: { display: 'block' } },
            h('circle', { cx: 10, cy: 4.4, r: 2.5, fill: 'currentColor' }),
            h('circle', { cx: 4.2, cy: 14.8, r: 2.5, fill: 'currentColor' }),
            h('circle', { cx: 15.8, cy: 14.8, r: 2.5, fill: 'currentColor' }),
            h('path', {
              d: 'M10 6.9 L4.9 12.4 M10 6.9 L15.1 12.4',
              stroke: 'currentColor',
              strokeWidth: 1.2,
              fill: 'none',
            }),
          );
        }

        function formatTime(value) {
          if (!value) return '-';
          const date = new Date(value);
          return Number.isNaN(date.getTime()) ? '-' : date.toLocaleString();
        }

        function stageChip(stage, index, data) {
          const currentIndex = STAGES.indexOf(data.stage);
          const kind =
            index < currentIndex
              ? 'done'
              : index === currentIndex
                ? data.active === false
                  ? 'done'
                  : 'current'
                : data.stage === 'done'
                  ? 'done'
                  : 'pending';
          const palette = {
            done: {
              border: 'color-mix(in srgb, var(--dsw-alias-state-success-primary) 55%, transparent)',
              color: 'var(--dsw-alias-state-success-primary)',
              background: 'color-mix(in srgb, var(--dsw-alias-state-success-primary) 10%, transparent)',
            },
            current: {
              border: 'var(--dsw-alias-state-business-primary)',
              color: 'var(--dsw-alias-state-business-primary)',
              background: 'color-mix(in srgb, var(--dsw-alias-state-business-primary) 12%, transparent)',
              fontWeight: 600,
            },
            pending: {
              border: 'var(--dsw-alias-border-l2)',
              color: 'var(--dsw-alias-label-tertiary)',
              background: 'var(--dsw-alias-bg-layer-2)',
            },
          }[kind];
          return h(
            'span',
            {
              key: stage,
              style: {
                display: 'inline-flex',
                alignItems: 'center',
                gap: 6,
                padding: '4px 10px',
                borderRadius: 999,
                border: `1px solid ${palette.border}`,
                color: palette.color,
                background: palette.background,
                fontWeight: palette.fontWeight,
                fontSize: 12,
                whiteSpace: 'nowrap',
              },
            },
            `${kind === 'done' ? '✓ ' : kind === 'current' ? '● ' : ''}${(data.stageLabels && data.stageLabels[stage]) || STAGE_LABELS[stage]}`,
          );
        }

        function ProgressPage() {
          const [state, setState] = React.useState({ status: 'loading', data: null, error: '' });
          const load = React.useCallback(async () => {
            try {
              const value = await fetchStatus();
              setState({ status: 'ready', data: value, error: '' });
            } catch (error) {
              setState((current) => ({
                status: 'error',
                data: current.data,
                error: error && error.message ? error.message : String(error),
              }));
            }
          }, []);

          const clearStale = async () => {
            try {
              await fetch('/plugins/superpowers-teams/status/clear', { method: 'POST' });
              await load();
            } catch {
              // keep the old view; the next poll will retry
            }
          };

          React.useEffect(() => {
            let alive = true;
            const tick = () => {
              if (alive) load();
            };
            tick();
            const timer = setInterval(tick, 2000);
            return () => {
              alive = false;
              clearInterval(timer);
            };
          }, [load]);

          const data = state.data;
          const cell = {
            padding: '5px 8px',
            borderBottom: '1px solid var(--dsw-alias-border-l2)',
            verticalAlign: 'top',
          };
          const body = [];
          if (!data && state.status === 'loading') {
            body.push(h('div', { key: 'loading', style: { marginTop: 12, opacity: 0.65 } }, '读取中…'));
          }
          if (state.error) {
            body.push(
              h(
                'div',
                { key: 'error', style: { marginTop: 10, fontSize: 12, color: 'var(--dsw-alias-state-error-primary)' } },
                `读取失败：${state.error}`,
              ),
            );
          }
          if (data) {
            if (!data.teamId) {
              body.push(
                h('div', { key: 'empty', style: { marginTop: 12, opacity: 0.7 } }, '暂无团队运行记录。开一条流水线后这里会实时显示。'),
              );
            } else {
              const artifacts = data.artifacts || {};
              const gates = data.gates || {};
              const members = Array.isArray(data.members)
                ? data.members
                    .filter((member) => member && typeof member === 'object')
                    .map((member) => ({ role: String(member.role ?? ''), agent: String(member.agent ?? '-') }))
                : [];
              const evidence = Object.entries(artifacts).filter(([slot]) => !slot.startsWith('member:'));
              const gate = data.gate || {};
              const running = data.active !== false;

              body.push(
                h(
                  'div',
                  { key: 'map', style: { display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap', marginTop: 12 } },
                  STAGES.map((stage, index) =>
                    h(
                      'span',
                      { key: stage, style: { display: 'inline-flex', alignItems: 'center', gap: 6 } },
                      stageChip(stage, index, data),
                      index < STAGES.length - 1
                        ? h('span', { key: 'arrow', style: { opacity: 0.35 } }, '→')
                        : null,
                    ),
                  ),
                ),
              );

              body.push(
                h(
                  'div',
                  {
                    key: 'summary',
                    style: {
                      display: 'grid',
                      gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))',
                      gap: 8,
                      marginTop: 12,
                    },
                  },
                  [
                    ['议题', data.topic || '-'],
                    ['流水线', data.teamId],
                    ['模式', data.mode === 'brainstorm' ? '仅设计' : '全流程'],
                    ['工作区', data.workspace || '-'],
                    ['开始', formatTime(data.createdAt)],
                    ['最近更新', formatTime(data.syncedAt || data.updatedAt)],
                  ].map(([label, value]) =>
                    h(
                      'div',
                      {
                        key: label,
                        style: {
                          border: '1px solid var(--dsw-alias-border-l2)',
                          borderRadius: 8,
                          padding: '6px 10px',
                          background: 'var(--dsw-alias-bg-layer-1)',
                        },
                      },
                      [
                        h('div', { key: 'l', style: { fontSize: 11, opacity: 0.6 } }, label),
                        h('div', { key: 'v', style: { fontSize: 13, wordBreak: 'break-all' } }, String(value)),
                      ],
                    ),
                  ),
                ),
              );

              body.push(
                running
                  ? h(
                      'div',
                      {
                        key: 'gate',
                        style: {
                          marginTop: 12,
                          padding: '8px 10px',
                          borderRadius: 8,
                          border: '1px solid var(--dsw-alias-border-l2)',
                          background: 'var(--dsw-alias-bg-layer-2)',
                        },
                      },
                      [
                        h('strong', { key: 'a' }, `当前闸门：${(data.stageLabels && data.stageLabels[gate.name]) || STAGE_LABELS[gate.name] || gate.name || '-'}`),
                        h(
                          'span',
                          { key: 'b', style: { marginLeft: 8, fontSize: 12, opacity: 0.75 } },
                          gate.requires && gate.requires.length ? `需要：${gate.requires.join('、')}` : '无需额外证据',
                        ),
                        gate.missing && gate.missing.length
                          ? h(
                              'div',
                              { key: 'c', style: { marginTop: 4, fontSize: 12, color: 'var(--dsw-alias-state-error-primary)' } },
                              `待补：${gate.missing.join('、')}`,
                            )
                          : h(
                              'div',
                              { key: 'c', style: { marginTop: 4, fontSize: 12, color: 'var(--dsw-alias-state-success-primary)' } },
                              '证据已齐，可以过闸',
                            ),
                        gate.needsUserConfirm
                          ? h(
                              'div',
                              {
                                key: 'd',
                                style: {
                                  marginTop: 4,
                                  fontSize: 12,
                                  color: 'var(--dsw-alias-state-warning-primary, #b8860b)',
                                },
                              },
                              gate.name === 'requirements'
                                ? '需求闸门还需用户确认（userConfirmed: true）'
                                : '设计闸门还需用户确认（userConfirmed: true）',
                            )
                          : null,
                        gate.needsNote
                          ? h(
                              'div',
                              {
                                key: 'e',
                                style: {
                                  marginTop: 4,
                                  fontSize: 12,
                                  color: 'var(--dsw-alias-state-warning-primary, #b8860b)',
                                },
                              },
                              '并在 note 里写用户确认的原话（≥8 字），作为审计记录',
                            )
                          : null,
                      ],
                    )
                  : h(
                      'div',
                      {
                        key: 'gate',
                        style: { marginTop: 12, fontSize: 13, color: 'var(--dsw-alias-state-success-primary)' },
                      },
                      `已完成${data.summary ? `：${data.summary}` : ''}`,
                    ),
              );

              if (data.stale) {
                body.push(
                  h(
                    'div',
                    {
                      key: 'stale',
                      style: {
                        marginTop: 10,
                        display: 'flex',
                        gap: 10,
                        alignItems: 'center',
                        flexWrap: 'wrap',
                        fontSize: 12,
                        color: 'var(--dsw-alias-state-warning-primary, #b8860b)',
                      },
                    },
                    [
                      h(
                        'span',
                        { key: 't' },
                        `快照已 ${Math.max(1, Math.round((data.syncedAgoMs || 0) / 60000))} 分钟未更新，可能是别的工作区留下的旧记录。`,
                      ),
                      h('button', { key: 'clear', onClick: clearStale, style: btnStyle }, '清除快照'),
                    ],
                  ),
                );
              }

              body.push(
                h(
                  'div',
                  { key: 'stats', style: { display: 'flex', gap: 16, marginTop: 12, fontSize: 12, opacity: 0.85, flexWrap: 'wrap' } },
                  [
                    h('span', { key: 'a' }, `证据 ${evidence.length} 项`),
                    h('span', { key: 'b' }, `成员 ${members.length} 人`),
                    h('span', { key: 'c' }, `已过闸 ${Object.keys(gates).length} 个`),
                    h('span', { key: 'd' }, `历史 ${(data.history || []).length} 条`),
                  ],
                ),
              );

              body.push(
                h(
                  'table',
                  { key: 'table', style: { width: '100%', borderCollapse: 'collapse', marginTop: 10, fontSize: 12 } },
                  [
                    h(
                      'thead',
                      { key: 'head' },
                      h(
                        'tr',
                        null,
                        ['槽位', '文件', '大小', '时间'].map((title) =>
                          h(
                            'th',
                            { key: title, style: { ...cell, textAlign: 'left', opacity: 0.6, fontWeight: 500 } },
                            title,
                          ),
                        ),
                      ),
                    ),
                    h('tbody', { key: 'body' }, [
                      ...(gate.requires || [])
                        .filter((slot) => !artifacts[slot])
                        .map((slot) =>
                          h(
                            'tr',
                            { key: `missing-${slot}`, style: { color: 'var(--dsw-alias-state-error-primary)' } },
                            [
                              h('td', { key: 's', style: cell }, slot),
                              h('td', { key: 'p', style: cell }, '待补 / 未记录'),
                              h('td', { key: 'b', style: cell }, '-'),
                              h('td', { key: 't', style: cell }, '-'),
                            ],
                          ),
                        ),
                      ...evidence.map(([slot, record]) =>
                        h('tr', { key: slot }, [
                          h('td', { key: 's', style: cell }, slot),
                          h(
                            'td',
                            { key: 'p', style: { ...cell, wordBreak: 'break-all' } },
                            String((record && record.path) || ''),
                          ),
                          h('td', { key: 'b', style: cell }, record && record.bytes != null ? `${record.bytes} B` : '-'),
                          h('td', { key: 't', style: cell }, formatTime(record && record.at)),
                        ]),
                      ),
                    ]),
                  ],
                ),
              );

              if (members.length > 0) {
                body.push(
                  h(
                    'div',
                    { key: 'members', style: { display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 10 } },
                    members.map((member) =>
                      h(
                        'span',
                        {
                          key: member.role,
                          style: {
                            padding: '2px 8px',
                            borderRadius: 999,
                            border: '1px solid var(--dsw-alias-border-l2)',
                            fontSize: 12,
                          },
                        },
                        [h('strong', { key: 'r' }, member.role), ' · ', member.agent],
                      ),
                    ),
                  ),
                );
              }

              body.push(
                h('div', { key: 'history', style: { marginTop: 12 } }, [
                  h(
                    'div',
                    { key: 't', style: { fontWeight: 600, opacity: 0.8, fontSize: 13, marginBottom: 4 } },
                    '最近动作',
                  ),
                  ...(data.history || [])
                    .slice(-8)
                    .reverse()
                    .map((item, index) =>
                      h(
                        'div',
                        {
                          key: index,
                          style: { display: 'flex', gap: 8, fontSize: 12, opacity: 0.78, padding: '2px 0' },
                        },
                        [
                          h('span', { key: 'at', style: { opacity: 0.6, whiteSpace: 'nowrap' } }, formatTime(item.at)),
                          h('span', { key: 'action', style: { fontWeight: 500, whiteSpace: 'nowrap' } }, String(item.action || '')),
                          h(
                            'span',
                            {
                              key: 'detail',
                              style: { overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
                            },
                            String(item.detail || ''),
                          ),
                        ],
                      ),
                    ),
                ]),
              );
            }
          }

          return h('section', { style: { ...cardStyle, margin: '8px 0 16px' } }, [
            h(
              'div',
              { key: 'head', style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 } },
              [
                h('div', { key: 'title' }, [
                  h('strong', { key: 'a', style: { fontSize: 15 } }, '团队进程'),
                  h('span', { key: 'b', style: { marginLeft: 8, fontSize: 12, opacity: 0.6 } }, '每 2 秒自动刷新'),
                ]),
                h('button', { key: 'refresh', onClick: () => load(), style: btnStyle }, '刷新'),
              ],
            ),
            ...body,
          ]);
        }

        function TeamPanel() {
          const [tab, setTab] = React.useState('progress');
          const tabButton = (id, label) =>
            h(
              'button',
              {
                key: id,
                onClick: () => setTab(id),
                style: {
                  ...btnStyle,
                  ...(tab === id
                    ? {
                        borderColor: 'var(--dsw-alias-state-business-primary)',
                        color: 'var(--dsw-alias-state-business-primary)',
                        fontWeight: 600,
                      }
                    : {}),
                },
              },
              label,
            );

          return h(
            'div',
            { style: { padding: '20px 24px', overflowY: 'auto', height: '100%', boxSizing: 'border-box' } },
            [
              h('div', { key: 'tabs', style: { display: 'flex', gap: 8 } }, [
                tabButton('progress', '进程'),
                tabButton('roles', '角色配置'),
              ]),
              tab === 'progress' ? h(ProgressPage, { key: 'progress' }) : h(RoleCard, { key: 'roles' }),
            ],
          );
        }

        ctx.slots.inject('plugins.row.config', () =>
          ctx.slots.register(
            {
              name: 'plugins.row.config',
              key: 'dsh-superpowers-teams#superpowers-teams',
              order: 10,
            },
            RoleCard,
          ),
        );

        // Sidebar panel: same card as a first-class page.
        try {
          ctx.slots.inject('sidebar.panellist', () =>
            ctx.slots.register(
              {
                name: 'sidebar.panellist',
                id: 'superpowers-teams',
                order: 50,
                label: () => '超级团队',
              },
              TeamIcon,
            ),
          );
          ctx.slots.inject('main', () =>
            ctx.slots.register({ name: 'main', key: 'superpowers-teams' }, TeamPanel),
          );
        } catch {
          // The sidebar seats are optional; keep the config card alive if absent.
        }
      },
    };
  },
});
