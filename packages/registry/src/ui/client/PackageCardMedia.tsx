'use client';

import type { CSSProperties, ReactNode } from 'react';

import type { PublicThumbnailV1 } from '@daoyuan/registry/domain/contracts';
import { useImageAdapter } from '@daoyuan/ui/image/client';

import type { PackageCoverState } from './use-package-cover';

/** Flat cover tones; the light ink sits on every one of them. */
const PLACEHOLDER_PALETTES = Object.freeze([
  { background: '#302719', text: '#f4e8cf' },
  { background: '#1f2d32', text: '#e1f0ef' },
  { background: '#31242d', text: '#f3e5ed' },
  { background: '#252d21', text: '#e8f0e1' },
] as const);

/** The cover sets at most this many characters of the title; the body heading owns the complete name. */
const COVER_TITLE_LENGTH = 5;

/**
 * A cover has the shape of its image and loads lazily, so its width comes from the layout where the browser can take it from there.
 * The rest is as wide as a card of the directory gets beside its sidebar or without that, whichever is wider. From 64rem on a
 * column more only counts once it fits beside a scroll bar of 1rem.
 */
const PACKAGE_CARD_IMAGE_SIZES = [
  'auto',
  '(width <= 40rem) calc((100vw - 2.125rem) / 2)',
  '(width < 45.75rem) calc(100vw - 15rem)',
  '(width < 48.5rem) calc((100vw - 2.75rem) / 2)',
  '(width < 65.5rem) calc((100vw - 15.75rem) / 2)',
  '(width < 81.25rem) max(15.25rem, (100vw - 19.5rem) / 3)',
  '(width < 97rem) max(15.25rem, (100vw - 20.25rem) / 4)',
  '(width < 112.75rem) max(15.25rem, (100vw - 21rem) / 5)',
  '17.75rem',
].join(', ');

function paletteForPackage(packageId: string) {
  let hash = 2_166_136_261;
  for (const character of packageId) {
    hash ^= character.codePointAt(0) ?? 0;
    hash = Math.imul(hash, 16_777_619);
  }
  return PLACEHOLDER_PALETTES[(hash >>> 0) % PLACEHOLDER_PALETTES.length];
}

/** Optional marks set beside the vertical title: a seal glyph and the release version. */
export type PackageCoverArtMarks = Readonly<{
  seal?: string;
  version?: string;
}>;

/**
 * Without a thumbnail, the cover is a flat tone with the first characters of the title set vertically and, beside
 * it, a seal over the version. The title and seal are decorative; the version stays readable because the card
 * shows it nowhere else while this art is visible.
 */
function TitlePlaceholder({
  packageId,
  title,
  seal,
  version,
}: Readonly<{
  packageId: string;
  title: string;
}> & PackageCoverArtMarks) {
  const palette = paletteForPackage(packageId);
  const coverTitle = Array.from(title.trim()).slice(0, COVER_TITLE_LENGTH).join('').trimEnd();
  const marks = seal !== undefined || version !== undefined;

  return (
    <div
      className="c-pub-card__media-placeholder"
      style={{
        '--package-cover-tone': palette.background,
        '--package-cover-ink': palette.text,
      } as CSSProperties}
    >
      <div className="c-pub-card__art">
        {marks ? (
          <span className="c-pub-card__art-marks">
            {seal === undefined ? null : <span aria-hidden="true" className="c-pub-card__seal">{seal}</span>}
            {version === undefined ? null : <span className="c-pub-card__art-version" title={`v${version}`}>v{version}</span>}
          </span>
        ) : null}
        <span aria-hidden="true" className="c-pub-card__art-title">{coverTitle}</span>
      </div>
    </div>
  );
}

export function PackageCardMedia({
  packageId,
  thumbnail,
  deferImage = false,
  title,
  children,
  seal,
  version,
}: Readonly<{
  packageId: string;
  thumbnail: PublicThumbnailV1 | null;
  /** Keeps the image's shape over the placeholder art without loading it. */
  deferImage?: boolean;
  title: string;
  /** Cover overlays (badges, metadata) laid over media and placeholders alike. */
  children?: ReactNode;
}> & PackageCoverArtMarks) {
  return (
    <div className="c-pub-card__media" style={{
      '--package-media-ratio': thumbnail ? `${thumbnail.width} / ${thumbnail.height}` : '2 / 3',
    } as CSSProperties}>
      <CoverImage sizes={PACKAGE_CARD_IMAGE_SIZES} thumbnail={deferImage ? null : thumbnail} />
      <TitlePlaceholder packageId={packageId} seal={seal} title={title} version={version} />
      {children}
    </div>
  );
}

/**
 * The package page's cover: the directory card's image, or its placeholder art when the release has none. The
 * shape stays fixed while the cover is read so the hero never reflows.
 */
export function PackageHeroCover({
  cover,
  packageId,
  title,
}: Readonly<{
  cover: PackageCoverState;
  packageId: string;
  title: string;
}>) {
  if (cover.status === 'pending') {
    return <div aria-hidden="true" className="c-pub-hero__cover c-skeleton" />;
  }
  return (
    <div aria-hidden="true" className="c-pub-hero__cover">
      <CoverImage sizes="(min-width: 40rem) 13.5rem, 0px" thumbnail={cover.thumbnail} />
      <TitlePlaceholder packageId={packageId} title={title} />
    </div>
  );
}

function CoverImage({
  sizes,
  thumbnail,
}: Readonly<{ sizes: string; thumbnail: PublicThumbnailV1 | null }>) {
  const { Image } = useImageAdapter();
  return thumbnail === null ? null : (
    <Image
      alt=""
      blurDataURL={thumbnail.blurDataURL}
      className="c-pub-card__media-image"
      fill
      key={thumbnail.url}
      onError={(event) => {
        event.currentTarget.hidden = true;
      }}
      placeholder="blur"
      sizes={sizes}
      src={thumbnail.url}
    />
  );
}
