---
name: superpower-team-start
description: 启动 Superpowers 超级团队的完整操作手册。当用户说“用超级团队 / 走团队流程 / 开始设计并实现 / 让团队做这个”时使用：按 pipeline_start → 需求确认 → 侦察 → 方案发散 → 设计确认 → 计划 → 实现 → 评审 → 集成 带队跑完，并说明每个闸门要哪些落盘证据。纯问答或单文件小改不要用。
---

# 启动超级团队

这条流水线把 superpowers 方法论变成一条**带闸门的团队流程**：每个阶段有固定角色、固定产物，证据没落盘就过不去。

## 开跑前检查

1. **角色表已配好**：侧边栏「超级团队」面板（或插件配置页），确认每个角色的 provider/model/effort 可用。
2. **路由在允许列表里**：`subagent-model-selection-settings.allowedModels` 必须包含该角色的 provider/model，否则派成员会被会话策略拒绝。
3. **当前没有别的流水线**：同一时间只允许一条（全局锁）。`pipeline_status` 显示 `active: false` 才能开新的。
4. **工作区干净、写作用域可切分**：成员共享同一个工作目录，两个成员不能改同一个文件。

## 第 1 步：开流水线

```
pipeline_start({ topic: "一句话说清这次要做什么", mode: "full" })
```

- `mode: "full"`：设计到编码全流程；`mode: "brainstorm"`：只做到计划为止（`plan` 闸门过后直接进入 `done`，可立即 `pipeline_finish`）。
- 返回 `teamId`、快照的 `roles`、`nextGate`。
- 此时把角色表记在手上。有显式路由的角色，派成员时**显式**传 `provider` + `model`（+ 角色里写的 `reasoningEffort`）；标记「继承队长」的角色**不要传** `provider`/`model`，让它继承队长当前模型。
- 安装后默认角色全部不绑定厂商模型（路由为空＝继承队长）；想统一指定，在插件配置里填 `defaultProvider` / `defaultModel`，或在角色卡里逐行选。
- 若提示另一工作区有活动流水线：用 `pipeline_cancel({ workspace: "<路径>" })` 取消它，或 `pipeline_start({ restart: true })` 明确顶掉。

## 第 2 步：需求确认（requirements）

**这是开跑后第一个阶段，也是 agent 最容易跳过的一步。** 不要一上来就派侦察兵；先像 `superpower-brainstorming` / `grill-requirements` 那样，把需求问清楚。

规则：

- **一次只问一个问题**，等用户回答，再问下一个。
- 六个维度逐个过：目标（要什么结果）、范围（哪些在/不在）、验收标准（怎么算完成）、失败模式（出错时应该怎样）、优先级（冲突时先保什么）、非目标（明确不做什么）。
- 用户没答的维度要显式标成「未确认」，不要自己填默认值。
- 每得到一批答复就复述一次，确认没理解错。
- 用户说「就这样 / 确认 / 开始吧」之后，才把结论写成 `requirements.md`。

`requirements.md` 建议结构：

```markdown
# 需求确认：<topic>

## 目标
## 范围（in / out）
## 验收标准
## 失败模式与期望行为
## 优先级 / 取舍
## 非目标
## 未确认项
```

记录并过闸（**必须** `userConfirmed: true`，并把用户确认的原话放进 `note`）：

```
pipeline_artifact({ slot: "requirements", path: "requirements.md" })
pipeline_gate({ gate: "requirements", userConfirmed: true, note: "用户原话：……（≥8 字）" })
```

没拿到用户明确的「确认」之前，`pipeline_gate` 会被拒绝——这是故意的，不要自己判通过。

## 第 3 步：Brainstorm 阶段

### recon（侦察）

派 `scout`（默认 deepseek-official/deepseek-flash）：

```
subagent({ description: "侦察", prompt: "<role.executionPrompt>\n\n任务：<topic>", provider: "deepseek-official", model: "deepseek-flash" })
```

- 产出写到 `recon.md`：现状、关键文件与符号（file:line）、约束、未知项。**不许提方案**。
- 记录：`pipeline_artifact({ slot: "recon", path: "recon.md" })`；成员名：`pipeline_artifact({ slot: "member:scout", path: "<agent name>" })`。
- 过闸：`pipeline_gate({ gate: "recon" })`。

### options（方案发散）

`optionist-a` 与 `optionist-b` **并行**、互相看不到对方产物，各写 `option-a.md` / `option-b.md`（2~3 个可落地方案 + 推荐理由）。

