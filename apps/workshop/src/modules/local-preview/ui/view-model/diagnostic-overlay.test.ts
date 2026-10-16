import { describe, expect, it } from 'vitest';

import type { LocalPreviewActualDiagnosticV1 } from '@/modules/local-preview/domain/actual-state';
import { localPreviewDiagnosticOverlayViewModelSchemaV1 } from './contracts';
import { createLocalPreviewDiagnosticOverlayViewModelV1 } from './diagnostic-overlay';

function overlay(diagnostics: readonly LocalPreviewActualDiagnosticV1[]) {
  return createLocalPreviewDiagnosticOverlayViewModelV1({
    graph: { nodes: [], edges: [], unresolvedRelations: [] },
    actualDiagnostics: diagnostics,
    verdict: {
      status: 'verdict',
      verdict: 'invalid',
      reason: null,
      diagnosticCodes: diagnostics.map(({ code }) => code),
    },
  });
}

describe('actionable local preview diagnostics', () => {
  it('normalizes older overlays without evidence fields', () => {
    const current = overlay([{ code: 'TAVERN_EXTENSION_MISSING', effect: 'blocking' }]);
    const historical = { ...current, items: current.items.map((item) => {
      const oldItem = { ...item };
      delete oldItem.details;
      delete oldItem.omittedDetailCount;
      return oldItem;
    }) };
    const decoded = localPreviewDiagnosticOverlayViewModelSchemaV1.parse(historical);
    expect(decoded.items[0]!.details).toEqual([]);
    expect(decoded.items[0]!.omittedDetailCount).toBe(0);
  });

  it.each(['CARD_COMPONENT_SELECTION_INVALID', 'TAVERN_COMPONENT_SELECTION_INVALID'] as const)(
    '%s remains blocked', (code) => {
      expect(overlay([{ code, effect: 'blocking' }]).items[0]!.severity).toBe('blocked');
    },
  );

  it('keeps the general locator title when no candidate evidence narrows it', () => {
    const item = overlay([{ code: 'CARD_MANIFEST_ENTRY_LOCATOR_AMBIGUOUS', effect: 'warning' }]).items[0]!;
    expect(item.titleVariant).toBeUndefined();
  });
});
