# ADR：让 Preview 本地状态转换复用已验证的不可变投影

> 状态：Implemented（本地交付；验证记录见文末）
>
> 日期：2026-09-13
>
> 源码核对基线：`1a2a9b15d`
>
> 实施授权：2026-09-13，实施本文及三个局部 TODO；
> `PACKAGE_ALREADY_PUBLISHED` 文案统一，不保留接口间差异。
>
> 依据：[本地预览架构](../architecture/workshop-local-configuration-preview.md)、
> [Schema 演进](../architecture/schema-evolution.md)、
> [Workshop 发布后兼容策略](./2026-08-30-workshop-post-launch-compatibility.md)
>
> 相关决策：[Worker 消费者状态投影](./2026-08-24-preview-worker-consumer-view-state.md)
> 已实施；本文只收敛浏览器内部转换，不取代该决策或修改 wire。

## Context

[WorkshopPreviewSession](../../apps/workshop/src/modules/local-preview/client/workshop-preview-session.ts)
拥有浏览器当前预览状态。以下记录修复前证据：`#dispatchInternal` 在发送动作前调用 `checkingState`；
Worker 返回动作错误、资源读取失败等路径调用 `incompleteState`。两者都把当前状态
展开后交给 `workshopPreviewWorkerCurrentViewStateSchema.parse`，再调用 `freezeTree`。

这两种转换只更新 `analysis`、`packageIntentDirection`，以及失败时的 `readOnly`。
它们没有改变 `card`、`undoDepth` 或 `projection`，却重新走完整投影 Schema，随后
遍历并冻结整个结果树。[Projection Schema](../../apps/workshop/src/modules/local-preview/ui/view-model/contracts.ts)
不只是字段类型检查：它还重建节点、关系等索引，检查 package selection、graph、diff
与 overlay 的交叉引用。动作开始前重复执行这些工作，并未取得新的外部证据。

### 生产消费者与所有权证据

| 阶段 | owner 与输入来源 | 实施处理 |
| --- | --- | --- |
| 初始／终止状态 | `createEmptyState`、`createEndedState` 构造并 parse/freeze | 保留；空状态不属于此次热路径删减 |
| Worker state／progress／expiry | `#handleWorkerMessage` 从 `unknown` 解码，再深度冻结 state | 保留完整 Schema、历史 reader、身份检查和冻结 |
| 本地 checking／incomplete | 输入是 session 私有 `#state`；所有赋值来自上述入口或这两种转换 | 复用已冻结子树，只构造并冻结本次变化的对象 |
| UI 消费 | `getSnapshot` 与订阅把状态交给 [WorkshopPreviewProvider](../../apps/workshop/src/modules/local-preview/ui/session/WorkshopPreviewProvider.tsx) | 保持通知时机、状态内容和已有按 package 的订阅语义 |

`#setState` 只在类内调用；公开接口没有注入任意 state 的 setter。Worker 回包属于
跨线程边界，需要完整验证。已验证且递归冻结的 `#state` 在同一进程内交给两种纯转换，
则没有重新进入不可信边界。保留入口冻结意味着复用子树不会给旧 snapshot 引入可变别名。

非生产证据来自现有
[session 单元测试](../../apps/workshop/src/modules/local-preview/client/workshop-preview-session.test.ts)
和 [session 集成测试](../../apps/workshop/src/modules/local-preview/client/workshop-preview-session.integration.test.ts)。
它们验证动作、失败、过期、协议与 Worker 配合；不能仅凭这些测试通过就声称已经证明
大投影性能收益。此次核对没有浏览器性能测量，也没有测得可承诺的延迟降幅。

## Decision

1. 仅改写 `checkingState` 和 `incompleteState`：通过显式类型约束构造
   `WorkshopPreviewWorkerViewState`，复用 `current.projection`、`current.card` 等未变值；
   冻结新的 `analysis` 和顶层 state。删除这两处整树 parse 与 `freezeTree` 调用。
2. 保留 `freezeTree` 在 Worker 输入和详情结果边界的用途，保留初始与终止状态的验证。
   不建立通用深冻结库、已验证对象注册表、第二份缓存或新的状态管理层。
3. 保持 checking/incomplete 的所有现有字段语义，包括清空 package intent direction、
   lifecycle failure 设置只读、已有 readOnly 不被解除，以及失败期间继续展示旧投影。
   不趁机把 `analysis` 与 `projection` 合并为另一套模型。
4. 不改变 action/session revision、latest-wins、pending promise 结算、资源取消、
   dispose、过期通知或 Tavern apply 的身份与安全检查。
5. 在本地预览架构中记录此处验证与复用的边界。

## What we give up

