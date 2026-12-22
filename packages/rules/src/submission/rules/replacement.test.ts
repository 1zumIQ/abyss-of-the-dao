import { WORKSHOP_CONTENT_LIMITS } from '@daoyuan/domain/dymod/content-text';
import { testTextBody, testTextBaseHash } from '@daoyuan/domain/mod-content/testing/fixtures';
import { materializedAuthoringDraftDataSchema } from '@daoyuan/domain/mod-content/draft';
import {
  trustedCardManifestOfCore,
  trustedCatalogSnapshotDataSchemaV2,
  type TrustedCatalogSnapshotDataV2,
} from '@daoyuan/domain/resolution/contracts';
import {
  createValidScriptValidationDraft,
  createValidValidationDraft,
  createValidValidationDraftWithAssets,
  createValidValidationSnapshot,
  createValidationAssetSourcesForDraft,
  deepFreezeValidationInput,
  validationTestIds,
} from '@daoyuan/domain/submission/testing/validation-fixtures';
import type { ValidationSnapshotDataV3 } from '@daoyuan/domain/submission/validation-snapshot';
import { describe, expect, it } from 'vitest';

import { entryLocator } from '../findings';
import {
  analyzeSubmissionReplacements,
  createWorkshopReplacementOriginals,
  workshopReplacementOriginalRequests,
  type WorkshopReplacementOriginal,
  type WorkshopReplacementOriginalRequest,
  type WorkshopValidationRuleInput,
} from '../replacements';
import {
  archiveClosureRule,
  characterAuthoringRule,
  characterNameRule,
  relationsGraphRule,
  resourceReferencesRule,
  scriptCodeRule,
  submissionSchemaRule,
  tavernInstallabilityRule,
  unusedAssetsRule,
} from './index';
import { validationRuleFindingSchemaV1 } from '@daoyuan/rules/findings';
import { entryReplacementRule } from './replacement';

const coreId = 'daoyuan.core';
const ownerId = `mod:pub_v1_${'b'.repeat(32)}.characters`;
const coreWorldbookId = 'daoyuan.worldbook.snow';
const coreRegexId = 'daoyuan.regex.snow';
const coreScriptId = 'daoyuan.script.wiki';
const ownerCharacterId = 'entry_01890d57-02d8-7cc1-98a1-1234567890c1';
const ownerReplacementId = 'entry_01890d57-02d8-7cc1-98a1-1234567890c2';
const ownerLaterCharacterId = 'entry_01890d57-02d8-7cc1-98a1-1234567890c3';
const replacementIds = [
  'entry_01890d57-02d8-7cc1-98a1-1234567890d1',
  'entry_01890d57-02d8-7cc1-98a1-1234567890d2',
] as const;
const [firstId, secondId] = replacementIds;

type Patch = readonly Readonly<Record<string, unknown>>[];
type Target = Readonly<{ packageId: string; entryId: string }>;

const coreWorldbook = { packageId: coreId, entryId: coreWorldbookId };
const coreRegex = { packageId: coreId, entryId: coreRegexId };
const coreScript = { packageId: coreId, entryId: coreScriptId };
const ownerScript = { packageId: ownerId, entryId: 'entry_01890d57-02d8-7cc1-98a1-1234567890c4' };
const ownerCharacter = { packageId: ownerId, entryId: ownerCharacterId };

function addedContent(draft: ReturnType<typeof createValidValidationDraft>, entryId: string) {
  const entry = draft.entries[entryId];
  if (entry === undefined || entry.operation !== 'add') throw new TypeError('Expected a fixture addition');
  return structuredClone(entry.content) as Record<string, unknown>;
}

const worldbookOriginal = () => addedContent(createValidValidationDraft(), validationTestIds.entryId);
const characterOriginal = (injection?: Readonly<Record<string, boolean>>) => {
  const original = worldbookOriginal();
  return {
    ...original,
    displayName: 'Lin',
    worldbook: { ...original.worldbook as object, keys: ['Lin'] },
    ...(injection === undefined ? {} : { injection }),
  };
};
const scriptOriginal = () => addedContent(createValidScriptValidationDraft(), validationTestIds.scriptEntryId);
const regexOriginal = () => ({
  id: '123e4567-e89b-42d3-a456-426614174000',
  scriptName: 'Snow',
  disabled: false,
  runOnEdit: false,
  findRegex: 'snow',
  replaceString: '雪',
  trimStrings: [],
  placement: [2],
  substituteRegex: 0,
  minDepth: null,
  maxDepth: null,
  markdownOnly: false,
  promptOnly: false,
});

