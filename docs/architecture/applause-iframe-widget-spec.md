# 第三方点赞 iframe Widget 规范

> 第三方只需要阅读 [`docs/guides/daoyuan-applause.md`](../guides/daoyuan-applause.md)。本文面向维护者，记录共享 iframe 的架构、安全、消息和运行时行为事实源。

> Tauri external Auth relay 已在当前源码实现，但尚未部署 Wiki 或发布 Scripts 资产；真实 macOS/iOS Tauri 验证仍待完成。

## 目标与不变量

`<daoyuan-applause>` 是可嵌入任意 HTTPS 页面和 Web App 的无头点赞控件。宿主负责按钮外观，DaoYuan 负责认证、额度、点赞写入、反馈 Popover 和认证 Modal。

V2 必须满足以下不变量：

- iframe 是文档级单例，不属于任何一个组件实例。
- iframe 的尺寸始终是 surface owner 文档的完整可视视口；当组件位于可访问的 SillyTavern 子 frame 时，surface 会提升到宿主窗口，子 frame 的 `overflow`、`transform`、尺寸和层叠上下文不得影响它。
- iframe 只显示 Feedback Popover、Auth Modal、空白关闭面和当前 owner 的 continuation trigger，不复制完整宿主按钮。
- `<daoyuan-applause>` Shadow DOM 内的原生 button 是 surface 关闭时的输入入口；Feedback 打开后，iframe 内同位置的 continuation trigger 接续指针输入。
- 任意时刻只有一个 active owner 和一个互斥 surface。
- 不支持浏览器 top layer 时失败关闭，不回退到祖先内部的 fixed iframe。

这是破坏性 V2 契约，不保留 V1 路由、属性、事件或 `::part(frame)` 兼容层。

## 组件分层

### Web Component 实例

每个 `<daoyuan-applause>` 只负责：

- 保存并校验 `character-id`、`version`、`aria-label` 和 `disabled`；
- 渲染 Shadow DOM 原生 button、`surface` part、`visual` part 和 slot；
- 接收指针、键盘和焦点输入；
- 将标准化手势意图发送给文档级协调器；
- 镜像当前实例的生命周期、手势、surface 和错误状态；
- 从当前实例派发公开事件。

Shadow DOM 结构语义等价于：

```html
<button type="button" part="surface">
  <span part="visual"><slot>点赞</slot></span>
</button>
```

slot 只能包含普通视觉内容，不得嵌套 `<button>`、`<a>` 或其他交互控件。

### 组件文档协调器

每个包含 `<daoyuan-applause>` 的 `Document` 只有一个输入协调器，负责：

- 所有实例的注册、注销和配置 revision；
- 视口附近预热和首次交互强制加载；
- 指针捕获、键盘输入与父组件事件仲裁；
- 将实例局部 anchor 和标准化手势交给 surface runtime；
- 镜像 surface runtime 返回的状态并派发公开事件。

### Surface runtime

surface owner 文档只有一个 runtime。普通页面中它与组件协调器位于同一 window；可访问的
SillyTavern `srcdoc` 中，它必须安装并执行于 Tavern 父 window 的 JavaScript realm，负责：

- 唯一 active owner、唯一共享 iframe、ready timeout、重试和销毁；
- 将组件局部 anchor 与 pointer 坐标转换为 surface owner 视口坐标；
- top-layer 打开、关闭、焦点恢复和祖先 window 的 scroll/resize 同步；
- 严格的 `postMessage` source、origin、channel、owner 和 revision 校验。
- 检测稳定的 TauriTavern host ABI，并为共享 iframe 安装可复用的 external Auth host adapter。

发送给共享 iframe 的最终 `postMessage` 必须由 surface owner realm 执行，使 iframe 收到的
`event.source` 恒等于其 `window.parent`。不得通过放宽 source 校验兼容嵌套状态栏。

第一位开始有效手势的实例获得 owner lock。其他实例临时设置 `data-runtime-blocked`，但不得把该状态伪装为额度意义上的 `data-disabled`。owner 完成、取消、报错或断开后释放 lock。

### 共享 iframe

固定路由为：

```text
/embed/applause
```

路由不从 URL 接收 `version`、`characterId` 或实例 ID。共享 React 运行时通过校验后的消息接收当前目标，并负责：

- Discord 会话、Storage Access，以及普通 OAuth popup 或已验证的 Tauri external relay；
- 短按、长按、额度和乐观写入状态机；
- Feedback Popover 与 Auth Modal；
- action、state、surface 和 error 结果。

iframe 预热时保持隐藏；只有 `feedback` 或 `auth` surface 打开时才进入 top layer。打开后的 iframe 使用 `100vw` 和 `100dvh` 覆盖完整可视视口。iframe 元素与 iframe 文档必须使用一致的 `color-scheme: normal`，避免暗色宿主触发浏览器的不透明 Canvas 回退。

## 配置契约

### 脚本级配置

`app-origin` 是不可变的文档级配置，只允许从加载脚本读取：

