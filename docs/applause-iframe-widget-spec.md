# 第三方点赞 iframe Widget 规范

## 目标与边界

提供一个可嵌入任意 HTTPS 页面、无需宿主页读取 DaoYuan 会话信息的无头点赞控件。

交付物只有两层：

- iframe 页面：`/embed/applause/{version}?characterId={id}`，运行认证、短按、长按、键盘操作和服务端点赞逻辑，直接复用主站认证 modal，并输出主站点赞反馈的序列化展示状态。
- Web Component：`daoyuan-applause.js`，注册无头交互元素 `<daoyuan-applause>` 和无样式计数元素 `<daoyuan-applause-count>`，并维护透明 iframe、安全消息和认证 modal 边界。

Web Component 不提供心形图标、背景、边框、圆角、固定宽高或尺寸档位。宿主内容只是视觉层；实际原生 `<button>` 留在 iframe 内，透明覆盖组件区域。这样既能让第三方完全控制外观，又能保证 Storage Access API 在 iframe 的真实用户激活中调用。

“无头”只限定宿主按钮。主站仍直接渲染普通点赞组件，不经过 iframe；只有第三方 Web Component 创建专用 iframe。认证 modal 保留在 iframe 内以维持 SAA 用户激活，反馈 popover 则由包装层在隔离的 Shadow DOM top layer 中按主站展示状态和样式渲染，避免全屏透明 iframe 遮住宿主页面。第三方无需也不能复制这两层 UI。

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
  <span>👏 <daoyuan-applause-count>…</daoyuan-applause-count></span>
</daoyuan-applause>
```

宿主应放置普通、非交互的视觉内容，例如 `<span>`、图标或文本；不要在插槽内再放 `<button>` 或 `<a>`。点赞是状态变更，不是导航，因此交互语义必须是 button，而不是 anchor。组件内 iframe 已提供唯一的原生 button、键盘焦点和无障碍名称。

`<daoyuan-applause-count>` 可以嵌套在宿主任意视觉结构中。父组件收到 iframe 状态后会自动写入格式化后的 `countText`；状态尚未到达时保留宿主提供的占位文本。计数元素不注入 Shadow DOM 或 CSS，也不设置 display、字体、颜色、间距和尺寸，全部继承宿主页面。动态插入到已有点赞元素中的计数元素也会立即读取当前状态。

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
| 点赞反馈 popover | `data-feedback-open` |
| 认证 modal | `data-overlay-open` |

公开事件均从 `<daoyuan-applause>` 冒泡，并允许跨 Shadow DOM 组合：

| 事件 | detail |
| --- | --- |
| `daoyuan-applause-ready` | `appOrigin`、`characterId`、`version` |
| `daoyuan-applause-state-change` | 基础信息及全部计数、忙碌、禁用和按压状态 |
| `daoyuan-applause-action` | `count`、`continuous`；用于宿主动效或分析 |
| `daoyuan-applause-feedback-change` | `feedbackOpen` |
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
- 重复加载脚本时分别以 `customElements.get('daoyuan-applause')` 和 `customElements.get('daoyuan-applause-count')` 为幂等边界，不会重复注册。

## 交互与浏览器限制

短按、键盘和长按均在 iframe 内处理，因此 Storage Access API 的用户激活不会跨出 iframe。未登录时显示 iframe 内的认证 modal；已有第一方登录态且 SAA 成功时，沿用当前认证流程继续处理原始操作。

点赞反馈出现时，交互 iframe 保持在宿主按钮原位，继续接收短按和长按。iframe 只发送计数过渡、连续点赞、额度和排名徽章状态；包装层据此在自身 Shadow DOM 中显示主站样式的原生 popover top layer。该层不修改或继承宿主 CSS，也不会用全屏 iframe 覆盖宿主页面。

认证 modal 打开时才临时把交互 iframe 扩展为可交互模态层。modal 优先于反馈 popover；关闭后恢复第三方定义的原始尺寸和外观。反馈使用 Popover API top layer 规避 SillyTavern 祖先裁剪或 transform，其他浏览器使用固定定位回退。

CHIPS、第三方 cookie 和 Storage Access API 均受浏览器隐私策略控制。现代浏览器支持时优先使用分区 cookie；无法取得 Storage Access 时仍可显示认证 modal，但不能保证第一方登录态自动共享。

列表页面不应为每个角色永久创建完整 iframe；当前版本适用于单按钮或少量可见按钮。
