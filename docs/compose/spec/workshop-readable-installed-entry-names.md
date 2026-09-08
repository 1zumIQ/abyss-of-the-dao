---
feature: workshop-readable-installed-entry-names
status: delivered
updated: 2026-09-05
branch: dev-cf
commits: 60700c4b8d44c420146ed854317be5c726595781..2f8fb7d72b555e73b253a24dc5fed167ced88766
---

# 工坊安装条目可读名称与历史迁移

## Report

**What was built** — 工坊安装的世界书和人物条目现在使用
`[MOD|DLC][包名][版本][真实条目名]`，完整身份放在各条目的
`extra.daoyuanWorkshopEntry`。同名条目、带括号的标题和用户修改过的展示名称
仍通过独立身份识别；Regex 继续原命名。Workshop 保留并消费现有 snapshot `managed`
身份，与安装记录、固定 Registry 和签名条目检查交叉验证。

读取历史安装不写酒馆。下一次正常应用时，旧五段名称原位迁移，保留 UID、当前正文
和行为配置；仅按应用计划更新开关，恢复签名内容仍需显式选择。ledger 写 v2、读
shipped v1/v2；host 与 snapshot 写 v3，保留历史 reader。先部署 Workshop reader，
再发布 Scripts；旧页面、旧 Worker 与旧 Scripts 在各自版本边界拒绝不兼容数据。
无需数据库迁移、Registry 重建或重发旧 MOD。

**Verification** — 所有下列命令均已读到最终 exit 0：

| 命令 | 观察结果 |
| --- | --- |
| `pnpm --filter @daoyuan/scripts exec vitest run src/modules/workshop/tavern/controller/controller.test.ts src/modules/workshop/tavern/domain/durable-state.test.ts src/modules/workshop/tavern/adapters/silly-tavern.test.ts` | 3 files / 110 tests passed；包含历史迁移、同名实体、无材料保留、完整 hash/kind/重复身份、CAS 和回读丢失 |
| `pnpm check` | 56/56 tasks successful，36 cached；Workshop 527 files / 4202 tests、Scripts 52 files / 581 tests、Catalog 43 files / 271 tests；typecheck、lint、module boundaries 与 resolver/workflow gates 通过 |
| `pnpm build:cloudflare` | 5/5 tasks successful，1 cached |
| `pnpm build:vercel` | 5/5 tasks successful，1 cached |
| `node /tmp/daoyuan-readable-entry-names-verification/compatibility.mjs` | 通过 `git show` 固定上述 base 的真实 bridge、codec、durable reader。旧 bridge 接受 host v1/v2、拒绝 v3 且发送 0 条 frame 消息；旧 snapshot reader 拒绝 v3，新 reader 接受三版；旧 Scripts 拒绝 ledger v2，新 Scripts 接受 v1/v2 |
| `git diff --cached --check` | 通过 |
| 实现提交的 `pre-commit` → `pnpm check:affected` | 42/42 tasks successful，最终 exit 0 |

独立只读审阅覆盖上述 commits 范围，规格符合性、正确性、代码库一致性和复杂度均
为 **no findings**。实现审阅阶段的兼容性运行证据使用 Node MessageChannel 和固定历史
源码；随后按用户授权完成以下 Preview 发布与真实酒馆验收。

**Preview 发布与真实酒馆验收（2026-09-05）** — `dev-cf` 从 `60700c4b8` 快进到
`03a12f98be3b1cac1dfd7e2a57e03e5de07186bc`，通过仓库的目标发布命令依次发布
Workshop 与 Scripts。本次没有推送 Git 分支；发布源码固定为上述完整 SHA。

