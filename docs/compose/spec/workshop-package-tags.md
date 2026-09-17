---
feature: workshop-package-tags
status: delivered
updated: 2026-08-29
branch: dev-cf
commits: 434c17e554d0d0c97ba72ec26d7936db5c2f5ba1..9decb83522baf4602887397e8eee591cb1e19c70
---

# Workshop Package Tags

> 发布状态修订（2026-08-30）：Workshop 已发布。本文中的未发布/pre-launch/first-release/current-only 表述只记录当时交付背景，不再授权原地重基线、改写已发布 migration/version 或删除仍可达的历史 reader；后续遵循 [`schema-evolution.md`](../../architecture/schema-evolution.md) 与 [`2026-08-30-workshop-post-launch-compatibility.md`](../../decisions/2026-08-30-workshop-post-launch-compatibility.md)。

## Report

### What was built

- 在共享 Release 协议中建立稳定 tag ID 目录、由目录派生的类型/Zod schema、最多 5 项、去重和规范顺序
  约束；Workshop content domain 以穷尽映射拥有中文标签文案。数据库没有重复 enum，组件没有另写一份
  选项，后续新增 ID 会由类型检查指出必须补齐的展示文案。
- Authoring basic slice 现在显式携带 `tags`，基本信息表单只提供受控复选项，并复用既有 revision CAS、
  autosave、只读和错误状态。空白 Draft 使用 `tags: []`，续版通过 immutable authoring snapshot 继承已发布
  标签，不存在自由输入或独立保存链路。
- 标签已原子贯通 Submission、review section 与 `/tags` diff、PackageRelease authoring snapshot、签名
  ReleaseDocument、不可变 release row、Registry 首次发布与治理重建。Workshop current v1 的 producer、
  persisted shape、consumer、fixture、数据库 baseline 与 Drizzle snapshot 同步 rebaseline，没有 migration、
  optional fallback、alias、双写或历史 reader。
- 目录卡片、latest package 详情和 exact release 详情复用同一个窄展示组件。桌面和移动筛选共享单一
  `tag` URL/query state，对最新可用 Release 做精确单标签匹配；tag 同时进入 cursor scope/fingerprint，切换
  任一筛选都会清除旧 cursor。

### Verification

- Workshop 完整单元测试通过：520 个 test files、3954 个 tests；新增的 Basic Information 集成测试使用真实
  selector、controller 与 autosave，API client 测试独立断言最终 current-v1 PUT body。相关聚焦回归为
  2 个 test files、21 个 tests。
- Catalog 完整单元测试通过：40 个 test files、249 个 tests；Workshop 与 Catalog 的 typecheck、lint 均通过。
- `pnpm db:check`、`pnpm db:verify-rebaseline`、`pnpm db:verify-current-lineage` 和 PostgreSQL 17.10
  `pnpm --filter @daoyuan/workshop db:verify:pg17` 全部通过；baseline、快照与部署兼容性哈希一致。
- 模块边界验证通过 3508 个 production sources；Workflow Local 8/8、Cloudflare 34/34 通过；根级
  `pnpm check` 50/50 tasks 和 `pnpm build:cloudflare` 5/5 tasks 通过。两个提交的 pre-commit affected
  checks 分别以 40/40 和 26/26 tasks 完整退出，最终 `git diff --check` 通过。

### Independent review and complexity

- 第一轮独立审查没有发现生产代码的正确性、安全性、数据完整性、架构或复杂度问题，但指出缺少从真实
  Basic Information 选择动作贯通 controller/autosave 到最终请求 body 的行为证据。随后增加两层互补测试：
  表单级证明延迟保存、revision 与规范标签顺序，API client 级证明实际 PUT wire payload。
- 对冻结范围 `434c17e554d0d0c97ba72ec26d7936db5c2f5ba1..9decb83522baf4602887397e8eee591cb1e19c70`
  的最终独立复审分别确认规范满足、正确性/安全性/数据完整性、代码库一致性和复杂度合理，四项均为 PASS，
  没有 critical、major 或 minor finding。
- 变更面较大来自 current-only 契约需要同步全部 producer、storage、consumer、数据库快照和 fixture；运行时
  只新增共享 tag contract、Workshop 文案映射及窄 UI 组件，没有 taxonomy service、第二套状态机、兼容层、
  通用表单框架或平行查询实现。

### Delivery boundary

