import {
  parseEmbedTheme,
  type EmbedTheme,
} from '@daoyuan/catalog/embed/protocol/theme';

/** 背景亮度阈值:相对亮度 ≥ 0.5 视为亮色(纸白 ≈0.86,深色面板 ≈0.01)。 */
const LIGHT_BACKGROUND_LUMINANCE = 0.5;
const THEME_SIGNAL_ATTRIBUTES = ['style', 'class', 'data-theme'] as const;

/**
 * 宿主页面主题解析:优先显式声明,其次视觉真实值,最后系统偏好。
 *
 * `color-scheme` 与 `prefers-color-scheme` 都是宿主"声明"给 UA 的信号,
 * 可以背离实际渲染主题(SillyTavern 硬编码 `color-scheme: only light` 但
 * 渲染暗色)。因此第二层直接采样计算背景色亮度,以视觉为准。
 */
export function resolveHostTheme(doc: Document = document): EmbedTheme {
  const parsed = parseEmbedTheme(doc.documentElement.getAttribute('data-theme'));
  if (parsed) {
    return parsed;
  }

  const backgroundTheme = resolveBackgroundTheme(doc);
  if (backgroundTheme) {
    return backgroundTheme;
  }

  const media = doc.defaultView?.matchMedia?.('(prefers-color-scheme: light)');
  return media?.matches ? 'light' : 'dark';
}

/**
 * 计算背景亮度:优先 body,透明时回退 documentElement。
 * 返回 undefined 表示两个背景都透明/不可解析。
 */
function resolveBackgroundTheme(doc: Document): EmbedTheme | undefined {
  const view = doc.defaultView;
  if (!view) {
    return undefined;
  }
  for (const element of [doc.body, doc.documentElement]) {
    if (!element) {
      continue;
    }
    const rgb = parseRgbColor(view.getComputedStyle(element).backgroundColor);
    if (!rgb) {
      continue;
    }
    return relativeLuminance(rgb) >= LIGHT_BACKGROUND_LUMINANCE ? 'light' : 'dark';
  }
  return undefined;
}

function parseRgbColor(value: string): { r: number; g: number; b: number } | undefined {
  const match = /^rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)(?:\s*,\s*([\d.]+)\s*)?\)$/.exec(
    value.trim(),
  );
  if (!match) {
    return undefined;
  }
  const alpha = match[4] === undefined ? 1 : Number(match[4]);
  if (alpha <= 0) {
    return undefined;
  }
  const r = Number(match[1]);
  const g = Number(match[2]);
  const b = Number(match[3]);
  if (!Number.isFinite(r) || !Number.isFinite(g) || !Number.isFinite(b)) {
    return undefined;
  }
  return { r, g, b };
}

/** WCAG 相对亮度(0–1)。 */
function relativeLuminance({ r, g, b }: { r: number; g: number; b: number }): number {
  const linear = (channel: number): number => {
    const normalized = channel / 255;
    return normalized <= 0.04045
      ? normalized / 12.92
      : ((normalized + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b);
}

export type HostThemeObserver = {
  /** 缓存的主题;首次访问时惰性解析,之后只在真实突变时重算。 */
  getTheme(): EmbedTheme;
  /** 主题变化时通知;返回退订函数。 */
  subscribe(listener: (theme: EmbedTheme) => void): () => void;
};

const hostThemeObservers = new WeakMap<Document, HostThemeObserver>();

/**
 * 每 Document 单例观察器:懒解析一次,经 MutationObserver(html 的
 * style/data-theme 属性)与 prefers-color-scheme 媒体查询监听真实突变,
 * 每次突变批只重算一次。调用方(打开 popover、预热 iframe)只读缓存,
 * 不做反复主题判断。
 */
export function getHostThemeObserver(doc: Document = document): HostThemeObserver {
  const existing = hostThemeObservers.get(doc);
  if (existing) {
    return existing;
  }

  const listeners = new Set<(theme: EmbedTheme) => void>();
  let cachedTheme: EmbedTheme | undefined;
  let mediaListener: (() => void) | undefined;

  const recompute = (): void => {
    const theme = resolveHostTheme(doc);
    if (theme === cachedTheme) {
      return;
    }
    cachedTheme = theme;
    for (const listener of listeners) {
      listener(theme);
    }
  };

  const observer = new MutationObserver(recompute);
  // 主题信号可能在 html 内联变量(如 ST 的 --SmartTheme*)或 body 自身
  // style/class 上变化,两个目标都监听,每次突变批只重算一次。
  observer.observe(doc.documentElement, { attributes: true, attributeFilter: [...THEME_SIGNAL_ATTRIBUTES] });
  if (doc.body) {
    observer.observe(doc.body, { attributes: true, attributeFilter: [...THEME_SIGNAL_ATTRIBUTES] });
  }

  const mediaQuery = doc.defaultView?.matchMedia?.('(prefers-color-scheme: light)');
  if (mediaQuery && typeof mediaQuery.addEventListener === 'function') {
    mediaListener = (): void => recompute();
    mediaQuery.addEventListener('change', mediaListener);
  }

  const hostThemeObserver: HostThemeObserver = {
    getTheme() {
      if (cachedTheme === undefined) {
        cachedTheme = resolveHostTheme(doc);
      }
      return cachedTheme;
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };

  hostThemeObservers.set(doc, hostThemeObserver);
  return hostThemeObserver;
}
