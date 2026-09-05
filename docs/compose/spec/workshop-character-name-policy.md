---
feature: workshop-character-name-policy
status: delivered
updated: 2026-09-05
branch: dev-cf
commits: 97867fdef02c1db04631e5f0ae07190206a3993c..d170074bcd278bc3019ce0e035b5cce8b3ecfcba
---

# Workshop 角色条目名称校验

> 实现组织更新：名称规则现已迁入 [共用规则引擎](./workshop-rule-engine.md) 的作者规则集，
> 编辑器和完整校验绑定同一 rule；安装规则集按用户确认继续不选用它。本文记录的行为与
> 原交付范围保持不变，下方报告保留首次交付历史。

## Report

**What was built** — 角色名称输入框现在始终显示命名说明，并通过可访问描述关联到输入框。
中英文冒号名称在失焦后进入既有问题提示，点击提示可回到名称字段，改为合法姓名后本地
提示消失。草稿仍可暂存待修复内容。

Content domain 的简单名称策略由编辑器和新增 `character.name` 规则共同使用；当前
`2026-09-05.v1` ruleset 以 error 阻断带冒号 character 名称的新提交，允许 `·`，且不限制
普通世界书名称或角色的世界书字段。所有 shipped schema 和安装验证器保持原有契约，
真实签名包回归证明历史冒号名称仍能通过安装内容验证并原样保留；待审 Submission
继续使用其冻结报告。没有增加依赖、迁移、版本兼容分支或通用校验框架。

**Verification** —

- PASS `pnpm --filter @daoyuan/workshop exec vitest run --config vitest.config.ts src/modules/validation/server/runner.test.ts src/modules/authoring/ui/editor/local-validation.test.ts src/modules/authoring/ui/editor/entries/EntryWorkspace.test.tsx`：3 files / 53 tests。实现前同命令为预期 RED：11 failed / 42 passed，失败分别来自缺失名称 finding、字段提示和可访问说明。
- PASS `pnpm --filter @daoyuan/workshop exec vitest run --config vitest.config.ts src/modules/dymod/server/transport-verifier.test.ts`：25 tests，包含两类冒号名称的真实签名验证；该文件 ESLint 也通过。主代理随后通过完整 Workshop unit 获得同一文件的新鲜结果。
- PASS `pnpm check:affected`（实现提交的正常 pre-commit）：28/28 tasks，21 cache hits；fresh Workshop typecheck、lint、unit 524 files / 4127 tests、workflow 8 files / 9 tests、Cloudflare workflow 7 files / 36 tests。
- PASS `pnpm validate:module-boundaries`：3,535 个生产源码文件。提交前 `git diff --cached --check` 通过。
- PASS fresh independent review：对上述固定范围分别审查规格符合性、正确性、代码库一致性与复杂度，无 critical 或 actionable finding。
- 本次验证覆盖组件交互、规则执行、签名包消费者和静态边界；未运行完整 build、浏览器 E2E 或远端操作。

**Journey log** —

- 先区分作者规则与已发布内容 schema；安装消费者不执行 active authoring ruleset，因而无需新增历史版本分发或兼容层。
- 名称提示独立于严格内容解析产生，避免其他数字字段处于草稿临时字符串状态时漏报非法名称。
- 复用当前 ruleset 身份使旧草稿校验结果自然过期，同时保留已经冻结的待审 Submission 和已发布 artifact 历史。

## [S1] Problem

角色条目的 `displayName` 会原样进入 Workshop 角色注入候选。作者使用「扩展角色：xxxx」
或「角色详情：xxxx」作为条目名称时，前缀也会被当成姓名使用；编辑器和统一 package
校验目前都没有说明或阻止这种命名。

## [S2] Design

### [S2.1] Shared authoring policy

- 仅 `type: character` 的 `content.displayName` 禁止半角 `:`、全角 `：` 与英文下划线 `_`，
  无论出现在哪个位置，也无论条目是否启用。姓名中的 `·` 和其他原本合法的字符仍允许。
