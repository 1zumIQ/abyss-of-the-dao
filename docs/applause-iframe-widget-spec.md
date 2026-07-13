# 第三方点赞 iframe Widget 规范

## 目标与边界

提供一个可嵌入任意 HTTPS 页面、无需宿主页读取 DaoYuan 会话信息的无头点赞控件。

交付物只有两层：

- iframe 页面：`/embed/applause/{version}?characterId={id}`，运行认证、短按、长按、键盘操作和服务端点赞逻辑。
- Web Component：`daoyuan-applause.js`，提供可由宿主自由设计的视觉插槽，并维护透明 iframe、安全消息和认证 modal 边界。

Web Component 不提供心形图标、背景、边框、圆角、固定宽高或尺寸档位。宿主内容只是视觉层；实际原生 `<button>` 留在 iframe 内，透明覆盖组件区域。这样既能让第三方完全控制外观，又能保证 Storage Access API 在 iframe 的真实用户激活中调用。

## 使用方式

```html
<script
  type="module"
  src="https://cdn.daoyuan.mayuworld.com/scripts/prod/latest/daoyuan-applause.min.js"
  data-daoyuan-applause
></script>

<daoyuan-applause
  class="my-applause"
  character-id="2"
  version="v52"
  aria-label="为林若悠点赞"
>
  <span>👏 <span class="my-applause__count">…</span></span>
</daoyuan-applause>

<script>
  const applause = document.querySelector('.my-applause');
  applause.addEventListener('daoyuan-applause-state-change', (event) => {
    applause.querySelector('.my-applause__count').textContent = event.detail.countText;
  });
</script>
```

宿主应放置普通、非交互的视觉内容，例如 `<span>`、图标或文本；不要在插槽内再放 `<button>` 或 `<a>`。点赞是状态变更，不是导航，因此交互语义必须是 button，而不是 anchor。组件内 iframe 已提供唯一的原生 button、键盘焦点和无障碍名称。

若不提供内容，组件只显示无样式的“点赞”文本。宿主页可以直接为 `daoyuan-applause` 及其子元素设置任意样式，也可以使用 `:focus-within`、`[data-busy]`、`[data-disabled]`、`[data-hold-state]` 等状态选择器。

## 配置属性

| 属性 | 必填 | 说明 |
| --- | --- | --- |
| `character-id` | 是 | 角色数字 ID；不能使用角色名替代 |
| `version` | 否 | `v49` 至 `v52`，默认 `v52` |
| `app-origin` | 否 | 预览环境或自托管环境的 DaoYuan origin |
| `aria-label` | 建议 | 宿主 iframe 的可访问标题；内部 button 会根据角色名生成操作名称 |

组件不会读取 `size`、颜色、图标或形状配置。

## 宿主状态与事件

iframe 状态会镜像到 Web Component：

| 状态 | 宿主属性 |
| --- | --- |
| 生命周期 | `data-state="loading|ready|error"` |
| 计数 | `data-count`、`data-count-text`、`data-display-state` |
| 按压 | `data-hold-state="idle|arming|active|complete"` |
| 认证等待 | `data-busy` |
| 不可写 | `data-disabled` |
| 认证 modal | `data-overlay-open` |

公开事件均从 `<daoyuan-applause>` 冒泡，并允许跨 Shadow DOM 组合：

| 事件 | detail |
| --- | --- |
| `daoyuan-applause-ready` | `appOrigin`、`characterId`、`version` |
| `daoyuan-applause-state-change` | 基础信息及全部计数、忙碌、禁用和按压状态 |
| `daoyuan-applause-action` | `count`、`continuous`；用于宿主动效或分析 |
| `daoyuan-applause-overlay-change` | `overlayOpen` |
| `daoyuan-applause-error` | `message` |

## iframe 安全边界

包装层创建 iframe 时必须保留以下 sandbox 能力：

```text
allow-scripts
allow-same-origin
allow-forms
allow-popups
allow-popups-to-escape-sandbox
allow-storage-access-by-user-activation
```

同时设置 `allow="storage-access"`。iframe 内 API 请求继续使用 DaoYuan 自身 origin，不把会话 cookie、OAuth grant 或账户标识暴露给宿主页。

`instanceId` 和 `parentOrigin` 仅用于绑定 iframe 消息。包装层使用一个页面级 message listener 分发所有点赞实例，并同时校验：

- `event.origin` 等于配置的 DaoYuan app origin；
- `event.source` 等于目标 iframe 的 `contentWindow`；
- message source、version 和 `instanceId` 全部匹配。

## SillyTavern 共存

`daoyuan-term-widget` 与 `daoyuan-applause` 可以同时加载：

- 两者使用不同的自定义元素名、消息 source 和模块局部状态；点赞脚本不创建新的 `window.*` 公共 API。
- 两个入口共用 JS-Slash-Runner 父窗口模块注入工具；点赞脚本在 runner iframe 中执行时，会把自身安装到可访问的 SillyTavern 父文档。
- 术语扫描器将 `<daoyuan-applause>` 视为跳过边界，组件也自动添加 `data-daoyuan-term-ignore`，不会改写第三方提供的按钮文案。
- 重复加载脚本时以 `customElements.get('daoyuan-applause')` 为幂等边界，不会重复注册。

## 交互与浏览器限制

短按、键盘和长按均在 iframe 内处理，因此 Storage Access API 的用户激活不会跨出 iframe。未登录时显示 iframe 内的认证 modal；已有第一方登录态且 SAA 成功时，沿用当前认证流程继续处理原始操作。

认证 modal 打开后，包装层只在该状态临时把 iframe 扩展到宿主视口；关闭后恢复第三方定义的原始尺寸和外观。

CHIPS、第三方 cookie 和 Storage Access API 均受浏览器隐私策略控制。现代浏览器支持时优先使用分区 cookie；无法取得 Storage Access 时仍可显示认证 modal，但不能保证第一方登录态自动共享。

列表页面不应为每个角色永久创建完整 iframe；当前版本适用于单按钮或少量可见按钮。
