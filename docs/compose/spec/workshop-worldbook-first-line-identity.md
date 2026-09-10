---
feature: workshop-worldbook-first-line-identity
status: delivered
updated: 2026-09-10
branch: ui
commits: 2310ababc7ec25270e855d1af3133494d11f1d82..aea851fe8f5d27a644d33c7623dd6814c012296d
---

# 世界书首行名称定位

## Report

**What was built** — 主世界书按 UID 唯一寻址，本地 comment 首行严格匹配官方完整标题。LF/CRLF 后允许附加信息，不做空白裁剪、大小写折叠或第三方格式识别；内置人物使用相同规则。不同 UID 的同名条目不再成为身份候选，重复 UID 即使仅有一个名称匹配也仍被拒绝。

领域绑定与诊断共用无依赖的名称比较叶子，并为现有 UI/domain 严格边界登记精确入口。Regex 保留完整名称与 UUID 联合证据。原始标题、正文、哈希与控制器写入实现保持原样；新增回归验证开关应用保留多行备注，以及 prepare 后修改备注时在任何写入前返回 stale。相关架构文档统一到 D24。

**Verification** — 以下命令均已等到最终退出结果。未运行浏览器 E2E 或生产构建；未修改用户文件、推送、合并或发布。

| 工作目录 / 命令 | 结果 |
| --- | --- |
| `apps/workshop`: `./node_modules/.bin/vitest run --config vitest.config.ts src/modules/local-preview/domain/card-manifest-binding.test.ts src/modules/local-preview/ui/view-model/diagnostic-overlay.test.ts` | 新增回归首次为预期红灯：6 failed / 58 passed；实现与旧规则测试迁移后最终 2 files / 63 passed |
| `apps/workshop`: `./node_modules/.bin/vitest run --config vitest.config.ts src/modules/local-preview` | PASS，60 files / 842 tests |
| `apps/workshop`: `./node_modules/.bin/vitest run --config vitest.config.ts src/modules/local-preview/domain/card-manifest-binding.test.ts src/modules/local-preview/ui/view-model/diagnostic-overlay.test.ts src/modules/local-preview/worker/tavern-apply-plan.test.ts` | PASS，3 files / 105 tests |
| `apps/scripts`: `./node_modules/.bin/vitest run --config vitest.config.ts src/modules/workshop/tavern/controller/controller.test.ts` | PASS，1 file / 95 tests |
| `apps/workshop`: `./node_modules/.bin/tsc -p tsconfig.json --noEmit`、`./node_modules/.bin/tsc -p tsconfig.test.json --noEmit` | PASS；首轮测试类型检查暴露可选 details 未收窄，修正后通过 |
| `apps/workshop`: `./node_modules/.bin/eslint src/modules/local-preview/domain/card-entry-name.ts src/modules/local-preview/domain/card-manifest-binding.ts src/modules/local-preview/domain/card-manifest-binding.test.ts src/modules/local-preview/ui/view-model/diagnostic-subjects.ts src/modules/local-preview/ui/view-model/diagnostic-overlay.ts src/modules/local-preview/ui/view-model/diagnostic-overlay.test.ts --max-warnings=0` | PASS；首轮提示精确领域入口未登记，补齐后通过 |
| 根目录：`pnpm validate:module-boundaries` | PASS，3989 production sources |
| `tooling/verification`: `./node_modules/.bin/vitest run --config vitest.config.ts tests/workshop-public-initial-graph.test.ts tests/module-boundaries.test.ts tests/eslint-module-boundaries.test.ts` | PASS，3 files / 72 tests |
| 根目录：`node_modules/.bin/tsx --tsconfig apps/workshop/tsconfig.json`（只读 stdin 对照脚本） | PASS；使用 published loader、实际 `decodeLocalSnapshotBytes` 和 `bindLocalSnapshotToCardManifest`，逐一读取 7 个版本的官方 source.json，对原始标题、LF 备注、CRLF 备注执行共 6537 次世界书定位；全数成功，未写入数据 |
| `apps/scripts`: `./node_modules/.bin/vitest run --config vitest.config.ts tooling/build-character-creator.test.ts` | PASS，5 tests；首次默认并发提交钩子中该未改动用例超过 5 秒，单独复跑及后续全量检查通过 |
| 根目录：`pnpm check:affected --concurrency=2` | PASS，42/42 tasks；Workshop 4761、Scripts 768、Wiki 1737 passed / 34 skipped、verification 115 tests，包含类型检查、lint、workflow 和边界门禁 |
| 实现提交的 Husky `pnpm check:affected` | PASS，42/42 tasks，复用刚完成的验证缓存；未绕过钩子 |
| `git diff --check` | PASS；独立审查对上述提交范围再次确认 |

