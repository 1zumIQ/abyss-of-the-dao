# ADR：跨 workspace 死导出与残留清理（catalog 子路径、catalog-data/build、scripts 工具面）

> 状态：Proposed
>
> 日期：2026-08-21
>
> 依据：[`../architecture/project-structure.md`](../architecture/project-structure.md)
> 第 6 节（公开入口必须显式注册且与实现一致）、[`../../AGENTS.md`](../../AGENTS.md)
> 的 implementation quality 规则

## Context

对 `packages/*` 全部 exports map 与 `apps/scripts` 工具面做逐入口 `rg` 消费者分类
（生产语料 = `apps/*/src`、`packages/*/src`、tooling 运行脚本；测试/文档单独计），
确认以下死面。近期清扫（`7a0913682`、`595605a97` 等）已删除 barrel 与多个死模块，
以下是残留。

**公开 exports 死面**

1. `@daoyuan/catalog/embed/protocol/workshop-dymod/identifiers`
   （`packages/catalog/package.json` exports 项 + `src/embed/protocol/workshop-dymod/identifiers.ts`）：
   仅导出 5 行的 `workshopDymodAssetIdSchemaV1`。全仓（静态+动态 import）零消费者；
   符号实际经 `contracts.ts:7,18` 的相对 import + re-export 存活，而 `contracts` 正是
   全部 10 个真实消费者使用的登记入口。该子路径在历次删除清扫中因 re-export 幸存。
2. `@daoyuan/catalog-data/build`（`packages/catalog-data/package.json` exports 项 +
   `src/build/build-data.ts`）：数据集构建 CLI 模块的公开导出（约 18 个 path/fingerprint
   helper）。零静态或动态 import；文件本身经 `build:data` 脚本以 tsx 直接执行，helper
   仅被同目录 `build-data.test.ts` 以**相对路径**引用——删除 exports 项不破坏任何调用。
3. catalog-data 内部自用子路径 ×3：`./applause-registry`（2 个消费者全在包内：
   `build/build-data.ts:70`、integration test）、`./term-summary-contract`（3 个消费者
   全在包内 + module-boundaries 配置 4 条边）、`./term-summary-prompt`（唯一消费者在
   包内）。app 侧经登记的 `./term-summaries` re-export 消费这些符号。三者中
   `term-summary-contract` 本就不在 `project-structure.md` §6.6 清单上；另两个虽在清单
   上但无外部生产消费者。

**scripts 工具面死代码**

4. `encodeScriptReleaseManifest`（`apps/scripts/tooling/script-release-manifest.ts:229`）：
   manifest→envelope 编码器，生产路径只用 `serializeScriptReleaseManifest`（:236 内部
   调用它）。仅自身测试引用（`script-release-manifest.test.ts:84,112,119`）。
5. 多余 `export` 与死类型：
   - 死类型 `UnwrapOptions`（`src/modules/catalog/terms/widget/highlighting/highlight-dom-applier.ts:479`，
     全仓零引用；`unwrapWidgetTerms` 用位置参数，属投机泛化残留）。
   - 仅文件内使用的导出常量：`DEFAULT_SCRIPT_ASSET_ORIGIN`、`DEFAULT_SCRIPT_APP_ORIGIN`、
     `DEFAULT_SCRIPT_PROD_ZONE_ORIGIN`、`DEFAULT_SCRIPT_PREVIEW_ZONE_ORIGIN`
     （`build-script-assets.ts:52–58`）。
   - 仅文件内使用的导出 helper：`computeTermMatcherCapabilities`（`term-matcher.ts:44`）、
     `isBlockLikeElement`/`isForcedBreakElement`/`isTransparentHostElement`
     （`text-snapshot-policy.ts:64–88`）、`termOwnsSpanText`（`highlight-dom-diff.ts:192`）。
6. `requireCanonicalJson` 与 `canonicalizeJson` 双命名（`packages/schema/src/canonical-json.ts:192–194`
   为 3 行别名）：两者生产均大量存活（221 vs 60 处引用），语义无差别、无文档区分。
   属低紧迫度的 API 面冗余。

**残留杂项**

7. 陈旧测试文件名：`apps/scripts/tooling/run-streaming-perf-compare.test.ts`——被退役的
   comparator（`2026-08-18-retire-historical-streaming-perf-comparator.md`）删除后该文件
   转测 `e2e/streaming-static-server`，但保留旧名（AGENTS.md 要求测试名准确）。