- 没有 push、部署、发布，也没有写入 Preview/Production 数据库、Registry 或 R2。
- 没有运行真实登录态浏览器、触屏设备或人工视觉验收；组件行为、URL 状态与展示语义已有自动化行为
  测试，类型和构建闭包也已验证，但真实布局、触控和登录态交互仍是后续发布前验收边界。

## [S1] Problem

Workshop 公开目录目前只能按关键词和 `dlc | mod` 类型筛选，无法表达“剧情、角色、玩法、工具、
美化、其它”这类不能从内容条目结构可靠推导的主题。作者如果只能把主题写进标题或简介，用户不能
精确筛选；如果直接开放自由标签，又会在首发前建立同义词、大小写、审核和标签治理负担。

标签属于发布内容：它与作品名称、简介一样由作者在基本信息中选择，经校验和审核后随 Release
冻结。公开 package 卡片使用最新可用 Release 的标签，历史 Release 保留自己发布时的标签。标签不
属于 `workshop_packages` 的身份、所有权或可用性状态，不能绕过新版本发布独立改写。

## [S2] Design

### [S2.1] 单一受控标签目录

共享 Release 协议拥有一份 checked-in 稳定 ID 目录与运行时校验，Workshop content domain 用穷尽
映射为这些 ID 提供中文展示文案。首版登记：

| ID | 标签 |
| :--- | :--- |
| `story` | 剧情 |
| `character` | 角色 |
| `gameplay` | 玩法 |
| `utility` | 工具 |
| `visual` | 美化 |
| `other` | 其它 |

标签 ID 类型、运行时 Zod 校验和规范顺序从共享协议目录派生；Workshop 的查找函数与 UI 选项再从
该 ID 目录和穷尽文案映射派生。不得在数据库 enum、各层联合类型或组件选项中重复写死词表。新增
种类只扩展共享 ID 目录，并由类型检查指出必须补齐的 Workshop 文案；调整展示文案只修改 Workshop
文案映射。已发布 ID 是稳定身份，不通过别名或兼容 reader 静默重命名。

每个版本显式携带 `tags` 数组，可以为空，最多 5 项。数组必须来自受控目录、没有重复，并按照目录
顺序 canonical 化；未知、重复、超限或非规范顺序在当前边界失败关闭。PostgreSQL 使用有界 `text[]`
冻结投影，不使用难以随目录新增种类演进的数据库 enum。

### [S2.2] 基本信息创作体验

Authoring Draft 的 basic slice 从 `version + displayName + summary` 扩展为
`version + displayName + summary + tags`。空白 Draft 显式写 `tags: []`，创建下一版本继续复用既有
immutable authoring snapshot，因此标签自然继承上一版本并允许作者修改。

基本信息表单使用由标签目录驱动的受控复选项，不提供自由输入。它显示已选数量和 5 项上限；达到
上限时未选项不可继续选择，已选项始终可以取消。选择顺序不进入持久化语义，表单按目录顺序提交。
标签与其它 basic 字段共用现有 autosave、revision CAS、体积预算、错误呈现和只读状态，不建立第二套
保存状态或独立 mutation。

### [S2.3] 审核、发布与不可变投影

标签沿唯一当前链路原样投影：

```text
Authoring Draft basic
  -> immutable Submission content
  -> review package section and package-field diff
  -> PackageRelease authoring snapshot
  -> signed ReleaseDocument
  -> workshop_package_releases.tags
  -> signed Registry Index release presentation
```

Review 的 package section 显示精确标签；续版标签变化作为 `/tags` package-field change 出现在既有
diff 中。Publication finalization 将已经验证的标签写入 ReleaseDocument 和 release row 的不可变公开
摘要。Registry 首次发布和从数据库治理事实重建时都读取同一 release 标签投影；readers 继续从
`unknown` 经 owning Zod schema 解码，不能把数据库字符串直接信任为受控标签。

Workshop 尚未上线，Draft、Submission、review transport/diff、authoring snapshot、ReleaseDocument、
release row、Registry Index 与公开 projection 一次性 rebaseline 为唯一 current v1 形状。所有 writer、
reader、fixture 和数据库 baseline 同步更新；不增加 optional fallback、schema-version bump、历史
reader、alias、双写或迁移阶段。真实 Preview/Production 数据库 rebaseline 不属于本地实现授权。

### [S2.4] 公开展示与单标签筛选

Registry release summary 和 consumer projection 暴露该 Release 的 `tags`。目录卡片、最新 package
详情和 exact release 详情通过一个窄共享展示组件按目录顺序显示中文标签；没有标签时不渲染空容器。

