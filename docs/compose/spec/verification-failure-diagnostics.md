---
feature: verification-failure-diagnostics
status: in-progress
updated: 2026-09-06
branch: codex/verification-failure-diagnostics
---

# 校验失败分类与诊断

## Report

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

- [ ] T1: 统一密码运算分类 — acceptance: 真实签名成功/伪造失败，缺失 API、不支持算法和执行异常各有独立分类与本地 cause (covers: S2)
- [ ] T2: 接通 Registry 与私有安装包的错误展示 — acceptance: 摘要与验签环境失败均不再显示内容无效，配置页沿用同一展示 (covers: S2; depends: T1)
- [ ] T3: 保留 Scripts 安装校验诊断 — acceptance: 规则包装保留原因，失败发生在写入前，生成既有协议可解析的错误 (covers: S2; depends: T1)
- [ ] T4: 验证报告与降级隔离 — acceptance: 安全原因分组正确，无原始数据泄露；报告不可用不改变失败结果，有效缓存策略保持 (covers: S2; depends: T2, T3)
- [ ] T5: 完成验证与独立审查 — acceptance: 聚焦回归、相关检查与两平台构建完成，审查分别确认规格、正确性、一致性与新增复杂度合理 (covers: S2; depends: T4)
