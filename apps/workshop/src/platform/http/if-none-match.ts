function isOptionalWhitespace(character: string | undefined): boolean {
  return character === ' ' || character === '\t';
}

function isEntityTagCharacter(character: string): boolean {
  const code = character.charCodeAt(0);
  return code === 0x21 || (code >= 0x23 && code <= 0x7e) || code >= 0x80;
}

/**
 * Reads one entity-tag at `start` and returns its opaque tag (the quoted part,
 * without the `W/` weak indicator) and the index after it, or null if invalid.
 */
function readEntityTag(value: string, start: number): { opaqueTag: string; end: number } | null {
  let cursor = start;
  if (value.startsWith('W/', cursor)) cursor += 2;
  if (value[cursor] !== '"') return null;

  const tagStart = cursor;
  cursor += 1;
  while (cursor < value.length && value[cursor] !== '"') {
    const character = value[cursor];
    if (character === undefined || !isEntityTagCharacter(character)) return null;
    cursor += 1;
  }
  if (value[cursor] !== '"') return null;
  cursor += 1;

  return { opaqueTag: value.slice(tagStart, cursor), end: cursor };
}

function readCurrentOpaqueTag(currentEtag: string): string | null {
  const entityTag = readEntityTag(currentEtag, 0);
  return entityTag !== null && entityTag.end === currentEtag.length ? entityTag.opaqueTag : null;
}

/**
 * RFC 9110 requires weak comparison for If-None-Match on GET and HEAD: two
 * entity-tags match when their opaque tags are identical, whether or not either
 * side carries the `W/` weak indicator. `*` matches any current representation.
 * A malformed header, or a malformed `currentEtag`, never matches a listed tag.
 */
export function matchesIfNoneMatch(value: string | null, currentEtag: string): boolean {
  if (value === null) return false;

  let cursor = 0;
  const skipWhitespace = () => {
    while (isOptionalWhitespace(value[cursor])) cursor += 1;
  };

  skipWhitespace();
  if (value[cursor] === '*') {
    cursor += 1;
    skipWhitespace();
    return cursor === value.length;
  }

  const currentOpaqueTag = readCurrentOpaqueTag(currentEtag);
  let matched = false;
  let parsedAny = false;
  while (cursor < value.length) {
    const entityTag = readEntityTag(value, cursor);
    if (entityTag === null) return false;
    cursor = entityTag.end;

    parsedAny = true;
    matched ||= currentOpaqueTag !== null && entityTag.opaqueTag === currentOpaqueTag;
    skipWhitespace();
    if (cursor === value.length) return parsedAny && matched;
    if (value[cursor] !== ',') return false;
    cursor += 1;
    skipWhitespace();
    if (cursor === value.length) return false;
  }

  return parsedAny && matched;
}
