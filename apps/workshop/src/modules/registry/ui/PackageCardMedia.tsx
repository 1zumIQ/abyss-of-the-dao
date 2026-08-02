'use client';

import type { PublicThumbnailV1 } from '@/modules/registry/domain/contracts';
import { Image } from '#workshop/image';

const PLACEHOLDER_PALETTES = Object.freeze([
  { background: '#302719', accent: '#b9924a', text: '#f4e8cf' },
  { background: '#1f2d32', accent: '#4f8994', text: '#e1f0ef' },
  { background: '#31242d', accent: '#9d5f82', text: '#f3e5ed' },
  { background: '#252d21', accent: '#6f905d', text: '#e8f0e1' },
] as const);

export const PACKAGE_CARD_IMAGE_SIZES = [
  '(min-width: 64rem) '
    + 'calc((min(76rem, 100vw - 2 * clamp(1rem, 3vw, 2rem)) - 2rem) / 3),',
  '(min-width: 40rem) '
    + 'calc((100vw - 2 * clamp(1rem, 3vw, 2rem) - 1rem) / 2),',
  'calc(100vw - 2 * clamp(1rem, 3vw, 2rem))',
].join(' ');

function paletteForPackage(packageId: string) {
  let hash = 2_166_136_261;
  for (const character of packageId) {
    hash ^= character.codePointAt(0) ?? 0;
    hash = Math.imul(hash, 16_777_619);
  }
  return PLACEHOLDER_PALETTES[(hash >>> 0) % PLACEHOLDER_PALETTES.length];
}

function titleLines(title: string): readonly string[] {
  const characters = Array.from(title);
  const charactersPerLine = 18;
  if (characters.length <= charactersPerLine) return [title];
  const first = characters.slice(0, charactersPerLine).join('');
  const secondCharacters = characters.slice(
    charactersPerLine,
    charactersPerLine * 2,
  );
  const truncated = characters.length > charactersPerLine * 2;
  return [
    first,
    `${secondCharacters.join('')}${truncated ? '…' : ''}`,
  ];
}

function TitlePlaceholder({
  packageId,
  title,
}: Readonly<{
  packageId: string;
  title: string;
}>) {
  const palette = paletteForPackage(packageId);
  const lines = titleLines(title);
  const firstLineY = lines.length === 1 ? 470 : 420;

  return (
    <svg
      aria-hidden="true"
      className="c-pub-card-media__placeholder"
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
        fill={palette.text}
        fontFamily="ui-serif, Georgia, serif"
        fontSize="88"
        fontWeight="600"
        letterSpacing="2"
        textAnchor="middle"
        x="800"
        y={firstLineY}
      >
        {lines.map((line, index) => (
          <tspan
            dy={index === 0 ? 0 : 116}
            key={`${index}:${line}`}
            x="800"
          >
            {line}
          </tspan>
        ))}
      </text>
    </svg>
  );
}

export function PackageCardMedia({
  packageId,
  thumbnail,
  title,
}: Readonly<{
  packageId: string;
  thumbnail: PublicThumbnailV1 | null;
  title: string;
}>) {
  if (thumbnail === null) {
    return <TitlePlaceholder packageId={packageId} title={title} />;
  }

  return (
    <>
      <Image
        alt=""
        blurDataURL={thumbnail.blurDataURL}
        className="c-pub-card-media__image"
        fill
        key={thumbnail.url}
        onError={(event) => {
          event.currentTarget.hidden = true;
        }}
        placeholder="blur"
        quality={75}
        sizes={PACKAGE_CARD_IMAGE_SIZES}
        src={thumbnail.url}
      />
      <TitlePlaceholder packageId={packageId} title={title} />
    </>
  );
}