function ownerRelease(version: string, entries: readonly object[], availability = 'available') {
  return {
    contentVersion: 4,
    availability,
    version,
    artifactSha256: 'a'.repeat(64),
    blobIds: [],
    dependencies: { [coreId]: '^5.2.0' },
    conflicts: {},
    entries,
  };
}

/** Core 5.2.0 and 5.3.0 own three built-ins; the owner Mod adds a Character and patches the core. */
function replacementCatalog(): TrustedCatalogSnapshotDataV2 {
  const card = (coreVersion: string, hash: string) => trustedCardManifestOfCore({
    coreVersion,
    cardManifestHash: `sha256:${hash.repeat(64)}`,
    contentVersion: 4,
    entries: [
      { entryId: coreWorldbookId, kind: 'worldbook', defaultEnabled: true },
      { entryId: coreRegexId, kind: 'regex', defaultEnabled: true },
      { entryId: coreScriptId, kind: 'script', defaultEnabled: true },
    ],
  });
  const character = { entryId: ownerCharacterId, kind: 'character', operation: 'add', defaultEnabled: true };
  const replacement = { entryId: ownerReplacementId, kind: 'worldbook', operation: 'replace', target: coreWorldbook };
  return trustedCatalogSnapshotDataSchemaV2.parse({
    cardManifests: [card('5.2.0', 'c'), card('5.3.0', 'd')],
    packages: [{
      id: ownerId,
      type: 'mod',
      availability: 'available',
      releases: [
        ownerRelease('1.0.0', [character, replacement, { ...character, entryId: ownerScript.entryId, kind: 'script' }]),
        ownerRelease('1.1.0', [character, replacement, { ...character, entryId: ownerLaterCharacterId }]),
        ownerRelease('1.2.0', [character], 'yanked'),
      ],
    }],
  });
}

function replacement(type: string, target: Target, patch: Patch) {
  return { type, operation: 'replace', target, patch };
}

function snapshotWith(options: Readonly<{
  entries: Readonly<Record<string, unknown>>;
  dependencies?: Readonly<Record<string, string>>;
  additions?: boolean;
  draft?: ReturnType<typeof createValidValidationDraft>;
}>): ValidationSnapshotDataV3 {
  const draft = options.draft ?? createValidValidationDraft();
  const additions = options.additions ?? true;
  return createValidValidationSnapshot({
    draft: materializedAuthoringDraftDataSchema.parse({
      ...draft,
      dependencies: options.dependencies ?? { [coreId]: '^5.2.0', [ownerId]: '^1.0.0' },
      entries: { ...(additions ? draft.entries : {}), ...options.entries },
      ordering: { ...draft.ordering, worldbookOrder: additions ? draft.ordering.worldbookOrder : [] },
    }),
    catalog: replacementCatalog(),
  });
}

type OriginalTable = Readonly<Record<string, Readonly<{ kind: string; content: unknown }>>>;

/** Every original the tests use, by `packageId entryId@ownerVersion`. */
function originalTable(overrides: OriginalTable = {}): OriginalTable {
  const core = (version: string) => ({
    [`${coreId} ${coreWorldbookId}@${version}`]: { kind: 'worldbook', content: worldbookOriginal() },
    [`${coreId} ${coreRegexId}@${version}`]: { kind: 'regex', content: regexOriginal() },
    [`${coreId} ${coreScriptId}@${version}`]: { kind: 'script', content: scriptOriginal() },
  });
  return {
    ...core('5.2.0'),
    ...core('5.3.0'),
    [`${ownerId} ${ownerScript.entryId}@1.0.0`]: { kind: 'script', content: scriptOriginal() },
    [`${ownerId} ${ownerCharacterId}@1.0.0`]: { kind: 'character', content: characterOriginal() },
    [`${ownerId} ${ownerCharacterId}@1.1.0`]: { kind: 'character', content: characterOriginal() },
    ...overrides,
  };
}

