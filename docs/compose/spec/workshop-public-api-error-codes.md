---
feature: workshop-public-api-error-codes
status: in-progress
updated: 2026-08-27
branch: dev-cf
commits: 7f432dfb21ce3cea32d71d01518fa8710f703a1d..7f432dfb21ce3cea32d71d01518fa8710f703a1d
---

# Workshop Public API Error Codes

## Report

## [S1] Problem

`DaoyuanWorkshopAPI.getImages()` 当前把四种需要不同处理的失败全部压缩成
`WORKSHOP_IMAGES_UNAVAILABLE`：当前角色没有图片、Workshop 数据不能安全生成图片索引、宿主读取失败，
以及调用方保留了已经失效的旧 API。第三方既不能选择正确的降级或恢复动作，也只能依赖不受支持的错误
message 和控制台日志排查。

内部错误包含角色、Worldbook、安装账本、包和宿主调用信息，不能为了诊断便利直接成为公共错误。错误码应
按第三方可采取的动作分类，而不是复制内部模块、扫描阶段或异常类型。

## [S2] Design

### [S2.1] 公开错误契约

`getImages()` 只拒绝以下四个 current-only 错误码：

| code | 公开含义 | 第三方处理 |
| --- | --- | --- |
| `WORKSHOP_IMAGES_EMPTY` | 当前角色的可信结果中没有可用图片 | 使用自身 fallback；可提示用户安装或启用带图片的 Workshop 内容，不对同一状态紧密重试 |
| `WORKSHOP_IMAGES_INVALID` | 当前 Workshop 数据不能安全生成完整 ImageIndex v2 | 不使用部分或旧数据；提示用户打开 Workshop 检查或重新应用配置 |
| `WORKSHOP_IMAGES_READ_FAILED` | Workshop 无法从当前宿主读取图片数据 | 提示重新加载或更新宿主；只在角色、Workshop 或宿主状态变化后重试 |
| `WORKSHOP_API_STALE` | 调用的是已经终止的旧 API 引用 | 重新执行全局发现并取得当前 `DaoyuanWorkshopAPI` |

删除 `WORKSHOP_IMAGES_UNAVAILABLE`，不保留 alias、umbrella code、历史 reader 或双重错误面。公开错误仅承诺
`code`；`name`、`message`、class identity、stack 和 `cause` 均不属于第三方契约。公共错误不携带内部
reason、stage、field、identifier、原始异常或可变 metadata。

不增加 `retryable` 字段。`getImages()` 不会自行启动新扫描，同一个 terminal 状态下重复调用会得到同一类
错误；是否出现新状态由既有 Host 生命周期事件决定，单个布尔值无法诚实表达正确重试时机。

### [S2.2] 唯一的 Host-owned completion

当前内容 attempt 的 completion 直接保存一个封闭结果：`available`、`empty`、`invalid`、
`read-failed`、`superseded` 或 `api-stale`。它同时拥有就绪终态和成功时的冻结 ImageIndex v2，不再先等待
completion、再从另一处读取一个可能丢失原因的 nullable 快照。

- `available` 返回该 attempt 的冻结索引；`empty`、`invalid`、`read-failed` 与 `api-stale` 分别投影为
  [S2.1] 的公开错误码。
- 新 attempt 先以内部 `superseded` 结束前一个 attempt；等待中的 `getImages()` 继续跟随当前 attempt，
  不公开 supersession 错误，也不要求第三方重试。
- 卸载以 `api-stale` 结束当前与未来的保留引用调用；后续重新安装产生新的 API 对象。
- 同一 attempt 的并发调用共享同一个 completion 和同一个成功快照，不触发额外读取、轮询或重试状态机。

内容运行时只负责从已读取实体生成冻结索引和维护角色随机候选。公开错误由 public API/Host 边界统一创建；
底层内容运行时不再抛一个同时代表所有情况的公开错误。

### [S2.3] 原因分类

Host 在信息仍完整的最窄边界完成一次分类：

- 可信扫描完成但没有任何启用且带图片的实体为 `empty`；没有 Workshop 安装也属于这一类。
- ownership、安装闭包或 ImageIndex 投影不能通过当前严格校验为 `invalid`。内部可以保留诊断，但公共错误
  不透露具体 Worldbook、包、条目、字段或冲突值。
- 宿主能力不兼容、读取/超时/订阅失败或其它无法完成当前读取的异常为 `read-failed`。原始异常继续只交给
  现有 console diagnostic owner，不进入公共错误。
- API 卸载为 `api-stale`；角色或 bridge 替换仅为内部 `superseded`。

分类失败时不得降级为 `empty`，也不得返回陈旧、部分或伪造的空 ImageIndex。已终止 attempt 的分类在同一
generation 内保持稳定，只有既有生命周期事件可以创建下一 attempt。

### [S2.4] 第三方文档与类型

第三方指南提供 `unknown` error 的 code narrowing 与穷尽处理示例，并用表格说明四个错误码的恢复动作。
TypeScript 示例声明公开 error-code union，但不要求 `instanceof` 项目内部 class。现有架构说明、readiness
spec/ADR 和 fixture 一次更新到四码契约，不保留旧码示例。

### [S2.5] 验证边界

- 内容投影测试区分可信空结果与不可信安装，并证明非法数据不发布部分索引。
- Host 测试分别证明四个公开错误码、并发读取、角色替换、读取失败、mutation-deferred refresh、卸载和
  重装；superseded 仍透明跟随最新 attempt。
- 公共 API contract 测试证明 facade 仍只有 `open` 与 `getImages`，公开错误唯一稳定的扩展字段是 code，
  且不附带原始 cause 或内部诊断字段。
- Scripts 聚焦测试、完整测试、typecheck、lint、asset build 与 module-boundary 检查在最终实现上运行；
  变更不需要远端写入、部署或 Scripts release。

## [S3] Out of Scope

- 不增加 `ready()`、重试方法、订阅、Observable、callback、AbortSignal、内建 timeout 或新的全局状态。
- 不为 bootstrap/global discovery 失败增加错误对象；需要有界 discovery 的第三方仍在
  `waitGlobalInitialized()` 外层设置自己的 deadline。
- 不公开 ownership、ledger、Registry、扫描 generation、bridge、mutation、session、控制器或宿主调用的
  细分错误码与原始诊断。
- 不改变 `open()`、ImageIndex v2、图片 URL、扫描触发条件、角色切换跟随行为或第三方图片网络请求。
- 不修改 JS-Slash-Runner，也不提供旧 `WORKSHOP_IMAGES_UNAVAILABLE` 的兼容层。

## Tasks

- [ ] T1: 建立四码 public error contract 与失败回归 — acceptance: 类型和测试只接受 [S2.1] 四码，旧码在源码、fixture 与公共文档中不存在，错误不携带内部 cause/diagnostic（covers: S2.1, S2.5, S3）
- [ ] T2: 让 Host attempt 保存可辨别终态与成功快照 — acceptance: empty、invalid、read-failed、api-stale 精确投影，superseded 透明跟随，并发调用共享一次读取且不返回陈旧或部分数据（covers: S2.2, S2.3, S2.5; depends: T1）
- [ ] T3: 更新第三方指南与现有架构决定 — acceptance: 指南提供 code narrowing 和四码处理表，相关 spec/ADR/fixture 与当前实现一致且不暴露内部诊断（covers: S2.4, S3; depends: T1, T2）
- [ ] T4: 完成 Scripts 与仓库边界验证 — acceptance: [S2.5] 所列本地命令在最终实现上取得明确结果，且没有远端写入、部署或发布（covers: S2.5; depends: T2, T3）
