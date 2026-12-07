# Superpowers Teams

A DSH bundle that packages the superpowers methodology into a two-phase team
pipeline with editable role definitions.

## What it provides

- **Bundled skills** — all 15 `@jasonfreelab/dsh-superpowers` skills ship inside
  this package, plus `superpower-team-start` (this plugin's own startup guide).
  They are registered at rank 560. An installed `dsh-superpowers` (rank 550)
  keeps winning, so the two can coexist; uninstall it and these still work.
- **Editable roles** — the plugin `Config` declares the roster as an array of
  role objects (`name`, `label`, `phase`, `provider`, `model`,
  `reasoningEffort`, `executionPrompt`, `enabled`). `roles` is declared
  **volatile**, so DSH renders it as an auto-generated Settings form and edits
  apply live without restarting the plugin. The page appears after the
  one-time restart that registers the bundle.
- **Captain prompt section** — the roster and stage protocol are injected into
  the system prompt, so the captain knows which route and brief to hand each
  member.
- **Role card (client half)** — `client.js` registers a card on this
  bundle's plugin page (`plugins.row.config` slot). It lists the roles grouped
  by phase and edits them in place: label, provider, model, effort, execution
  prompt, enabled, plus add/delete. Writes go through
  `ctx.remote.settings.mutate` (path-addressed ops with revision conflict
  handling), so the card and the flat auto form share one config editor.
- **Progress page** — the sidebar panel（超级团队）has two tabs: **进程** shows  the live pipeline (stage route map, current gate and missing evidence,
  artifact table, spawned members, recent actions), polled every 2s through a
  host Remote namespace (`spt/status`) over the authenticated connection; the
  snapshot lives at `$DSH_HOME/superpowers-teams/status.json` and is rewritten
  by every pipeline tool.
- **Pipeline tools** — `pipeline_start`, `pipeline_status`,
  `pipeline_artifact`, `pipeline_amend`, `pipeline_gate`, `pipeline_finish`
  persist state under `<workspace>/.superpowers-teams/state.json` and refuse
  to advance when evidence is missing. A recorded slot cannot be overwritten
  silently: `pipeline_amend` replaces it and records why.

## Pipeline

```
requirements(userConfirmed + note) -> recon -> options -> design(userConfirmed) -> plan -> implement(review pass) -> integration -> done
```

`mode: "brainstorm"` stops after the `plan` gate and can finish immediately.
The first stage is **requirements confirmation**: the captain interviews the
user one question at a time across goal, scope, acceptance, failure modes,
priorities and non-goals (the `superpower-brainstorming` / `grill-requirements`
style), records `requirements.md`, and may only pass the gate with
`userConfirmed: true` plus a `note` holding the user's confirmation sentence.
No recon or option work happens before that.

The role card edits names (unique, lowercase kebab-case), provider, model,
effort and the execution prompt; saving also syncs new routes into the subagent
allow-list. Provider model lists are fetched live through the plugin and cached
for five minutes. The progress panel mirrors the snapshot roster, warns when a
snapshot is older than ten minutes, and can clear a stale snapshot without
touching the pipeline state.

### Defaults and publishing

Default roles ship **without any vendor route**: an empty route means the member
inherits the captain's current model, so the plugin works on any profile and
never advertises a provider that is not installed. A distributor or user can pin
one route for every unpinned role with `defaultProvider` / `defaultModel`
(plus optional `defaultReasoningEffort`) in the plugin config, or set routes per
role in the card.

Before publishing:

- drop `"private": true` from `package.json`, set `version`, `repository`,
  `author` and `homepage`;
- pick an npm name that is still free (`dsh-superpowers-teams` on the public
  registry);
- keep the vendored `superpowers` skills' license/attribution with the package
  (they are third-party text, not original work of this plugin);
- the `smoke` test is a local harness: it needs a scratch cwd and a scratch
  `DSH_HOME`, so it is deliberately excluded from `npm test` and from `files`.

Evidence files must live inside the workspace. `pipeline_cancel` abandons an
unfinished run (optionally in another workspace) and clears the global lock, so
a stale pipeline can never block the profile forever.

Members are still spawned by the captain with the built-in `subagent` tool.
The plugin stores state, validates evidence, and injects the protocol; it does
not spawn or schedule agents.

## Install

```bash
dsh plugin --profile <profile> add dsh-superpowers-teams
```

Or from the Web GUI: **Plugins → Add plugin → local directory** (point it at this
checkout while developing).

## Limits

- One active pipeline per profile: the lock lives under the DSH home and a
  second workspace is refused until the first finishes or is cancelled. A stale
  lock left by a crashed run is ignored, so it cannot lock the profile forever.
- The pipeline state is a gate, not a sandbox: members share one working
  directory and `inScope` discipline still matters.
- Requirements and design approval are recorded as `userConfirmed` on the gate
  call (requirements also stores the user's quoted sentence); the tool cannot
  verify a human clicked a button.

## License

MIT — see [LICENSE](LICENSE). The bundled Superpowers skill texts remain under
the upstream MIT License; see [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
