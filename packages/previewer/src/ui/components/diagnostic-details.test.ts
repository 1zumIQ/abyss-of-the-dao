import { describe, expect, it } from 'vitest';
import { translate, type Locale } from '@daoyuan/i18n/core';
import { createDymodTestWorldbook } from '@daoyuan/domain/mod-content/testing/fixtures';

import type { LocalPreviewActualDiagnosticV1 } from '@daoyuan/previewer/domain/actual-state';
import type { LocalPreviewReplacementAnalysis } from '@daoyuan/previewer/domain/replacements';
import {
  createLocalPreviewDiagnosticOverlayViewModelV1,
  presentLocalPreviewReplacementDetails,
  presentLocalPreviewTavernApplyEvidence,
  presentLocalPreviewTavernApplyRejection,
  type LocalPreviewDiagnosticDetailV1,
} from '@daoyuan/previewer/view-model';
import { localPreviewDiagnosticOverlayViewModelSchemaV1 } from '@daoyuan/previewer/view-model/projection-schema';

import { plainDiagnosticEvidence } from '../../../testing/diagnostic-text';
import { localPreviewDiagnosticDetailEvidence } from './diagnostic-detail-text';
import { localPreviewMessages } from '@daoyuan/previewer/ui/messages';
import { localPreviewGraphMessages } from '@daoyuan/previewer/ui/graph-messages';

