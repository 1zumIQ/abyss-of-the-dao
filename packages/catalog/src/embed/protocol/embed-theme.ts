/** Embed theme contract: the host passes the iframe theme through URL query parameters. Before rendering, the iframe uses ?theme=light|dark rather than cross-origin host state; localStorage is isolated by origin. */

export const EMBED_THEME_QUERY_KEY = 'theme' as const;

export const EMBED_THEMES = ['light', 'dark'] as const;
export type EmbedTheme = (typeof EMBED_THEMES)[number];

/** Parse a strict allowlist. Unknown or missing values return undefined for caller-owned fallback. */
export function parseEmbedTheme(value: string | undefined | null): EmbedTheme | undefined {
  return EMBED_THEMES.find((theme) => theme === value);
}

/** Append the theme query parameter to iframe src, preserving existing query and hash values such as applause #channel=. Relative URLs remain relative and absolute URLs remain absolute so the host can verify their origin again. */
export function withEmbedThemeQuery(url: string, theme: EmbedTheme): string {
  const base = 'https://daoyuan.local';
  const parsed = new URL(url, base);
  parsed.searchParams.set(EMBED_THEME_QUERY_KEY, theme);
  return parsed.origin === base
    ? `${parsed.pathname}${parsed.search}${parsed.hash}`
    : parsed.href;
}
