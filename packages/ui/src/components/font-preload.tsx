'use client';

import { preload } from 'react-dom';
import * as Effect from 'effect/Effect';
import { portStep } from '@daoyuan/effect-kit/ports';
import { fork } from '@daoyuan/effect-kit/run';
import { CHARACTER_BODY_FONT_SAMPLE, GALLERY_FONTS } from '../fonts/gallery';

/** Activate the common body slices and the exact aliases the opening summary will show. */
export function preloadCharacterBodyFonts(aliases: readonly string[]) {
  if (!document.fonts?.load) return;
  const sample = CHARACTER_BODY_FONT_SAMPLE + aliases.join('');
  // A failed speculative load still leaves the normal CSS fallback available.
  fork(Effect.all([
    portStep(() => document.fonts.load('1em "Noto Sans SC"', sample)),
    // The list marker in markdown.css otherwise swaps fonts after the first list is laid out.
    portStep(() => document.fonts.load('700 1em "Noto Serif SC"', '✦')),
  ], { concurrency: 2, discard: true }).pipe(Effect.ignore));
}

/**
 * Starts the character galleries' fonts with the document. Their cards render after hydration, so the browser would
 * otherwise discover these files only then, and the site entrance waits for the fonts its first screen uses. Render
 * it on gallery pages alone: other pages, and embeds above all, must not download files they do not show.
 */
export function GalleryFontPreload() {
  for (const url of GALLERY_FONTS) preload(url, { as: 'font', type: 'font/woff2', crossOrigin: '' });
  return null;
}
