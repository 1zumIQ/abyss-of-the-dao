const LUA_PLACEHOLDER_PATTERN = /__([A-Z][A-Z0-9_]*)__/gu;
const LUA_ASCII_STRING_PATTERN = /^[\x20-\x7E]*$/u;

export type RedisLuaTemplateValue = string | number;

function toLuaLiteral(value: RedisLuaTemplateValue): string {
  if (typeof value === 'number') {
    if (!Number.isSafeInteger(value)) {
      throw new TypeError('Redis Lua numeric replacements must be safe integers');
    }
    return String(value);
  }

  if (!LUA_ASCII_STRING_PATTERN.test(value)) {
    throw new TypeError('Redis Lua string replacements must contain printable ASCII only');
  }
  return JSON.stringify(value);
}

/**
 * Resolves policy and protocol constants in a bundled Lua source asset.
 *
 * Every placeholder must have exactly one replacement and every replacement
 * must be used. This keeps the standalone Lua source and TypeScript contracts
 * synchronized without runtime filesystem access or duplicate generated files.
 */
export function renderRedisLuaScript(
  template: string,
  replacements: Readonly<Record<string, RedisLuaTemplateValue>>,
): string {
  if (!template.startsWith('#!lua')) {
    throw new TypeError('Redis Lua source must begin with a Lua shebang');
  }

  const placeholders = [...template.matchAll(LUA_PLACEHOLDER_PATTERN)].map((match) => match[1]);
  const placeholderNames = new Set(placeholders);
  const replacementNames = Object.keys(replacements);

  const missing = [...placeholderNames].filter((name) => !(name in replacements));
  const unused = replacementNames.filter((name) => !placeholderNames.has(name));
  if (missing.length > 0 || unused.length > 0) {
    throw new TypeError([
      missing.length > 0 ? `missing replacements: ${missing.join(', ')}` : '',
      unused.length > 0 ? `unused replacements: ${unused.join(', ')}` : '',
    ].filter(Boolean).join('; '));
  }

  const rendered = template.replace(
    LUA_PLACEHOLDER_PATTERN,
    (_placeholder, name: string) => toLuaLiteral(replacements[name]),
  );
  if (LUA_PLACEHOLDER_PATTERN.test(rendered)) {
    throw new TypeError('Redis Lua source contains unresolved placeholders');
  }
  return rendered;
}