- 规则不限制普通世界书名称、Regex 名称、package 名称或角色条目的世界书正文、comment、
  keys。不自动剥离前缀、替换冒号或改写用户内容。
- Content domain 拥有一个简单的名称检查，由编辑器本地提示与统一 Validation entries
  规则复用。当前 `character.name` rule v1 的错误码为 `character_name_contains_forbidden_character`，
  severity 为 `error`，定位到对应 entry 的 `/content/displayName`；当前 ruleset 标识更新
  为 `2026-09-05.v1`，编辑器 ruleset 为 `editor-entry.v1`。用户确认本轮规则尚未发布，
  英文下划线限制直接纳入 v1，不另起版本；此确认不改变其它已发布契约的生命周期。

### [S2.2] Editor feedback

- 角色名称输入框始终显示命名说明，明确禁止「扩展角色：…」「角色详情：…」等带冒号
  的名称及英文下划线 `_`，并说明可以使用 `·`。说明通过 `aria-describedby` 关联输入框。
- 沿用现有字段失焦后的本地问题提示与点击问题定位机制；修正名称后提示消失。名称检查
  不因其他字段处于草稿临时输入状态而缺失。
- 草稿继续允许暂存尚未通过校验的名称，方便继续编辑和修复；提交前由统一校验阻断。

### [S2.3] Published package compatibility

- 这是当前作者校验策略变更，不修改 shipped Draft、Submission、ReleaseDocument、签名
  `.dymod`、安装计划或 Tavern durable state 的 schema、签名和名称读取规则。
- 已发布包的消费者安装通过独立的 artifact signature/content/closure verification；它不
  执行作者侧 active ruleset，因此历史包携带冒号或英文下划线的角色名称仍能通过既有安装验证。
  `rulesetVersion` 标识作者校验结果，不是按包版本选取旧规则的分发器。
- 从历史包创建新草稿后，重新运行当前 package 校验必须遵守新规则。历史报告和已发布
  artifact 保持原有字节，不增加白名单、版本分支、迁移、安装兼容层或历史规则执行器。
- 已经冻结并进入审核的历史 Submission 继续遵循原有审核合同和报告，不被当前规则集
  追溯作废；新的作者校验运行采用新规则。

### [S2.4] Verification and review

- 用当前 ruleset runner 回归证明冒号和英文下划线阻断提交、错误定位正确、`·` 与非 character 名称通过。
- 用本地校验和真实组件交互回归证明填写说明、失焦提示、问题定位和改名恢复。
- 用真实签名 artifact 消费者校验回归证明带冒号或英文下划线的已发布角色包仍可验证安装内容。
- 完成相关 typecheck、lint、module boundaries 和本地提交门禁后，fresh reviewer 独立检查
  规格、正确性、代码库一致性及复杂度；不以新增兼容框架换取历史安装通过。

## [S3] Out of Scope

- 不修改角色注入、候选选择、Tavern 名称 marker 或已安装内容，不引入姓名清洗。
- 不更改跨 app、route、workspace、部署边界或公共命令，不增加依赖。
- 不 push、部署、发布 CDN 或写远端数据库、Registry、R2、Tavern。

## Tasks

- [x] T1: 建立名称规则与编辑器回归 — acceptance: 禁用前缀、中英文冒号及字段恢复的回归
  在实现前因预期行为缺失而失败 (covers: S2.1, S2.2, S2.4)
- [x] T2: 接入共享名称策略与统一规则 — acceptance: 当前校验拒绝 character 冒号名称并准确
  定位，编辑器显示说明与本地提示，其他名称和草稿暂存保持原有行为 (covers: S2.1, S2.2; depends: T1)
- [x] T3: 验证历史安装与完成独立审查 — acceptance: 签名历史包安装验证回归、相关静态检查
  与提交门禁通过，独立审查确认符合规格且没有不合理复杂度 (covers: S2.3, S2.4; depends: T2)
