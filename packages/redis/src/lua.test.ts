import { describe, expect, it } from 'vitest';
import { renderRedisLuaScript } from '@daoyuan/redis/lua';

describe('renderRedisLuaScript', () => {
  it('renders numeric and string protocol constants', () => {
    expect(renderRedisLuaScript(
      '#!lua\nlocal CODE = __CODE__\nlocal FIELD = __FIELD__\n',
      { CODE: -1, FIELD: '_:rl:global:v1:bucket' },
    )).toBe(
      '#!lua\nlocal CODE = -1\nlocal FIELD = "_:rl:global:v1:bucket"\n',
    );
  });

  it('rejects missing and unused replacements', () => {
    expect(() => renderRedisLuaScript(
      '#!lua\nreturn __EXPECTED__\n',
      { UNUSED: 1 },
    )).toThrow(
      'missing replacements: EXPECTED; unused replacements: UNUSED',
    );
  });

  it('rejects unsafe replacement values and invalid source assets', () => {
    expect(() => renderRedisLuaScript('#!lua\nreturn __VALUE__\n', {
      VALUE: Number.MAX_SAFE_INTEGER + 1,
    })).toThrow('safe integers');
    expect(() => renderRedisLuaScript('#!lua\nreturn __VALUE__\n', {
      VALUE: 'line one\nline two',
    })).toThrow('printable ASCII');
    expect(() => renderRedisLuaScript('return 1\n', {})).toThrow('Lua shebang');
  });
});
