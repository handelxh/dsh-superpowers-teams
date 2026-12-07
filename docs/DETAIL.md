# Superpowers 团队

把 superpowers 方法论打包成一条**带闸门的团队流水线**：技能自带、角色可配、阶段状态落盘。

## 能力

1. **自带 16 个技能**：15 个 superpowers 技能（brainstorming、writing-plans、subagent-driven-development、executing-plans、requesting-code-review、verification-before-completion 等）+ 本插件自己的 `superpower-team-start`（超级团队启动手册），以 rank 560 注册。若同时装了 `@jasonfreelab/dsh-superpowers`（rank 550），同名的 15 个以后者为准，互不冲突；卸掉上游后本插件仍可单独提供。
2. **两套默认角色**：brainstorm 5 个（scout / optionist-a / optionist-b / drafter / builder-check），编码 6 个（impl-a / impl-b / verifier / reviewer / reviewer-b / integrator），每个角色带 provider/model/思考强度/执行提示词。
3. **设置页可编辑**：插件 Config 的角色数组由 DSH 设置页自动渲染成表单，改完保存即写入 profile 配置。
4. **队长提示注入**：角色表与阶段协议进入系统提示，队长据此用内置 `subagent` 派发成员。
5. **轻量编排工具**：`pipeline_start` / `pipeline_status` / `pipeline_artifact` / `pipeline_amend` / `pipeline_gate` / `pipeline_finish`，状态存 `<工作区>/.superpowers-teams/state.json`；已登记的证据槽不允许静默覆盖，必须用 `pipeline_amend` 替换并记录原因。

### 客户端角色卡（client.js）

本插件的配置页里另有一张角色定义卡：按阶段列出角色，就地编辑显示名 / provider / model / effort / 执行提示词 / 启用，支持新增与删除。读写走 `ctx.remote.settings`（`describe` 读、`mutate` 写，带 revision 冲突处理），与自动表单共用同一套配置落盘。客户端模块清单在宿主启动时组装，改完 `client.js` 或 `dsh.client` 清单需重启 DSH 才加载。

### 团队进程页

侧边栏「超级团队」面板分两个页签：**进程**与**角色配置**。进程页每 2 秒轮询一次宿主 Remote 命名空间 `spt/status`（经认证的 connection RPC 通道），展示：阶段行军图（侦察→发散→设计→计划→实现→集成→完成）、当前闸门与待补证据、证据表（槽位/文件/大小/时间）、已派成员、最近动作。数据源是 `$DSH_HOME/superpowers-teams/status.json`——每个 pipeline 工具写盘时同步镜像一份，因此面板不依赖具体工作区。

## 阶段与闸门

```
requirements(userConfirmed + note) -> recon -> options -> design(userConfirmed) -> plan -> implement(VERDICT: pass) -> integration -> done
```

- `mode: "brainstorm"` 的流水线在 `plan` 闸门后直接进入 `done`，可立即 `pipeline_finish`。
- `pipeline_artifact` 只接受真实存在且非空的文件（`member:<role>` 槽除外，用于记录成员名），且文件必须在当前工作区内。
- `pipeline_gate` 在证据缺失时拒绝推进，并逐条列出缺什么。
- requirements 闸门：先像 `superpower-brainstorming` 那样**一次只问一个问题**，把目标、范围、验收标准、失败模式、优先级、非目标问清，写 `requirements.md`；用户明确确认后传 `userConfirmed: true`，并把用户确认的原话放进 `note`（≥8 字，留作审计）。没过闸之前不允许开始侦察。
- design 闸门必须显式传 `userConfirmed: true`（用户已批准设计文档）。
- options 闸门默认要 `option-a` + `option-b`；当 `optionist-b` 角色被禁用时自动只要求 `option-a`。
- implement 闸门要求 review 文件里有 `VERDICT: pass` 且没有 `needs_revision`（读取窗口 1 MB）。
- `pipeline_cancel` 可取消未完成流水线（`workspace` 可指向别的工作区）并释放全局锁；`pipeline_start({ restart: true })` 也会顶掉遗留流水线。
- 同一工作区的状态读改写按工作区串行（进程内锁），避免并发工具调用丢更新。

## 使用方式

1. 在设置页确认角色表。默认角色不绑定厂商模型（路由留空＝继承队长），可直接用，也可在角色卡里逐行选 `provider`/`model`，或在插件配置里填 `defaultProvider` / `defaultModel` 统一指定。
2. 让队长 `pipeline_start` 开流水线。
3. 队长用 `subagent` 派成员，成员产出写到工作区，队长 `pipeline_artifact` 登记。
4. 每过一关 `pipeline_gate`，全部完成后 `pipeline_finish`。

## 限制

- 整个 profile 同时只有一个活动 pipeline：锁文件在 DSH home 下，换工作区也会被拒绝；崩溃留下的陈旧锁会自动失效，也可以用 `pipeline_cancel` 主动取消。
- 闸门是**完成时校验**，不是沙箱：成员共享同一工作目录，写作用域仍需人为切分。
- requirements / design 的“用户已确认”由队长通过 `userConfirmed` 记录（requirements 另存 `note` 原话），工具无法验证真人点击。
- 成员由队长用内置 `subagent` 生成，插件本身不 spawn、不调度。
