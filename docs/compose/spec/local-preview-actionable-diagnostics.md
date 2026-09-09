---
feature: local-preview-actionable-diagnostics
status: delivered
updated: 2026-09-10
branch: preview-cf
commits: 9889443b35abf5404aeb7df6fddcee9c38b1b2e6..33619a99bc840ae8fcf67e008853a966a55acd9d
---

# 本地预览可执行诊断

## Report

**What was built** — 本地预览从绑定、实际状态到界面保留条目定位与环境证据。
单条 ID/名称部分匹配和多个候选分别说明原因，候选展示预期与实际名称/ID、读取位置
和匹配依据；未选入图及无法定位的角色池源条目仍保留全局诊断。插件显示实际版本和
要求范围，Regex 冲突指出双方及来源。展示沿用现有诊断管道，以带默认值的有界字段
扩展投影；长标签明确截短、多余信息计数，不传正文或改变 Tavern 持久化协议。

阻断与提醒分组，内容修改明确保留。无效组件记录改为完整宿主备份恢复指引，求解
未完成明确尚未应用，版本读取失败不再要求升级酒馆，普通目录加载不再要求启用
JavaScript。唯一定位、可编辑性、apply/CAS/ownership 门槛保持；没有新增候选编辑器、
恢复 RPC、状态机或依赖。

**Verification** —

- `pnpm check` — PASS，56/56 tasks；Workshop 552 files / 4,607 tests。
- 最终实现提交的 `pre-commit` → `pnpm check:affected` — PASS，42/42 tasks；
  Workshop 4,607 tests；包含最后两处展示简化后的静态和行为检查。
- `pnpm build:cloudflare`、`pnpm build:vercel` — PASS，各 5/5 tasks，最终源代码。
- 定向 `vitest run src/modules/local-preview/ui/view-model/diagnostic-overlay.test.ts
  src/modules/local-preview/ui/components/local-preview-panels.test.tsx` — PASS，18 tests；
  定位证据、恢复指引、投影兼容与分组的新增回归均先验证旧实现失败。
- `node /tmp/daoyuan-diagnostics-visual.mjs` — PASS；以实际生产组件和项目样式建立临时
  本地页面，Playwright 验证 1280×1000、390×844 两个视口的具体证据、分组、展开/收起，
  无横向溢出、console error/warning 或 page error。使用 Playwright 的原因是没有
  frontend-testing-debugging 技能指定的 Browser 插件。两张截图经过实现者和独立审查者
  查看；该检查不等同于实际 Tavern 备份恢复或 apply 端到端测试。
- `git diff --check` — PASS。独立审查对上述 commits 范围的规格符合性、正确性、
  代码库一致性、新增复杂度合理性分别给出 PASS，无 Critical 或其他需修复发现。
- 未执行实际酒馆恢复、远程写入、push、部署或发布。

**Journey log**

1. 单候选部分匹配仍不具备唯一可信身份；修复应保留安全判定、补全证据与说明，
   不能通过降级诊断让错误实体变为可编辑。
2. 仅在 actual-state 聚合时补证据不足：角色池 unavailable 分支此前更早删除了
   sourceBindings。保留该分支的原绑定即可补回证据，不需要再次实现定位算法。
3. 组件选择属于受管世界书的持久 sidecar；完整恢复还必须覆盖角色 Regex、
   主世界书和附加绑定。重新导入角色或重试 apply 不能修复这类记录。
4. 事实详情与依赖求解解释职责不同；小型展示格式化函数和可选字段保留了现有
   UNSAT 解释契约，并使旧投影兼容，无需新版本 action 或通用诊断框架。

## [S1] Problem

条目定位、组件记录和环境读取诊断丢失操作所需证据；界面混淆阻断与警告，
并让用户执行不可用的应用操作，或误认为失败的求解已经写入酒馆。

## [S2] Design

- 保留唯一 ID 与名称同时匹配的定位规则和现有阻断效果。定位失败保留预期条目、
  候选总数、实际名称/ID/来源位置及匹配依据；单个部分匹配与多个候选显示不同原因。
  不在已选图中的条目也必须能从全局诊断找到。宿主外部修正后使用现有重新读取入口。
- 复用 actual-state → projection → overlay 的管道与既有 Zod 边界；以可选有默认值
  的有界提示字段扩展现有投影。只允许名称、标识、位置、版本与匹配事实；不传正文、
  hash、原始异常或完整 snapshot，不上传或持久化。超长文本与大量候选必须显式标明
  省略，不能让诊断本身使检查失败。旧投影缺少新增字段归一化为空。
- 插件诊断保留插件 ID、实际版本、要求范围；Regex 冲突保留相同 ID、角色与全局/
  预设双方名称和范围。未知 runtime 表示读取未完成，指导检查酒馆及酒馆助手接口和
  重新读取；只有已确认的不支持版本才要求更换版本。
- 阻断项与非阻断提醒分组展示，内容修改明确会保留且自身不阻断。
- 无效组件选择继续失败关闭，删除“重新应用”的死路指引。引导用户备份当前数据，
  从同一次正常完整备份恢复角色（含 Regex）、主世界书、附加绑定设置与 Workshop
  受管世界书，再重新读取；没有可用
  备份时保留数据并反馈问题。普通角色导入不声称能修复受管书记录。
- 求解未完成明确“本次调整尚未应用”，引导重新检查，持续失败时反馈；正常目录
  loading 显示正在加载，JavaScript 提示仅在真实 noscript 内容中出现。
- 回归测试覆盖可观察诊断、候选证据、全局未选条目、警告分组、未应用状态、真实
  加载状态与旧投影兼容；独立审查额外判定复杂度、重复实现和抽象是否必要。

## [S3] Out of Scope

不新增候选确认/绑定编辑器、组件选择清空 RPC、持久化迁移、诊断遥测或依赖；
不放宽 apply/CAS/ownership/版本兼容校验，不执行远程恢复、push、部署或发布。

## Tasks

- [x] T1: 保留定位与环境证据 — acceptance: 单候选部分匹配、重复、未选条目及插件/Regex 冲突的证据可由实际状态读取，原有阻断不变 (covers: S2)
- [x] T2: 投影并展示有界诊断 — acceptance: Zod 保留提示、旧值归一化、溢出有省略说明，UI 分组并显示具体对象 (covers: S2; depends: T1)
- [x] T3: 修正恢复、求解失败和加载指引 — acceptance: 无效记录不再要求应用，失败求解明确未应用，普通加载不要求启用 JavaScript (covers: S2)
- [x] T4: 验证并独立审查 — acceptance: 相关回归与静态检查通过，审查分别覆盖规格、正确性、一致性及复杂度 (covers: S2; depends: T2, T3)
