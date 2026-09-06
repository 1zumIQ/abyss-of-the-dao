---
feature: catalog-search-fusion
status: in-progress
updated: 2026-09-06
branch: codex/catalog-search-fusion
---

# Catalog 搜索融合与召回修复

## Report

## [S1] Problem

Wiki 搜索“双修”会返回大衍等不相关人物，同时遗漏真实包含完整词语的角色。
Orama 3.1.18 将前缀展开词数量误当成查询 token 覆盖数量；中文原文默认前缀匹配
进一步扩大召回。现有 legacy 完整子串匹配仅在引擎失败时运行，无法补足正常查询。

## [S2] Design

- 在现有 Orama adapter 中融合调用者提供的 legacy 匹配结果；Wiki 直接注入现有
  Catalog substring matcher，使用恢复并验证过的同一文档集，不额外下载 legacy JSON。
- 继续按 canonical key 去重、最优 matchTier 及现有排序规则输出。完整标题优先保持；
  同层级已有 Orama 命中保留原生分数，仅由 legacy 补入的非标题命中使用零分，
  不把两种评分相加或拿 legacy 固定分值与 BM25 争夺同一角色。
- 原文重要字段及正文使用精确 token 匹配，关闭编辑距离容差；拼音及首字母保留前缀
  匹配。多 token 全文查询仍要求所有不同查询 token 在同一字段共同满足；不新增
  短语语法、查询模式、分词器、词典或另一套匹配体系。
  使用 Orama 官方 components 扩展点，在原生 index.search 指定 token equality；
  不使用公共 exact 参数附加的 ASCII 单词边界过滤，不复制分词或二次扫描候选正文。
- 在依赖计数位置修复：同一查询 token 的多个展开词只贡献一次覆盖；保持评分、
  threshold 语义和持久化索引结构。补丁覆盖实际发布的浏览器与服务端入口。
- legacy matcher 与 Orama 共用既有 NFKC 查询规范化；保留现有 legacy 单字符串
  包含匹配和降级能力，不扩展其拼音或多关键词语义。
- 结果继续标记实际执行路径 orama / substring，不增加 HTTP 或持久化 schema。
  Orama 失败时维持 sticky fallback；stale-resource 和取消仍不触发降级，零结果
  不触发额外资源读取。浏览器、Agent 搜索及人物/设定/气运共用现有 owner。
- 更新 ranking fingerprint 和对应生成 revision，保持文档、tokenizer、snapshot
  格式不变；保留现有 hash、identity、closure 验证。旧客户端请求过期 revision 仍
  按已有资源机制失败关闭。本次没有 Workshop/Scripts 持久化格式变更。

## [S3] Out of Scope

不增加搜索服务、通用融合框架、评分算法或 UI 模式，不修改 Workshop Registry 搜索，
不推送、不部署、不发布 CDN 资产。

## Tasks

- [ ] T1: 修复依赖查询 token 覆盖计数 — acceptance: 重复前缀不会满足缺失 token，也不会排除已满足全部 token 的文档；浏览器和服务端一致 (covers: S2)
- [ ] T2: 融合现有匹配并收紧文本参数 — acceptance: 完整词补召回、中文前缀误命中排除、名称优先/拼音/多词全文保留、key 唯一 (covers: S2)
- [ ] T3: 验证真实资源及兼容性 — acceptance: v53 全部 11 个完整“双修”角色可找到、大衍被排除，三种 scope 与失败/取消/陈旧资源行为有效；生成 revision 与索引格式可验证 (covers: S2; depends: T1, T2)
- [ ] T4: 独立审查并完成交付记录 — acceptance: 需求、正确性、代码一致性及新增复杂度均通过独立审查 (covers: S2; depends: T3)
