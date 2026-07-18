import { describe, expect, it } from '@jest/globals';

import * as submitRoute from '../../drafts/[draftId]/submissions/route';
import * as validateRoute from '../../drafts/[draftId]/validation-runs/route';
import * as readRunRoute from '../../validation-runs/[runId]/route';

describe('Workshop validation Route Handler wiring', () => {
  it.each([
    [
      'run validation',
      validateRoute.runtime,
      validateRoute.dynamic,
      validateRoute.maxDuration,
      validateRoute.POST,
    ],
    [
      'submit Draft',
      submitRoute.runtime,
      submitRoute.dynamic,
      submitRoute.maxDuration,
      submitRoute.POST,
    ],
  ] as const)(
    'keeps %s on a long-running dynamic Node function',
    (_name, runtime, dynamic, maxDuration, handler) => {
      expect(runtime).toBe('nodejs');
      expect(dynamic).toBe('force-dynamic');
      expect(maxDuration).toBe(300);
      expect(handler).toEqual(expect.any(Function));
    },
  );

  it('keeps validation run reads on the dynamic Node runtime', () => {
    expect(readRunRoute.runtime).toBe('nodejs');
    expect(readRunRoute.dynamic).toBe('force-dynamic');
    expect(readRunRoute.GET).toEqual(expect.any(Function));
  });
});
