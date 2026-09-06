---
feature: workshop-tavern-capture-read-scope
status: delivered
updated: 2026-09-06
branch: codex/vinext-beta9
commits: dff15d75edb00d8197b2eb4a71c3583ff7785ff8..808fe84b37428159953e1ab03fcb878386ef1800
---

# Workshop Tavern 单轮采集读取复用

## Report

**What was built** — owner bridge 新增可选只读作用域，单轮延迟复用 settings、角色卡及每本
世界书原始响应。Controller 完整采集和 runtime 实体采集各自在入口创建作用域，下一轮
重新读取。基础 bridge 和 adapter 的既有读取/写入方法保持 fresh read，旧 bridge 缺少
能力时继续使用原路径。没有新增依赖、全局缓存、TTL、安装状态机或 wire/schema 版本。

保留所有写入前置检查、持久化确认、最终回读和安装终态后的运行时采集。独立审查对
规格符合性、正确性、仓库一致性及复杂度分别通过，无待修复行动项。

**Verification** — 所有命令均在本 worktree 完成：

- 修改前核心 owner/adapter/controller 测试：3 文件、145 tests 通过。
- 新增请求边界回归先红后绿：数据输出正确时，settings 请求次数原为 7（预期 1）；
  实现后同轮 settings/character 各 1、两本世界书各 1。新增文件共 16 tests 通过，覆盖
  跨轮更新、失败重试、写冲突、角色同步保护、旧 bridge 和真实 Controller/runtime 接线。
- `pnpm --filter @daoyuan/scripts test:unit src/modules/workshop/tavern`：13 文件、233 tests 通过。
- `pnpm --filter @daoyuan/scripts typecheck`：通过。
- `pnpm --filter @daoyuan/scripts lint`：通过。
- `pnpm --filter @daoyuan/scripts build:script --channel preview`：本地脚本产物构建通过。
- `pnpm validate:module-boundaries`：3550 个 production sources 通过。
- 实现提交的普通 `pre-commit` / `pnpm check:affected`：23 tasks 成功（18 cached），
  其中 Scripts 全套 53 文件、599 tests 通过。
- `git diff --check`：通过。

未运行全站 Cloudflare/Vercel 构建或真实酒馆浏览器安装验收；没有推送、部署或发布 CDN。
请求下降由本地真实 owner/adapter 的受控 HTTP 边界回归证明，不代表已实测线上总请求量。

**Journey log**

1. 同轮重复来自多个读取入口分别读取同一持久化对象，直接复用 Promise 可同时覆盖并发、
   串行调用和同轮失败，无需额外缓存生命周期管理。
2. bootstrap 可复用已有 parent runtime；新增 scope 能力必须可选，既有 fresh 方法保持可用。
3. 将读方法提取为真正只读的 reader，避免作用域向 mutation 暴露缓存；原始指纹和
   角色同步校验继续由现有 owner/adapter 实现负责。

## [S1] Problem

安装的每轮状态采集会分别为角色绑定、世界书目录、每本世界书存在性请求完整 settings，
为角色绑定和正则重复请求角色卡，并为所有权扫描和内容投影重复读取世界书。
这些同轮重复叠加在安装基线、写前检查、最终回读和运行时刷新上，产生大量请求。

## [S2] Design

- owner bridge 提供可选的同步只读作用域创建能力。每份作用域在首次需要时读取一次
  settings、当前角色卡，并按世界书名称复用原始响应 Promise；并发和串行消费者复用同一结果。
  每次投影继续使用现有 decoder、原始指纹、未知字段处理和角色同步检查。
- Controller 每次完整采集和运行时实体采集各自创建作用域。作用域仅存活在该次调用中；
  新一轮读取重新访问持久化接口。失败留在该轮，下一轮可重新尝试；不同轮次不共享 Promise。
- 作用域只替换读取能力；所有写入继续使用现有非缓存 owner 读取、最后时刻前置检查和
  durable confirmation。保留写前完整采集、最终完整回读、安装终态后的运行时重新采集。
  不承诺跨多个 Tavern HTTP 请求的原子快照。
- bootstrap closure 与 parent controller/runtime 可独立存活。新 consumer 在旧 bridge 缺少能力时
  使用原有读取路径；旧 consumer 可继续调用新 bridge 的既有方法。能力返回值从 unknown
  验证函数形状，数据继续在既有边界验证。不改变任何 JSON/message/schema 或持久化版本。
- 接口和实现只服务于现有采集流程，不引入通用缓存框架、TTL、全局可变作用域、第二套状态机、
  新依赖或跨应用抽象。允许不同校验阶段保留重复请求。

## [S3] Out of Scope

不改变安装协议、所有权扫描范围、UI、Registry 或产物下载；不合并写入前后读取，
不改变运行时刷新调度，不发布 Scripts CDN，不推送或部署。

## Tasks

- [x] T1: 建立真实 owner/adapter 请求边界回归 — acceptance: 证明单轮共享读取、输出正确，
  下一轮读取新值且失败可重试，原写入路径仍能识别新冲突 (covers: S2)
- [x] T2: 实现只读作用域并接入完整采集和运行时采集 — acceptance: settings/角色各一次、
  每本世界书一次；旧 bridge 正常工作，已有同步和持久化保护通过 (covers: S2; depends: T1)
- [x] T3: 完成相关测试、类型/静态检查及独立审查 — acceptance: 验证完成且审查分别确认
  需求、正确性、仓库一致性和新增复杂度合理，无未解决关键问题 (covers: S2; depends: T2)
