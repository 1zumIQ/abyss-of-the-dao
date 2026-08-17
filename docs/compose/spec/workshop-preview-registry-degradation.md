---
feature: workshop-preview-registry-degradation
status: delivered
updated: 2026-08-17
branch: codex/workshop-preview-registry-degradation
commits: 55d0732758dcd17244fe1ccb55d9066e555a920b..4be288bec069865de391c602db26079fd4cc2bf3
---

# Workshop Preview Registry Degradation

## Report

### What shipped

- 将 local-preview 的 Registry availability 建模为 `idle | available | unavailable`，与一次性
  action failure 分开保存；Registry 故障按 session 生命周期保留，不会被成功 action 或已过期
  action 覆盖，只有 accepted Registry source 才恢复为 available。
- Registry bootstrap 保留既有隐私安全 reason，failure policy 分别产生 Registry/action UI 投影和
  report 投影。UI 复用五类 Registry presentation，不显示精确 reason 或原始异常，也不再承诺无
  Registry 时能够查看已安装版本。
- workspace 与 dock/panel 复用同一个 failure notices 组件，可同时展示 Registry warning 和当前
  action failure。Sentry client reporter 与最终 `beforeSend` privacy gate 均按
  `reason -> code -> kind` 细分 fingerprint。

### Verification

- `pnpm --filter @daoyuan/workshop exec vitest run src/modules/local-preview src/platform/observability/client`
  — PASS，49 files / 455 tests；其中一次并行运行出现既有 Tavern lazy-load 调度抖动，单文件复现和
  随后的顺序完整重跑均通过，未修改或削弱该测试。
- `pnpm --filter @daoyuan/workshop exec vitest run src/platform/observability/sentry-privacy.test.ts src/platform/observability/client/client.test.ts`
  — PASS，2 files / 6 tests，覆盖最终 Sentry privacy boundary 的 same-code/different-reason 分组。
- `pnpm --filter @daoyuan/workshop typecheck` 与 `pnpm --filter @daoyuan/workshop lint` — PASS。
- `pnpm --filter @daoyuan/workshop build:cloudflare` — PASS，仅有既有 chunk size warning；
  `pnpm --filter @daoyuan/workshop build:vercel` — PASS。
- 最终实现提交的 affected pre-commit gate — PASS：42/42 tasks；Workshop 473 files / 3636 tests；
  workflow 8/8；Workers 15/15；module boundaries 3406 production sources。
- 独立 reviewer 检查完整 reviewed range，并在修复最终 fingerprint override 后复核：Spec compliance、
  Correctness、Codebase consistency 均通过，无剩余 critical finding。

### Journey log

1. 回归测试先证明旧实现会丢失 Registry reason、输出不实降级文案，并在成功导入后清除 warning。
2. Registry availability 的所有权从 action 生命周期中拆出；并发回归进一步证明晚到的 Registry
   故障也不能被更新 action 抑制。
3. 既有 Registry failure presentation 成为 UI 分类的唯一语义来源，避免 local-preview 复制分类。
4. 独立审查发现 client fingerprint 会被最终 `beforeSend` 覆盖；修复后在最终出站边界验证 reason
   分组，而不只检查中间 mock。
5. 远程 Registry 重新生成、rebaseline、上传和发布保持在本次范围外，未执行任何外部写入。

## [S1] Problem

本地配置预览把 Registry 不可用和一次性 action 失败都存进同一个 `error`。每次读取角色卡、
修改意图或执行其它 action 前都会清空该字段，因此 Registry bootstrap 失败产生的 warning 会在
后续 action 成功时消失，尽管 Registry 仍未被接受。降级导入只能读取角色卡的通用结构，无法在
没有 Registry 的情况下把卡内内容映射为已安装 release；现有文案却承诺“仍可查看角色卡中的
已安装内容”，与实际的 `installedReleases: []` 不一致。

Registry 接受链路已经产生隐私安全的 `WorkshopRegistrySnapshotFailureReason`，但 local-preview
bootstrap 把它压缩成通用 `REGISTRY_INVALID` / `REGISTRY_LOAD_FAILED`。UI 无法区分连接、时效、
完整性和信任失败，错误报告也丢失了能够定位问题的稳定 reason。当前 failure disposition 同时
决定 UI 与报告，进一步把用户文案、状态所有权和运维诊断耦合在一起。

## [S2] Registry 与 action 状态所有权

- local-preview context 使用可判别的 Registry availability：`idle` 表示尚未完成首次接受，
  `available` 携带已接受的 `current | last-known-good` source，`unavailable` 携带 Registry 专属的
  安全 UI failure。一次性 action failure 独立保存，不再复用同一字段。
- action 开始时只清除上一条 action failure。Registry unavailable 必须跨成功的角色卡导入、意图
  修改和其它 action 保持；只有同一 session 确认 Registry bootstrap 成功并发布 accepted source
  后，才切换为 `available` 并清除 Registry failure。