放弃每次本地状态转换时对旧投影再做一次运行时复核。最强的保留理由是：将来开发者
若新增未经验证、未经冻结的 state 赋值，重验可能提前暴露问题。但当前没有这样的入口；
应在新增入口处维护所有权约束，而不是让每次 checking 重验全部旧数据。

本次实施继续冻结对外 snapshot。直接删除所有冻结会改变公开 getter 返回对象的可变性，
需要另一份消费者审查，不属于此次减法。若实现时发现任一合法赋值路径不满足不可变
前提，应先修正本提案的证据和范围，不能靠强制类型断言掩盖。

## Acceptance criteria

- 从公开 session 动作验证 checking → success、checking → incomplete、过期只读、
  superseded action 和终止后的行为；旧 snapshot 的可观察内容不被后续动作修改。
- 复用现有非空 graph/package/diff fixture，证明检查中和失败时仍显示同一份业务内容；
  新 Worker 结果仍正确替换旧内容。避免断言私有 helper 名、源码文本或精确 DOM/CSS。
- Worker 损坏数据、未知未来版本、受支持历史版本与身份不匹配仍按原边界处理；
  不移除任何 wire codec、fixture 或 shipped reader，不提升或复用 schemaVersion。
- 在实施 diff 中确认两条本地转换不再遍历整份投影。若报告性能提升，另以代表性非空
  投影记录相同输入下的测量；不把引用相等或精确毫秒数变成产品行为测试。
- Workshop 定向 session、protocol 和 Provider 行为测试，以及 typecheck/lint 通过。
  若实施扩展到 import、route wiring 或 runtime composition，追加模块边界与相应产物验证。

## Risks

Schema 同时检查结构与业务闭包，不能把这里的复用推广到未验证的 Worker、Registry、
Tavern 或持久化输入。此处安全性来自明确的同进程不可变值来源，不来自“同一仓库”
或“同一次构建”；Workshop 与 Scripts 的独立发布兼容义务保持。

此次实施的收益是删除重复完整验证／复制／冻结工作，不是已证明的卡顿修复。
Provider 仍会进行自己的 package selection 比较；本提案不宣称引用复用会自动消除其
遍历或 React 重渲染，也不把该层优化打包进来。

## Validation

2026-09-13 调查基线的 session 单元／集成与两个 Registry handler suite：
4 files、78 tests 通过。实施后 session、protocol、Provider、Registry handlers、
Authoring/Asset HTTP、Publication errors/fencing 定向验证：11 files、205 tests 通过。
新增回归通过公开 session 动作覆盖旧投影保留、旧 snapshot 内容不变、动作失败／过期
只读及重试后新投影替换；未将引用相等或私有 helper 作为行为契约。

现有人工重试数据库集成子集另有 4 tests 通过、24 tests 按名称筛选跳过。
Workshop 四套 typecheck 与全量 lint、verification workspace typecheck 与配置 ESLint 通过；
完整模块边界覆盖 4,024 个生产源码，3 个边界／依赖图 suite 的 53 tests 通过。
新增平台 leaf 曾因未登记被边界检查拒绝，已补充唯一精确 entry，未放宽规则。

独立 reviewer 完成只读审查，核对状态来源、HTTP 行为、Publication 非 type 依赖闭包、
错误投影和测试有效性，未发现可行动问题；额外复杂度审查确认共用函数与单表替换了
重复实现，没有引入新的管理层。生产源码计入新增文件、排除测试／文档／validator
配置后净减少 170 行。

`git diff --check`、新增文件空白检查与本文 12 个相对链接校验通过。

### 同批完成的三个局部 TODO

- [条件请求解析器](../../apps/workshop/src/platform/http/if-none-match.ts) 成为两个 Registry
  GET/HEAD 条件请求的唯一解析实现，保持原算法、preflight、CORS、缓存与错误策略。
  在严格平台边界登记该精确文件，不增加 barrel 或通用 HTTP service。
- [Publication 错误模块](../../apps/workshop/src/modules/publication/server/publication-error.ts)
  统一 persistence result 解包和错误映射，执行与人工重试直接复用；新增引用只有
  persistence 类型，不把 artifact builder 或执行依赖带入人工重试。
- [Authoring 错误展示](../../apps/workshop/src/app/workshop/api/_lib/authoring-error-presentation.ts)
  将领域错误 status/message 合为单表，同时复用身份错误分类；各接口仍拥有原 transport
  文案与 Envelope。按用户授权，`PACKAGE_ALREADY_PUBLISHED` 统一采用
  `A published Workshop package cannot be permanently deleted`，状态码仍为 409。
  HTTP 消息是展示字符串，本次不改变 code、字段结构或 schemaVersion，也不改写持久数据。

本批没有新增依赖、配置开关、通用状态机或额外服务层。未运行全仓检查、生产构建或
浏览器验收；没有性能测量或生产发布。