```html
<script
  type="module"
  src="https://cdn.daoyuan.mayuworld.com/scripts/preview/latest/daoyuan-applause.min.js"
  data-daoyuan-applause
  data-app-origin="https://preview.daoyuan.mayuworld.com"
></script>
```

重复加载脚本且 origin 冲突时拒绝后来的配置。组件实例不得覆盖 origin。

`data-local-mode` 是当前文档注册选项：在 `srcdoc`、嵌套 iframe 或其他独立文档中，设置后脚本在当前 `window` 注册 Web Component。若该文档能访问 SillyTavern 宿主窗口，脚本会自行在宿主 realm 安装唯一 surface runtime；共享 surface 提升到宿主窗口，并把组件 anchor 与 pointer 坐标转换为宿主视口坐标。无法访问宿主时才在当前文档安装 runtime。该选项不改变 iframe 的 DaoYuan origin，origin 由 `data-app-origin` 单独决定。

### 实例属性

| 属性 | 必填 | 说明 |
| --- | --- | --- |
| `character-id` | 是 | 纯数字角色 ID |
| `version` | 否 | 缺省使用当前默认版本；显式非法值必须失败 |
| `aria-label` | 否 | Shadow DOM button 的可访问名称；缺省为“点赞” |
| `disabled` | 否 | 宿主显式禁用；不加载、不抢占事件、不发送手势 |

V2 删除实例级 `app-origin` 和 `loading`。共享运行时自行管理加载生命周期。

`character-id` 或 `version` 变化时必须：

1. 递增实例 revision；
2. 取消排队或进行中的手势；
3. 关闭该实例拥有的 surface；
4. 忽略旧 revision 的迟到消息；
5. 验证新配置后重新进入可用状态。

## 输入与交互所有权

协调器在 capture 阶段判断输入归属：

- 指针位于实例可见区域，且命中元素属于组件或其祖先链时，点赞组件独占操作；
- 父级卡片点击、拖拽、装饰伪元素和冒泡处理不得吞掉点赞；
- 无关的 Dialog、Popover 或独立遮罩真实覆盖时，覆盖层优先；
- `disabled`、不可见或离开有效视口的实例不参与仲裁；
- 键盘 Enter、Space 和 Escape 由 Shadow DOM 原生 button 处理。

Feedback 打开后，全屏 iframe 会覆盖宿主按钮。iframe 必须在当前 owner 的 anchor rect
渲染一个透明、不可 Tab 聚焦的原生 button，并直接复用同一个长按 handlers：

- anchor rect 内的短按继续点赞，并刷新 Feedback；
- anchor rect 内按住继续长按，不关闭 surface；
- anchor rect 以外才属于空白关闭面；
- 这是 iframe 内部的输入接续，不向宿主页穿透或合成事件。

宿主只发送标准化输入：

```text
pointer-start
pointer-move
pointer-end
pointer-cancel
key-start
key-end
```

长按阈值、连续节奏、认证、额度和结算只在 iframe 内维护。宿主页不得生成点赞数量。

iframe 未 ready 或内部手势 controller 尚未挂载时，每个文档最多排队 active owner
的一个完整手势序列。`start`、必要的 `move` 与 `end/cancel` 必须按序回放，不能用单一消息槽互相覆盖：

- ready 前松手转换为一次短按；
- ready 时仍按住则携带已持续时间继续判定长按，但不得按网络等待时间补生成点赞；
- loading 期间不累计额外点击；
- 取消、越界、配置变化或实例移除会丢弃手势。

## Surface 状态机

公开 surface 是单一互斥状态：

```text
closed | feedback | auth
```

当前 owner 镜像：

```html
data-surface="closed|feedback|auth"
```

规则：

- `feedback` 锚定 owner 当前 viewport rect，iframe 内负责碰撞检测和上下翻转；
- 滚动、布局变化和父级动画期间按需同步 anchor，但 anchor 不参与 iframe 尺寸；
- `auth` 使用完整视口居中布局，不依赖 anchor；
- 点击 iframe 空白或按 Escape 关闭当前 surface，关闭动作不穿透宿主页；当前 owner 的 anchor rect 不属于空白；
- 空白关闭必须由 iframe 内新一轮 `pointerdown` 发起，不得消费打开 surface 的宿主手势尾部 `click`；
- `feedback` 关闭只结束展示，已接受的写入继续结算；
- `auth` 关闭取消未授权意图，不在登录后自动补发；
- owner 移除或离开可视区域时关闭 feedback；配置变化关闭所有 owner surface。

焦点规则：

- feedback 不移动宿主 button 焦点，使用 iframe 内 `aria-live` 播报；
- auth 把焦点移动到 iframe Dialog 并在关闭后返回 owner button；
- owner 已移除时不得恢复到悬空节点。

## 生命周期与公开状态

| 状态 | 宿主属性 |
| --- | --- |
| 生命周期 | `data-state="idle|loading|ready|error"` |
| 按压 | `data-hold-state="idle|arming|active|complete"` |
| Surface | `data-surface="closed|feedback|auth"` |
| 认证或提交等待 | `data-busy` |
| 运行时不可写 | `data-disabled` |
| 其他 owner 占用运行时 | `data-runtime-blocked` |
| 失败 | `data-error-code`、`data-error-scope`、`data-retryable` |

