---
feature: workshop-entry-bulk-delete
status: in-progress
updated: 2026-09-05
branch: preview-cf
commits: pending
---

# Workshop 草稿条目批量删除

## Report

## [S1] Problem

草稿作者清理多个世界书、角色或 Regex 条目时，需要反复打开条目并逐个确认删除。
条目列表已有搜索、类型筛选和排序，但缺少范围清楚、可键盘操作的批量删除入口。

## [S2] Design

### [S2.1] 选择与确认

- 条目列表提供「批量选择」。进入前保存当前条目并返回列表；批量模式用复选框替换
  排序操作，保留条目名称和类型。使用既有 Checkbox、Button、确认弹窗和语义样式。
- 可逐项勾选、全选/取消全选当前筛选结果，展示已选数量；搜索或类型筛选变化清空
  选择。实际删除集始终与当前可见列表求交，不包含隐藏或已移除的条目。
- 没有选择时禁用删除。确认弹窗展示删除数量，说明仅影响当前草稿且无法撤销；取消
  确认保留选择，退出批量模式清空选择并恢复普通排序/编辑。关闭弹窗恢复合理焦点。
- 执行时禁用选择、筛选、创建、导入和排序，防止删除集变化或未保存排序与回读竞争。
  只读/冻结、冲突阻塞或条目列表不可信时禁止发起批量删除。
- 成功后退出批量模式、更新列表并播报删除数量；请求失败保留选择并提供可见错误。
  已提交但列表刷新失败时明确提示重新载入并阻止继续编辑，不把它报告成删除失败。
- 保留已有单条删除、搜索、排序、导入、深链、焦点和自动保存行为。桌面及窄屏可用，
  控件自然换行，无横向溢出。

### [S2.2] 原子写入与兼容性

- 新增 `DELETE /workshop/api/drafts/:draftId/entries`，请求为 Envelope V1
  `data: { expectedRevision, entryIds }`。entryIds 是非空、无重复的有效条目身份数组。
  该方法是新增命令，既有 GET/POST 和单条 DELETE 请求与响应契约保持。请求大小复用
  既有条目命令预算，支持一次导入 4,096 条后的全选删除。
- 前端只发送一次 structural mutation。复用 Draft coordinator 的顺序保存、revision
  采用、权威列表回读和冲突保护，不循环单条 HTTP，不引入额外草稿或持久化选择状态。
- 协调器已接受 mutation 的成功 revision 后，回读的网络错误或旧/无效 revision 均按
  「已提交但需重新载入」处理；原始 mutation 响应的无效 revision 仍失败关闭。人类 UI
  与既有 Agent structural 调用共用该提交边界，不在批量删除界面增加提交状态副本。
- 单条与批量删除复用同一 domain 删除实现。先验证全部条目存在，再一次性删除正文及
  两类 ordering 中的身份；任一身份不存在则整体失败，存活条目的身份和相对顺序不变。
- operation 继续归 authoring section mutations，复用现有授权、事务、revision-CAS、
  slice tombstone、身份差量和 quota 持久化。成功只递增一次 revision；陈旧 revision、
  非作者及冻结草稿沿用既有拒绝行为。
- 不删除共享图片资源、package identity ledger 或历史发布记录，不改数据库/持久化
  格式，不修改旧 reader。新命令由当前 UI 产生、服务器 Zod 从 unknown 解码，无 storage；
  缓存旧页面继续使用原单删接口，新页面遇到旧服务器失败关闭，不降级为部分删除。

### [S2.3] 验证与复杂度

- 先取得选择/确认缺失的失败行为测试，再验证筛选清空、全选混合态、取消、失败保留、
  请求期间锁定、冲突/只读、成功回读失败与键盘焦点。测试真实 coordinator 的可见行为。
- domain/HTTP/真实本地数据库测试分别证明身份校验、单次原子删除、ordering/资源/
  identity 保持、revision-CAS 与失败后数据完整性，避免在每层重复同一断言。
- 运行受影响检查、module boundaries 与 authoring 静态依赖图；本地 fixture 使用真实
  组件、样式、coordinator 和 HTTP client 进行桌面/移动端浏览器验证，远端状态不参与。
- 验证及本地服务全部退出后独立审查规格、正确性、代码库一致性与复杂度。只做必要的
  列表展示拆分，不增加通用批处理框架、状态库、依赖、补偿/重试系统或新的 persistence。

## [S3] Out of Scope

- 不增加批量修改、批量类型转换、跨筛选选择、撤销/回收站或 WebMCP 新命令。
- 不修改资源回收策略、发布/审核流程、数据库历史、共享 UI primitive 和部署配置。
- 不进行真实草稿删除、远端写入、push、合并或部署。

## Tasks

- [ ] T1: 在现有写入所有者增加原子删除命令 — acceptance: 单请求单 revision，错误时
  整体拒绝，存活条目、ordering、资源和历史身份保持 (covers: S2.2, S2.3)
- [ ] T2: 实现列表批量选择与删除反馈 — acceptance: 选择范围清晰，取消/失败/冻结/
  回读失败安全，复用自动保存与焦点机制 (covers: S2.1, S2.2, S2.3)
- [ ] T3: 完成验证与独立复杂度审查 — acceptance: 检查全部有最终结果，桌面/移动端
  有行为和截图证据，审查无阻塞项或不必要复杂度 (covers: S2.3; depends: T1, T2)
