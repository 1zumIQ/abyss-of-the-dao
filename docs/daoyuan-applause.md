# DaoYuan Applause Web Component

`daoyuan-applause` 是一个可嵌入第三方 HTTPS 页面和 Web App 的无头点赞控件。宿主页面负责提供外观，DaoYuan iframe 负责点赞、长按、键盘操作、认证和服务端写入。

## 适用范围

这份文档面向接入方。它只描述第三方可以依赖的安装方式、HTML 属性、宿主状态和事件；iframe 内部消息格式、sandbox 细节和服务端接口不属于第三方 API。

组件不读取宿主页面的登录信息，也不要求宿主页面实现 DaoYuan 登录。用户首次操作时，组件会在 iframe 内按浏览器能力尝试复用 DaoYuan 会话；没有可用会话时显示 DaoYuan 登录流程。

## 快速开始

### 1. 加载脚本

生产环境使用 `prod/latest`：

```html
<script
  type="module"
  src="https://cdn.daoyuan.mayuworld.com/scripts/prod/latest/daoyuan-applause.min.js"
  data-daoyuan-applause
></script>
```

脚本会注册 `<daoyuan-applause>` 自定义元素。重复加载同一脚本不会重复注册组件。

### 2. 放置组件

```html
<daoyuan-applause
  class="c-demo-applause"
  character-id="2"
  version="v52"
  loading="lazy"
  aria-label="为林若悠点赞"
>
  <span aria-hidden="true">👏 点赞</span>
</daoyuan-applause>
```

`character-id` 必须是 DaoYuan 角色数字 ID。不能传角色名，也不能传 URL 编码后的角色名。

插槽内容只作为视觉层，建议使用 `<span>`、SVG 图标或文本。不要把 `<button>`、`<a>` 或其他交互元素放进组件：组件自身已经在 iframe 内提供唯一的原生点赞按钮、键盘焦点和无障碍语义。

### 3. 定义宿主外观

组件不提供固定的颜色、图标、背景、边框或尺寸档位。宿主应自行定义组件的尺寸和视觉效果：

```css
.c-demo-applause {
  align-items: center;
  background: rgba(228, 200, 120, 0.12);
  border: 0.0625rem solid rgba(228, 200, 120, 0.55);
  border-radius: 999rem;
  color: #f8e8aa;
  cursor: pointer;
  display: inline-grid;
  font: inherit;
  min-block-size: 2.5rem;
  min-inline-size: 7rem;
  padding: 0.5rem 0.875rem;
}

.c-demo-applause:focus-within {
  outline: 0.125rem solid rgba(228, 200, 120, 0.78);
  outline-offset: 0.1875rem;
}

.c-demo-applause[data-busy] {
  cursor: wait;
  opacity: 0.72;
}

.c-demo-applause[data-disabled] {
  cursor: not-allowed;
  opacity: 0.48;
}
```

组件内部使用 Shadow DOM，宿主页面的 `button`、`.like-button` 等全局选择器不会修改 iframe 内部按钮。反过来，组件也不会向宿主页面注入全局 CSS。宿主可以直接为 `daoyuan-applause` 和插槽子元素设置样式，也可以使用公开的 `::part(surface)`、`::part(visual)` 和 `::part(frame)` 部件选择器。

## 配置属性

| 属性 | 默认值 | 说明 |
| --- | --- | --- |
| `character-id` | 无 | 必填，纯数字角色 ID。缺失或非法时组件进入 `error` 状态。 |
| `version` | `v52` | 数据版本。当前支持 `v49`、`v50`、`v51`、`v52`。 |
| `loading` | `lazy` | `lazy` 在接近视口或用户产生交互意图时创建 iframe；`eager` 在组件连接后立即创建。 |
| `aria-label` | `DaoYuan 点赞` | iframe 的可访问标题。建议使用包含角色名称的操作描述。 |
| `app-origin` | `https://daoyuan.mayuworld.com` | DaoYuan 页面 origin。仅在使用预览环境或自托管环境时设置，必须是 `http:` 或 `https:` origin。 |

