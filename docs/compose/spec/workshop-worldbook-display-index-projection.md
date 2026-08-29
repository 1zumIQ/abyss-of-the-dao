---
feature: workshop-worldbook-display-index-projection
status: delivered
updated: 2026-08-30
branch: codex/ui
commits: da981063a9f28b3d6e6eda9d281ab55dd4d1bffc..da9321b345828ed92f76ce18bc18aec1300bec02
---

# Workshop Worldbook Display Index Projection

## Report

### What built

- Worldbook projector 继续严格解码当前 DYM 正文，但不再把源端 UI 展示元数据
  `extensions.display_index` 误判为目标行为能力；任意 schema 合法的非负值都得到与零值相同的 Tavern
  target projection。
- `ReleaseDocument.ordering.worldbookOrder` 保持唯一目标安装/写入顺序 owner，目标宿主按该数组顺序分配本地
  index；其它当前 writer 无法表达的真实行为仍然失败关闭。
- 没有增加兼容 reader、迁移、alias、dual write、canonicalization、schema 版本或第二排序状态，也没有改写或
  重新发布任何已签名内容。

### Verification

- Test-first 证明：新回归在旧实现上仅因 projectability 的非零 `display_index` 分支抛出
  `Workshop entry uses settings unavailable in the supported Tavern API`；同文件其余 3 项通过。修复后聚焦测试
  4/4 通过。
- Catalog unit 42 文件 / 257 测试、Catalog typecheck/lint、Scripts Tavern Controller 1 文件 / 70 测试、
  Scripts typecheck/lint 与 `pnpm build:script` 全部通过。
- 真实公开“地球拓展”1.0.1 ReleaseDocument 只读投影：187 个 Worldbook entries 中 186 个为非零
  `display_index`，187/187 完成投影，`preservedOrder=true`，未重写签名内容。
- 显式 `pnpm check:affected` 与实现提交的 pre-commit hook 均为 40/40 tasks 通过；后者完整包含 Workshop
  524 文件 / 4068 测试。
- 全新独立 reviewer 对冻结范围
  `da981063a9f28b3d6e6eda9d281ab55dd4d1bffc..da9321b345828ed92f76ce18bc18aec1300bec02`
  未发现可执行问题，Spec compliance、Correctness/security/data integrity、Codebase consistency、
  Complexity/overengineering 与 Overall verdict 均为 PASS。

### Journey log

1. 真实失败定位在 apply 前的 projectability 复核，不是依赖求解或实际写入阶段。
2. 公开 release 的 187 个条目中有 186 个非零索引，但其安装顺序已经由 `worldbookOrder` 完整拥有。
3. 新回归在旧实现上只命中 `display_index` 拒绝，删除该错误边界后投影等价性立即通过。
4. 签入的 SillyTavern/JS-Slash-Runner 源码确认该字段属于源 UI 顺序，而目标 writer 按数组位置分配本地索引。
5. 独立审查沿 schema、transport、Controller、adapter 到 vendored writer 复核完整链路并给出无问题 PASS。

## [S1] Problem

Workshop 的 DYM Worldbook 正文保留 SillyTavern 源条目中的非负 `display_index`，而签名
ReleaseDocument 已由 `ordering.worldbookOrder` 唯一拥有 Worldbook/Character 的安装顺序。当前
Tavern projector 却把任何非零 `display_index` 当作归一化写入 API 无法表达的行为，导致内容与
排序都合法的 release 在 apply preflight 阶段被整体拒绝。

该失败混淆了源端 UI 排序元数据与安装行为。修复必须回到唯一 owner，不篡改已验签正文、不要求重新发布
内容，也不通过兼容 reader、字段重写或另一份排序状态绕过验证。

## [S2] Design

### [S2.1] Release ordering remains the only installation order

- `ReleaseDocument.ordering.worldbookOrder` 继续是同一 release 内 Worldbook/Character 的唯一安装
  顺序；transport verifier 按该全排列物化 target entries，Controller 按这一已验证顺序写入受管
  Worldbook。
- `extensions.display_index` 继续作为严格 DYM 当前正文的一部分，保留 lossless Tavern 导入时的源端
  界面展示顺序和签名内容保真；它不是 Workshop entry identity，也不参与安装顺序、行为 identity
  或 Tavern target projection。目标端按已验证的 `worldbookOrder` 顺序写入，并由宿主分配本地索引。
- 不删除或改写签名正文中的字段，不从 `display_index` 推导顺序，也不新增 canonicalization、迁移、
  alias、dual write 或 schema 版本。

### [S2.2] Projector rejects only unrepresentable behavior

- Worldbook projector 仍先以当前严格 schema 解码完整正文，再把 normalized Tavern writer 能表达的
  行为投影到 target。
- 任意 schema 合法的非负 `display_index` 都不再触发 projectability 失败；projector 直接忽略该
  lossless-only 源字段，和归一化 Tavern reader 已排除 `uid/display_index` 的行为一致。
- outlet、group、matching、trigger 等会改变 Tavern 行为但当前 writer 无法表达的字段继续失败关闭；
  本次不扩大 Tavern API，也不把真正的行为丢失伪装为可安装。

### [S2.3] Observable regression proof

- Catalog projector 的公开行为回归证明：只改变 `display_index` 时，得到完全相同的 Tavern target
  projection；非零值不会报错，也不会泄漏进 target contract。
- 既有“不支持的 Worldbook 行为必须失败关闭”回归继续通过，证明接纳范围只覆盖非行为元数据。
- 使用触发该问题的真实公开 ReleaseDocument 做只读验证，证明其全部 Worldbook entries 无需改写即可
  按当前 projector 完成 materialization；该外部内容不复制为仓库 fixture。

## [S3] Out of Scope

- 不改变 DYM/ReleaseDocument schema、Tavern JSON importer、authoring persistence 或发布 compiler。
- 不从 `display_index` 恢复、比较或控制 SillyTavern 宿主中的目标端界面排序。
- 不放宽其它当前归一化 Tavern API 无法表达的 Worldbook/Regex 行为。
- 不重新发布现有 package，不 push、deploy、release，也不执行数据库、R2、CDN 或其它远端写入。

## Tasks

- [x] T1: 固化非零 display index 的投影不变性回归 — acceptance: 只改变 schema 合法的 `display_index` 时，公开 Tavern target projection 与零值完全相同；测试先在旧实现上因 projectability 拒绝而失败 (covers: S2.1, S2.2, S2.3)
- [x] T2: 收敛 Worldbook projectability 到真实行为边界 — acceptance: projector 忽略 `display_index`，继续严格解码当前正文并拒绝其它无法表达的行为，不增加兼容分支、迁移或第二排序 owner (covers: S2.1, S2.2; depends: T1)
- [x] T3: 验证共享 runtime 与真实 release 闭包 — acceptance: Catalog 聚焦测试、类型与 lint、受影响检查和真实 ReleaseDocument 全量投影均 fresh PASS，独立 reviewer 对 spec compliance、correctness 与 codebase consistency 无 critical finding (covers: S2.3; depends: T2)
