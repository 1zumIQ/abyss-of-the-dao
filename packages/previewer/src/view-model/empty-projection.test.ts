import { describe, expect, it } from 'vitest';

import { localPreviewNoVerdictReasons } from '@daoyuan/previewer/domain/verdict';

import { createEmptyLocalPreviewProjectionV1 } from './empty-projection';

describe('dependency-light empty local preview projection', () => {
  it('starts without content, pending changes, or permission to apply a plan', () => {
    expect(createEmptyLocalPreviewProjectionV1()).toMatchObject({
      kind: 'empty',
      closure: null,
      packages: [],
      capabilities: { repair: false, tavernApply: null },
      graph: {
        nodes: [],
        edges: [],
        unresolvedRelations: [],
        componentChoices: [],
        verdict: {
          status: 'no-verdict',
          verdict: null,
          reason: 'pending-card-context',
          diagnosticCodes: [],
        },
      },
      diff: { groups: [], summary: { hasChanges: false } },
      overlay: {
        state: 'no-verdict',
        items: [],
        minimumConflict: null,
        highlightedNodeIds: [],
        highlightedEdgeIds: [],
        highlightedUnresolvedRelationIds: [],
      },
    });
  });

  it.each(localPreviewNoVerdictReasons)(
    'projects the %s initial verdict and overlay state',
    (reason) => {
      const projection = createEmptyLocalPreviewProjectionV1(reason);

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
