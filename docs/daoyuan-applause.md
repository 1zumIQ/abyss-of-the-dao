# DaoYuan Applause Web Component

`<daoyuan-applause>` 是可嵌入第三方 HTTPS 页面和 Web App 的无头点赞按钮。宿主页控制按钮外观；DaoYuan 的共享 iframe 负责登录、额度、点赞写入、反馈 Popover 和认证 Modal。

## 快速开始

### 加载脚本

```html
<script
  type="module"
  src="https://cdn.daoyuan.mayuworld.com/scripts/prod/latest/daoyuan-applause.min.js"
  data-daoyuan-applause
></script>
```

Preview 可以在脚本上设置一次文档级 origin：

```html
<script
  type="module"
  src="https://cdn.daoyuan.mayuworld.com/scripts/preview/latest/daoyuan-applause.min.js"
  data-daoyuan-applause
  data-app-origin="https://preview.daoyuan.mayuworld.com"
></script>
```

`app-origin` 不能写在组件实例上。同一页面重复加载不同 origin 的脚本会被拒绝。

### 放置组件

```html
<daoyuan-applause
  class="c-demo-applause"
  character-id="2"
  version="v52"
  aria-label="为林若悠点赞"
>
  <span aria-hidden="true">👏 点赞</span>
</daoyuan-applause>
```

`character-id` 必须是角色数字 ID。slot 只放普通视觉内容，不要嵌套 `<button>`、`<a>` 或其他交互控件；组件 Shadow DOM 已提供唯一的原生 button。

### 定义外观

```css
.c-demo-applause {
  display: inline-grid;
  min-block-size: 2.5rem;
  min-inline-size: 7rem;
}

.c-demo-applause::part(surface) {
  align-items: center;
  background: rgba(228, 200, 120, 0.12);
  border: 0.0625rem solid rgba(228, 200, 120, 0.55);
  border-radius: 999rem;
  color: #f8e8aa;
  cursor: pointer;
  display: inline-flex;
  font: inherit;
  inline-size: 100%;
  justify-content: center;
  min-block-size: 100%;
  padding: 0.5rem 0.875rem;
}

.c-demo-applause:focus-within {
  outline: 0.125rem solid rgba(228, 200, 120, 0.78);
  outline-offset: 0.1875rem;
}

.c-demo-applause[data-busy],
.c-demo-applause[data-runtime-blocked] {
  cursor: wait;
  opacity: 0.72;
}

.c-demo-applause[disabled],
.c-demo-applause[data-disabled] {
  cursor: not-allowed;
  opacity: 0.48;
}
```

公开 style parts 只有：

- `::part(surface)`：原生 button；
- `::part(visual)`：slot 的视觉包装层。

共享全屏 iframe 完全封装，不能由宿主页通过 CSS 修改。

## 属性

| 属性 | 默认值 | 说明 |
| --- | --- | --- |
| `character-id` | 无 | 必填，纯数字角色 ID |
| `version` | 当前默认版本 | 显式非法值会进入实例错误，不会静默回退 |
| `aria-label` | `点赞` | Shadow DOM button 的可访问名称 |
| `disabled` | 未设置 | 禁用按钮；不加载、不抢占父级事件、不发送操作 |

V2 不支持实例级 `app-origin` 或 `loading`。

## 状态

| 属性 | 说明 |
| --- | --- |
| `data-state="idle|loading|ready|error"` | 共享运行时生命周期 |
| `data-hold-state="idle|arming|active|complete"` | 当前手势阶段 |
| `data-surface="closed|feedback|auth"` | 当前互斥 UI surface |
| `data-busy` | 正在初始化、认证或提交 |
| `data-disabled` | DaoYuan 运行时当前不可写 |
| `data-runtime-blocked` | 另一个组件正在占用共享运行时 |
| `data-error-code` | 稳定错误码 |
| `data-error-scope="runtime|instance|action"` | 错误归属 |
| `data-retryable` | 运行时错误可由 `retry()` 重建 |

`disabled` 是接入方控制的属性；`data-disabled` 是只读运行时状态。不要通过手工修改 `data-*` 绕过服务端权限或额度校验。

## 事件

所有事件从当前 `<daoyuan-applause>` 冒泡，并设置 `composed: true`。

