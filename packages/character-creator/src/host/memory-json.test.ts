import { runInNewContext } from 'node:vm';
import { describe, expect, it } from 'vitest';
import { openingMemoryJsonSchema } from './memory-json';

describe('live Tavern JSON persistence', () => {
  it('projects foreign objects, arrays and shared dates on every non-cyclic path', () => {
    const message: unknown = runInNewContext(`(() => {
      const date = new Date('2026-12-01T10:00:00Z');
      const info = { gen_started: date };
      return { gen_started: date, swipe_info: [info, info] };
    })()`);
    const iso = '2026-12-01T10:00:00.000Z';
    expect(openingMemoryJsonSchema.parse(message)).toEqual({ gen_started: iso, swipe_info: [{ gen_started: iso }, { gen_started: iso }] });
  });

  it('rejects an invalid foreign Date before consulting its serializer', () => {
    const date: unknown = runInNewContext("Object.assign(new Date(NaN), { toJSON() { return 'valid'; } })");
    expect(openingMemoryJsonSchema.safeParse({ when: date }).error?.issues).toMatchObject([
      { path: ['when'], message: expect.stringContaining('Invalid Date') },
    ]);
  });

  it('passes the containing key and receiver to each Quick Reply serializer', () => {
    const keys: string[] = [];
    class QuickReplySetLink {
      set = { name: 'Default' };
      toJSON(key: string) { keys.push(key); return { set: this.set.name, isVisible: false }; }
    }
    class QuickReplyConfig {
      setList = [new QuickReplySetLink()];
      toJSON(key: string) { keys.push(key); return { setList: this.setList }; }
    }
    const input = { toJSON(key: string) { keys.push(key); return { quickReply: new QuickReplyConfig() }; } };
    expect(openingMemoryJsonSchema.parse(input)).toEqual({ quickReply: { setList: [{ set: 'Default', isVisible: false }] } });
    expect(keys).toEqual(['', 'quickReply', '0']);
  });

  it('omits undefined properties, fills array holes, and rejects an undefined root', () => {
    const omitted = { toJSON: () => undefined };
    const slots: unknown[] = [];
    slots[1] = omitted; slots[2] = undefined;
    expect(openingMemoryJsonSchema.parse({ slots, skipped: omitted, unset: undefined })).toEqual({ slots: [null, null, null] });
    for (const root of [undefined, omitted]) {
      expect(openingMemoryJsonSchema.safeParse(root).error?.issues).toMatchObject([{ path: [], message: expect.stringContaining('undefined') }]);
    }
  });

  it.each([
    ['function', () => true], ['symbol', Symbol()], ['bigint', 1n], ['NaN', NaN], ['non-finite number', Infinity],
    ['non-finite number', -Infinity], ['HTMLDivElement', document.createElement('div')], ['Map', new Map()], ['Set', new Set()],
    ['RegExp', /x/u], ['Error', new Error('private error data')], ['Number', Object(3)], ['Extension', new class Extension {}()],
  ] as const)('rejects unsupported %s values directly and in serializer results', (type, input) => {
    const result = openingMemoryJsonSchema.safeParse({ direct: input, projected: { toJSON: () => input } });
    expect(result.error?.issues).toMatchObject([
      { path: ['direct'], message: expect.stringContaining(`received ${type}`) },
      { path: ['projected'], message: expect.stringContaining(`received ${type}`) },
    ]);
  });

  it('does not invoke a second serializer on the value returned by the first', () => {
    const result = openingMemoryJsonSchema.safeParse({ toJSON: () => new Date(0) });
    expect(result.error?.issues).toMatchObject([{ path: [], message: expect.stringContaining('received Date') }]);
  });

  it('reports throwing hooks and getters at their fields without copying the exception', () => {
    const fail = () => { throw new Error('private-quick-reply-contents'); };
    const slots = Object.defineProperty([], 0, { get: fail });
    const result = openingMemoryJsonSchema.safeParse({
      link: { toJSON: fail }, config: { get toJSON() { return fail(); } }, get setting() { return fail(); }, slots,
    });
    const issues = result.error?.issues;
    expect(issues?.map((issue) => issue.path)).toEqual([['link'], ['config'], ['setting'], ['slots', 0]]);
    expect(issues?.[0]?.message).toContain('toJSON() threw on Object');
    expect(JSON.stringify(issues)).not.toContain('private-quick-reply-contents');
  });

  it('detects cycles through objects, arrays, and either side of a serializer', () => {
    const direct = {}; Object.assign(direct, { self: direct });
    const array: unknown[] = []; array.push(array);
    const link = { toJSON: (): unknown => ({ link }) };
    const result = openingMemoryJsonSchema.safeParse({ direct, array, link, projected: { toJSON: () => direct } });
    expect(result.error?.issues.map(({ path, message }) => [path, message])).toEqual(
      [['direct', 'self'], ['array', 0], ['link', 'link'], ['projected', 'self']].map((path) => [path, 'Cyclic structure is not valid JSON']),
    );
  });

  it('bounds nesting depth and stops reading once five invalid fields have been reported', () => {
    let nested: unknown = null;
    for (let i = 0; i < 64; i += 1) nested = [nested];
    expect(openingMemoryJsonSchema.safeParse(nested).success).toBe(true);
    expect(openingMemoryJsonSchema.safeParse([nested]).error?.issues[0]?.path).toHaveLength(65);

    let accessed = false;
    const input = [NaN, NaN, NaN, NaN, NaN];
    Object.defineProperty(input, 5, { get() { accessed = true; return null; } });
    expect(openingMemoryJsonSchema.safeParse(input).error?.issues).toHaveLength(5);
    expect(accessed).toBe(false);
  });

  it('preserves an own __proto__ field on a fresh object without altering its prototype', () => {
    const input: object = Object.assign(Object.create(null) as object, { ['__proto__']: { injected: true } });
    const result = openingMemoryJsonSchema.parse(input);
    expect(Object.getPrototypeOf(result)).toBe(Object.prototype);
    expect(Object.getOwnPropertyDescriptor(result, '__proto__')?.value).toEqual({ injected: true });
  });
});
