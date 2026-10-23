import { describe, expect, it } from 'vitest';
import { translate, type Locale } from '@daoyuan/i18n/core';

import type { LocalPreviewActualDiagnosticV1 } from '@/modules/local-preview/domain/actual-state';
import {
  createLocalPreviewDiagnosticOverlayViewModelV1,
  localPreviewDiagnosticOverlayViewModelSchemaV1,
  type LocalPreviewDiagnosticDetailV1,
} from '@/modules/local-preview/view-model';

import { localPreviewDiagnosticDetailText } from './diagnostic-message-keys';
import { localPreviewGraphMessages } from './graph-messages';

function detailText(details: readonly LocalPreviewDiagnosticDetailV1[] | undefined, locale: Locale = 'en'): string {
  return (details ?? []).map((detail) => localPreviewDiagnosticDetailText(
    detail,
    (key, params) => translate(localPreviewGraphMessages, locale, key, params),
  )).join('\n');
}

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

describe('local preview diagnostic evidence', () => {
  it('uses first-line worldbook matching when presenting a located content change', () => {
    const result = overlay([{
      code: 'CARD_MANIFEST_ENTRY_CONTENT_MODIFIED', effect: 'warning',
      subjects: [{ ...locator, candidates: [
        { sourceIndex: 2, sourceId: 7, sourceName: '世界设定\r\n附加信息' },
      ] }],
    }]);
    const details = detailText(result.items[0]!.details);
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
    expect(item.titleVariant).toBe('id-name-mismatch');
    expect(detailText(item.details)).toContain('世界设定');
    expect(detailText(item.details)).toContain('改名后的设定');
    expect(detailText(item.details)).toContain("read position 3");
    expect(detailText(item.details)).toContain("ID Matches, name Does not match");
    expect(item.nodeIds).toEqual([]);
  });

  it('presents locator evidence in the active locale', () => {
    const result = overlay([{
      code: 'CARD_MANIFEST_ENTRY_LOCATOR_AMBIGUOUS', effect: 'warning', subjects: [locator],
    }]);
    const text = detailText(result.items[0]!.details, 'zh');
    expect(text).toContain('主世界书「世界设定」：预期 ID 7；1 个候选。');
    expect(text).toContain('读取位置第 3 项，名称「改名后的设定」，ID 7；ID 匹配、名称不匹配。');
  });

  it('distinguishes multiple candidates without declaring one safe to edit', () => {
    const result = overlay([{
      code: 'CARD_MANIFEST_ENTRY_LOCATOR_AMBIGUOUS', effect: 'warning',
      subjects: [{ ...locator, candidates: [
        ...locator.candidates,
        { sourceIndex: 4, sourceId: 8, sourceName: '世界设定' },
      ] }],
    }]);
    expect(result.items[0]!.titleVariant).toBe('multiple-candidates');
    expect(detailText(result.items[0]!.details)).toContain("2 candidates");
    expect(detailText(result.items[0]!.details)).toContain("ID Does not match, name Matches");
  });

  it.each(['en', 'zh'] as const)('names the rejected Tavern apply check and its entry in %s', (locale) => {
    const rejected = (reason: 'preserved-regex-id-mismatch' | 'package-body-state-unavailable') => (
      localPreviewDiagnosticOverlayViewModelSchemaV1.parse(createLocalPreviewDiagnosticOverlayViewModelV1({
        graph: { nodes: [], edges: [], unresolvedRelations: [] },
        verdict: {
          status: 'verdict',
          verdict: 'invalid',
          reason: null,
          diagnosticCodes: ['TAVERN_APPLY_PLAN_INVALID'],
        },
        checkDetails: { TAVERN_APPLY_PLAN_INVALID: [{
          kind: 'tavern-apply-rejection',
          reason,
          code: `WORKSHOP_TAVERN_APPLY_PLAN_${reason.toUpperCase().replaceAll('-', '_')}`,
          packageId: 'dlc:publisher.package',
          entryId: reason === 'preserved-regex-id-mismatch' ? 'entry_regex' : null,
        }] },
      })).items[0]!
    );
    const regex = rejected('preserved-regex-id-mismatch');
    expect(regex).toMatchObject({ code: 'TAVERN_APPLY_PLAN_INVALID', severity: 'blocked' });
    const regexText = detailText(regex.details, locale);
    for (const value of [
      'WORKSHOP_TAVERN_APPLY_PLAN_PRESERVED_REGEX_ID_MISMATCH',
      'dlc:publisher.package',
      'entry_regex',
      'Regex ID',
    ]) expect(regexText).toContain(value);
    const bodyText = detailText(rejected('package-body-state-unavailable').details, locale);
    expect(bodyText).toContain('WORKSHOP_TAVERN_APPLY_PLAN_PACKAGE_BODY_STATE_UNAVAILABLE');
    expect(bodyText).toContain('dlc:publisher.package');
    expect(bodyText).not.toContain('entry_regex');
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
    const text = detailText(result.items.flatMap(({ details }) => details));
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
    const text = detailText(item.details);
    for (const fragment of ['备份世界书', "truncated", "Unbound", '2', "Character mismatch", "Installation ID mismatch"]) {
      expect(text).toContain(fragment);
    }
    expect(item.omittedDetailCount).toBe(4);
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
    const text = detailText(result.items[0]?.details);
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
    expect(detailText(item.details.slice(0, 1))).toMatch(/x…: current version/u);
  });

});
