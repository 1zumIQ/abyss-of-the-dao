# Workshop Registry Index v4：内联目录的无损精简

日期：2026-10-10。上线记录更新：2026-10-12。状态：Preview 已发布；Production 未在本次迁移中发布。

## 范围与事实源

本次以 `dev-cf@fd5c6e46f` 为代码基线，保留一个 Index 内的
`cardManifests`、`packages`、`openingDirectory` 组织。目录查询、搜索、求解、
本地预览、Tavern 安装以及 withdrawn/yanked 历史的行为不变。
Index 新写入升级为 strict canonical v4；descriptor v1、CardManifest v1、
ReleaseDocument v2、PublicationSource v3、数据库和 HTTP DTO 均不升级。

实现由 `registry/domain/snapshot-index.ts` 和 `index-card-manifest.ts` 拥有。
共享 Scripts transport 只扩展现有 membership 投影，不复制完整 Index 语义 schema。
v1 的历史事实见 [wire v1](./workshop-registry-wire-v1.md)，v2/v3 演进见
[Schema 演进规范](./schema-evolution.md) 和 [Discord 头像规范](./workshop-registry-discord-avatars.md)。

## 唯一事实与边界投影

新 writer 只写 v4。读取先验证原始 canonical bytes、长度、哈希，再将紧凑字段
恢复为现有领域模型。领域模型继续使用完整 v3 结构和 `schemaVersion: 3`；它是
查询与 composition 的内存模型，不能直接作为新 Index 写入。
`encodeRegistryIndexWire` 是唯一的新格式投影入口。既有 v3 schema 固定为 literal 3，
不跟随新 writer 的版本常量变化。

| 部分 | v4 唯一事实 | 解码后恢复 |
| --- | --- | --- |
| Package | `packageId` | DLC/MOD 类型；MOD 的 publisher ID |
| Available package | 每包一个 `packageRecordId` | 所有 ReleaseDocument 和 thumbnail 的固定路径 |
| Release | 非空关系 map、非零内容计数 | 空 map、零计数、由 map 推导的依赖/冲突数量 |
| 状态与展示 | 显式 withdrawn/yanked、非空 tags、非空 thumbnail/头像 | available、空 tags、null thumbnail/头像 |
| Artifact / ReleaseDocument / thumbnail | 原 hash、byteLength；thumbnail 的尺寸和 LQIP | 协议固定 MIME |
| OpeningDirectory | hash、byteLength | 内容寻址路径 |
| Card component | ID、展示内容、非空成员/依赖/冲突 | required 仅属于 `daoyuan.core`；空容器 |
| Card entry | 稳定 entry ID、source binding 或 derivedFromEntryId | kind、provenance、sourceType；默认启用 |
| Source-backed Regex | source binding、默认开关与其余 Regex 内容 | 与来源相同的 ID、名称、enabled |

组件成员和条目数组保持原顺序；不以数组下标代替稳定身份。CardManifest 的完整原值
被恢复后，其 v1 Envelope 哈希保持不变。可选 `tavernObservableHash` 与 `tavernRegex`
原本缺失时仍然缺失，不凭空补造。build-generated Regex 保留完整对象，避免额外的引用解析。

Raw schema 不使用会修改 canonical 输入的 defaults/transforms。Writer 省略默认值，
reader 也接受显式默认值；不增加“零/空必须省略”的第二套规范化门禁。
完整领域约束复用既有 schema。CardManifest 的重复结构声明、alias 校验和第二次同形校验
已收敛为直接使用其 owning schema。

以下事实仍有真实消费，不删除：artifact/document 的 hash 和长度、所有内容计数、
关系事实、历史 tombstone、CardManifest source-record 与 Tavern observable 两种哈希、
图片尺寸与 LQIP。Thumbnail byteLength 虽非目录消费所需，首版仍保留：删除它需要
拆分已有发布计划/领域类型，不能伪造数值恢复旧契约。每包的作者展示资料也继续保留；
单独加作者字典却仍需在领域模型中复制并同步副本，会为很小的传输收益增加另一套表示。

## 删除无消费者的计算与防御

Index 原文和对象/关系数量上界继续由实际 canonical verifier 与 schema 执行。
每次发布同步生成 Brotli Q11 的路径、压缩预算/告警聚合以及相关返回字段已经删除：
压缩结果和预算报告没有生产消费者，R2 上传原始 JSON，CDN 独立协商 HTTP 压缩。
该预算不是传输事实，也不应成为一次发布的额外 CPU 成本。

同进程的 verified Index 已由边界验证并冻结。删除 WeakSet 能力登记、typed 对象
反伪造检查、Local Preview 包装层和续期重复验算；直接传递既有只读值。
Blob 回读仍是外部边界，继续验证内容、长度、哈希和路径绑定。
Preview 的 release/entry/bytes 容量限制独立保留。已由 source codec 解码的发布目标
在同进程 overlay 中直接复用，不再多次解析同一 package。

测试随被删除的行为一并收敛，不再测试 hostile getter、伪造 typed 内存对象、
防御性副本或没有消费者的压缩预算。保留真实字节篡改、签名、Blob 回读、
旧计划恢复、目录行为、预览限制与真实安装闭包；新增 v4 无损投影和签名安装覆盖。