8. 死 Tailwind 排除源：`apps/wiki/src/shared/styles/tailwind.css:4` 的
   `@source not "../../../../../tooling/architecture/baselines"`——`95e0c3e0a` 删除
   baselines 目录后该行幸存，指向不存在的路径。
9. 重复根脚本别名：`package.json:80–81` 的 `test:applause:redis` 与 `test:redis:provider`
   为同一命令的两个名字，分别被不同文档引用
   （`docs/operations/applause-counter-operations.md:185` vs turbo.json/archive 文档）。
10. `server-only` vitest alias 块 ×6 份逐字节相同拷贝（`apps/check-ip`、`packages/auth`、
    `packages/catalog-data`、`packages/monitoring`、`apps/wiki`、`apps/workshop` 两个
    vitest 配置）：`@daoyuan/config/testing` 已有共享家，可导出就绪的 alias 数组。

## Decision

1. 删除第 1 项 exports 项与文件（regex 内联进 `contracts.ts`）；删除第 2 项 exports 项，
   并把 `build-data.ts` 的 18 个 `export` 收敛为模块内（测试相对引用不受影响）；
   第 3 项三个子路径改为包内相对 import 并从 exports map 删除，同步删除
   module-boundaries 配置中对应 4 条边与 `project-structure.md` §6.6 清单行。
2. 第 4 项：`encodeScriptReleaseManifest` 内联进 `serializeScriptReleaseManifest`，
   3 处测试改走生产入口。
3. 第 5 项：删除死类型；收回 8 处多余 `export`。
4. 第 6 项：保留双命名现状（221 处改名的 churn 大于收益），但在
   `canonical-json.ts` 别名处加注释声明两者等价、新代码统一用 `requireCanonicalJson`。
   若未来触碰相关文件时顺手收敛，不设专项。
5. 第 7–10 项：测试文件更名为 `streaming-static-server.test.ts`；删除死 `@source not`
   行；删除 `test:applause:redis` 别名并更新 operations 文档一行；
   `@daoyuan/config/testing` 新增共享 alias 导出，6 处配置改为单行 import。

### Rejected alternatives

- **保留 `identifiers` 子路径"以防外部消费者"**：仓库为私有 monorepo，exports map 的
  意义就是显式注册；零消费者的子路径是登记噪声，与 §6.5"公开入口必须显式注册"的精神
  相悖。
- **把 `requireCanonicalJson`/`canonicalizeJson` 二选一改名**：60 或 221 处机械改名
  属纯 churn，无行为收益；注释声明等价即可。
- **`isWellFormedUnicode` 换用 ES2024 内建 `String.prototype.isWellFormed()`**：技术上
  成立（Node ≥20.12 / Safari 17.4+ 均支持，可删约 25 行实现+专属测试），但仓库 tsconfig
  显式钉在 ES2022 lib，且该函数被打进 SillyTavern 宿主的 Widget 产物，浏览器兼容矩阵
  由 Widget 消费方决定。这是有记录的权衡而非漂移，不提案。

## What we give up

- 三个 catalog-data 子路径作为"未来跨 app 消费者"的预留入口；出现真实第二消费者时按
  AGENTS.md 门槛重新注册（成本一行 exports 项）。
- `@daoyuan/catalog-data/build` 作为公开 API 的可能性；CLI 仍经 `build:data` 完整可用。

## Acceptance criteria

- `rg -n "workshop-dymod/identifiers|catalog-data/build|catalog-data/applause-registry|catalog-data/term-summary-contract|catalog-data/term-summary-prompt" -g '!pnpm-lock.yaml'` 零命中（docs 更新后）。
- `rg -n "encodeScriptReleaseManifest|UnwrapOptions" -g '!node_modules'` 零命中。
- `pnpm validate:module-boundaries` 通过（含删除的 4 条边）；`pnpm typecheck`、
  catalog/catalog-data/scripts/wiki 相关测试套件全绿；`build:data` 正常执行。
- `project-structure.md` §6.5/§6.6 与实际 exports map 一致。

## Risks

- exports map 删除对仓外不可见（私有仓库、无 npm 发布）；唯一破坏面是仓内 import，
  已证明为零。
- `term-summary-contract` 的 4 条 module-boundaries 边删除后，若包内改用相对 import，
  边自然消失；`validate:module-boundaries` 会立即验证。
