function isOptionalWhitespace(character: string | undefined): boolean {
  return character === ' ' || character === '\t';
}

function isEntityTagCharacter(character: string): boolean {
  const code = character.charCodeAt(0);
  return code === 0x21 || (code >= 0x23 && code <= 0x7e) || code >= 0x80;
}

type EntityTag = Readonly<{
  weak: boolean;
  /** The quoted part, without the `W/` weak indicator. */
  opaqueTag: string;
  /** The index after the tag. */
  end: number;
}>;

/** Reads one entity-tag at `start`, or null if invalid. */
function readEntityTag(value: string, start: number): EntityTag | null {
  let cursor = start;
  const weak = value.startsWith('W/', cursor);
  if (weak) cursor += 2;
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

  return { weak, opaqueTag: value.slice(tagStart, cursor), end: cursor };
}

/**
 * Whether the header lists `*`, or a tag that `matches` accepts beside the
 * current one. A malformed header, or a malformed `currentEtag`, never matches
 * a listed tag.
 */
function matchesEntityTags(
  value: string,
  currentEtag: string,
  matches: (listed: EntityTag, current: EntityTag) => boolean,
): boolean {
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

  const read = readEntityTag(currentEtag, 0);
  const current = read?.end === currentEtag.length ? read : null;
  let matched = false;
  for (;;) {
    const listed = readEntityTag(value, cursor);
    if (listed === null) return false;
    matched ||= current !== null && matches(listed, current);
    cursor = listed.end;
    skipWhitespace();
    if (cursor === value.length) return matched;
    if (value[cursor] !== ',') return false;
    cursor += 1;
    skipWhitespace();
  }
}

/**
 * RFC 9110 requires weak comparison for If-None-Match on GET and HEAD: two
 * entity-tags match when their opaque tags are identical, whether or not either
 * side carries the `W/` weak indicator. `*` matches any current representation.
 */
export function matchesIfNoneMatch(value: string | null, currentEtag: string): boolean {
  return value !== null
    && matchesEntityTags(value, currentEtag, (listed, current) => listed.opaqueTag === current.opaqueTag);
}

/**
 * RFC 9110 requires strong comparison for If-Match: a weak entity-tag on
 * either side never matches. `*` matches any current representation.
 */
export function matchesIfMatch(value: string, currentEtag: string): boolean {
  return matchesEntityTags(value, currentEtag, (listed, current) => (
    !listed.weak && !current.weak && listed.opaqueTag === current.opaqueTag
  ));
}