独立审查对规范符合性、正确性、代码库一致性及新增复杂度均判定 PASS，无待修问题。审查未重复已通过的重测试；代码审查范围为 frontmatter 所记区间，文档收尾提交位于该区间之外。

**Journey log**

1. UID 必须先唯一，再判断名称；先过滤标题会掩盖重复 UID，导致预览与写入寻址不一致。
2. 展示层也会判断名称是否匹配，必须复用领域比较函数；严格模块边界要求登记该轻量叶子，不能为复用而引入绑定聚合实现。
3. 首次全量并发出现未改动测试超时；降低任务并发后完整门禁通过，未扩大改动去修改无关测试或提高超时。

## [S1] Problem

本地世界书在标题后追加换行备注时，完整 comment 不再等于官方标题，导致内置条目无法定位。绑定与诊断展示各自比较名称，也容易出现识别成功但提示名称不匹配的分叉。

## [S2] Design

- 已精确确定 CardManifest 后，仅在当前主世界书中按官方 UID 收集候选。零个为 unmatched，多个为 ambiguous；恰好一个且本地 comment 首行严格等于官方完整标题时才定位成功。UID 唯一性先于名称过滤；不同 UID 的同名条目不影响结果，也不作为回退候选。
- 第一行承担名称，后续行允许附加信息。以 LF 或 CRLF 分行；不 trim、不忽略大小写、不跳过空行、不做 contains 或第三方格式识别。孤立 CR 不作为分行规则。
- 按 sourceType=worldbook 应用上述规则，覆盖普通世界书及内置人物。Regex 保持 UUID/完整名称联合证据与唯一性规则；角色卡名称、安装标记和归属控制词条保持原规则。
- 领域绑定与诊断展示共用一个轻量名称比较函数；为 UI 跨现有严格领域边界注册该无依赖叶子的精确入口，不导入绑定聚合实现。不引入服务层、依赖包或策略注册框架。文件导入与 Tavern 读取继续共用现有绑定入口。
- 原始 comment、后续信息和正文完整保留。文件原始记录哈希与 Tavern observable 哈希维持各自已发布口径；标题变化允许文件为 modified、Tavern 为 exact，二者都保持定位。定位诊断现有 warning/组件准入行为保持不变。
- 应用计划继续使用已有来源引用，控制器按世界书名与 UID 唯一寻址。目标标题在 prepare 后发生变化时，完整状态复核拒绝写入，即使首行未变。主世界书只更新开关。
- 测试覆盖 LF/CRLF、完整相等、空行/空白/前后缀拒绝、重复 UID（包括损坏名称）、不同 UID 同名、人物词条、两种输入路径、Regex 不放宽、诊断一致、写入保留与并发变化。官方已发布定位记录用对照检查确认首行规则不引入碰撞。

## [S3] Out of Scope

不改第三方工具或用户文件；不更改已发布 Manifest、哈希、协议 schema 或持久化格式；不扩大标题长度上限；不增加名称修复界面；不推送、合并或发布。

## Tasks

- [x] T1: 统一世界书候选与名称比较、同步诊断和架构规范 — acceptance: 两条输入路径按 UID 唯一与首行相等定位，人物被覆盖，Regex 原规则保留，诊断不再自行使用不同的名称比较规则 (covers: S2)
- [x] T2: 验证现有写入链路与原始数据保留 — acceptance: 附加文本在开关应用后保留；prepare 后修改附加文本会拒绝写入，重复 UID 继续在写入前失败 (covers: S2)
- [x] T3: 完成相关测试、类型检查与独立审查 — acceptance: 验证有最终结果，审查分别覆盖规范、正确性、一致性及复杂度，关键问题已闭合 (covers: S2; depends: T1, T2)