| 操作 | 最终结果 |
| --- | --- |
| `pnpm workshop:deploy:check:cloudflare:preview` | exit 0，目标为 `daoyuan-workshop-preview`，Preview origin/route/浏览器信任配置通过预检 |
| `pnpm workshop:deploy:publish:cloudflare:preview` | exit 0，活动 version `47eb90f7-c94b-4fed-b583-94f87a370f7c`，deployment `d1c4a4e6-0d9d-4614-ae45-4e75ec4d3de8`，100% 流量；配置页 HTTP 200，线上 Preview Worker 与准备产物逐字节一致 |
| `pnpm release:script:preview --app-origin https://preview.daoyuan.mayuworld.com` | exit 0，release `20260905153751-03a12f9`，latest purge completed and verified；远端 manifest 的 Git SHA 精确匹配，loader 与 controller 不可变发布文件均与本地产物逐字节一致 |
| Chrome / SillyTavern 1.18.0 的正常应用流程 | 使用现有 Preview 安装“示例自定义角色 MOD”验证；未选择恢复签名正文、增删扩展、组件切换或运行开关变更 |
| 首次应用与宿主独立回读 | 旧五段名称变为 `[MOD][示例自定义角色 MOD][1.0.0][勇敢妞妞]`；UID 0、正文、全部行为配置、启用状态、绑定及包库存保持一致；总条目数为 3，ledger v1/revision 1 → v2/revision 2 |
| 再次应用 | 所有业务条目与首次结果完整相等，无重复条目；ledger 仍 v2，revision 正常递增到 3 |
| 整页重载、重新打开原聊天 | 从酒馆重新读取的完整受管世界书、绑定和 ledger 与第二次应用结果完全一致；世界书编辑界面的标题输入框显示新名称 |

验收前后数据和独立回读摘要保存在本地 `/tmp/daoyuan-readable-entry-preview/`，未将
酒馆正文或私有安装记录提交到仓库。本轮真实操作对象为上述现有 Preview 示例安装；
用户原先举例的欧阳灵安装未在本轮操作，Production 未发布。首次在旧内存控制器上
打开刚更新的 Workshop 曾出现连接超时；重新加载已发布的 Preview Scripts 后，连接、
应用和重载闭环全部通过。该现象未被归因为某项协议缺陷。

**Journey log**

1. snapshot 原本已有完整 `managed` 身份，问题在本地投影丢失它、随后再次解析名称；修复了这条真实消费路径。
2. 正则 API 没有原生 extra，按用户确认将范围限定为世界书和人物。
3. 迁移复用既有 ledger 展示元数据，因此无 release 材料也可保留本地正文完成改名。
4. 合法标题可含括号，不能仅靠新名称无法匹配旧 parser 来阻止旧 Scripts；ledger v2 提供明确的持久化版本门禁。
5. Preview 验收同时覆盖 UI 应用、宿主独立回读、再次应用与整页重载；发布构建产生的 20 个 `data.generatedAt` 修改保留为未提交工作树修改。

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
- 用户授权的本次发布只覆盖 Preview；通过现有 Preview 安装验证真实应用、独立回读、
  重复应用和整页重载，不以手工改写条目代替正常迁移事务。

## [S3] Out of Scope

正则命名变更、角色卡内置条目改名、读取时自动写入、独立迁移按钮或批处理框架、
数据库/Registry/签名 artifact 演进、Production 部署发布或 Production 数据写入。

## Tasks

- [x] T1: 实现世界书身份元数据与可读名称 — acceptance: 新装得到四段真实标题和完整身份；旧名称可读；坏元数据拒绝；同名条目可区分。(covers: S2)
- [x] T2: 接入原位迁移与完整性检查 — acceptance: 无材料 preserve 应用可迁移旧条目；UID、编辑正文、开关和条目数正确；升级、卸载、CAS 与回读回归通过。(covers: S2; depends: T1)
- [x] T3: 修复 Workshop 身份消费并建立混版门禁 — acceptance: 新名和旧名均正确识别；未纳管名称不能认领；host writer v3、reader v1/v2/v3 和旧页面拒绝路径可验证。(covers: S2)
- [x] T4: 完成验证、独立审阅和交付记录 — acceptance: 聚焦回归、相关静态检查与规定构建有最终结果；审阅分别评价规格、正确性和代码库一致性；文档登记兼容生命周期。(covers: S2; depends: T2,T3)
- [x] T5: 合回 dev-cf 并完成 Preview 发布与真实验收 — acceptance: Workshop 先于 Scripts 发布；真实旧名称原位迁移，内容与 UID 保留；重复应用不新增条目，整页重载后数据一致。(covers: S2; depends: T4)