function withOriginals(snapshot: ValidationSnapshotDataV3, table: OriginalTable = originalTable()): WorkshopValidationRuleInput {
  return {
    ...snapshot,
    replacementOriginals: createWorkshopReplacementOriginals(Object.entries(table).map(([key, original]) => {
      const [target, ownerVersion] = key.split('@') as [string, string];
      const [packageId, entryId] = target.split(' ') as [string, string];
      return [{ target: { packageId, entryId }, ownerVersion }, { ...original, ownerVersion } as WorkshopReplacementOriginal] as const;
    })),
  };
}

const describeSnow = { op: 'replace', path: '/worldbook/content', value: 'Snow melts.' };

async function codes(input: WorkshopValidationRuleInput) {
  return (await entryReplacementRule.evaluate(input)).map(({ code }) => code);
}

describe('entry replacement rule', () => {
  it('requires the reviewed version and exact body, then merges the authored lines for the frozen target', async () => {
    const original = worldbookOriginal();
    const table = originalTable({
      [`${coreId} ${coreWorldbookId}@5.3.0`]: {
        kind: 'worldbook',
        content: { ...original, worldbook: { ...original.worldbook as object, content: testTextBody } },
      },
    });
    const text = (diff: string, baseVersion = '5.3.0') => ({
      type: 'worldbook', operation: 'replace', target: coreWorldbook,
      textPatch: { baseVersion, baseHash: testTextBaseHash, diff },
    });
    const edit = '@@ -1 +1 @@\n-Ascension\n+Awakening\n';
    const wrongVersion = snapshotWith({ entries: { [firstId]: text(edit, '5.2.0') } });
    expect(await codes(withOriginals(wrongVersion, table))).toEqual(['replacement_text_base_mismatch']);
    const snapshot = snapshotWith({ entries: {
      [firstId]: text(edit),
      [secondId]: text('@@ -2 +2 @@\n-Survive three trials.\n+Survive nine trials.\n'),
    } });
    expect(await codes(withOriginals(snapshot, table))).toEqual([]);
  });

  it('evaluates a core replacement against the newest satisfying frozen core', async () => {
    const input = withOriginals(snapshotWith({
      entries: { [firstId]: replacement('worldbook', coreWorldbook, [describeSnow]) },
    }));

    expect(await entryReplacementRule.evaluate(input)).toEqual([]);
    const [analysis] = analyzeSubmissionReplacements(input).replacements;
    expect(analysis?.evaluation?.ownerVersion).toBe('5.3.0');
    expect(analysis?.evaluation?.content).toMatchObject({ worldbook: { content: 'Snow melts.' } });
  });

  it('reports the core version whose original the patch fails on, at the failing operation', async () => {
    const changed = { ...worldbookOriginal(), worldbook: { ...worldbookOriginal().worldbook as object, content: 'Thaw.' } };
    const input = withOriginals(snapshotWith({
      entries: {
        [firstId]: replacement('worldbook', coreWorldbook, [
          { op: 'test', path: '/worldbook/content', value: 'A quiet field of snow.' },
          describeSnow,
        ]),
      },
    }), originalTable({ [`${coreId} ${coreWorldbookId}@5.3.0`]: { kind: 'worldbook', content: changed } }));

    const findings = await entryReplacementRule.evaluate(input);
    expect(findings).toEqual([expect.objectContaining({
      code: 'replacement_patch_operation_failed',
      locator: entryLocator(firstId, '/patch/0'),
    })]);
    expect(findings[0]?.message).toContain('5.3.0');
    expect(findings[0]?.message).toContain('/worldbook/content');
  });

  it('rejects a replacement of its own package entry', async () => {
    const snapshot = snapshotWith({
      entries: {
        [firstId]: replacement('worldbook', { packageId: validationTestIds.packageId, entryId: validationTestIds.entryId }, [describeSnow]),
      },
    });

    expect(await entryReplacementRule.evaluate(withOriginals(snapshot))).toEqual([expect.objectContaining({
      code: 'replacement_self_target',
      locator: entryLocator(firstId, '/target/packageId'),
    })]);
    // The submission schema only backstops what the replacement rule reports.
    expect(await submissionSchemaRule.evaluate(snapshot)).toEqual([]);
  });

  it('requires a direct dependency on the target owner and reports it once', async () => {
    const snapshot = snapshotWith({
      dependencies: { [coreId]: '^5.2.0' },
      entries: { [firstId]: replacement('character', ownerCharacter, [describeSnow]) },
    });

    expect(await entryReplacementRule.evaluate(withOriginals(snapshot))).toEqual([expect.objectContaining({
      code: 'replacement_owner_dependency_missing',
      locator: entryLocator(firstId, '/target/packageId'),
    })]);
    expect(await submissionSchemaRule.evaluate(snapshot)).toEqual([]);
  });

  it('reports an owner range that no available trusted release satisfies', async () => {
    const snapshot = snapshotWith({
      dependencies: { [coreId]: '^5.2.0', [ownerId]: '^1.2.0' },
      entries: { [firstId]: replacement('character', ownerCharacter, [describeSnow]) },
    });

    // 1.2.0 is yanked, so nothing satisfies the range.
    expect(await codes(withOriginals(snapshot))).toEqual(['replacement_owner_unavailable']);
  });

  it('leaves an invalid owner range to the relation rules', async () => {
    const snapshot = snapshotWith({
      dependencies: { [coreId]: '^5.2.0', [ownerId]: 'not-semver' },
      entries: { [firstId]: replacement('character', ownerCharacter, [describeSnow]) },
    });

    expect(await codes(withOriginals(snapshot))).toEqual([]);
    expect((await relationsGraphRule.evaluate(snapshot)).map(({ code }) => code)).toEqual(['relation_range_invalid']);
  });

  it.each([
    ['a missing entry', 'character', { packageId: ownerId, entryId: 'entry_01890d57-02d8-7cc1-98a1-1234567890ff' }, 'replacement_target_missing'],
    ['an entry of another kind', 'worldbook', ownerCharacter, 'replacement_target_kind_mismatch'],
    ['another replacement', 'worldbook', { packageId: ownerId, entryId: ownerReplacementId }, 'replacement_target_is_replacement'],
  ] as const)('rejects a target that is %s', async (_, type, target, code) => {
    const input = withOriginals(snapshotWith({ entries: { [firstId]: replacement(type, target, [describeSnow]) } }));

    expect(await entryReplacementRule.evaluate(input)).toEqual([expect.objectContaining({
      code,
      locator: entryLocator(firstId, '/target/entryId'),
    })]);
  });

  it('checks a package target in the highest available release its range admits', async () => {
    const later = { packageId: ownerId, entryId: ownerLaterCharacterId };
    const entries = { [firstId]: replacement('character', later, [describeSnow]) };
    const table = originalTable({ [`${ownerId} ${ownerLaterCharacterId}@1.1.0`]: { kind: 'character', content: characterOriginal() } });

    // ^1.0.0 selects 1.1.0, which adds the entry; ~1.0.0 selects 1.0.0, which does not.
    expect(await codes(withOriginals(snapshotWith({ entries }), table))).toEqual([]);
    const pinned = snapshotWith({ entries, dependencies: { [coreId]: '^5.2.0', [ownerId]: '~1.0.0' } });
    const findings = await entryReplacementRule.evaluate(withOriginals(pinned, table));
    expect(findings).toEqual([expect.objectContaining({ code: 'replacement_target_missing' })]);
    expect(findings[0]?.message).toContain('1.0.0');
  });

  it('blocks a replacement whose original no caller supplied', async () => {
    const snapshot = snapshotWith({ entries: { [firstId]: replacement('worldbook', coreWorldbook, [describeSnow]) } });

    // Without the port every original is unavailable.
    expect(await entryReplacementRule.evaluate(snapshot)).toEqual([expect.objectContaining({
      code: 'replacement_original_unavailable',
      locator: entryLocator(firstId, '/target'),
    })]);
    const withdrawn: WorkshopValidationRuleInput = {
      ...snapshot,
      replacementOriginals: { get: () => ({ unavailable: 'the release was withdrawn' }) },
    };
    const [finding] = await entryReplacementRule.evaluate(withdrawn);
    expect(finding?.message).toContain('the release was withdrawn');
    expect(finding?.message).toContain(coreWorldbookId);
  });

  it('never substitutes a lower original when the review baseline is unavailable', async () => {
    const partial = Object.fromEntries(Object.entries(originalTable()).filter(([key]) => !key.endsWith('@5.3.0')));
    const input = withOriginals(snapshotWith({
      entries: { [firstId]: replacement('worldbook', coreWorldbook, [describeSnow]) },
    }), partial);
    expect(await codes(input)).toEqual(['replacement_original_unavailable']);
  });

  it.each([coreScript, ownerScript])('rejects unpinned script targets', async (target) => {
    const input = withOriginals(snapshotWith({
      entries: { [firstId]: replacement('script', target, [{ op: 'replace', path: '/info', value: 'Description' }]) },
    }));
    expect(await codes(input)).toEqual(['replacement_script_target_invalid']);
    expect(workshopReplacementOriginalRequests(input)).toEqual([]);
  });

  it('allows an unpinned script target when the patch replaces its full content', async () => {
    const input = withOriginals(snapshotWith({
      entries: {
        [firstId]: replacement('script', coreScript, [{ op: 'replace', path: '/content', value: scriptOriginal().content }]),
      },
    }));

    expect(await codes(input)).toEqual([]);
  });

  it.each([
    ['/worldbook/comment', 'Thaw'],
    ['/worldbook/id', 9],
    ['/displayName', 'Thaw'],
  ])('rejects a patch that changes the identifying field %s', async (path, value) => {
    const input = withOriginals(snapshotWith({
      entries: { [firstId]: replacement('worldbook', coreWorldbook, [{ op: 'replace', path, value }]) },
    }));

    expect(await entryReplacementRule.evaluate(input)).toEqual([
      expect.objectContaining({ code: 'replacement_identity_changed', locator: entryLocator(firstId, `/content${path}`) }),
    ]);
  });

  it('rejects a patched result that is not valid content of its kind', async () => {
    const input = withOriginals(snapshotWith({
      entries: {
        [firstId]: replacement('worldbook', coreWorldbook, [{ op: 'replace', path: '/worldbook/insertion_order', value: 'first' }]),
      },
    }));

    const findings = await entryReplacementRule.evaluate(input);
    expect(findings.length).toBeGreaterThan(0);
    expect(findings).toEqual(findings.map(() => expect.objectContaining({
      code: 'replacement_content_invalid',
      locator: entryLocator(firstId, '/content/worldbook/insertion_order'),
    })));
  });

  describe('replacements of one target', () => {
    it('merges independent changes to one target', async () => {
      const input = withOriginals(snapshotWith({
        entries: {
          [firstId]: replacement('worldbook', coreWorldbook, [describeSnow]),
          [secondId]: replacement('worldbook', coreWorldbook, [{ op: 'add', path: '/worldbook/keys/-', value: 'frost' }]),
        },
      }));

      expect(await codes(input)).toEqual([]);
    });

    it('reports two different values for one field with both replacements', async () => {
      const input = withOriginals(snapshotWith({
        entries: {
          [secondId]: replacement('worldbook', coreWorldbook, [describeSnow]),
          [firstId]: replacement('worldbook', coreWorldbook, [{ ...describeSnow, value: 'Snow deepens.' }]),
        },
      }));

      const findings = await entryReplacementRule.evaluate(input);
      expect(findings).toHaveLength(1);
      expect(findings[0]).toEqual(expect.objectContaining({
        code: 'replacement_conflict',
        locator: entryLocator(firstId, '/content/worldbook/content'),
        relatedLocators: [entryLocator(secondId, '/content/worldbook/content')],
      }));
      expect(findings[0]?.message).toContain('/worldbook/content');
    });

    it('locates every replacement of a wide conflict and names the first few', async () => {
      const ids = Array.from({ length: 40 }, (_, index) => (
        `entry_01890d57-02d8-7cc1-98a1-${(0xd000 + index).toString(16).padStart(12, '0')}`
      ));
      const input = withOriginals(snapshotWith({
        entries: Object.fromEntries(ids.map((id, index) => (
          [id, replacement('worldbook', coreWorldbook, [{ ...describeSnow, value: `Snow ${index}.` }])]
        ))),
      }));

      const [finding] = await entryReplacementRule.evaluate(input);
      expect(validationRuleFindingSchemaV1.parse(finding)).toEqual(finding);
      expect([finding?.locator, ...finding?.relatedLocators ?? []]).toHaveLength(40);
      expect(finding?.message).toContain(`${ids[0]}, ${ids[1]}, ${ids[2]} and 37 more`);
    });

    it('reports valid replacements whose combination is invalid', async () => {
      const input = withOriginals(snapshotWith({
        entries: {
          [firstId]: replacement('regex', coreRegex, [{ op: 'replace', path: '/minDepth', value: 5 }]),
          [secondId]: replacement('regex', coreRegex, [{ op: 'replace', path: '/maxDepth', value: 3 }]),
        },
      }));

      const findings = await entryReplacementRule.evaluate(input);
      expect(findings.map(({ code }) => code)).toEqual([
        'replacement_merged_content_invalid',
      ]);
      expect(findings[0]).toMatchObject({
        locator: entryLocator(firstId, '/content/maxDepth'),
        relatedLocators: [entryLocator(secondId, '/content/maxDepth')],
      });
    });

    it('does not merge replacements that already failed on their own', async () => {
      const input = withOriginals(snapshotWith({
        entries: {
          [firstId]: replacement('worldbook', coreWorldbook, [{ op: 'replace', path: '/worldbook/comment', value: 'Thaw' }]),
          [secondId]: replacement('worldbook', coreWorldbook, [describeSnow]),
        },
      }));

      expect(new Set(await codes(input))).toEqual(new Set(['replacement_identity_changed']));
    });
  });
});

