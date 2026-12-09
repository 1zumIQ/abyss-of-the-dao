import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import { sanitizeWorkshopSentryEvent } from './sentry-privacy';

const labelArb = fc.stringMatching(/^[A-Za-z0-9_.:-]{1,24}$/u);

function eventFor(error: Readonly<{ code?: string; reason?: string }>) {
  return sanitizeWorkshopSentryEvent({
    type: undefined,
    contexts: {
      workshop: {
        schemaVersion: 1,
        event: 'workshop.failure',
        failureId: '00000000-0000-4000-8000-000000000000',
        level: 'error',
        runtime: 'browser',
        environment: 'test',
        boundary: 'react',
        subsystem: 'registry',
        operation: 'local_preview_start',
        retryable: true,
        error: { kind: 'WorkshopPreviewFailure', ...error, classification: 'registry', phase: 'registry-load', retryable: true },
      },
    },
  }, { originalException: new Error('private Registry verifier detail') });
}

describe('Workshop Sentry grouping', () => {
  it('groups failures of one code apart exactly when their safe reasons differ', () => {
    fc.assert(
      fc.property(labelArb, labelArb, labelArb, (code, left, right) => {
        const leftFingerprint = eventFor({ code, reason: left })?.fingerprint;
        const rightFingerprint = eventFor({ code, reason: right })?.fingerprint;
        expect(leftFingerprint).toBeDefined();
        expect(JSON.stringify(leftFingerprint) === JSON.stringify(rightFingerprint)).toBe(left === right);
      }),
      { numRuns: 200, seed: 20261228 },
    );
  });
});
