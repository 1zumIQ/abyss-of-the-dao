'use client';

import type { CSSProperties, ReactNode } from 'react';

import type { PublicThumbnailV1 } from '@daoyuan/registry/domain/contracts';
import { useImageAdapter } from '@daoyuan/ui/image/client';

import type { PackageCoverState } from './use-package-cover';

const PLACEHOLDER_PALETTES = Object.freeze([
  { background: '#302719', accent: '#b9924a', text: '#f4e8cf' },
  { background: '#1f2d32', accent: '#4f8994', text: '#e1f0ef' },
  { background: '#31242d', accent: '#9d5f82', text: '#f3e5ed' },
  { background: '#252d21', accent: '#6f905d', text: '#e8f0e1' },
] as const);

const PACKAGE_CARD_IMAGE_SIZES = [
  '(min-width: 64rem) 11.5rem,',
  '(min-width: 40rem) 17vw,',
  '36vw',
].join(' ');

function paletteForPackage(packageId: string) {
  let hash = 2_166_136_261;
  for (const character of packageId) {
    hash ^= character.codePointAt(0) ?? 0;
    hash = Math.imul(hash, 16_777_619);
  }
  return PLACEHOLDER_PALETTES[(hash >>> 0) % PLACEHOLDER_PALETTES.length];
}

/**
 * Without a thumbnail, retain only decorative geometry and an initial. The body heading owns the complete title
 * instead of repeating it in media.
 */
function TitlePlaceholder({
  packageId,
  title,
}: Readonly<{
  packageId: string;
  title: string;
}>) {
  const palette = paletteForPackage(packageId);
  const monogram = Array.from(title)[0] ?? '';

  return (
    <svg
      aria-hidden="true"
      className="c-pub-card__media-placeholder"
      focusable="false"
      preserveAspectRatio="xMidYMid slice"
      viewBox="0 0 1600 900"
    >
      <rect width="1600" height="900" fill={palette.background} />
      <circle cx="1380" cy="80" r="420" fill={palette.accent} opacity="0.18" />
      <circle cx="120" cy="860" r="360" fill={palette.accent} opacity="0.12" />
      <path
        d="M240 220h1120M240 680h1120"
        stroke={palette.accent}
        strokeOpacity="0.32"
        strokeWidth="4"
      />
      <text
        dominantBaseline="central"
        fill={palette.text}
        fontFamily="ui-serif, Georgia, serif"
        fontSize="320"
        fontWeight="600"
        opacity="0.9"
        textAnchor="middle"
        x="800"
        y="450"
      >
        {monogram}
      </text>
    </svg>
  );
}

export function PackageCardMedia({
  packageId,
  thumbnail,
  title,
  children,
  sizes = PACKAGE_CARD_IMAGE_SIZES,
}: Readonly<{
  packageId: string;
  thumbnail: PublicThumbnailV1 | null;
  title: string;
  /** Floating type badge at the bottom-left of the cover, over media and placeholders. */
  children?: ReactNode;
  sizes?: string;
}>) {
  return (
    <div className="c-pub-card__media" style={{
      '--package-media-ratio': thumbnail ? `${thumbnail.width} / ${thumbnail.height}` : '2 / 3',
    } as CSSProperties}>
      <CoverImage sizes={sizes} thumbnail={thumbnail} />
      <TitlePlaceholder packageId={packageId} title={title} />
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
      quality={75}
      sizes={sizes}
      src={thumbnail.url}
    />
  );
}
