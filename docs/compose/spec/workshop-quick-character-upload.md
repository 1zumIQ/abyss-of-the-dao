---
feature: workshop-quick-character-upload
status: delivered
updated: 2026-09-11
branch: ui
commits: d0f8083cd43db766a72322ab8d18686d4cec22d0..1b06fd8eb4253fc0ddfbcc9ddda2f4f8e43b3526
---

# Workshop 快速上传角色

## Report

**What was built** — 创作中心桌面与移动端的新建菜单增加“快速上传角色”。创作者先填写角色名，服务端在既有幂等事务中创建普通 MOD、唯一角色条目与条目身份，自动生成作品 ID、默认标题和初始版本，并按创建时可用的最新角色池版本保存 `^<version>` 依赖。已成功请求重放时不再读取目录，不覆盖后续草稿编辑。

持久化的作品创作模式让继续编辑、新版本和驳回修订始终进入精简界面。界面只开放角色名、主 key、正文、条目图片、版本号和短简介，复用现有条目编辑、Markdown、图片上传、草稿协调器、校验和提交流程。固定 Tavern 与隐藏内容由共用写入边界保护；精简导航汇总角色和图片的保存状态与问题数。没有新增依赖、独立保存协议或公开内容 JSON 版本。数据库仅追加模式列与约束，并更新当前部署兼容指纹；历史迁移和历史内容 reader 保留。

**Verification** — 最终实现 `1b06fd8eb` 的验证结果：

- `pnpm check`：PASS，56/56 任务；最终一次为完整 Turbo 缓存确认。
- 三次实现提交的 `pre-commit` 均完整执行 `pnpm check:affected` 并成功；最后一次 39/39 任务（33 cached），Workshop 单测 570 文件 / 4,862 测试，Workflow 8 文件 / 9 测试，Cloudflare Workflow 7 文件 / 41 测试全部通过。
- `pnpm build:cloudflare`、`pnpm build:vercel`：最终代码均 PASS，分别 5/5 任务；两者均包含新增创建页与 API。
- `pnpm --filter @daoyuan/workshop db:check`：PASS，8 条迁移。`pnpm --filter @daoyuan/workshop db:verify-current-lineage:pg17`：PASS，PG17 与 PGlite catalog 等价，首次应用 8 条、再次 0 条；固定本地镜像、禁止网络、无宿主端口，CAS/quota/Registry/admin 与 WAL 检查通过。
- `pnpm validate:module-boundaries`：PASS，4,004 个生产源码；包含新增创建入口的 `workshop-public-initial-graph.test.ts`：19 测试通过。
- 聚焦前端 8 文件 / 89 测试通过；后续导航回归 3 文件 / 11 测试、创建集成 8 测试通过，并全部包含在最终全量检查中。导航遗漏和大写 UUID 均先通过失败测试复现再修复。
- 本地 Playwright Chromium 真实组件 fixture：1440×1000 桌面与 390×844 手机均通过，验证名字补主 key、正文、版本/简介自动保存、图片弹窗、精简菜单、创建校验和跳转；无 console/pageerror 或横向溢出。接口、认证和路由边界使用本地 fixture；未执行真实图片文件上传、远端写入、审核或发布，也未验证 Safari/真实手机键盘/Tavern 宿主。
- `git diff --check`：PASS。独立审查及修正后的复核分别确认规格、正确性、一致性和复杂度 PASS，无未解决 critical。

**Journey log**

1. 模式存于 package 元数据，避免把界面模式扩散到 Draft、Submission、ReleaseDocument 和安装产物。
2. 初始内容在幂等回放未命中后惰性构造，确保目录不可用或版本变化不会破坏已成功请求的重试。
3. 从原条目工作区移动编辑器与上传 hook，两种界面保持同一份实际保存和图片逻辑。
4. 独立审查补齐合并分区的状态归属，并明确“默认标题”与固定 Tavern/隐藏内容的区别；保留既有 basic API 的标题语义。
5. 完整迁移检查补齐生成 journal 的换行和部署兼容指纹；边界测试发现合法大写 UUID 需规范化派生 slug。

## [S1] Problem

创作者仅想发布一个角色，却需要学习完整 MOD 编辑器的条目集合、依赖、图片资源、样式和 README。快速上传应只要求填写直接相关的创作内容，并在续编和新版本中保持相同体验。

## [S2] Design

- 创作中心桌面及移动端的新建菜单增加“快速上传角色”，权限沿用创建 MOD。先填写角色名创建草稿，作品 ID 自动生成，默认标题为 `工坊角色：{{角色名}}`，初始版本为 `1.0.0`。
- 创建服务在既有幂等事务中一次初始化普通 MOD 草稿和唯一 character 条目。角色名默认加入主 key；标题在创建时生成；精简界面不提供标题输入，但既有 basic API 继续允许修改默认标题，它不属于永久固定配置；创作者只编辑角色名、主 key、正文、条目图片、版本号和短简介。正文与图片采用现有组件，保存、冲突处理和上传继续使用草稿协调器。
- 内置 Workshop 角色池注入依赖。`^latest` 表示创建时取当前可用最高版本并写入 `^<version>`；沿用现有 SemVer 契约，不引入新的动态依赖语法。目录失败或无可用版本时创建失败并可重试，重试不得重复创建作品。续版保留既有依赖范围。
- Tavern 固定为绿灯（非始终激活、非向量）、角色定义之后（position=after_char / extensions.position=1）、exclude_recursion=true、prevent_recursion=true。隐藏次要 key、Tavern 设置、条目增加/删除/转换/排序、依赖、独立图片/样式管理、README、封面、主题标签与开局预设。
- 作品元数据记录单角色创作模式，默认旧作品为完整模式；使用追加数据库迁移。迁移必须先于启用新版本应用执行；模式不进入 Draft、Submission、ReleaseDocument 或公开安装产物，不改变这些已发布契约。服务端编辑页 bundle 读取模式，既有草稿 URL 显示对应界面，续版和驳回修订自然沿用作品身份。
- 共用草稿写入边界允许创作字段与条目图片上传，拒绝改变唯一角色身份、固定 Tavern 设置及隐藏的依赖、主题标签、README、样式、开局预设和封面；沿用现有错误、事务和 revision 契约。
- 精简界面保留“角色内容”和“版本与提交”，复用现有完整校验、审核、只读状态、错误反馈与生命周期。精简界面仅开放上述创作字段；“角色内容”汇总基本信息、条目及图片的未保存状态和问题数，完整模式仍分别显示。不开放升级为复杂 MOD 的产品入口。旧完整编辑器保持现有行为。
- 不创建新的通用编辑框架或保存协议。有限提取现有角色字段/Markdown 编辑组件，使两种界面共享实际实现。

## [S3] Out of Scope

批量角色导入、多条目管理、新 MOD 类型、新的图片处理/发布流程、动态 latest 依赖协议、远端数据库迁移、push、部署和发布。

## Tasks

- [x] T1: 单角色草稿与持久模式 — acceptance: 创建生成一个角色及固定依赖/配置；幂等、权限和失败保持原有保障；旧作品默认完整模式、续编和续版读取持久模式（covers: S2）。
- [x] T2: 精简创建与编辑界面 — acceptance: 创作中心可进入快速上传；只能看到必要字段与提交生命周期；图片/正文和自动保存复用现有组件；移动和只读界面可用（covers: S2; depends: T1）。
- [x] T3: 验证与独立审查 — acceptance: 相关行为测试、类型/静态/边界检查通过，浏览器验证可见流程；独立审查分别确认规格、正确性、一致性及复杂度合理（covers: S2; depends: T1, T2）。
