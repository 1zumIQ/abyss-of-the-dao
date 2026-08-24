import { describe, expect, it } from 'vitest';

import {
  localPreviewNoVerdictReasons,
} from '@/modules/local-preview/domain';

import { createEmptyLocalPreviewProjectionV3 } from './empty-projection';
import { createLocalPreviewProjectionV3 } from './projection';

describe('dependency-light empty local preview projection', () => {
  it('matches the full projector for the consumer layout initial state', () => {
    const projected = createLocalPreviewProjectionV3({
      registryIndex: null,
      actual: null,
      closure: null,
      packageContent: new Map(),
      packageIntents: new Map(),
      sessionRevision: 0,
      checking: false,
      readOnly: false,
      tavernInstallationPackageIds: null,
      missingActualReason: 'pending-card-context',
    });

    expect(createEmptyLocalPreviewProjectionV3()).toEqual(projected);
    expect(projected).toMatchObject({
      packages: [],
      capabilities: { repair: false },
    });
  });

  it.each(localPreviewNoVerdictReasons)(
    'projects the %s initial verdict and overlay state',
    (reason) => {
      const projection = createEmptyLocalPreviewProjectionV3(reason);

      expect(projection.graph.verdict).toMatchObject({
        status: 'no-verdict',
        reason,
      });
      expect(projection.overlay.state).toBe(
        reason === 'checking' ? 'checking' : 'no-verdict',
      );
    },
  );
});