> **2026-09-17 修订（取代本文件所有 URL 游标描述，superseded）：**目录改为虚拟化瀑布流后不再有
> 分页游标，目录 URL 不再有 `cursor` 参数，切换筛选不需要清除任何游标，ISR projection 的复用只看
> `type=all + tag=null`（搜索词只作用于已加载集合，不影响该判断）；`tag` 进入 cursor
> scope/fingerprint 仍是 Registry API 侧的现行契约，本文件下方验收清单里的「切换筛选清 cursor」
> 条目同样不再现行。

公开目录查询增加 `tag: PackageTagId | null`，第一版一次只选择一个标签，精确匹配最新可用 Release
的 `tags.includes(tag)`。目录 URL 使用单个 `tag` 参数；切换关键词、类型或标签都清除 keyset cursor。
`tag` 必须进入 cursor scope/fingerprint，旧筛选范围的 cursor 不能用于新标签范围。默认 ISR projection
仅在 `query=null + type=all + tag=null + cursor=null` 时复用；其它筛选继续通过现有 pinned Registry
client session 和 shallow URL state 查询，不新增服务端搜索、数据库查询或第二份索引。

桌面和移动目录入口复用同一 query state 与标签目录。筛选控件显示全部主题与六个中文选项，清除动作
同时恢复 `tag=null`。现有关键词搜索范围保持标题、简介、package ID 和作者，不把标签筛选模糊地混入
substring 搜索。

### [S2.5] Verification

- domain tests 证明标签目录是唯一词表来源，并拒绝未知、重复、超限和非规范顺序；空数组有效；
- authoring basic component/API tests 证明受控选择、5 项上限、取消选择、autosave payload 和只读状态；
- submission/review/publication/ReleaseDocument/Registry tests 证明标签按原值冻结、续版 diff 可见、数据库
  重建与首次发布投影一致，未知数据库值失败关闭；
- directory domain tests 证明单标签过滤、最新可用 Release 语义以及 cursor 与标签范围绑定；客户端测试
  证明 URL 解析、切换筛选清 cursor、清除筛选，以及卡片和详情页的可见标签；
- 运行聚焦测试、Workshop typecheck/lint、数据库 current-lineage/rebaseline checks、模块边界验证和
  `git diff --check`，再对完整 reviewed range 做独立规范、正确性、代码库一致性与复杂度审查。

## [S3] Out of Scope

- 不支持自由标签、用户创建标签、运行时标签管理后台、标签统计、热门标签或独立标签页面；
- 不支持多标签 ANY/ALL 组合、标签与关键词的特殊排名或新的搜索引擎；
- 不把标签放到 package 身份或 `workshop_packages` 可变状态，不支持不发版修改公开标签；
- 不把“精选、已验证、审核状态、内容限制”等平台治理事实伪装成作者主题标签；
- 不部署、不发布、不 push，不写 Preview/Production 数据库、Registry 或 R2；
- 不为标签增加通用表单框架、通用 taxonomy 服务、关联表或兼容层。

## Tasks

- [x] T1: 建立受控标签目录并接入 Authoring basic slice — acceptance: 作者只能从六个目录选项中选择最多 5 项，autosave 按目录顺序保存且空白/续版 Draft 使用唯一 current shape（covers: S2.1, S2.2, S2.5）
- [x] T2: 原子贯通 immutable review/publication/Registry 链路 — acceptance: 标签在 Submission、review/diff、authoring snapshot、ReleaseDocument、release row 与 Registry 首次发布/重建中保持精确一致，未知值失败关闭且没有历史 reader（covers: S2.1, S2.3, S2.5; depends: T1）
- [x] T3: 增加公开标签展示与单标签目录筛选 — acceptance: 卡片和 package/release 详情显示标签；桌面与移动目录使用单个 `tag` URL 状态精确过滤最新可用 Release，并把 tag 绑定到 cursor scope（covers: S2.4, S2.5; depends: T2）
- [x] T4: 完成 current-only 数据库/fixture 收敛、验证与独立审查 — acceptance: 相关聚焦测试、Workshop typecheck/lint、数据库校验、模块边界和 diff check 有新鲜通过结果；独立 reviewer 分别确认规范、正确性、代码库一致性与新增复杂度合理，无未解决 critical finding（covers: S2.3, S2.5; depends: T1, T2, T3）