describe('content rules on a patched result', () => {
  it('rejects a combined keyword trigger without keys even when each change is valid', async () => {
    const original = characterOriginal();
    const input = withOriginals(snapshotWith({
      entries: {
        [firstId]: replacement('character', ownerCharacter, [{ op: 'replace', path: '/worldbook/constant', value: false }]),
        [secondId]: replacement('character', ownerCharacter, [{ op: 'replace', path: '/worldbook/keys', value: [] }]),
      },
    }), originalTable({
      [`${ownerId} ${ownerCharacterId}@1.1.0`]: {
        kind: 'character',
        content: { ...original, worldbook: { ...original.worldbook, enabled: true, constant: true } },
      },
    }));
    expect(await characterAuthoringRule.evaluate(input)).toEqual([]);
    expect(await entryReplacementRule.evaluate(input)).toMatchObject([{
      code: 'replacement_merged_content_invalid',
      locator: entryLocator(firstId, '/content/worldbook/keys'),
      relatedLocators: [entryLocator(secondId, '/content/worldbook/keys')],
    }]);
  });

  it('judges the patched Character as the addition it produces, but never its identifying name', async () => {
    const input = withOriginals(snapshotWith({
      entries: {
        [firstId]: replacement('character', ownerCharacter, [{ op: 'replace', path: '/worldbook/content', value: ' ' }]),
      },
    }), originalTable({
      [`${ownerId} ${ownerCharacterId}@1.1.0`]: { kind: 'character', content: { ...characterOriginal(), displayName: 'Lin_Old' } },
    }));

    expect(await codes(input)).toEqual([]);
    expect(await characterAuthoringRule.evaluate(input)).toEqual([expect.objectContaining({
      code: 'character_body_required',
      locator: entryLocator(firstId, '/content/worldbook/content'),
    })]);
    expect(await characterNameRule.evaluate(input)).toEqual([]);
  });

  it('applies Tavern installability to the patched Worldbook', async () => {
    const keys = Array.from({ length: WORKSHOP_CONTENT_LIMITS.keywords + 1 }, (_, index) => `key-${index}`);
    const input = withOriginals(snapshotWith({
      entries: { [firstId]: replacement('worldbook', coreWorldbook, [{ op: 'replace', path: '/worldbook/keys', value: keys }]) },
    }));

    expect(await tavernInstallabilityRule.evaluate(input)).toEqual([expect.objectContaining({
      code: 'worldbook_primary_keywords_out_of_range',
      locator: entryLocator(firstId, '/content/worldbook/keys'),
    })]);
  });

  it('reviews a built-in script on a range when the patch fixes its entire code', async () => {
    const input = withOriginals(snapshotWith({
      entries: { [firstId]: replacement('script', coreScript, [{ op: 'replace', path: '/content', value: 'const x = 1;' }]) },
    }));
    expect(await codes(input)).toEqual([]);
  });

  it('reviews the patched script code', async () => {
    const code = 'import "https://example.com/helper.js";\nlet rounds = 0;';
    const input = withOriginals(snapshotWith({
      draft: createValidScriptValidationDraft(),
      dependencies: { [ownerId]: '1.0.0' },
      entries: { [firstId]: replacement('script', ownerScript, [{ op: 'replace', path: '/content', value: code }]) },
    }));

    expect(await scriptCodeRule.evaluate(input)).toEqual([expect.objectContaining({
      code: 'script_static_import_unsupported',
      locator: expect.objectContaining({ target: { kind: 'entry', entryId: firstId } }),
    })]);
  });
});

