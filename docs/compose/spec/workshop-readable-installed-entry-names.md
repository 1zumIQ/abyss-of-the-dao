---
feature: workshop-readable-installed-entry-names
status: in-progress
updated: 2026-09-05
branch: codex/workshop-readable-entry-names
---

# 工坊安装条目可读名称与历史迁移

## Report

## [S1] Problem

已安装世界书和人物条目把 package ID、artifact hash 前缀和 entry ID 写进名称，
却没有展示真实条目名。用户难以在酒馆中辨认内容；名称又参与识别、升级、卸载和
安装完整性检查，直接替换字符串会让已发布客户端丢失条目归属。

## [S2] Design

### 名称与身份

- 本次仅改变工坊安装的世界书和人物条目。当前名称固定为
  `[MOD|DLC][包名][版本][真实条目名]`；名称只用于展示，不解析其中的括号或标题
  来认领实体，同名条目仍通过独立身份区分。
  真实条目名使用已验签实体 `displayName`，无 release 材料时复用安装记录中的
  同一字段；保留标题中的合法括号，不从正文、触发关键词或旧 ID 猜测名称。
- 条目 `extra.daoyuanWorkshopEntry` 使用独立 Envelope v1，保存 `packageId`、
  `version`、完整 `artifactSha256`、`entryId` 和 `kind: worldbook | character`。
  数据从 unknown 经过 owning codec 验证；未知版本、无效或与安装记录矛盾的身份
  不能降级为名称识别。正常识别同时核对受管世界书、安装记录和唯一逻辑身份。
- 已发布五段名称 reader 保留，只在身份 extra 不存在时使用；不得改写其格式或
  宽松地把普通四段名称当成安装证明。Regex 的名称、ID、所有权和恢复路径保持原契约。
- Scripts 独占宿主 extra 的读写和校验。Workshop 保留并消费现有 snapshot `managed`
  身份，用于真实 Tavern 条目的识别；原始角色卡 JSON 和未纳管旧条目继续走原名称
  校验。展示名不代替签名 ReleaseDocument、Registry 或安装库存完整性证明。

### 迁移与应用

- 读取和 capture 不写入酒馆。用户下一次正常应用配置时，所有保留的世界书和人物
  条目由现有 source-target 事务原位更新名称和身份 extra；即使没有下载 release
  材料，也能从已经验证的安装记录取得包名、条目名和身份。
- 保留原 UID、当前正文和行为配置，仅按目标计划改变开关；只有显式恢复签名内容
  才重写正文。新装、升级、降级都只产生当前名称与元数据。再次应用保持相同名称、
  身份和物理条目数量，安装事务 revision 仍按现有规则递增。
- prepare、fresh capture CAS、完整 source inventory、同一 managed Worldbook 写入、
  ledger 提交和最终 exact readback 继续由现有 controller 负责。元数据在 prepare 后
  变化应阻止写入，写后丢失/变化不得报告成功。重复身份、错误归属不能触发误删。
- 安装记录 writer 使用 Envelope v2，data 形状和摘要仍保持既有精确库存；reader
  保留 shipped Envelope v1。v2 声明该安装可以使用 extra 身份，确保旧 Scripts
  从控制条目校验起就拒绝管理已迁移安装，即使真实标题中的括号恰巧组成旧 marker。
  component selection v1、apply plan v1 不变；本次无需数据库迁移、Registry 重建
  或重发历史 MOD。

### 发布后的部署兼容

- host message writer 升为 Envelope v3，声明消费者必须理解由 `managed` 身份识别的
  可读名称；message data 不变。snapshot writer 同时升为 Envelope v3，data 保持
  v2 形状，用版本边界阻止旧 Worker 按名称识别新快照。当前 reader 接受 host v1/v2/v3
  和 raw snapshot v1 / Envelope v2/v3，frame writer 仍为 v1。冻结历史 envelope 和
  canonical bytes reader，未知未来版本失败关闭。
- 先部署含新 reader 的 Workshop，再发布 Scripts。旧 Workshop 收到 host v3 offer
  时由现有 controller-incompatible 路径拒绝连接，不能进入应用写入；新 Workshop
  仍可读取旧 Scripts 的五段名称。没有第二套能力协商或双写。
- 旧 Scripts 拒绝读取 ledger v2，无法准备或写入已迁移安装。恢复方式为加载
  支持新元数据的 Scripts；不得用清理条目或旧 writer 回写作为回滚。
- 五段名称和 host v1/v2 reader 的保留窗口持续到旧 Tavern 库存、缓存和独立部署
  已不可达，并由后续文档记录清理及部署证据；本次不移除历史 reader。

## [S3] Out of Scope

正则命名变更、角色卡内置条目改名、读取时自动写入、独立迁移按钮或批处理框架、
数据库/Registry/签名 artifact 演进、任何远端写入与部署发布。

## Tasks

- [ ] T1: 实现世界书身份元数据与可读名称 — acceptance: 新装得到四段真实标题和完整身份；旧名称可读；坏元数据拒绝；同名条目可区分。(covers: S2)
- [ ] T2: 接入原位迁移与完整性检查 — acceptance: 无材料 preserve 应用可迁移旧条目；UID、编辑正文、开关和条目数正确；升级、卸载、CAS 与回读回归通过。(covers: S2; depends: T1)
- [ ] T3: 修复 Workshop 身份消费并建立混版门禁 — acceptance: 新名和旧名均正确识别；未纳管名称不能认领；host writer v3、reader v1/v2/v3 和旧页面拒绝路径可验证。(covers: S2)
- [ ] T4: 完成验证、独立审阅和交付记录 — acceptance: 聚焦回归、相关静态检查与规定构建有最终结果；审阅分别评价规格、正确性和代码库一致性；文档登记兼容生命周期。(covers: S2; depends: T2,T3)
