function isOptionalWhitespace(character: string | undefined): boolean {
  return character === ' ' || character === '\t';
}

function isEntityTagCharacter(character: string): boolean {
  const code = character.charCodeAt(0);
  return code === 0x21 || (code >= 0x23 && code <= 0x7e) || code >= 0x80;
}

/** RFC 9110 requires weak comparison for If-None-Match on GET and HEAD. */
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

  let matched = false;
  let parsedAny = false;
  while (cursor < value.length) {
    if (value.startsWith('W/', cursor)) cursor += 2;
    if (value[cursor] !== '"') return false;

    const tagStart = cursor;
    cursor += 1;
    while (cursor < value.length && value[cursor] !== '"') {
      const character = value[cursor];
      if (character === undefined || !isEntityTagCharacter(character)) return false;
      cursor += 1;
    }
    if (value[cursor] !== '"') return false;
    cursor += 1;

    parsedAny = true;
    matched ||= value.slice(tagStart, cursor) === currentEtag;
    skipWhitespace();
    if (cursor === value.length) return parsedAny && matched;
    if (value[cursor] !== ',') return false;
    cursor += 1;
    skipWhitespace();
    if (cursor === value.length) return false;
  }

  return parsedAny && matched;
}
