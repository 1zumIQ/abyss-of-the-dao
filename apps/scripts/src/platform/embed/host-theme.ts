import {
  parseEmbedTheme,
  type EmbedTheme,
} from '@daoyuan/catalog/embed/protocol/theme';

/** A relative luminance of at least 0.5 is light (paper white ≈0.86; dark panels ≈0.01). */
const LIGHT_BACKGROUND_LUMINANCE = 0.5;
const THEME_SIGNAL_ATTRIBUTES = ['style', 'class', 'data-theme'] as const;

/**
 * Resolve host themes from explicit attributes, rendered backgrounds, then system preference.
 *
 * Host color-scheme declarations can disagree with rendered colors; SillyTavern
 * declares only light while rendering dark. Sample background luminance before
 * relying on system preference.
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
 * Read body background luminance, falling back to documentElement when transparent.
 * Return undefined when both backgrounds are transparent or cannot be parsed.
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

/** WCAG relative luminance (0–1). */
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
  /** Cached theme, resolved lazily and recomputed only after relevant mutations. */
  getTheme(): EmbedTheme;
  /** Subscribe to theme changes; returns an unsubscribe function. */
  subscribe(listener: (theme: EmbedTheme) => void): () => void;
};

const hostThemeObservers = new WeakMap<Document, HostThemeObserver>();

/**
 * One observer per Document. Resolve lazily, watch theme mutations and the system
 * color scheme, and recompute once per mutation batch. Popovers and iframe
 * prewarming read the cached result.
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
  // Theme signals can change in html variables or body styles/classes.
  // Watch both targets and recompute once per mutation batch.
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
