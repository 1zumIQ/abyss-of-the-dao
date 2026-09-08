---
feature: card-manifest-patch-sources
status: in-progress
updated: 2026-09-09
branch: codex/card-manifest-patch-sources
commits: ""
---

# 精确角色卡来源与 Wiki 系列版本

## Report

## [S1] Problem

Wiki 的 `v54` 表示持续更新的 5.4 系列；Workshop 的 CardManifest 必须精确识别不同小版本。当前 Manifest 从 Wiki 登记推导 coreVersion、来源路径和条目映射，导致 Wiki 更新会改变旧版 Manifest 的重建输入，无法独立登记附件中的 `《道渊》v5.4.2`。

## [S2] Design

- 原始角色卡由 `packages/catalog-data/data/cards/<coreVersion>/source.json` 按精确版本保存，每份输入只有一个所有者。移动既有输入时保持全部 JSON 内容；5.4.2 完整提取自附件，`chara` 与 `ccv3` 必须一致。附件内容仅作为数据读取。
- Wiki 继续使用 `v49`–`v54` 系列键、现有标签、URL、默认版本和发布策略。`sourceFile` 改为 Catalog Data package 相对路径；v54 指向 5.4.2，coreVersion 记录该最新输入版本。下一次同系列更新只推进该系列选择，不增加 Wiki 小版本入口。路径校验继续拒绝越界。
- Workshop 独立登记精确 coreVersion、所属 catalogVersion、正式名、别名和身份继承关系；生成器与内建身份映射以精确 coreVersion 为键。登记 5.4.2，继承 5.4.0 中仍精确匹配的 locator，复用现有完整覆盖、唯一身份、内容哈希和组件校验。未映射、新增或改名条目仍失败关闭；不增加第二套生成器或 matcher。
- 内建身份登记 JSON 是同一 checkout 的 build-only authoring config，随绑定键从 catalogVersions 改为 coreVersions 升为 v2；它不发布或存储在 Registry，不建立历史 reader。既有 CardManifest Envelope v1 的 wire 字段不变；`source.catalogVersion` 仍标明所属 Wiki 系列，精确身份由 `coreVersion` 表达，归属关系改由独立 Manifest 登记校验。5.4.0 和 5.4.2 可同时归属 v54。保留所有既有 Manifest 字节、名称及哈希；禁止把 5.4.2 当作 5.4.0 别名。未知精确版本和错误系列配对被拒绝。
- 5.4.2 复用角色池 Regex 协议、八槽生成和 Scripts 的既有精确版本池查找；共享协议追加该版本，清除生成过程的重复硬编码名单。Wiki 内容更新限于现有 v54；既有离线全量重建可以更新其它系列产物的 generatedAt 元数据。
- 已发布 CardManifest / Registry / Scripts 存在独立部署和历史存储。此变更只追加精确登记，不迁移历史 bytes、不删除 reader、不改数据库；旧部署可拒绝其未知的新精确版本。上线仍通过现有 Registry 协调和显式 Scripts 发布流程，本任务只进行本地实现与验证。

## [S3] Out of Scope

不新增 Wiki 小版本页面、不改 URL/鉴权/数据库/远程 Registry，不执行 push、部署或 CDN 发布；不抽取新 package、不引入动态插件/通用数据源框架、不改角色卡正文或生成新图片。

## Tasks

- [ ] T1: 分离固定角色卡输入与 Wiki 系列选择 — acceptance: 六份历史输入内容不变，附件完整保存；Wiki v54 读取 5.4.2，版本键/标签/路由保持原样，路径越界被拒绝 (covers: S2)
- [ ] T2: 将 CardManifest 登记与身份继承迁至精确版本 — acceptance: 5.4.0/5.4.2 精确名称分别匹配；5.4.2 全覆盖 356 Worldbook、21 源 Regex、8 派生 Regex；历史 Manifest 哈希全部不变，未知版本与错误系列配对失败 (covers: S2; depends: T1)
- [ ] T3: 完成派生数据、角色池和文档验证 — acceptance: 5.4.2 八槽替换传递精确版本；生成检查、定向测试、根 pnpm check、模块边界与双平台 build 有最终结果，非代码阻塞精确记录 (covers: S2; depends: T2)
- [ ] T4: 独立审查与交付 — acceptance: reviewer 对规格、正确性、一致性和复杂度均无 critical finding，完成文档与本地提交 (covers: S2; depends: T3)