## 历史生命周期与上线顺序

Producer 是 Workshop Registry publication；不可变 Index 存于 R2，由 signed descriptor
和数据库发布计划绑定。消费者包括 Workshop 服务端、缓存页面、固定 generation 的本地
预览以及独立发布的 Scripts。旧 Index、未完成计划与旧页面不会随源码部署原子消失。

- v1/v2/v3 reader 原样保留；v4 不是 current-only，也不复用已发布版本号。
- Descriptor-only renewal 复用原验证结果和原始字节，仅核对冻结来源的 hash/length。
- 已冻结 building plan 继续按持久化 identity 恢复 v1/v2/v3/v4。Source 的版本不能
  单独决定 Index 版本；旧 source 也可能已建立新计划。恢复不得覆盖历史计划或改写其 bytes。
- 先发布支持 v4 的 Scripts，再部署支持 v1–v4 的 Workshop 和新 writer。已固定旧
  generation 的页面继续使用原字节；旧 reader 遇到新 current 会按既有策略拒绝，需刷新
  获取新 build。不引入平行 pointer、双写或新的运行时开关。
- 开始产生 v4 后，回滚目标也必须能读取 v4。历史 reader 的移除仍需库存、所有引用、
  TTL/保留窗口与部署顺序的证据；本次没有满足移除条件，也没有执行远端清理。

## Preview 上线记录（2026-10-12）

上线前确认 Preview Scripts 旧版 `20261008095320-3235e52` 仅支持 Index v1–v3，
因此经额外授权先发布 Preview Scripts `20261012074351-e697504`，完成 CDN latest
promotion、purge 和逐文件回读，再部署 Workshop Preview。最终 Workshop 活动版本为
`2c65cc6b-3496-4a55-811a-e20cc6c845d4`，已验证目录、API、缓存失效和访问控制。
没有通过清空数据或强制重建历史 Registry 达成上线。

Production Scripts 保持 `20261012020121-1b9298a`，Production Workers 版本与本次
操作前一致。本记录仅确认 Preview 的 reader-first 顺序，不能作为 Production 上线授权。

## 等价内容体积验证

2026-10-10 只读取得 Production generation 493：155 packages、406 releases、
7 manifests。原 Index SHA-256 为
`8c5729da8f48a6ae3b9e383b3a4ef168caabd8cf3739431332780b60460d2aa6`。
对同一份完整目录执行 v4 投影并经真实 verifier 展开，领域对象逐项完全相等。
v4 内容哈希为 `5893170033005ccf9b921b35e135a40682a420600303c335088759747a3517d6`。

| 表示 | v3 bytes | v4 bytes | 减少 |
| --- | ---: | ---: | ---: |
| Canonical JSON | 1,702,432 | 1,289,398 | 24.26% |
| gzip level 6 | 374,902 | 363,326 | 3.09% |
| gzip level 9 | 368,995 | 358,031 | 2.97% |
| Brotli quality 4 | 188,461 | 182,311 | 3.26% |
| Brotli quality 11 | 156,562 | 152,092 | 2.86% |

压缩比较使用相同本地 Node zlib 参数；Brotli 均使用 TEXT 和各自原始长度的 size hint。
这些是可比样本，不是上线后的 CDN 实际传输保证。只读请求证实当前对象分别支持 gzip/br；
真实压缩由 CDN 配置和请求协商决定。原文减少 413,034 bytes，约 403.4 KiB；
只影响新产生的 Index，既有 R2 历史对象的占用不会自动下降。

曾评估跨 coreVersion 的 entries/components 字典：原文和 gzip 收益更大，但增加新引用
协议，且样本 Brotli 变大。首版不采用。后续若要明显降低全部历史对象总量，应单独解决
历史对象的可达性与回收生命周期；若要明显降低初始目录带宽，再评估独立加载 CardManifest。

## 本地验收

- 完整 `pnpm check` 通过，包含 typecheck、lint、全图 module boundaries、unit、Rust
  resolver、Local World Workflow 与 Cloudflare Workers 测试。外部 provider 测试沿用
  仓库的显式启用条件；未运行浏览器 E2E。
- 根 `pnpm build:cloudflare` 与 `pnpm build:vercel` 通过。后者为未配置 Vercel 的隔离
  工作区注入仅用于编译的 `NEXT_PUBLIC_ASSET_CDN_BASE_URL=https://assets.example.com`。
  审查修复后再次通过 Workshop 两个 provider 的构建、完整 Workshop typecheck 与聚焦回归。
- 独立审查发现并修复 frozen V3 恢复提前依赖 V4 encoder 的问题。固定双 release 的历史
  字节覆盖 V3 允许但 V4 不可表达的不同 packageRecordId；合法旧 identity 恢复原 bytes，
  失配 identity 仍得到稳定的 `composed-index-invalid` 分类。修复及后续去重均复审通过。
- 文档相对链接和 `git diff --check` 通过；构建顺带产生的无关 Catalog/Wiki 生成文件已恢复。
  本次没有 push、deploy、Scripts release、数据库写入或 R2 清理。
