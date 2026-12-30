'use client';

import { preload } from 'react-dom';
import * as Effect from 'effect/Effect';
import { portStep } from '@daoyuan/effect-kit/ports';
import { fork } from '@daoyuan/effect-kit/run';
import { CHARACTER_BODY_FONT_SAMPLE, GALLERY_FONTS } from '../fonts/gallery';

/** Activate the common text faces before opening, leaving rarer slices to the body itself. */
export function preloadCharacterBodyFonts() {
  if (!document.fonts?.load) return;
  // A failed speculative load still leaves the normal CSS fallback available.
  fork(portStep(() => document.fonts.load('1em "Noto Sans SC"', CHARACTER_BODY_FONT_SAMPLE)).pipe(Effect.ignore));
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
