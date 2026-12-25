import { describe, expect, it } from 'vitest';

import type { LocalPreviewActualDiagnosticV1 } from '@daoyuan/previewer/domain/actual-state';
import { createLocalPreviewDiagnosticOverlayViewModelV1 } from './diagnostic-overlay';
import { localPreviewOverlayCopyStateV1, localPreviewOverlayToneV1 } from './overlay-summary';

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
  it.each([
    [{ status: 'checking', reason: 'checking' }, 'checking', 'neutral'],
    [{ status: 'no-verdict', reason: 'check-incomplete' }, 'check-incomplete', 'neutral'],
    [{ status: 'verdict', reason: null }, 'blocked', 'danger'],
  ] as const)('speaks for the session, not for the findings a recheck keeps: %o', (analysis, copy, tone) => {
    const kept = { state: 'blocked' } as const;
    expect(localPreviewOverlayCopyStateV1(kept, analysis)).toBe(copy);
    expect(localPreviewOverlayToneV1(kept, analysis)).toBe(tone);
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
