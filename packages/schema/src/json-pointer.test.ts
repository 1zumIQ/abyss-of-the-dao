import { expect, it } from 'vitest';
import { formatJsonPointer, JSON_MISSING, parseJsonPointer, readJsonPath } from '@daoyuan/schema/json-pointer';

it('distinguishes root, empty members and escaped token text across a nested array', () => {
  const encoded = '//a~1b/0/~01';
  expect(formatJsonPointer(['', 'a/b', 0, '~1'])).toBe(encoded);
  expect(parseJsonPointer(encoded)).toEqual(['', 'a/b', '0', '~1']);
  expect(parseJsonPointer('')).toEqual([]);
  expect(parseJsonPointer('/')).toEqual(['']);
  expect(parseJsonPointer('/a~2b')).toBeNull();
  expect(parseJsonPointer('a/b')).toBeNull();
});

it('follows only own members and canonical array indices, preserving a present null', () => {
  const document = { list: [null], '01': 'key' };
  expect(readJsonPath(document, ['list', '0'])).toBeNull();
  expect(readJsonPath(document, ['01'])).toBe('key');
  for (const path of [['list', '01'], ['list', 'length'], ['list', '1'], ['toString']]) {
    expect(readJsonPath(document, path)).toBe(JSON_MISSING);
  }
});
