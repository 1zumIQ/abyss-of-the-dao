'use client';

import {
  EMBED_THEMES,
  EMBED_THEME_QUERY_KEY,
} from '@daoyuan/catalog/embed/protocol/theme';

/** Apply the host theme from query parameters before the iframe's first paint. The consuming app supplies storageKey so the shared embed protocol does not depend on a specific UI implementation. */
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
