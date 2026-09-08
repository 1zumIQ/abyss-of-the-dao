---
feature: verification-failure-diagnostics
status: delivered
updated: 2026-09-06
branch: codex/verification-failure-diagnostics
commits: b326a2701b3e33d9adffa8a58c87f71e1ac0cc06..292644c5e15793239315cff2e8e13b355b7180e5
---

# 校验失败分类与诊断

## Report

**What was built** — 公共 Web Crypto 实现分别识别 API 不可用、算法不支持和执行异常；已完成但不通过的签名及摘要验证仍拒绝内容。Registry 描述符/索引、私有安装包和 Scripts 安装验证沿各自 owning boundary 保留原因，目录与配置页使用一致恢复文案。本地 cause 保留原始异常，远程报告使用固定安全原因分组。

Scripts 使用既有 host-incompatible 与 artifact-verification 消息，不修改已发布 schema；具体算法、操作与原始异常留在本地。报告模块和有效 LKG 回退保持现有实现，以回归证明 Console/Sentry/crypto 不可用不会改变其边界。没有增加算法兼容库、能力缓存或通用报告框架。

**Verification** — 所有命令均读取最终退出结果：

- Red：Registry 新回归在原实现分别得到 DESCRIPTOR_SIGNATURE_INVALID 与 DESCRIPTOR_RESPONSE_INVALID；transport 的两个验签阶段均错误返回通用内容验证错误。
- PASS `pnpm --filter @daoyuan/catalog test:unit src/embed/protocol/workshop-crypto.test.ts`：8 tests，真实 Ed25519 与 SHA-256 标准向量、缺失 API、算法不支持、执行异常及无效密钥。
- PASS 聚焦 Registry / 下载 / 展示 / 报告回归，以及 transport 与 Controller 回归；Controller 验证旧消息可解析、无写入、无 prepared 结果、无原始消息泄漏。
- PASS `pnpm check`：56/56 tasks；Workshop 530 files / 4318 tests，Scripts 52 / 583，Catalog 45 / 286，架构验证 10 / 107，Workflow 9、Cloudflare Workflow 38；其余 workspace 检查通过，外部 provider suites 维持其配置的跳过。
- PASS `pnpm validate:module-boundaries`：3550 production sources，包含现有路由和初始依赖图检查。
- PASS `pnpm build:cloudflare`：5/5 tasks，exit 0。
- PASS `pnpm build:vercel`：5/5 tasks，exit 0。
- PASS implementation pre-commit `pnpm check:affected`：44/44 cached tasks；`git diff --check` 通过。
- 独立审查通过：规格逐项覆盖、正确性/隐私/兼容性、代码库一致性和新增复杂度均无阻断项；审查未重复执行已通过的重型检查。
- 未验证真实报错用户设备或线上 Tavern；未推送、部署、发布 CDN 或写远程状态。工作区原有 36 个 Catalog generated 变更保留；构建后全部 1498 个已跟踪 generated 文件与构建前快照哈希一致。

**Journey log**

1. 首个摘要运算可早于 Ed25519 导入失败；只修验签 catch 会遗漏同类误分类。
2. 规则引擎保留了 cause，丢失类别发生在业务边界的通用包装；保留 typed cause 并附现有阶段即可，无需改规则引擎。
3. 旧 Tavern reader 的严格枚举要求复用既有 host-incompatible，不能直接添加新诊断 reason。
4. 现有报告层已具备异常隔离；补回归而非增加报告/降级框架。
5. 故障注入按真实待验字节或公钥选择阶段，避免依赖私有调用次数。

## [S1] Problem

浏览器不支持 Ed25519 时，公开目录把运行环境异常显示为签名或信任配置错误。相同问题存在于目录 SHA-256、私有安装包摘要以及 Scripts 的目录和安装包验签路径。错误转换丢失底层原因，使 UI 建议与诊断不符。

## [S2] Design

- 在 Catalog 的 Workshop 协议旁提供一个窄的 Web Crypto 公共实现，由 Workshop 与 Scripts 消费。只拥有 Ed25519 验签和 SHA-256 摘要，不添加 provider 框架、算法兼容库、能力缓存或预探测。
- 区分 Web Crypto 不可用、算法不支持、密码运算执行异常与已执行但校验不通过。格式/签名/摘要不匹配继续失败关闭；运行环境失败不能变成内容无效。底层异常只通过本地 cause 保留，安全诊断仅使用固定原因码。
- Registry 的描述符解码/摘要、验签、索引摘要及私有安装包摘要均保持该分类。目录与配置页共用展示，环境不支持提示更新浏览器或离开内置浏览器；执行异常提示重试；真正的签名错误维持安全拒绝。
- Scripts 规则引擎包装不丢失密码运算原因。应用准备失败使用既有 `host-incompatible` 与 `artifact-verification` 诊断字段传递运行环境失败；旧页面仍能解析，当前页面说明校验环境异常。本地 Console 保留具体密码运算原因，不新增跨 realm 枚举或修改已发布 schema。
- 使用既有 owner-owned 报告和隐私过滤，验证安全原因可进入报告指纹且原始消息不泄露。Console/Sentry/randomUUID 不可用不能改变 UI、重试、失败关闭或有效缓存恢复结果。没有证据的问题不引入额外报告层。
- 有效 LKG 缓存的回退策略和生命周期保持不变；回归验证其失败处理与分类不互相覆盖。

## [S3] Out of Scope

不改变签名协议、公钥信任来源、持久化数据、跨 realm 消息 schema、认证算法、发布与部署配置。不支持旧内核验签、不跳过校验、不重构全仓错误框架。仅修复排查确认的 Registry / 安装包校验链路。

## Tasks

- [x] T1: 统一密码运算分类 — acceptance: 真实签名成功/伪造失败，缺失 API、不支持算法和执行异常各有独立分类与本地 cause (covers: S2)
- [x] T2: 接通 Registry 与私有安装包的错误展示 — acceptance: 摘要与验签环境失败均不再显示内容无效，配置页沿用同一展示 (covers: S2; depends: T1)
- [x] T3: 保留 Scripts 安装校验诊断 — acceptance: 规则包装保留原因，失败发生在写入前，生成既有协议可解析的错误 (covers: S2; depends: T1)
- [x] T4: 验证报告与降级隔离 — acceptance: 安全原因分组正确，无原始数据泄露；报告不可用不改变失败结果，有效缓存策略保持 (covers: S2; depends: T2, T3)
- [x] T5: 完成验证与独立审查 — acceptance: 聚焦回归、相关检查与两平台构建完成，审查分别确认规格、正确性、一致性与新增复杂度合理 (covers: S2; depends: T4)
