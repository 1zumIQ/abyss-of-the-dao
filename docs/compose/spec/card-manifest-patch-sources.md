---
feature: card-manifest-patch-sources
status: delivered
updated: 2026-09-09
branch: codex/card-manifest-patch-sources
commits: 2f13455d2f4a238a622878b8e8f32c198700f177..875df37a568b8a5625a8eb4aa606481282d2cfc0
---

# 精确角色卡来源与 Wiki 系列版本

## Report

**What was built** — Workshop 独立发布登记 `5.4.2`，精确正式名为 `《道渊》v5.4.2`，与 `5.4.0` 同属 `v54`，但保持不同的来源和 Manifest 哈希。新清单包含 15 个组件、356 条 Worldbook 来源（其中 9 条按 character 管理）、21 条源 Regex 和 8 条 Workshop 派生 Regex，共 385 条；新 Manifest 哈希为 `sha256:fb1561a63ef483da207779a08130be49f499187ed022d17bea40315ba4dbb8ab`。六份历史输入和六份历史 Manifest 原样移动，全部字节及锁定哈希保持不变。

原始角色卡集中于 `data/cards/<coreVersion>/source.json`。Wiki 继续按系列登记，`v54` 使用 5.4.2 最新内容，原标签、URL、默认版本和发布策略保持不变。24 个人物正文和 1 个境界字段及对应搜索、changelog、摘要来源指纹、弹窗内容哈希已重建。独立审查确认 v49–v53 内容保持不变，仅统一构建时间元数据更新。手写改动复用已有生成器、身份映射、严格校验和角色池协议，未建立新的业务框架。

**Verification** — 以下命令均已等待最终退出并核对输出；新增输入首次提交前的离线构建使用仓库既有 `SOURCE_DATE_EPOCH` 后备值。

| 检查 | 观察结果 |
| --- | --- |
| `pnpm --filter @daoyuan/catalog-data generate:workshop-card-manifests` | PASS；生成独立 5.4.2 清单与角色池 |
| `pnpm --filter @daoyuan/catalog-data exec vitest run src/workshop/card-manifests` | PASS，90 项；后续新增的继承改名反例由根检查覆盖，最终该目录 91 项 |
| `pnpm --filter @daoyuan/catalog-data exec vitest run src/build/build-data.integration.test.ts` | PASS，2 项；真实离线产物与陈旧文件清理 |
| `pnpm validate:catalog-versions` | PASS |
| `SOURCE_DATE_EPOCH=1788892272 pnpm build:data` | PASS；包含 Manifest 生成一致性校验和 Wiki 数据重建 |
| `pnpm check --concurrency=2` | PASS，56/56 tasks；Catalog Data 349 passed / 1 skipped，Wiki 1,674 passed / 34 skipped，Scripts 680 passed，Workshop 4,535 passed，本地 Workflow 9 passed；包含 typecheck、lint、模块边界与其它已缓存运行时门禁 |
| `SOURCE_DATE_EPOCH=1788892272 pnpm build:cloudflare --concurrency=2` | PASS，5/5 tasks |
| `SOURCE_DATE_EPOCH=1788892272 pnpm build:vercel --concurrency=2` | PASS，5/5 tasks |
| 实现提交的 `pnpm check:affected` | PASS，42/42 tasks；包含构建生成最新 modal asset 索引后的 Wiki 1,674 项测试 |
| 输入与生成物直接核对 | PASS：PNG 全部 chunk CRC；chara = ccv3 = 保存 JSON 的字节；六份历史源卡和 Manifest 与基线逐字节一致；身份登记仅迁移 schemaVersion/绑定版本键，entry ID、locator、组件归属不变 |
| 独立审查 | PASS；冻结范围 `2f13455d2..875df37a5` 的规格、正确性/数据完整性、代码库一致性、复杂度均无 critical finding 或待修复缺陷 |

未运行浏览器 E2E、真实 Tavern 宿主或外部 provider 验证；没有执行 push、部署、Registry 写入或 Scripts CDN 发布。远端与已安装 Scripts 的生效仍取决于现有显式发布流程。

**Journey log**

1. 先通过回归测试确认旧实现拒绝 `5.4.2`；随后把精确版本登记和身份绑定一起迁移，避免只增加路径分支后仍由 Wiki 最新版本校验历史 Manifest。
2. 原始卡源与已发布 Manifest 原样保留；build-only 身份配置迁至 v2，shipped CardManifest 继续 v1，两者没有共用历史 reader 语义。
3. 5.4.2 主要清理人物 DC 数值和器物门槛；逐条核对后保留适用的摘要正文，使用现有函数更新来源哈希并记录人工复核。
4. 新路径在首次提交前没有 Git 时间戳，产物集成测试显式提供已有时间戳后备值；生产构建策略不变。
5. 首次高并发根检查中既有 Scripts IIFE 测试出现 5 秒超时；单独运行 5/5 通过，降低根并发后全部通过，未放宽测试时限。独立审查确认主要差异体积来自数据与生成投影，未增加重复框架。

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

- [x] T1: 分离固定角色卡输入与 Wiki 系列选择 — acceptance: 六份历史输入内容不变，附件完整保存；Wiki v54 读取 5.4.2，版本键/标签/路由保持原样，路径越界被拒绝 (covers: S2)
- [x] T2: 将 CardManifest 登记与身份继承迁至精确版本 — acceptance: 5.4.0/5.4.2 精确名称分别匹配；5.4.2 全覆盖 356 Worldbook、21 源 Regex、8 派生 Regex；历史 Manifest 哈希全部不变，未知版本与错误系列配对失败 (covers: S2; depends: T1)
- [x] T3: 完成派生数据、角色池和文档验证 — acceptance: 5.4.2 八槽替换传递精确版本；生成检查、定向测试、根 pnpm check、模块边界与双平台 build 有最终结果，非代码阻塞精确记录 (covers: S2; depends: T2)
- [x] T4: 独立审查与交付 — acceptance: reviewer 对规格、正确性、一致性和复杂度均无 critical finding，完成文档与本地提交 (covers: S2; depends: T3)
