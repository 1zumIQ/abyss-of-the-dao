import fc from 'fast-check';
import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  reportWikiClientFailure,
  sendWikiClientFailure,
  setWikiClientRemoteReporter,
  wikiClientFailureHandle,
  type WikiClientFailure,
} from '@daoyuan/wiki-observability/client';

afterEach(() => vi.restoreAllMocks());

const RENDER = { operation: 'render_route' };

/** What a surface may do with one error, in any order: report it, describe it, send it. */
type Step = Readonly<{
  error: number;
  action: 'report' | 'report-quietly' | 'describe' | 'send';
}>;

const stepArb: fc.Arbitrary<Step> = fc.record({
  error: fc.integer({ min: 0, max: 2 }),
  action: fc.constantFrom('report', 'report-quietly', 'describe', 'send'),
});

/** The consented remote reporter, as an in-memory destination that accepts everything. */
const uploaded = new Map<unknown, WikiClientFailure>();
setWikiClientRemoteReporter((failure, error) => {
  uploaded.set(error, failure);
  return Promise.resolve('accepted');
});

/** Runs the steps over three errors, the first one server-rendered when asked, and checks one ID per error. */
async function checkOneIdPerError(steps: readonly Step[], serverRendered: boolean) {
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  const errors = [0, 1, 2].map((index) => Object.assign(
    new Error(`failure ${index}`),
    serverRendered && index === 0 ? { digest: '3985550598' } : {},
  ));
  const seen = new Map<number, string | null>();
  try {
    for (const { error, action } of steps) {
      const target = errors[error]!;
      let failureId: string | null;
      if (action === 'describe') failureId = wikiClientFailureHandle(target, RENDER).failureId;
      else if (action === 'send') {
        await sendWikiClientFailure(target, RENDER);
        failureId = wikiClientFailureHandle(target, RENDER).failureId;
      } else {
        failureId = reportWikiClientFailure(target, RENDER, { logToConsole: action === 'report' });
      }
      if (!seen.has(error)) seen.set(error, failureId);
      expect(failureId).toBe(seen.get(error));
    }
    const ids = [...seen.values()];
    expect(new Set(ids).size).toBe(ids.length);
    for (const [error, failureId] of seen) {
      const upload = uploaded.get(errors[error]);
      if (upload !== undefined) expect(upload.failureId).toBe(failureId);
    }
  } finally {
    vi.restoreAllMocks();
  }
}

describe('Wiki client failure IDs', () => {
  it('shows, logs, describes and uploads one error under one diagnostic ID, whatever comes first', async () => {
    const loudStepArb = stepArb.filter(({ action }) => action !== 'report-quietly');
    await fc.assert(
      fc.asyncProperty(fc.array(loudStepArb, { minLength: 1, maxLength: 12 }), fc.boolean(), checkOneIdPerError),
      { numRuns: 150, seed: 20261226 },
    );
  });

  it('keeps the ID a quiet report returned for every later use of the error', async () => {
    await fc.assert(
      fc.asyncProperty(fc.array(stepArb, { minLength: 1, maxLength: 12 }), fc.boolean(), checkOneIdPerError),
      { numRuns: 150, seed: 20261227 },
    );
  });
});
