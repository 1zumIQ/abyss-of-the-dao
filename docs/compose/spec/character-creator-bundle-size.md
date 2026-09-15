---
feature: character-creator-bundle-size
status: delivered
updated: 2026-09-15
branch: preview-cf
commits: 0974e3c6b..4bbc82c15
---

# Character Creator Bundle Size

## Report

**What was built** — 重塑仙缘开局创建器的构建产物从 729 KB 降到 472 KB(regex.json)。两项优化:zod 改为 external,复用酒馆助手消息 iframe 内置的 `z` 全局(与既有 Vue external 同一模式),启动门禁在 Vue 检查之后追加 `globalThis.z` v4 检查;内置开局数据池从"整池去重"泛化为"一份完整 base 池 + 顶层键覆盖",四个 core 版本的数据区从约 314 KB 降到约 160 KB。debug 产物新增 `zod.global.js` 垫片(真实入口文件 `tooling/zod-global-shim.ts`),http-crypto e2e 与 debug HTML 复用同一垫片。发布运维文档补充了宿主依赖说明。

**Verification** — `vitest run tooling/build-character-creator.test.ts`:8 通过(含数据模块逐版本 round-trip、缺 zod 门禁提示);`pnpm test:unit`(apps/scripts):923 通过;`pnpm typecheck`、`pnpm lint`:通过;`playwright test -c e2e/character-creator/http-crypto.config.ts`:2 通过(真实浏览器生产产物保存/恢复草稿);workshop `character-creator-install.integration.test.ts`:3 通过(CLI 构建 → 签名 .dymod 打包)。实测 IIFE 517K → 325K、regex.json 729K → 472K,IIFE 以 `})({},Vue,z)` 收尾、无 `__zod` 标记、重复 ero 池字符串只出现一次。

**Journey log**
- zod v4 包的 ESM 入口顶层同时暴露 classic API(`z.object`)与 `.z` 命名空间,bundle 内 `import { z } from 'zod'` external 后访问 `z.z.*`,与宿主 `globalThis.z = import * as z from 'zod'` 的形态天然兼容,无需垫片转换。
- Vite lib 模式的 `entry` 不支持纯虚拟模块(rolldown 报 UNRESOLVED_ENTRY),垫片改用真实入口文件。
- 数据池两个唯一版本仅 `restrictedFortunePresets` 差约 200 字节,顶层键覆盖即拿到绝大部分收益;更细粒度 diff 不值得。

## [S1] Problem

重塑仙缘开局创建器以 SillyTavern Regex JSON 交付,`replaceString` 内联整个创建器(当前约 730 KB)。排查(sourcemap 按生成字节归因)显示三部分构成:

- ~314 KB:四个 core 版本的内置开局数据池经 `openingDataPlugin` 整池去重后仍内联两份几乎相同的池(差异仅 `restrictedFortunePresets` 一个顶层键,约 200 字节)。
- ~81 KB:zod v4 被完整打包,而酒馆助手(JS-Slash-Runner)已在消息 iframe 中提供同名 `z` 全局(`predefine.js` 从父窗口合并,`third_party_object.ts` 注入,锁定 zod `^4.4.3`,与本仓库 catalog 一致)。Vue 已经是这种 external 模式,唯独 zod 没有。
- ~125 KB:应用本体(Vue SFC 编译产物 + catalog rules + host 适配),无可压缩空间。

## [S2] Design

### 数据池键级增量编码

`openingDataPlugin`(apps/scripts/tooling/build-character-creator.ts)在现有"整池 JSON 去重"基础上泛化为"顶层键覆盖":

- 以版本数最多的池为 `base`,整体内联一份。
- 其余每个唯一池只内联与 `base` 不同的顶层键(JSON 字符串比较),生成时运行时以 `{...base, ...overrides}` 组合。
- 所有顶层键都不同(如未来大改版)时退化为今天的整池行为,不会更差;键值差异无关键集合,与 `OpeningSourceData` 结构解耦。

导出纯函数 `createOpeningDataModule(snapshots)` 生成模块源码,单测直接求值验证每个版本解析结果与原快照逐键相等。

### zod external 化

- Vite lib 构建 `external: ['vue', 'zod']`、`globals: { vue: 'Vue', zod: 'z' }`。bundle 内 `z.z.*` 访问 classic API,与宿主注入的命名空间形态一致。
- 自包含断言从"仅允许 vue external"放宽为 `{vue, zod}`。
- `createCharacterCreatorHtml` 的启动门禁在 Vue 检查之后增加 `globalThis.z` 检查(要求 `object`/`uuidv4` 为函数,v4 专属 API),缺失时给出与 Vue 缺失同风格的可操作中文提示,不执行 payload。
- zod 包无预构建浏览器全局;新增 `buildZodGlobalShim()` 用同一 Vite 构建 API 产出 `import * as z from 'zod'; globalThis.z = z;` 的 IIFE shim(真实入口文件 `tooling/zod-global-shim.ts`):
  - debug 构建写出 `zod.global.js`,debug HTML 与 `vue.runtime.global.prod.js` 并列加载。
  - 导出该函数供 `http-crypto` e2e 的服务端注入复用,不重复实现。
- `authoring-notes.md` 执行要求补记"内置 zod(v4)";发布运维文档补充宿主依赖说明。

### 不变量

- Regex JSON 结构、`findRegex`、base64 内联、单 chunk IIFE + CSS 形态不变。
- 数据快照语义不变:`getOpeningBuiltinData` 逐版本返回与原快照相等的数据。
- 旧创建器已安装字节不受影响的既有兼容结论不变(本次只改新构建产物)。

## [S3] Out of Scope

- Workshop/Wiki 服务端 bundle 中 catalog-data 的体积(服务器 bundle,非交付瓶颈)。
- gzip/brotli 传输压缩(Regex JSON 由 SillyTavern 原样存储,无法启用)。
- ero 池内容的业务裁剪(数据完整性优先)。
- 发布动作:重新生成并发布线上 Regex 属发布流程,本次只改构建。

## Tasks

- [x] T1: zod external 化(构建配置、启动门禁、zod shim、notes、e2e 注入)— acceptance: `pnpm --filter @daoyuan/scripts exec vitest run tooling/build-character-creator.test.ts` 通过;`http-crypto` playwright 用例通过;无 `z` 全局时启动门禁显示中文提示且不执行 payload (covers: S2)
- [x] T2: 数据池键级增量编码 — acceptance: 新增单测求值生成的数据模块并逐版本与原快照深比较相等;`build-character-creator.test.ts` 全部通过;构建产物数据区显著缩小 (covers: S2)