function detailText(
  details: readonly LocalPreviewDiagnosticDetailV1[] | undefined,
  locale: Locale = 'en',
  names: ReadonlyMap<string, string> = new Map(),
): string {
  return (details ?? []).map((detail) => plainDiagnosticEvidence(localPreviewDiagnosticDetailEvidence(
    detail,
    names,
    locale,
    (key, params) => translate(localPreviewGraphMessages, locale, key, params),
  ))).join('\n');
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
        checkDetails: { TAVERN_APPLY_PLAN_INVALID: { details: [{
          kind: 'tavern-apply-rejection',
          reason,
          code: `WORKSHOP_TAVERN_APPLY_PLAN_${reason.toUpperCase().replaceAll('-', '_')}`,
          packageId: 'dlc:publisher.package',
          entryId: reason === 'preserved-regex-id-mismatch' ? 'entry_regex' : null,
          entryTitle: reason === 'preserved-regex-id-mismatch' ? 'Sect Regex' : null,
        }], omittedDetailCount: 0 } },
      })).items[0]!
    );
    const regex = rejected('preserved-regex-id-mismatch');
    expect(regex).toMatchObject({ code: 'TAVERN_APPLY_PLAN_INVALID', severity: 'blocked' });
    const regexText = detailText(regex.details, locale);
    for (const value of [
      'package',
      'Sect Regex',
      localPreviewMessages[locale]['diagnostic.detail.tavernApplyReason.preserved-regex-id-mismatch'],
    ]) expect(regexText).toContain(value);
    // The extension by its own name, not its whole package ID; the code is in the copied report.
    for (const value of ['dlc:publisher.package', 'WORKSHOP_TAVERN_APPLY_PLAN']) expect(regexText).not.toContain(value);
    const bodyText = detailText(rejected('package-body-state-unavailable').details, locale);
    expect(bodyText.split('\n')[0]).toBe('package');
    expect(bodyText).not.toContain('dlc:publisher.package');
    expect(bodyText).not.toContain('WORKSHOP_TAVERN_APPLY_PLAN');
  });

  it.each(['en', 'zh'] as const)('shows the bounded comparison evidence beside the rejection in %s', (locale) => {
    const capture = { snapshotId: 'snapshot_0123456789', installation: null };
    const release = { packageId: 'dlc:publisher.package', version: '1.0.0', artifactSha256: null };
    const inventory = presentLocalPreviewTavernApplyEvidence({
      kind: 'entry-inventory',
      comparison: 'ledger-against-signed',
      release,
      capture,
      expectedCount: 2,
      observedCount: 2,
      missingEntryIds: [],
      omittedMissingCount: 0,
      unexpectedEntryIds: ['entry_a', 'entry_b', 'entry_c', 'entry_d', 'entry_e'],
      omittedUnexpectedCount: 3,
      duplicateEntryIds: [],
      omittedDuplicateCount: 0,
      kindMismatches: [{ entryId: 'entry_lore', expectedKind: 'worldbook', observedKind: 'regex' }],
      omittedKindMismatchCount: 0,
      orderDiffers: false,
    });
    const regex = presentLocalPreviewTavernApplyEvidence({
      kind: 'regex-identity',
      basis: 'ledger-recorded-regex-id',
      scope: 'character',
      release,
      entryId: 'entry_regex',
      capture,
      ledger: { status: 'recorded', version: '1.0.0', regexId: 'ledger-regex-a' },
      signedRegexId: 'signed-regex-a',
      ledgerAssignment: 'signed-id',
      candidates: [{ scope: 'character', position: 2, regexId: null, claims: [], omittedClaimCount: 0 }],
      omittedCandidateCount: 0,
      signedContent: null,
      standInRejection: null,
      recordedIdObservations: [],
      omittedRecordedIdObservationCount: 0,
    });
    const result = localPreviewDiagnosticOverlayViewModelSchemaV1.parse(createLocalPreviewDiagnosticOverlayViewModelV1({
      graph: { nodes: [], edges: [], unresolvedRelations: [] },
      verdict: { status: 'verdict', verdict: 'invalid', reason: null, diagnosticCodes: ['TAVERN_APPLY_PLAN_INVALID'] },
      checkDetails: { TAVERN_APPLY_PLAN_INVALID: { details: [
        presentLocalPreviewTavernApplyRejection({
          reason: 'installed-inventory-mismatch', packageId: 'dlc:publisher.package', entryId: null,
        }, null),
        ...inventory,
        ...regex,
      ], omittedDetailCount: 0 } },
    }));
    const text = detailText(result.items[0]!.details, locale);
    // Only the kind differs, and the entry is named rather than equal counts.
    const entries = translate(localPreviewGraphMessages, locale, 'diagnostic.detail.tavernApplyEvidence.kindEntry', {
      entryId: 'entry_lore',
      expected: localPreviewGraphMessages[locale]['diagnostic.detail.tavernApplyEvidence.entryKind.worldbook'],
      observed: localPreviewGraphMessages[locale]['diagnostic.detail.tavernApplyEvidence.entryKind.regex'],
    });
    expect(text).toContain(translate(localPreviewGraphMessages, locale, 'diagnostic.detail.tavernApplyEvidence.kind', { entries }));
    // At most four IDs per fact; the rest are counted, including those omitted upstream.
    expect(text).toContain('entry_d');
    expect(text).not.toContain('entry_e');
    expect(text).toContain(locale === 'en' ? 'and 4 more' : '另有 4 项');
    expect(text).toContain('ledger-regex-a');
    expect(text).toContain('signed-regex-a');
    expect(text).toContain(locale === 'en' ? 'Unreadable' : '无法读取');
  });

  it('retains both sides of a regex collision through decoding', () => {
    const result = localPreviewDiagnosticOverlayViewModelSchemaV1.parse(overlay([{
      code: 'TAVERN_EXTERNAL_REGEX_ID_CONFLICT', effect: 'warning',
      subjects: [{ kind: 'regex-conflict', id: 'same-id', characterNames: ['角色过滤'],
        externalName: '预设过滤', scope: 'preset' }],
    }]));
    const text = detailText(result.items.flatMap(({ details }) => details));
    for (const value of ['same-id', '角色过滤', '预设过滤', "Preset"]) expect(text).toContain(value);
  });

  it('marks the external name of an ID conflict the capture could not read', () => {
    const result = localPreviewDiagnosticOverlayViewModelSchemaV1.parse(overlay([{
      code: 'TAVERN_EXTERNAL_REGEX_ID_CONFLICT', effect: 'warning',
      subjects: [{ kind: 'regex-conflict', id: 'same-id', characterNames: ['角色过滤'],
        externalName: null, scope: 'global' }],
    }]));
    const details = result.items[0]!.details;

    expect(detailText(details)).toContain('Global Regex "Unreadable" use the same ID same-id');
    expect(detailText(details, 'zh')).toContain('「无法读取」');
  });

  it('names skipped third-party entries and keeps their overflow countable', () => {
    const result = localPreviewDiagnosticOverlayViewModelSchemaV1.parse(overlay([{
      code: 'TAVERN_THIRD_PARTY_ENTRIES_SKIPPED', effect: 'warning', subjects: [{
        kind: 'third-party-entries', omittedCount: 3,
        entries: [{ uid: 356, name: 'Yuzi 条目' }, { uid: null, name: null }],
      }],
    }]));
    const item = result.items[0]!;

    expect(detailText(item.details)).toContain('Third-party entry "Yuzi 条目": UID 356');
    expect(detailText(item.details, 'zh')).toContain('第三方条目「Yuzi 条目」：UID 356');
    expect(item.omittedDetailCount).toBe(3);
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
      code: 'TAVERN_EXTERNAL_REGEX_ID_CONFLICT', effect: 'warning',
      subjects: Array.from({ length: 100 }, (_, index) => ({
        kind: 'regex-conflict' as const, id: `${index}-${'x'.repeat(2000)}`,
        characterNames: ['角色过滤'], externalName: null, scope: 'global' as const,
      })),
    }]));
    const item = result.items[0]!;
    expect(item.details.length).toBeLessThan(100);
    expect(item.omittedDetailCount + item.details.length).toBe(100);
    expect(detailText(item.details.slice(0, 1))).toMatch(/x…/u);
  });

  it('counts the failing targets it does not list', () => {
    const contributor = { packageId: 'dlc:daoyuan.snow', version: '1.0.0', entryId: 'entry_patch' };
    const { REPLACEMENT_TARGET_INVALID: checked } = presentLocalPreviewReplacementDetails({
      targets: [],
      issues: Array.from({ length: 15 }, (_, index) => ({
        kind: 'target', reason: 'target-missing', declaration: contributor, ownerVersion: '1.0.0',
        target: { packageId: 'dlc:daoyuan.rain', entryId: `entry_${index}` },
      })),
    });
    const [item] = createLocalPreviewDiagnosticOverlayViewModelV1({
      graph: { nodes: [], edges: [], unresolvedRelations: [] },
      verdict: { status: 'verdict', verdict: 'invalid', reason: null, diagnosticCodes: ['REPLACEMENT_TARGET_INVALID'] },
      checkDetails: { REPLACEMENT_TARGET_INVALID: checked },
    }).items;
    expect(item?.details).toHaveLength(12);
    expect(item?.omittedDetailCount).toBe(3);
  });

  it('keeps a character whole where a long host value is cut', () => {
    const [item] = overlay([{
      code: 'TAVERN_EXTERNAL_REGEX_ID_CONFLICT', effect: 'warning',
      subjects: [{ kind: 'regex-conflict', id: 'same-id', characterNames: [`${'x'.repeat(158)}𠮷${'x'.repeat(10)}`], externalName: null, scope: 'global' }],
    }]).items;
    expect(item?.details[0]).toMatchObject({ characterName: `${'x'.repeat(158)}…` });
  });

  it('names an installed ineligible release and the card components it conflicts with', () => {
    const result = localPreviewDiagnosticOverlayViewModelSchemaV1.parse(overlay([{
      code: 'PACKAGE_RELEASE_INELIGIBLE', effect: 'blocking',
      subjects: [{
        kind: 'release-ineligible',
        packageId: 'mod:pub_v1_00000000000000000000000000000001.old_realms',
        version: '1.2.0',
        componentIds: ['daoyuan.realm.immortal'],
      }],
    }]));
    const text = detailText(result.items[0]!.details);
    expect(text).toContain('old_realms v1.2.0');
    expect(text).toContain('daoyuan.realm.immortal');
    expect(detailText(result.items[0]!.details, 'zh')).toContain('与角色卡组件 daoyuan.realm.immortal 冲突');
  });

  it('names a conflicting field, the target and every contributing declaration', () => {
    const contributors = [
      { packageId: 'mod:pub_v1_00000000000000000000000000000001.alpha', version: '1.0.0', entryId: 'entry_alpha_patch' },
      { packageId: 'mod:pub_v1_00000000000000000000000000000002.beta', version: '2.1.0', entryId: 'entry_beta_patch' },
    ];
    const analysis: LocalPreviewReplacementAnalysis = {
      targets: [{
        target: { packageId: 'daoyuan.core', entryId: 'daoyuan.worldbook.heroine' },
        kind: 'worldbook',
        ownerVersion: '5.6.0',
        declarations: contributors,
        status: 'conflict',
        content: null,
        conflicts: [{ pointer: '/worldbook/content', contributors }],
      }],
      issues: [{
        kind: 'target',
        reason: 'target-missing',
        declaration: contributors[0]!,
        target: { packageId: 'dlc:daoyuan.snow', entryId: 'entry_missing' },
        ownerVersion: '1.0.0',
      }],
    };
    const details = presentLocalPreviewReplacementDetails(analysis);
    const conflict = detailText(details.REPLACEMENT_CONFLICT?.details);
    expect(conflict).toContain('Entry daoyuan.worldbook.heroine of Core v5.6.0');
    expect(conflict).toContain('Field: /worldbook/content');
    expect(conflict).toContain('alpha v1.0.0 (entry_alpha_patch)');
    expect(conflict).toContain('beta v2.1.0 (entry_beta_patch)');
    // A package in the graph reads by its display name.
    expect(detailText(details.REPLACEMENT_CONFLICT?.details, 'en', new Map([[`package:${contributors[0]!.packageId}`, '青云宗扩展']])))
      .toContain('青云宗扩展 v1.0.0 (entry_alpha_patch), beta v2.1.0 (entry_beta_patch)');
    expect(detailText(details.REPLACEMENT_CONFLICT?.details, 'zh')).toContain('字段: /worldbook/content');
    const target = detailText(details.REPLACEMENT_TARGET_INVALID?.details);
    expect(target).toContain('Entry entry_missing of snow v1.0.0');
    expect(target).toContain('has no such entry');
    expect(details.REPLACEMENT_PATCH_INVALID).toBeUndefined();
  });

  it.each(['en', 'zh'] as const)('names the entry, version and rows injection cannot use in %s', (locale) => {
    const alpha = { packageId: 'mod:pub_v1_00000000000000000000000000000001.alpha', version: '1.0.0', entryId: 'entry_alpha_patch' };
    const entry = {
      kind: 'character-pool', coreVersion: '5.7.0', entryId: 'daoyuan.worldbook.玄天界关键人物',
      source: { title: '玄天界关键人物', uid: 36 },
    } as const;
    const text = (issue: LocalPreviewReplacementAnalysis['issues'][number], targets: LocalPreviewReplacementAnalysis['targets'] = []) => {
      const details = Object.values(presentLocalPreviewReplacementDetails({ targets, issues: [issue] })).flatMap(({ details: shown }) => shown);
      expect(details).toHaveLength(1);
      return detailText(details, locale);
    };
    const said = (key: keyof typeof localPreviewGraphMessages.en, params?: Record<string, string | number>) => (
      translate(localPreviewGraphMessages, locale, key, params)
    );
    const named = [entry.entryId, 'v5.7.0', entry.source.title, `UID: ${entry.source.uid}`];

    const retitled = text({ ...entry, reason: 'directory-binding', observedTitle: 'Renamed' });
    for (const part of [...named, `${said('diagnostic.fact.currentTitle')}: Renamed`]) {
      expect(retitled).toContain(part);
    }

    const rows = text({ ...entry, reason: 'directory', rows: [
      { name: '小D', lines: [] }, { name: '桃幽', lines: [46, 95] },
      ...Array.from({ length: 12 }, (_, index) => ({ name: `Name ${index}`, lines: [] })),
    ] }, [{
      target: { packageId: 'daoyuan.core', entryId: entry.entryId }, kind: 'character', ownerVersion: '5.7.0',
      declarations: [{ packageId: 'dlc:daoyuan.workshop_character_pool', version: '5.7.0', entryId: 'entry_pool' }, alpha],
      status: 'merged', content: { displayName: '桃幽', images: [], worldbook: createDymodTestWorldbook() }, changes: [],
    }]);
    for (const part of [
      ...named, '小D', 'Name 9', 'alpha v1.0.0',
      said('diagnostic.detail.replacement.repeatedRow', { name: '桃幽', lines: locale === 'en' ? '46, 95' : '46、95' }),
      said('diagnostic.detail.replacement.moreRows', { count: 2 }),
    ]) expect(rows).toContain(part);
    // Only another package's patch is worth removing.
    expect(rows).not.toContain('workshop_character_pool');
    expect(rows).not.toContain('Name 10');

    const controller = text({ ...entry, reason: 'template', source: { title: 'Controller', uid: 93 } });
    expect(controller).toContain(said('diagnostic.detail.replacement.controller'));
    expect(controller).toContain('UID: 93');

    const slot = text({
      kind: 'character-pool', reason: 'template', entryId: 'daoyuan.regex.玄天界低阶随机npc注入', coreVersion: '5.7.0', source: { title: 'Slot' },
    });
    expect(slot).toContain('Slot');
    expect(slot).toContain(said('diagnostic.detail.replacement.reason.template'));
  });

  it('names the authoring version by the text failure or owner conflict it concerns', () => {
    const contributor = { packageId: 'mod:pub_v1_00000000000000000000000000000001.alpha', version: '1.0.0', entryId: 'entry_alpha_patch' };
    const target = (entryId: string) => ({ packageId: 'daoyuan.core', entryId });
    const text = (reason: 'text-base-mismatch' | 'text-alignment-limit' | 'text-patch-invalid') => detailText(
      presentLocalPreviewReplacementDetails({ issues: [], targets: [{
        target: target('daoyuan.worldbook.heroine'), kind: 'worldbook', ownerVersion: '5.6.0', declarations: [contributor],
        status: 'invalid-patch', content: null,
        failures: [{ declaration: contributor, failure: { reason, pointer: '/worldbook/content', baseVersion: '5.1.0' } }],
      }] }).REPLACEMENT_PATCH_INVALID?.details,
    );
    expect(text('text-base-mismatch')).toContain(translate(localPreviewGraphMessages, 'en', 'diagnostic.detail.replacement.base', { version: 'v5.1.0' }));
    expect(text('text-alignment-limit')).toContain(translate(localPreviewGraphMessages, 'en', 'diagnostic.detail.replacement.alignmentLimit', { version: 'v5.1.0' }));
    expect(text('text-patch-invalid')).toContain(localPreviewGraphMessages.en['diagnostic.detail.replacement.reason.invalid-patch']);
    expect(text('text-patch-invalid')).not.toContain('5.1.0');
    const conflict = detailText(presentLocalPreviewReplacementDetails({ issues: [], targets: [{
      target: target('daoyuan.worldbook.heroine'), kind: 'worldbook', ownerVersion: '5.6.0', declarations: [contributor],
      status: 'conflict', content: null,
      conflicts: [{ pointer: '/worldbook/content', baseVersion: '5.1.0', line: 2, contributors: [contributor] }],
    }] }).REPLACEMENT_CONFLICT?.details);
    expect(conflict).toContain(translate(localPreviewGraphMessages, 'en', 'diagnostic.detail.replacement.upstream', { version: 'v5.1.0' }));
  });
});