生产环境通常只需要 `character-id`、`version` 和 `aria-label`。预览环境示例：

```html
<script
  type="module"
  src="https://cdn.daoyuan.mayuworld.com/scripts/preview/latest/daoyuan-applause.min.js"
  data-daoyuan-applause
  data-app-origin="https://preview.daoyuan.mayuworld.com"
></script>

<daoyuan-applause
  character-id="2"
  version="v52"
  loading="lazy"
  aria-label="为林若悠点赞"
>
  <span aria-hidden="true">👏 点赞</span>
</daoyuan-applause>
```

`app-origin` 也可以写在组件自身，但组件属性优先于脚本上的 `data-app-origin`：

```html
<daoyuan-applause
  character-id="2"
  app-origin="https://preview.daoyuan.mayuworld.com"
>
  <span aria-hidden="true">👏</span>
</daoyuan-applause>
```

组件不会读取 `size`、颜色、图标、形状或总点赞数配置。

## 生命周期与宿主状态

组件会把 iframe 的关键状态镜像为 `<daoyuan-applause>` 自身的 `data-*` 属性，方便宿主页面更新外观或显示诊断信息。

| 状态 | 说明 |
| --- | --- |
| `data-state="idle"` | `loading="lazy"` 且 iframe 尚未创建。 |
| `data-state="loading"` | iframe 已创建，正在等待 DaoYuan 控件准备完成。 |
| `data-state="ready"` | 可以进行点赞操作。 |
| `data-state="error"` | 初始化或运行时失败。 |
| `data-hold-state="idle|arming|active|complete"` | 当前短按/长按阶段。 |
| `data-busy` | 正在等待认证、会话或服务端操作。 |
| `data-disabled` | 当前不能写入点赞。 |
| `data-feedback-open` | 点赞反馈 popover 正在显示。 |
| `data-overlay-open` | DaoYuan 认证 modal 正在显示。 |
| `data-error-code` | 当前错误代码。 |
| `data-retryable` | 存在可重试的运行时错误时出现。 |

宿主可以根据这些属性添加状态样式，但不要把 `data-disabled` 当作唯一的安全边界；真正的写入权限和额度校验始终在 DaoYuan 服务端完成。

## 公开事件

所有公开事件都从 `<daoyuan-applause>` 冒泡，并设置了 `composed: true`，可以在宿主页面的普通事件监听器中接收。

```js
const applause = document.querySelector('daoyuan-applause');

applause?.addEventListener('daoyuan-applause-action', (event) => {
  const { count, continuous } = event.detail;
  console.log('applause action', { count, continuous });
});

applause?.addEventListener('daoyuan-applause-error', (event) => {
  const { code, message, retryable } = event.detail;
  console.warn('applause error', { code, message, retryable });
});
```

| 事件 | `event.detail` |
| --- | --- |
| `daoyuan-applause-ready` | `appOrigin`、`characterId`、`version` |
| `daoyuan-applause-state-change` | `busy`、`disabled`、`holdState`，以及组件配置字段 |
| `daoyuan-applause-action` | `count`、`continuous`，以及组件配置字段。用于宿主动效或分析。 |
| `daoyuan-applause-feedback-change` | `feedbackOpen`，以及组件配置字段。 |
| `daoyuan-applause-overlay-change` | `overlayOpen`，以及组件配置字段。 |
| `daoyuan-applause-error` | `code`、`message`、`retryable`，以及组件配置字段。 |

`daoyuan-applause-action` 的 `count` 是本次动作的变化量，不是角色的累计点赞总数。组件没有公开累计点赞数读取 API。

## 错误处理与重试

