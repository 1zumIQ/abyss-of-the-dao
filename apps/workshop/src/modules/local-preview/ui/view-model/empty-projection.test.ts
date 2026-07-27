import { describe, expect, it } from 'vitest';

import {
  localPreviewNoVerdictReasons,
} from '@/modules/local-preview/domain';

import { localPreviewProjectionSchemaV1 } from './contracts';
import { createEmptyLocalPreviewProjectionV1 } from './empty-projection';
import { createLocalPreviewProjectionV1 } from './projection';

function expectDeeplyFrozen(value: unknown): void {
  if (value === null || typeof value !== 'object') return;

  expect(Object.isFrozen(value)).toBe(true);
  for (const child of Object.values(value)) expectDeeplyFrozen(child);
}

describe('dependency-light empty local preview projection', () => {
  it('matches the full projector for the consumer layout initial state', () => {
    const projected = createLocalPreviewProjectionV1({
      registryIndex: null,
      actual: null,
      closure: null,
      packageIntents: new Map(),
      sessionRevision: 0,
      checking: false,
      readOnly: false,
      missingActualReason: 'pending-card-context',
    });

    expect(createEmptyLocalPreviewProjectionV1()).toEqual(projected);
  });

  it.each(localPreviewNoVerdictReasons)(
    'keeps the %s projection schema-valid and deeply frozen',
    (reason) => {
      const projection = createEmptyLocalPreviewProjectionV1(reason);

      expect(localPreviewProjectionSchemaV1.parse(projection)).toEqual(projection);
      expect(projection.graph.verdict).toMatchObject({
        status: 'no-verdict',
        reason,
      });
      expect(projection.overlay.state).toBe(
        reason === 'checking' ? 'checking' : 'no-verdict',
      );
      expectDeeplyFrozen(projection);
    },
  );
});