describe('runtime content and resources of replacements', () => {
  it('accepts a release of replacements alone as runtime content', async () => {
    const snapshot = withOriginals(snapshotWith({
      additions: false,
      entries: { [firstId]: replacement('worldbook', coreWorldbook, [describeSnow]) },
    }));

    expect(await archiveClosureRule.evaluate(snapshot)).toEqual([]);
    expect(await relationsGraphRule.evaluate(snapshot)).toEqual([]);
    expect(await entryReplacementRule.evaluate(snapshot)).toEqual([]);
  });

  it('closes each ordering over additions only', async () => {
    const snapshot = snapshotWith({ entries: { [firstId]: replacement('worldbook', coreWorldbook, [describeSnow]) } });
    expect(await archiveClosureRule.evaluate(snapshot)).toEqual([]);

    snapshot.draft.data.ordering.worldbookOrder = [validationTestIds.entryId, firstId];
    expect((await archiveClosureRule.evaluate(snapshot)).map(({ code }) => code)).toEqual(['worldbook_order_incomplete']);
  });

  function snapshotWithPatchImage() {
    const draft = createValidValidationDraftWithAssets(['assets/snow.webp'], '.hero { color: white; }');
    const [assetId] = Object.keys(draft.assets) as [string];
    const image = { op: 'add', path: '/images/-', value: { assetId, theme: 'Winter', tags: ['outdoor'] } };
    const snapshot = createValidValidationSnapshot({
      draft: materializedAuthoringDraftDataSchema.parse({
        ...draft,
        dependencies: { [coreId]: '^5.2.0' },
        entries: { ...draft.entries, [firstId]: replacement('worldbook', coreWorldbook, [describeSnow, image]) },
      }),
      catalog: replacementCatalog(),
      assetSources: createValidationAssetSourcesForDraft(draft),
    });
    return { draft, assetId, snapshot: withOriginals(snapshot) };
  }

  it('counts the images a patch names as used package assets', async () => {
    const { draft, snapshot } = snapshotWithPatchImage();
    const unused = createValidValidationSnapshot({ draft, assetSources: createValidationAssetSourcesForDraft(draft) });
    expect((await unusedAssetsRule.evaluate(unused)).map(({ code }) => code)).toEqual(['asset_unused']);

    expect(await unusedAssetsRule.evaluate(snapshot)).toEqual([]);
    expect(await resourceReferencesRule.evaluate(snapshot)).toEqual([]);
    expect(await entryReplacementRule.evaluate(snapshot)).toEqual([]);
  });

  it('reports a patch image whose package asset is missing at the patch value', async () => {
    const { assetId, snapshot } = snapshotWithPatchImage();
    // The Draft schema backstops it; a stored snapshot can still arrive without the asset.
    delete snapshot.draft.data.assets[assetId];

    expect(await resourceReferencesRule.evaluate(snapshot)).toEqual([expect.objectContaining({
      code: 'entry_image_asset_missing',
      locator: entryLocator(firstId, '/patch/1/value'),
    })]);
  });
});

