import { describe, expect, it } from 'vitest';
import { z } from 'zod';

import type { PublicationPersistenceFailureCode } from '@daoyuan/publication/server/persistence';

import { unwrapPublicationResult } from './service-failure';

function thrownBy(run: () => unknown): unknown {
  try {
    run();
  } catch (error) {
    return error;
  }
  throw new Error('expected the unwrap to throw');
}

describe('unwrapping a Publication persistence result', () => {
  it('returns the value of a successful result', () => {
    expect(unwrapPublicationResult({ ok: true, value: 'frozen' })).toBe('frozen');
  });

  it.each([
    ['not_found', 'REGISTRY_PUBLICATION_FENCE_LOST', 'publication_terminated', false],
    ['fence_lost', 'REGISTRY_PUBLICATION_FENCE_LOST', 'publication_terminated', false],
    ['state_conflict', 'REGISTRY_PUBLICATION_STATE_INVALID', 'finalization', false],
    ['data_integrity', 'REGISTRY_PUBLICATION_STATE_INVALID', 'finalization', false],
    ['object_conflict', 'REGISTRY_PUBLICATION_STATE_INVALID', 'finalization', false],
    ['infrastructure', 'REGISTRY_PUBLICATION_INFRASTRUCTURE_FAILED', 'infrastructure', true],
  ] as const satisfies readonly (readonly [PublicationPersistenceFailureCode, string, string, boolean])[])(
    'keeps the %s diagnostic as the cause of its unchanged service error',
    (code, serviceCode, classification, retryable) => {
      const diagnostic = new TypeError(`${code} diagnostic`);

      const error = thrownBy(() => unwrapPublicationResult({ ok: false, code, cause: diagnostic }));
      const withoutDiagnostic = thrownBy(() => unwrapPublicationResult({ ok: false, code }));

      expect(error).toMatchObject({ code: serviceCode, classification, retryable });
      expect((error as Error).cause).toBe(diagnostic);
      expect(withoutDiagnostic).toMatchObject({ code: serviceCode, classification, retryable });
      expect(withoutDiagnostic).not.toHaveProperty('cause');
    },
  );

  it('keeps the decode failure behind a data_integrity result', () => {
    const decoded = z.strictObject({ sha256: z.string().length(64) }).safeParse({ sha256: 'short' });
    if (decoded.success) throw new Error('expected the stored row to fail its decode');

    const error = thrownBy(() => unwrapPublicationResult({ ok: false, code: 'data_integrity', cause: decoded.error }));

    expect(error).toMatchObject({ code: 'REGISTRY_PUBLICATION_STATE_INVALID', safeMessage: 'Frozen publication facts cannot be finalized safely' });
    expect((error as Error).cause).toBe(decoded.error);
  });
});