```
pipeline_artifact({ slot: "option-a", path: "option-a.md" })
pipeline_artifact({ slot: "option-b", path: "option-b.md" })
pipeline_gate({ gate: "options" })
```

然后**只问用户一个问题**：选哪个方向（或要不要混合）。

### design（设计 + 构建者审读）

1. 派 `drafter` 写 `design.md`（intent/why、goals、non-goals、constraints、approaches 与淘汰原因、用户已定的 how）。
2. 派 `builder-check`（必须与 drafter 不同模型）以新人视角写 `findings.md`：已答 / 小事 / 只有用户能答。
3. 把「只有用户能答」的问题逐个问用户，拿到答复后更新 `design.md`。
4. **用户明确说“设计通过”之后**才过闸：

```
pipeline_artifact({ slot: "design", path: "design.md" })
pipeline_artifact({ slot: "builder-check", path: "findings.md" })
pipeline_gate({ gate: "design", userConfirmed: true })
```

### plan（实施计划）

用 `superpower-writing-plans` 写 `plan.md`：任务拆解、inScope/outOfScope、每步验证命令、提交点。

```
pipeline_artifact({ slot: "plan", path: "plan.md" })
pipeline_gate({ gate: "plan" })
```

`mode: "brainstorm"` 的流水线到这里就结束了，直接 `pipeline_finish({ summary })`。

## 第 4 步：Code 阶段

### implement（实现 + 验证 + 评审）

1. `impl-a` / `impl-b` 按 plan 分头实现，**文件不重叠**；各自先写失败测试再实现（`superpower-test-driven-development`）。
2. `verifier` 跑 plan 里的验证命令，写 `verification.md`。
3. `reviewer` 写 `review.md`，必须有一行：

```
VERDICT: pass
```

（不通过就写 `VERDICT: needs_revision` 并列出 findings，打回返工。）

```
pipeline_artifact({ slot: "review", path: "review.md" })
pipeline_gate({ gate: "implement" })
```

### integration（集成）

`integrator` 做最终合并/冒烟/清理，写 `integration.md`。

```
pipeline_artifact({ slot: "integration", path: "integration.md" })
pipeline_gate({ gate: "integration" })
```

## 第 5 步：收尾

```
pipeline_finish({ summary: "改了什么、证据在哪、遗留什么" })
```

## 工具速查

| 工具 | 用途 |
| --- | --- |
| `pipeline_start` | 开流水线并快照角色 |
| `pipeline_status` | 当前阶段、已记录证据、还需什么 |
| `pipeline_artifact` | 登记证据文件（`member:<role>` 槽登记成员名） |
| `pipeline_amend` | 替换已登记证据并记录原因（不允许静默覆盖） |
| `pipeline_gate` | 过闸；requirements / design 必须 `userConfirmed: true`，requirements 还要 `note` 写用户原话 |
| `pipeline_cancel` | 取消未完成流水线（可用 `workspace` 指定别的工作区）并释放全局锁 |
| `pipeline_finish` | 收尾写总结 |
| `pipeline_settings` | 查看设置页投影与技能目录 |

## 常见拒绝与处理

- `missing artifact slot "x"` → 先写文件，再 `pipeline_artifact`，不要跳过。
- `artifact must live inside the workspace` → 证据文件必须放在当前工作区内，不能拿工作区外的文件充数。
- `has no "VERDICT: pass" line` → review 文件里补结论；已登记过就用 `pipeline_amend`。
- `not the current stage` → `pipeline_status` 看清当前闸门，按顺序推进。
- `another pipeline ... is active` → 先 `pipeline_finish`，或 `pipeline_cancel({ workspace })` 取消遗留流水线，或 `pipeline_start({ restart: true })` 明确顶掉。
- `design gate requires userConfirmed` → 回去问用户，不要自己点通过。
- `requirements gate requires userConfirmed` / `note` → 需求还没被用户确认，回去继续问，不要先侦察。

## 用户的三种启动说法

- 全流程：「用超级团队做这个：<需求>」
- 只要设计：「用超级团队先 brainstorm 出一份设计，等我确认再写代码」
- 继续之前的：「继续超级团队，从 <阶段> 接着做」

## 硬规则

- 队长是唯一对用户说话的人；成员之间不互聊。
- 一次只问用户一个问题。
- 不跳闸门、不伪造证据文件。
- 派成员用 `subagent`；有路由就传 `provider`/`model`/`reasoningEffort`，继承角色则不传。
- 设计没被用户确认前，不写产品代码。