describe('replacement original requests', () => {
  const key = ({ target, ownerVersion }: WorkshopReplacementOriginalRequest) => `${target.packageId} ${target.entryId}@${ownerVersion}`;

  it('lists exactly the originals the analysis asks for, deduplicated and ordered', () => {
    const snapshot = snapshotWith({
      entries: {
        [secondId]: replacement('worldbook', coreWorldbook, [describeSnow]),
        [firstId]: replacement('worldbook', coreWorldbook, [{ op: 'add', path: '/worldbook/keys/-', value: 'frost' }]),
        'entry_01890d57-02d8-7cc1-98a1-1234567890d3': replacement('regex', coreRegex, [{ op: 'replace', path: '/findRegex', value: 'ice' }]),
        'entry_01890d57-02d8-7cc1-98a1-1234567890d4': replacement('character', ownerCharacter, [describeSnow]),
        // Never evaluated: kind mismatch, replacement target and missing target.
        'entry_01890d57-02d8-7cc1-98a1-1234567890d5': replacement('worldbook', ownerCharacter, [describeSnow]),
        'entry_01890d57-02d8-7cc1-98a1-1234567890d6': replacement('worldbook', { packageId: ownerId, entryId: ownerReplacementId }, [describeSnow]),
        'entry_01890d57-02d8-7cc1-98a1-1234567890d7': replacement('worldbook', { packageId: coreId, entryId: 'daoyuan.worldbook.gone' }, [describeSnow]),
      },
    });
    const requests = workshopReplacementOriginalRequests(snapshot);
    expect(requests.map(key)).toEqual([
      `${coreId} ${coreRegexId}@5.3.0`,
      `${coreId} ${coreWorldbookId}@5.3.0`,
      `${ownerId} ${ownerCharacterId}@1.1.0`,
    ]);

    const asked: string[] = [];
    const table = originalTable();
    analyzeSubmissionReplacements({
      ...snapshot,
      replacementOriginals: {
        get(request) {
          asked.push(key(request));
          const original = table[key(request)];
          return original === undefined ? { unavailable: 'not held' } : { ...original, ownerVersion: request.ownerVersion } as WorkshopReplacementOriginal;
        },
      },
    });
    expect(new Set(asked)).toEqual(new Set(requests.map(key)));
  });

  it('requests nothing for a release without evaluable replacements', () => {
    expect(workshopReplacementOriginalRequests(createValidValidationSnapshot())).toEqual([]);
    expect(workshopReplacementOriginalRequests(snapshotWith({
      dependencies: { [coreId]: '^5.2.0' },
      entries: {
        [firstId]: replacement('character', ownerCharacter, [describeSnow]),
        [secondId]: replacement('worldbook', { packageId: validationTestIds.packageId, entryId: validationTestIds.entryId }, [describeSnow]),
      },
    }))).toEqual([]);
  });

  it('serves supplied originals by target and exact owner version, and nothing else', () => {
    const original = { kind: 'worldbook', ownerVersion: '5.3.0', content: worldbookOriginal() } as WorkshopReplacementOriginal;
    const originals = createWorkshopReplacementOriginals([[{ target: coreWorldbook, ownerVersion: '5.3.0' }, original]]);

    expect(originals.get({ target: { ...coreWorldbook }, ownerVersion: '5.3.0' })).toBe(original);
    expect(originals.get({ target: coreWorldbook, ownerVersion: '5.2.0' })).toEqual({ unavailable: 'not supplied' });
    expect(originals.get({ target: coreRegex, ownerVersion: '5.3.0' })).toEqual({ unavailable: 'not supplied' });
    expect(() => createWorkshopReplacementOriginals([
      [{ target: coreWorldbook, ownerVersion: '5.3.0' }, original],
      [{ target: coreWorldbook, ownerVersion: '5.3.0' }, original],
    ])).toThrow(TypeError);
  });

  it('shares one analysis between the rules reading a frozen input', () => {
    const input = deepFreezeValidationInput(withOriginals(snapshotWith({
      entries: { [firstId]: replacement('worldbook', coreWorldbook, [describeSnow]) },
    })));

    expect(analyzeSubmissionReplacements(input)).toBe(analyzeSubmissionReplacements(input));
  });
});
