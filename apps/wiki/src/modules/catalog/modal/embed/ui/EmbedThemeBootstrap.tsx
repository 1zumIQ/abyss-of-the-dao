'use client';

import { THEME_MODES, THEME_STORAGE_KEY } from '@daoyuan/ui/theme';
import { EMBED_THEME_QUERY_KEY } from '@daoyuan/catalog/embed/protocol/theme';

/**
 * embed 首绘前主题引导脚本:在浏览器解析到它时同步执行(早于 React
 * 水合),把宿主经 `?theme=` 传入的主题写入 `<html data-theme>` 并同步
 * localStorage,使 next-themes 在水合时读到同一值、不发生二次翻转。
 * 无参数或参数非法时不做任何事,维持现有"本地偏好 → 暗色兜底"行为。
 * 页面 HTML 保持主题无关,CDN 缓存不受影响。
 */
const EMBED_THEME_BOOTSTRAP_SCRIPT = `(function () {
  var theme = new URLSearchParams(location.search).get(${JSON.stringify(EMBED_THEME_QUERY_KEY)});
  var allowed = ${JSON.stringify([...THEME_MODES])};
  if (allowed.indexOf(theme) < 0) return;
  try {
    localStorage.setItem(${JSON.stringify(THEME_STORAGE_KEY)}, theme);
  } catch (error) {}
  document.documentElement.setAttribute('data-theme', theme);
  document.documentElement.style.colorScheme = theme;
})();`;

export function EmbedThemeBootstrap() {
  return <script dangerouslySetInnerHTML={{ __html: EMBED_THEME_BOOTSTRAP_SCRIPT }} />;
}