- Registry 不可用时保留现有 generic local-preview 降级：角色卡仍可读取并显示通用结构，但未被
  Registry 认证和映射的 installed release 不得显示为已识别内容。该状态不引入离线猜测、旧
  Registry reader 或基于卡内名称的启发式匹配。
- Registry failure 与 action failure 可以同时存在。两个状态各自更新、各自恢复，不能因其中一个
  成功或失败而覆盖另一个。

## [S3] 报告与 UI 投影分层

- Registry load boundary 把既有 `WorkshopRegistrySnapshotFailureReason` 作为安全诊断字段保留在
  `WorkshopPreviewBootstrapError`；freshness error 映射到对应时效 reason，未知边界只降级为
  `UNKNOWN`。不跨边界保留原始 message、URL、响应体、校验 issues、签名或索引内容。
- failure policy 分别返回 `ui` projection 和 `report` projection。`ui` 明确目标为
  `registry | action`，只包含安全、可操作的展示模型；`report` 独立携带稳定 kind/code、精确安全
  reason、category、phase 与 retryable。Sentry fingerprint 优先使用 reason，使不同 Registry
  失败不会被通用 bootstrap code 合并成一个不可诊断的问题。
- Registry UI 复用现有 Registry failure presentation，把 reason 收敛为 connectivity、freshness、
  integrity、trust 或 unknown 五类用户语义。UI 不展示精确 reason，也不展示原始异常细节；文案
  说明目录能力不可用及重试方式，不再承诺能够查看已安装版本。
- Registry acceptance / integrity / trust 等可行动 bootstrap 失败继续进入既有隐私安全 client
  reporter；action superseded、正常 generic fallback 和未形成新失败的成功 action 不新增报告。

## [S4] 复用的 UI 展示

- 增加一个 local-preview 自有的 failure notices 组件，由完整 workspace 与 dock/panel 共同使用，
  统一渲染 Registry warning 和 action alert，避免两处继续手写相同分支。
- Registry notice 与 action notice 使用现有 `WorkshopNotice` 视觉和可访问语义；两者同时存在时均
  可见，Registry 在前、当前 action failure 在后。现有布局、图谱、操作区和移动端结构不变。
- 公开 context 不再暴露含义重叠的单一 `error` 与裸 `registrySnapshotSource`；调用方读取
  Registry availability 和 action failure，从类型上阻止再次覆盖长期能力状态。

## [S5] Verification

- 先用回归测试证明：Registry bootstrap 失败后执行成功的角色卡导入不会清除 Registry warning；
  后续 Registry bootstrap 真正成功才会清除它；action failure 可以独立出现和清除。
- 验证 `INDEX_INTEGRITY_INVALID` 从 Registry client 进入 bootstrap safe reason，报告保留精确 reason，
  UI 只显示 integrity 类别且页面不出现原始异常细节。
- 通过用户可观察的 notice 语义验证 workspace 同时显示 Registry 与 action failure，不断言内部
  DOM 结构、BEM 类名或完整文案。
- 运行 focused local-preview / observability tests、Workshop typecheck 与 lint；若影响 app build
  graph，再运行对应 Cloudflare 与 Vercel build gate。完成新鲜验证后再进行独立 review。

## [S6] Out of Scope

- 不重新生成、rebaseline、上传或发布 Preview/Production Registry，也不修改远程 R2、数据库、
  Cloudflare 或 Sentry 配置。
- 不放宽 Registry schema、签名、hash、freshness 或 trust 校验，不为旧 Registry 增加兼容 reader。
- 不实现无 Registry 的 installed-release 猜测或历史版本识别；恢复已安装内容识别仍要求发布与
  当前 schema 匹配的 Registry。
- 不改 Worker/Tavern 跨 realm protocol、角色卡格式、求解器行为、应用流程或全局错误系统。

## Tasks

- [x] T1: 保留 Registry 安全 reason 并拆分 UI/report failure projection — acceptance: Registry bootstrap error 保留稳定 reason；report 以 reason 细分，UI 只呈现安全类别且不泄露原始异常 (covers: S3)
- [x] T2: 建立独立的 Registry availability 与 action failure 状态 — acceptance: Registry unavailable 跨成功 action 保持，accepted source 才恢复 available，action failure 可独立清除 (covers: S2; depends: T1)
- [x] T3: 复用 failure notices 并迁移完整 workspace 与 dock/panel — acceptance: 两个 surface 使用同一组件；Registry 与 action failure 同时存在时均可见，且 Registry 文案不承诺已安装内容可用 (covers: S4; depends: T2)
- [x] T4: 完成回归、静态检查和必要 build 验证 — acceptance: focused tests、Workshop typecheck/lint 通过或有明确 pre-existing blocker，并完成独立 review (covers: S5; depends: T1, T2, T3)
