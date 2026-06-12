# 《道渊》移动端人物详情 Modal 布局要求

## 背景

移动端人物详情弹窗需要同时满足三类视觉目标：

1. 不同角色图片比例不能改变 modal 宽度。
2. 2:3 图片和更宽图片都必须完整展示，且 2:3 图片不能出现左右空隙。
3. 首屏摘要区必须完整展示 5 个信息 card，并让别名 card 最多容纳两行。

这些要求优先于单张图片的自然尺寸。图片比例只能影响图片区高度，不能反向影响 modal 宽度。

## 适用范围

- 适用于 `@media (max-width: 720px)` 下的 `.character-modal`。
- 适用于普通角色详情 modal 的展开首屏状态。
- 不改变桌面端 modal 布局。
- 不改变人物数据、版本选择、分享、OG 或构建数据语义。

## 单位约束

移动端布局尺寸必须遵守仓库根目录 `AGENTS.md` 的响应式 CSS 单位标准：

- 宽度、间距、边框和高度上限优先使用 `rem`、`vw`、`dvh`、百分比或计算表达式。
- 不新增移动端 modal 宽高控制用的硬编码 `px`。
- 固定视觉尺寸如边框可使用 `rem` 换算值，例如 `0.125rem`、`0.0625rem`。

## Modal 宽度

移动端 modal 宽度必须是同一视口下的固定值，不得随当前角色图片比例变化。

宽度由两个上限共同决定：

1. 视口宽度上限：`min(calc(100vw - 1.25rem), 21.75rem)`。
2. 高度预算上限：以 2:3 图片作为最坏情况，预留摘要区高度后反推可用宽度。

当前实现约束：

```css
--modal-mobile-summary-window-height: 16.75rem;
--modal-mobile-width-viewport: min(calc(100vw - 1.25rem), 21.75rem);
--modal-mobile-height-budget-width: calc((94dvh - var(--modal-mobile-summary-window-height) - var(--modal-mobile-modal-border-width) - var(--modal-mobile-media-border-width)) * 0.667 + var(--modal-mobile-modal-border-width));
--modal-mobile-width-max: min(var(--modal-mobile-width-viewport), var(--modal-mobile-height-budget-width));
--modal-mobile-width: var(--modal-mobile-width-max);
```

要求：

- `.character-modal` 的 `width`、`min-width`、`max-width` 都使用 `--modal-mobile-width`。
- `--modal-mobile-width` 不得引用 `--modal-image-aspect`、`--modal-image-height-ratio` 或任何当前图片自然尺寸变量。
- 同一移动端视口下，萧婉儿、萧衍等不同图片比例角色的 modal 宽度必须一致。

## 图片区

图片区高度可以随当前图片比例变化，以保证图片完整展示。

当前实现约束：

```css
--modal-mobile-media-content-width: calc(var(--modal-mobile-width) - var(--modal-mobile-modal-border-width));
--modal-mobile-expanded-media-height: calc(var(--modal-mobile-media-content-width) * var(--modal-image-height-ratio, 1.499) + var(--modal-mobile-media-border-width));
```

要求：

- 展开首屏的 `.modal-media` 使用 `width: 100%`。
- 展开首屏的 `.modal-media` 使用当前图片比例作为 `aspect-ratio`。
- 图片使用 `object-fit: contain`，不裁切原图。
- 2:3 图片必须横向贴满图片区，不能出现左右空隙。
- 不允许重新引入类似 `60dvh` 的展开图片高度硬上限，因为它会压缩 2:3 图片区并造成左右空隙。
- 图片比例只影响图片区高度，不影响 modal 宽度。

## 摘要区和信息 Card

展开首屏摘要区必须完整展示这 5 个信息 card：

1. 别名
2. 世界
3. 宗门/势力
4. 境界
5. 性别

移动端信息 grid 要求：

- 使用两列布局。
- 别名 card 跨两列。
- 世界与宗门/势力同一行。
- 境界与性别同一行。
- 普通信息 card 使用稳定最小高度，当前为 `3.25rem`。
- 别名 card 使用最大高度预留，当前为 `4.5rem`。
- 别名 card 不得使用 `min-height: 4.5rem`，否则一行别名会空出第二行。
- 当别名只占一行时，别名 card 高度应接近普通信息 card，而不是强制两行高度。
- 当别名需要两行时，别名 card 最多占用两行高度。
- 超出最大高度的别名内容应被隐藏或由组件现有的省略/展开逻辑处理，不得撑破首屏信息区。

当前实现约束：

```css
.info-grid div {
  min-height: 3.25rem;
}

.info-grid .info-grid-alias {
  max-height: 4.5rem;
  overflow: hidden;
}
```

## 首屏高度

移动端展开首屏需要在 `94dvh` 内完成：

- 图片区完整展示。
- 摘要区有固定预算高度。
- 5 个信息 card 完整可见。
- 下方展开/收起交互按钮不遮挡 card 内容。

如果后续调整标题、按钮、卡片 padding、grid gap 或字体大小，必须重新验证 2:3 图片下的首屏高度预算。

## 交互状态

- 展开状态优先展示完整图片和 5 个信息 card。
- 折叠状态仍使用现有较小图片高度和内容滚动逻辑。
- 展开、折叠和横向切换角色时，modal 宽度不得随角色图片比例跳变。
- 移动端详情内容滚动不能把页面背景一起带动。

## 回归验证

修改移动端 modal 布局时至少验证：

1. `pnpm test --runInBand src/styles.test.ts`
2. `pnpm test --runInBand`
3. `pnpm exec tsc -b`
4. `pnpm build`
5. `pnpm exec vercel build --no-color`

浏览器验证建议使用 `390x844` 移动视口：

- 打开萧婉儿详情：
  - modal 宽度固定。
  - 2:3 图片无左右空隙。
  - 5 个信息 card 完整可见。
  - 别名一行时不空出第二行。
- 打开萧衍详情：
  - modal 宽度与萧婉儿一致。
  - 图片完整展示。
  - 5 个信息 card 完整可见。
- 检查控制台没有相关 error/warn。
