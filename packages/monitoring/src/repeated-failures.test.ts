import { expect, it, vi } from 'vitest';

import { createRepeatedFailures } from '@daoyuan/monitoring/repeated-failures';

it('records a failure once per window, counts its repeats and answers with the record that stands for it', () => {
  let now = 0;
  const once = createRepeatedFailures<string>(() => now);
  const record = vi.fn((suppressed: number) => `record-${suppressed}`);

  expect([once('a', record), once('a', record), once('a', record)]).toEqual(['record-0', 'record-0', 'record-0']);
  expect(once('b', () => 'other')).toBe('other');
  now = 30_000;
  expect(once('a', record)).toBe('record-2');
  expect(record).toHaveBeenCalledTimes(2);
});