| 事件 | `event.detail` |
| --- | --- |
| `daoyuan-applause-ready` | `appOrigin`、`characterId`、`version` |
| `daoyuan-applause-state-change` | `busy`、`disabled`、`holdState` 和配置字段 |
| `daoyuan-applause-action` | `count`、`continuous` 和配置字段 |
| `daoyuan-applause-surface-change` | `surface` 和配置字段 |
| `daoyuan-applause-error` | `scope`、`code`、`message`、`retryable` 和配置字段 |

```js
const applause = document.querySelector('daoyuan-applause');

applause?.addEventListener('daoyuan-applause-action', (event) => {
  console.log(event.detail.count, event.detail.continuous);
});

applause?.addEventListener('daoyuan-applause-surface-change', (event) => {
  console.log(event.detail.surface);
});
```

V2 不再派发旧的 feedback/overlay change 事件。

## 交互行为

- 短按点赞，按住约 `0.4s` 后进入连续点赞；Enter 和 Space 具有相同行为。
- 点赞区域对父级卡片点击、拖拽和装饰层拥有交互优先权。
- 独立 Dialog、Popover 或遮罩真实覆盖时，覆盖层优先，不会触发隐形点赞。
- Feedback 在 DaoYuan 全屏 iframe 内锚定按钮显示；popover 打开后仍可在原按钮位置继续短按或长按。原按钮范围之外的新一轮空白指针操作或 Escape 才会关闭，事件不会穿透宿主页。
- 全屏 iframe 保持透明；runtime 会统一 iframe 元素与内部文档的 color scheme，暗色宿主也不会出现白色整屏背景。
- Auth Modal 在 iframe 内居中；Discord 登录按钮负责 Storage Access 和 OAuth popup。
- 登录前触发的点赞不会在登录成功后自动补发。
- 同一页面所有组件共享一个 iframe，任意时刻只有一个组件可以操作。

父组件的 `overflow`、`transform`、hover animation 和普通 `z-index` 不会改变 iframe 的视口尺寸。

## 错误与重试

```js
applause?.addEventListener('daoyuan-applause-error', (event) => {
  if (event.detail.retryable) {
    document.querySelector('[data-applause-retry]')?.addEventListener(
      'click',
      () => applause.retry(),
      { once: true },
    );
  }
});
```

| code | scope | 说明 |
| --- | --- | --- |
| `unsupported-top-layer` | `runtime` | 浏览器不支持所需 top-layer 能力 |
| `missing-character-id` | `instance` | 缺少角色 ID |
| `invalid-character-id` | `instance` | 角色 ID 格式非法 |
| `invalid-version` | `instance` | 显式版本不受支持 |
| `iframe-load-failed` | `runtime` | 共享 iframe 加载失败 |
| `ready-timeout` | `runtime` | 共享运行时未按时 ready |
| `protocol-error` | `runtime` | 消息协议不兼容 |
| `action-error` | `action` | 当前操作失败 |

实例配置错误只能通过修正属性恢复。`retry()` 只重建共享运行时，不重复旧操作。

## 隐私与浏览器要求

- 宿主页不会取得 DaoYuan cookie、Discord OAuth token、session key 或用户身份标识。
- iframe sandbox 保留 Storage Access、popup 和 popup escape 所需能力。
- 浏览器必须支持 Popover/top layer；不支持时组件失败关闭，不提供会重新受到父级裁剪的 fixed fallback。
- CSP 必须允许 DaoYuan 脚本、iframe 和 Discord 登录所需 popup。
- 旧 WebView 不属于 V2 的保证范围。

## 上线自检

- 页面只配置一个可信 `app-origin`。
- 每个组件都有数字 `character-id`，显式 `version` 合法。
- slot 内没有交互元素。
- 宿主为 `surface`、focus、busy、disabled 和 blocked 状态定义了外观。
- 在真实目标页面验证父级卡片点击、拖拽、`overflow: hidden` 和 hover transform。
- 验证 Feedback 打开后的连续短按、长按与空白关闭，以及 Auth 登录、Storage Access 和 OAuth popup。
- 网络或 CSP 失败时提供清晰的错误提示和用户触发的重试入口。
