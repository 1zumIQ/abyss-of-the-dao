'use client';

import { EmbedThemeBootstrap as SharedEmbedThemeBootstrap } from '@daoyuan/modal/embed/ui/theme-bootstrap';
import { THEME_STORAGE_KEY } from '@daoyuan/ui/theme';

/** Before hydration, the embed bootstrap applies a valid host theme to html and localStorage so the theme provider reads the same value. Missing or invalid input preserves local preference with a dark fallback. HTML stays theme independent for CDN caching. */
export function EmbedThemeBootstrap() {
  return <SharedEmbedThemeBootstrap storageKey={THEME_STORAGE_KEY} />;
}
