'use client';

import { preload } from 'react-dom';

import { GALLERY_FONTS } from '../fonts/gallery';

/**
 * Starts the character galleries' fonts with the document. Their cards render after hydration, so the browser would
 * otherwise discover these files only then, and the site entrance waits for the fonts its first screen uses. Render
 * it on gallery pages alone: other pages, and embeds above all, must not download files they do not show.
 */
export function GalleryFontPreload() {
  for (const url of GALLERY_FONTS) preload(url, { as: 'font', type: 'font/woff2', crossOrigin: '' });
  return null;
}
