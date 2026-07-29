import {
  hasWikiPortraitDimensions,
  type WikiPortraitSource,
} from '@/modules/catalog/character/contracts';

const SIZE_SCALE_PRECISION = 1_000_000;

function splitSourceSizeList(sizes: string): string[] {
  const clauses: string[] = [];
  let clauseStart = 0;
  let parenthesisDepth = 0;

  for (let index = 0; index < sizes.length; index += 1) {
    const character = sizes[index];
    if (character === '(') {
      parenthesisDepth += 1;
    } else if (character === ')') {
      parenthesisDepth = Math.max(0, parenthesisDepth - 1);
    } else if (character === ',' && parenthesisDepth === 0) {
      clauses.push(sizes.slice(clauseStart, index));
      clauseStart = index + 1;
    }
  }

  clauses.push(sizes.slice(clauseStart));
  return clauses;
}

function scaleSourceSizeClause(clause: string, scale: number): string {
  const trimmedClause = clause.trim();
  let parenthesisDepth = 0;
  let sourceSizeStart = 0;

  for (let index = 0; index < trimmedClause.length; index += 1) {
    const character = trimmedClause[index];
    if (character === '(') {
      parenthesisDepth += 1;
    } else if (character === ')') {
      parenthesisDepth = Math.max(0, parenthesisDepth - 1);
    } else if (/\s/u.test(character) && parenthesisDepth === 0) {
      while (/\s/u.test(trimmedClause[index + 1] ?? '')) index += 1;
      sourceSizeStart = index + 1;
    }
  }

  const sourceSize = trimmedClause.slice(sourceSizeStart);
  if (!sourceSize || sourceSize === 'auto') return trimmedClause;

  return [
    trimmedClause.slice(0, sourceSizeStart),
    `calc(${sourceSize} * ${scale})`,
  ].join('');
}

export function coverAdjustedImageSizes(
  sizes: string,
  portrait: WikiPortraitSource | undefined,
  coverAspectRatio: number | undefined,
): string {
  if (
    !hasWikiPortraitDimensions(portrait)
    || coverAspectRatio === undefined
    || !Number.isFinite(coverAspectRatio)
    || coverAspectRatio <= 0
  ) {
    return sizes;
  }

  const sourceAspectRatio = portrait.width / portrait.height;
  const scale = sourceAspectRatio / coverAspectRatio;
  if (scale <= 1) return sizes;

  const roundedScale = Math.ceil(scale * SIZE_SCALE_PRECISION) / SIZE_SCALE_PRECISION;
  return splitSourceSizeList(sizes)
    .map((clause) => scaleSourceSizeClause(clause, roundedScale))
    .join(', ');
}