```js
const applause = document.querySelector('daoyuan-applause');

applause?.addEventListener('daoyuan-applause-error', (event) => {
  if (!event.detail.retryable) return;

  // 由宿主决定展示错误提示和重试入口。
  document.querySelector('[data-applause-retry]')?.addEventListener('click', () => {
    applause.retry();
  }, { once: true });
});
```

错误代码：

| 代码 | 处理建议 |
| --- | --- |
| `missing-character-id` | 修正接入配置，不要重试。 |
| `invalid-character-id` | 确认角色 ID 是纯数字，不要重试。 |
| `iframe-load-failed` | 检查网络、CSP 和 `app-origin`，可在用户操作后重试。 |
| `ready-timeout` | 检查网络或 DaoYuan 页面可用性，可在用户操作后重试。 |
| `embed-error` | 运行时未知错误，保留错误信息并按需重试。 |

`retry()` 是组件实例方法，只应在 `data-state="error"` 且错误可重试时调用。重试不会自动重复之前已经提交的点赞动作。

## 与宿主已有点赞按钮共存

Web Component 不会修改宿主已有按钮的 CSS，但它会在自身占据区域内放置透明 iframe 接收交互。因此：

- 可以把 `<daoyuan-applause>` 和宿主已有点赞按钮作为两个相邻控件使用。
- 不要把 Web Component 放入宿主 `<button>` 或 `<a>` 内。
- 不要让宿主已有按钮与组件的透明 iframe 重叠，否则点击可能由 iframe 接收。
- 如果要复用宿主按钮的外观，应让组件本身承担交互区域，并把图标或文本作为普通插槽内容传入。

推荐结构：

```html
<div class="c-actions">
  <daoyuan-applause character-id="2" aria-label="为林若悠点赞">
    <span aria-hidden="true">♡</span>
  </daoyuan-applause>

  <button type="button">收藏</button>
</div>
```

不推荐结构：

```html
<button type="button">
  <daoyuan-applause character-id="2">♡</daoyuan-applause>
</button>
```

## 性能建议

- 列表和卡片页面保留默认的 `loading="lazy"`。
- 只有首屏确实需要立即交互时才使用 `loading="eager"`。
- 大量组件同时可见时，使用列表虚拟化或只为交互区域挂载组件。
- 不要通过监听 `mouseover`、定时器或重复替换 DOM 来强制提前加载 iframe；用户的 `pointerenter` 和 `focusin` 已经会触发必要的加载。
- 组件不会在挂载时读取周榜；首次成功点赞后才按需补充点赞反馈所需的周榜徽章。

## 隐私、登录与浏览器限制

- 宿主页面不会拿到 DaoYuan cookie、Discord OAuth token 或用户身份标识。
- 登录和点赞逻辑在 DaoYuan iframe 内完成，跨源通信只用于同步组件状态和反馈。
- 浏览器支持时，组件会尝试使用分区 cookie 或 Storage Access API 复用 DaoYuan 会话。
- 浏览器拒绝第三方 cookie 或 Storage Access 时，仍可能显示登录 modal，但不能保证自动识别已有 DaoYuan 登录态。
- 宿主站应在 CSP 中允许脚本来源、DaoYuan iframe 来源以及组件实际使用的弹窗能力；严格 CSP 环境请在测试页面先验证 `prod` 或 `preview` 资源。
- 不要把 `app-origin` 指向不受信任的站点，也不要修改或代理 iframe 的跨源消息。

## 自检清单

上线前确认：

- 脚本使用了正确的 `prod/latest` 或经过验证的 `preview/latest` 资源。
- 每个组件都有有效的数字 `character-id`。
- 每个组件都有描述动作和角色的 `aria-label`。
- 插槽内没有 `<button>`、`<a>` 或其他交互元素。
- 宿主 CSS 已定义组件的尺寸、焦点态和 `data-busy` / `data-disabled` 状态。
- 页面 CSP、第三方 cookie 策略和弹窗策略已在目标浏览器验证。
- 网络失败时，宿主有清晰的错误提示和用户触发的重试入口。
