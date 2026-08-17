'use client';

import {
  EMBED_THEMES,
  EMBED_THEME_QUERY_KEY,
} from '@daoyuan/catalog/embed/protocol/theme';

/**
 * 在 iframe 首绘前应用宿主通过查询参数传入的主题。
 *
 * storageKey 由消费应用提供，避免共享 embed 协议反向依赖具体 UI 实现。
 */
export function EmbedThemeBootstrap({ storageKey }: { storageKey: string }) {
  const script = `(function () {
  var theme = new URLSearchParams(location.search).get(${JSON.stringify(EMBED_THEME_QUERY_KEY)});
  var allowed = ${JSON.stringify([...EMBED_THEMES])};
  if (allowed.indexOf(theme) < 0) return;
  try {
    localStorage.setItem(${JSON.stringify(storageKey)}, theme);
  } catch (error) {}
  document.documentElement.setAttribute('data-theme', theme);
})();`;

  return <script dangerouslySetInnerHTML={{ __html: script }} />;
}
