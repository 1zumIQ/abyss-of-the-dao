/**
 * Embed 主题传递契约:宿主页面经 URL 查询参数告知 iframe 应用的主题。
 * iframe 内的主题在任何渲染前以 `?theme=light|dark` 为准,
 * 不继承宿主页面的跨源状态(localStorage 按 origin 隔离)。
 */

export const EMBED_THEME_QUERY_KEY = 'theme' as const;

export const EMBED_THEMES = ['light', 'dark'] as const;
export type EmbedTheme = (typeof EMBED_THEMES)[number];

/** 严格白名单解析:未知或缺失值返回 undefined,调用方决定回退。 */
export function parseEmbedTheme(value: string | undefined | null): EmbedTheme | undefined {
  return EMBED_THEMES.find((theme) => theme === value);
}

/**
 * 在 iframe src 上追加主题查询参数,保留既有 query 与 hash(如 applause 的
 * `#channel=`)。相对 URL 保持相对,绝对 URL 保持绝对,便于宿主端再次校验 origin。
 */
export function withEmbedThemeQuery(url: string, theme: EmbedTheme): string {
  const base = 'https://daoyuan.local';
  const parsed = new URL(url, base);
  parsed.searchParams.set(EMBED_THEME_QUERY_KEY, theme);
  return parsed.origin === base
    ? `${parsed.pathname}${parsed.search}${parsed.hash}`
    : parsed.href;
}
