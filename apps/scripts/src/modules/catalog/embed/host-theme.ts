import {
  parseEmbedTheme,
  type EmbedTheme,
} from '@daoyuan/catalog/embed/protocol/theme';

/**
 * 宿主页面主题解析:优先读 `<html data-theme>`,未知时回退系统偏好。
 * 宿主若未显式声明,系统偏好是唯一可观测的暗/亮信号(SillyTavern 等
 * 宿主会把当前主题映射到 prefers-color-scheme)。
 */
export function resolveHostTheme(doc: Document = document): EmbedTheme {
  const parsed = parseEmbedTheme(doc.documentElement.getAttribute('data-theme'));
  if (parsed) {
    return parsed;
  }
  const media = doc.defaultView?.matchMedia?.('(prefers-color-scheme: light)');
  return media?.matches ? 'light' : 'dark';
}
