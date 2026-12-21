import { describe, expect, it } from 'vitest';

import type { LocalPreviewActualDiagnosticV1 } from '@daoyuan/previewer/domain/actual-state';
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
    const historical = {
      ...current,
      items: current.items.map(({ details: _details, omittedDetailCount: _count, ...item }) => item),
    };
    const decoded = localPreviewDiagnosticOverlayViewModelSchemaV1.parse(historical);
    expect(decoded.items[0]!.details).toEqual([]);
    expect(decoded.items[0]!.omittedDetailCount).toBe(0);
  });

  // An earlier host's component selection record is never read: its notices only warn.
  it.each(['TAVERN_COMPONENT_SELECTION_INVALID', 'TAVERN_COMPONENT_SELECTION_RESET'] as const)(
    '%s only warns', (code) => {
      expect(overlay([{ code, effect: 'warning' }]).items[0]!.severity).toBe('warning');
    },
  );

  it.each([
    'PACKAGE_RELEASE_INELIGIBLE',
    'RELEASE_INELIGIBLE',
    'REPLACEMENT_TARGET_INVALID',
    'REPLACEMENT_ORIGINAL_UNAVAILABLE',
    'REPLACEMENT_PATCH_INVALID',
    'REPLACEMENT_CONFLICT',
    'REPLACEMENT_RESULT_INVALID',
    'CHARACTER_POOL_SLOT_INVALID',
    'WORLDBOOK_DIRECTORY_MISSING',
    'WORLDBOOK_DIRECTORY_INVALID',
  ] as const)('%s blocks', (code) => {
    const item = createLocalPreviewDiagnosticOverlayViewModelV1({
      graph: { nodes: [], edges: [], unresolvedRelations: [] },
      verdict: { status: 'verdict', verdict: 'invalid', reason: null, diagnosticCodes: [code] },
    }).items[0]!;
    expect(item.severity).toBe('blocked');
  });

  it('keeps the general locator title when no candidate evidence narrows it', () => {
    const item = overlay([{ code: 'CARD_MANIFEST_ENTRY_LOCATOR_AMBIGUOUS', effect: 'warning' }]).items[0]!;
    expect(item.titleVariant).toBeUndefined();
  });
});
