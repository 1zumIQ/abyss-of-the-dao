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

const locator = {
  kind: 'entry-locator' as const,
  entryId: 'daoyuan.worldbook.lore',
  sourceType: 'worldbook' as const,
  expected: { sourceId: 7, sourceName: '世界设定' },
  candidates: [{ sourceIndex: 2, sourceId: 7, sourceName: '改名后的设定' }],
};

describe('actionable local preview diagnostics', () => {
  it('explains that incomplete installation content is filled after confirming the proposal', () => {
    const item = overlay([{
      code: 'TAVERN_INSTALLATION_RECOVERY_REQUIRED', effect: 'warning',
    }]).items[0]!;
    expect(item.severity).toBe('warning');
    expect(item.title).toContain("installation content incomplete");
    expect(item.description).toContain("before applying");
    expect(item.description).toContain("will be restored");
    expect(item.description).not.toMatch(/previous.*unfinished/i);
  });

  it('uses first-line worldbook matching when presenting a located content change', () => {
    const result = overlay([{
      code: 'CARD_MANIFEST_ENTRY_CONTENT_MODIFIED', effect: 'warning',
      subjects: [{ ...locator, candidates: [
        { sourceIndex: 2, sourceId: 7, sourceName: '世界设定\r\n附加信息' },
      ] }],
    }]);
    const details = (result.items[0]!.details ?? []).join('\n');
    expect(details).toContain('附加信息');
    expect(details).toContain("read position 3");
    expect(details).not.toContain("Does not match");
    expect(details).not.toMatch(/candidate/i);
  });

  it('shows a single partial match and its evidence even without a graph node', () => {
    const result = localPreviewDiagnosticOverlayViewModelSchemaV1.parse(overlay([{
      code: 'CARD_MANIFEST_ENTRY_LOCATOR_AMBIGUOUS',
      effect: 'warning',
      subjects: [locator],
    }]));
    const item = result.items[0]!;
    expect(item.severity).toBe('warning');
    expect(item.title).toContain("ID and name differ");
    expect(item.details.join('\n')).toContain('世界设定');
    expect(item.details.join('\n')).toContain('改名后的设定');
    expect(item.details.join('\n')).toContain("read position 3");
    expect(item.details.join('\n')).toContain("ID Matches, name Does not match");
    expect(item.nodeIds).toEqual([]);
    expect(item.description).toMatch(/read.*again/i);
    expect(item.description).not.toContain("manual confirmation");
  });

  it('distinguishes multiple candidates without declaring one safe to edit', () => {
    const result = overlay([{
      code: 'CARD_MANIFEST_ENTRY_LOCATOR_AMBIGUOUS', effect: 'warning',
      subjects: [{ ...locator, candidates: [
        ...locator.candidates,
        { sourceIndex: 4, sourceId: 8, sourceName: '世界设定' },
      ] }],
    }]);
    expect(result.items[0]!.title).toContain("Multiple candidate");
    expect(result.items[0]!.details?.join('\n')).toContain("2 candidates");
    expect(result.items[0]!.details?.join('\n')).toContain("ID Does not match, name Matches");
  });

  it('retains each plugin and both sides of a regex collision through decoding', () => {
    const result = localPreviewDiagnosticOverlayViewModelSchemaV1.parse(overlay([{
      code: 'TAVERN_EXTENSION_VERSION_UNSUPPORTED', effect: 'blocking',
      subjects: [
        { kind: 'extension', id: 'plugin-a', version: '1.0.0', versionRange: '>=2.0.0' },
        { kind: 'extension', id: 'plugin-b', version: null, versionRange: '^3.0.0' },
      ],
    }, {
      code: 'TAVERN_EXTERNAL_REGEX_ID_CONFLICT', effect: 'warning',
      subjects: [{ kind: 'regex-conflict', id: 'same-id', characterNames: ['角色过滤'],
        externalName: '预设过滤', scope: 'preset' }],
    }]));
    const text = result.items.flatMap(({ details }) => details).join('\n');
    for (const value of ['plugin-a', '1.0.0', '>=2.0.0', 'plugin-b', '^3.0.0',
      'same-id', '角色过滤', '预设过滤', "Preset"]) expect(text).toContain(value);
  });

  it('shows ownership candidates, refusal reasons and omitted evidence', () => {
    const result = localPreviewDiagnosticOverlayViewModelSchemaV1.parse(overlay([{
      code: 'TAVERN_OWNERSHIP_AMBIGUOUS', effect: 'blocking', subjects: [{
        kind: 'ownership', omittedCandidateCount: 4,
        candidates: [{ worldbookName: '备份世界书', nameTruncated: true, bound: false,
          bindingCount: 2, ledgerCount: 1, validBindingCount: 1, validLedgerCount: 1,
          characterMatches: false, installationMatches: false, expectedNameMatches: null,
          reasons: ['binding-count', 'character-mismatch', 'installation-mismatch'] }],
      }],
    }]));
    const item = result.items[0]!;
    const text = item.details.join('\n');
    for (const fragment of ['备份世界书', "truncated", "Unbound", '2', "Character mismatch", "Installation ID mismatch"]) {
      expect(text).toContain(fragment);
    }
    expect(item.omittedDetailCount).toBe(4);
    expect(item.description).not.toContain('ownership');
  });

  it('does not blame a supported display name when bound installations conflict', () => {
    const result = overlay([{
      code: 'TAVERN_OWNERSHIP_AMBIGUOUS', effect: 'blocking', subjects: [{
        kind: 'ownership', omittedCandidateCount: 0,
        candidates: [{ worldbookName: '我的扩展备份', nameTruncated: false, bound: true,
          bindingCount: 1, ledgerCount: 1, validBindingCount: 1, validLedgerCount: 1,
          characterMatches: true, installationMatches: true, expectedNameMatches: false,
          reasons: ['multiple-candidates'] }],
      }],
    }]);
    const text = (result.items[0]?.details ?? []).join('\n');
    expect(text).toContain('我的扩展备份');
    expect(text).toContain("Bound");
    expect(text).toContain("Multiple worldbooks");
    expect(text).not.toContain("name mismatch");
  });

  it('bounds long and numerous evidence with explicit omission counts', () => {
    const result = localPreviewDiagnosticOverlayViewModelSchemaV1.parse(overlay([{
      code: 'TAVERN_EXTENSION_MISSING', effect: 'blocking',
      subjects: Array.from({ length: 100 }, (_, index) => ({
        kind: 'extension' as const, id: `${index}-${'x'.repeat(2000)}`,
        version: null, versionRange: '*',
      })),
    }]));
    const item = result.items[0]!;
    expect(item.details.length).toBeGreaterThan(0);
    expect(item.details.length).toBeLessThan(100);
    expect(item.omittedDetailCount + item.details.length).toBe(100);
    expect(item.details[0]).toContain("truncated");
  });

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
    '%s explains complete host recovery while remaining blocked', (code) => {
      const item = overlay([{ code, effect: 'blocking' }]).items[0]!;
      expect(item.severity).toBe('blocked');
      expect(item.description).toContain("complete backup");
      expect(item.description).toContain("additional binding");
      expect(item.description).toMatch(/read.*again/i);
      expect(item.description).not.toMatch(/reapply|apply again/iu);
    },
  );

  it('does not prescribe a host upgrade for an unverified version', () => {
    const item = overlay([{
      code: 'TAVERN_RUNTIME_VERSION_UNVERIFIED', effect: 'blocking',
    }]).items[0]!;
    expect(item.description).toContain("Tavern Helper");
    expect(item.description).toMatch(/read.*again/i);
    expect(item.description).not.toContain("Update SillyTavern");
  });
});