`disabled` 是宿主可写属性；`data-disabled` 是 iframe 返回的只读运行时状态。任一条件成立时内部 button 都必须 disabled。

公开事件：

| 事件 | detail |
| --- | --- |
| `daoyuan-applause-ready` | `appOrigin`、`characterId`、`version` |
| `daoyuan-applause-state-change` | `busy`、`disabled`、`holdState` 和配置字段 |
| `daoyuan-applause-action` | `count`、`continuous` 和配置字段 |
| `daoyuan-applause-surface-change` | `surface` 和配置字段 |
| `daoyuan-applause-error` | `scope`、`code`、`message`、`retryable` 和配置字段 |

所有事件必须 `bubbles: true`、`composed: true`。V2 不派发旧 feedback/overlay 事件。

## 错误边界

错误 scope：

- `runtime`：iframe 加载、ready timeout、协议或 top-layer 能力失败；影响所有实例；
- `instance`：属性缺失、格式错误或显式非法版本；只影响对应实例；
- `action`：某次点赞、额度或认证失败；只影响 active owner，不销毁运行时。

任意有效实例的 `retry()` 可以重建失败的共享运行时。实例配置错误只能通过修正属性恢复。重试不得自动重复旧点赞意图。

稳定错误码至少包含：

```text
unsupported-top-layer
missing-character-id
invalid-character-id
invalid-version
iframe-load-failed
ready-timeout
protocol-error
action-error
```

## 安全边界

iframe sandbox 必须包含：

```text
allow-scripts
allow-same-origin
allow-forms
allow-popups
allow-popups-to-escape-sandbox
allow-storage-access-by-user-activation
```

同时设置 `allow="storage-access"`。宿主页永远不能读取 DaoYuan cookie、OAuth grant、session key 或账户标识。

消息协议必须使用随机 channel，并同时验证：

- 父侧：`event.origin === appOrigin` 且 `event.source === iframe.contentWindow`；
- iframe 侧：`event.source === window.parent`，首次握手后锁定精确 parent origin；
- source、schema version、channel、owner ID、revision 和 payload schema 全部匹配；
- 目标 `version`、`characterId` 必须在 iframe 和服务端边界重新验证；
- 旧 owner、旧 revision、未知字段和非法数值全部丢弃。

Storage Access 不依赖父页面点击转移用户激活。需要授权时，由 iframe Auth Modal 内现有的 Discord 登录按钮在真实用户点击中调用 Storage Access 并打开 OAuth popup。

官方 runtime 检测到稳定 TauriTavern ABI 时，使用共享的 current-only external Auth Envelope v2 bridge 向同一个 iframe 宣告 capability。iframe 的第二次登录点击改为创建短期 attempt，并只把不含 `pollSecret` 的服务端 start URL 发回。runtime 必须同时验证精确 frame window、DaoYuan app origin、随机 bridge ID、固定 start pathname、唯一查询参数、external embed mode、attempt ID 与共享的内部 `/embed/** | /workshop | /workshop/**` return-path allowlist，之后才调用顶层 `window.open(startUrl, '_blank')`，且不得传第三个 features 参数；applause 自身仍只生成 `/embed/**` return path。

Auth bridge 不并入 Catalog applause protocol，不传递 session、grant、账户资料或 secret。普通浏览器不宣告 capability，继续使用既有 Storage Access + popup；external 创建或消息失败不降级为 Tauri WebView popup。最后一个实例销毁共享 iframe 时必须同步移除 bridge listener 和计时器。

## 性能与清理

- 第一个有效实例接近视口时预热共享 iframe；首次输入会强制加载。
- iframe ready 后跨 Popover/Auth 开关持续复用。
- 最后一个实例移除时销毁 iframe、observer、capture listener、message listener 和计时器。
- 多个实例不得创建多个 React、AuthProvider 或 ApplauseStore iframe 运行时。
- anchor 更新使用文档级批处理，只有滚动、视口变化、ResizeObserver 或活跃动画期间才读取布局。

## 验收条件

- 带 `overflow: hidden`、hover transform 和嵌套 stacking context 的父组件不能改变 iframe 全屏尺寸。
- 父级卡片跳转、拖拽和装饰层不能吞掉点赞区域输入。
- 独立 Dialog、Popover 和遮罩覆盖时不会发生隐形点赞劫持。
- Feedback 打开后可在原按钮位置继续短按或长按；其余空白点击关闭且不穿透。
- Auth 登录、Storage Access 和 popup 流程可用。
- Tauri capability 只对稳定 host ABI 宣告，合法 external 请求只调用无 features 的顶层 opener，spoofed source/origin/bridge/URL 全部拒绝。
- 短按、键盘、长按、首次 lazy auth、额度结算和旧 revision 拒绝均有回归测试。
- 多实例页面只有一个 iframe，并且只有一个 active owner。
- 真实 SillyTavern / JS-Slash-Runner fixture 与普通 HTTPS fixture 均通过。
