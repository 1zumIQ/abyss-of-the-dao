---
feature: unified-game-versions
status: in-progress
updated: 2026-09-09
branch: codex/unified-game-versions
commits: ""
---

# 统一游戏版本登记与生成输入

## Report

## [S1] Problem

固定卡源已与 Wiki 系列输入分离，但增加一版仍需在 Wiki 登记、CardManifest 登记、手写动态 import、角色池协议、创建器 enum/类型/默认值/文案，以及开局身份和数据 JSON 之间重复维护。现有 staged 测试仅验证 Wiki 编译，无法证明新增精确版本能通过真实生成器和加载器。

## [S2] Design

- `packages/catalog/src/versioning/definitions.ts` 是唯一手写游戏版本配置，集中保存 Wiki 系列及当前选择、Wiki 发布/default/termIndexLatest 策略、精确卡身份与显式能力。Wiki 系列选择与 Workshop 精确发布仍是独立决策；当前 Wiki v54 继续选择 5.4.2，所有现有发布行为不变。配置保持纯 TypeScript 数据，不依赖 Zod、Node、应用代码或 Catalog Data，不建立新 package 或通用注册框架。
- 每个精确卡条目保存 coreVersion、catalogVersion、正式名、别名、`manifest: false | { componentProfile, inheritsFrom? }`、`characterPools` 和 `opening`。组件 profile 只表达目前已有的 base/treasure/expanded 三组真实组件集合。能力必须经人工核对后显式声明，不能因 Wiki 选用、目录存在或版本号较新就自动支持创建器或发布 Manifest。角色池仍支持 5.2.0/5.3.0/5.4.0/5.4.2，创建器仍只支持 5.2.0/5.3.0。
- 保留现有 Wiki 和 CardManifest 公共入口与派生 API。支持集合、类型、精确身份查找、创建器默认自由编辑版本、版本标签和生成指南从统一配置派生。创建器默认仍为最新已支持的 5.3.0；精确名称和别名匹配规则不变。版本数据目录继续由 Catalog Data 拥有，所有角色卡读取复用同一固定路径约定。
- 清单定义的既有 codec、哈希和完整性实现归到独立 definition 入口，运行时公开 API 保持兼容；生成器只读取定义与原始输入，不导入自身生成的 Manifest loader 或开局 JSON，支持从缺失生成物启动。
- CardManifest 继续复用已审核的身份映射、严格来源匹配、覆盖和哈希校验；生成器同时生成显式字面量 dynamic import 表并检查漂移。开局数据使用现有 AST 字面量提取器生成每个声明支持版本的完整快照，并从同一 Manifest builder 生成精确 name/hash/alias 投影，替换手写 base/三个补丁及身份 JSON。生成物可包含精确版本字面量；运行时不扫描文件系统或使用无法静态分析的 import。
- 新增统一 `pnpm generate:versions` 与 `pnpm validate:versions`，复用已有生成器与校验器；现有命令继续可用。构建校验配置的唯一性、引用、规范版本、能力依赖和生成物完整性，未知版本、缺文件、身份漂移或无效能力声明失败关闭。图片、摘要、源卡、真实条目 binding 等逐版内容事实仍通过既有流程维护，不伪造数据以绕过审核。
- 不改变任何已发布 Manifest 字节/哈希、开局数据内容、精确版本 seed、Wiki 内容、公共 URL 或 durable wire。开局三条 shipped v1 lineage、已发布 Registry 和 Scripts 历史保持原 reader 语义；本次只替换支持集合的来源，不扩张或收缩实际支持。

## [S3] Out of Scope

不统一独立生命周期的 schemaVersion、数据库迁移版本、依赖包版本或 CDN release 编号；不添加真实新角色卡版本、不推断 5.4 创建器支持、不写远程服务、不 push/部署。没有通用迁移、插件、动态数据源或任意 capability 字典。

## Tasks

- [ ] T1: 建立单一版本配置与派生接口 — acceptance: 当前 Wiki 选择/策略、七份精确 Manifest 与四版角色池支持保持原样；纯协议入口不引入 codec/Node；只有一份手写登记维护身份和能力 (covers: S2)
- [ ] T2: 统一 Manifest 配置与文件生成 — acceptance: 消除手写精确 loader 列表和按版本引入组件的分支；所有现有 Manifest 字节/哈希不变；路径、配置及生成漂移有严格校验 (covers: S2; depends: T1)
- [ ] T3: 生成开局投影并迁移 Scripts 消费者 — acceptance: 两版数据和 identity 与原值完全等价，3 条历史描述差异保留；类型/标签/默认值/提示/指南派生；历史非空 v1 pending 保持可读，未知版本仍拒绝 (covers: S2; depends: T1)
- [ ] T4: 证明新增版本流程并完整验证 — acceptance: 隔离 fixture 只改统一登记和输入，经真实生成命令产生新 patch/series 的 Manifest/角色池/已声明开局投影，可通过公共 loader 精确加载，历史哈希不变；未发布系列不进入公共策略；staged 编译、定向测试、根检查和双平台 build 取得最终结果 (covers: S2; depends: T2, T3)
- [ ] T5: 独立审查并交付 — acceptance: 规格、正确性、一致性与复杂度审查无 critical finding，维护文档明确新增版本只在哪登记、哪些内容仍需核对，完成本地实现和最终文档提交 (covers: S2; depends: T4)
