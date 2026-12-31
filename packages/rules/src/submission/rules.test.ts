import { WORKSHOP_CONTENT_LIMITS } from '@daoyuan/domain/dymod/content-text';
import { describe, expect, it } from 'vitest';
import { OPENING_PARAGRAPH_MAX_LENGTH, OPENING_PRESET_MAX_BYTES, openingPresetContentSchema } from '@daoyuan/domain/opening/contracts';

import { WORKSHOP_DYMOD_COVER_ASSET_PATH } from '@daoyuan/domain/dymod/release-root-policy';
import { materializedAuthoringDraftDataSchema } from '@daoyuan/domain/mod-content/draft';

import { packageLocator, readmeLocator } from './findings';
import { analyzeSnapshotResourceReferences } from './resource-analysis';
import {
  archiveClosureRule,
  archivePayloadRule,
  packageIdentitySemverRule,
  relationsGraphRule,
  resourceReferencesRule,
  scriptCodeRule,
  submissionSchemaRule,
  tavernInstallabilityRule,
  unusedAssetsRule,
} from './rules';
import {
  createValidationAssetSourcesForDraft as assetSourcesForDraft,
  createValidScriptValidationDraft,
  createValidTrustedCatalog,
  createValidValidationDraft,
  createValidValidationDraftWithAssets as draftWithAssets,
  createValidValidationSnapshot,
  deepFreezeValidationInput as deepFreeze,
  privateAssetSource,
  validationTestIds,
  validationTestPrivateObjectId as privateObjectId,
} from '@daoyuan/domain/submission/testing/validation-fixtures';

describe('active Workshop validation rules', () => {
  it('rechecks corrected content without changing findings for a separate frozen snapshot', async () => {
    const snapshot = createValidValidationSnapshot();
    snapshot.draft.data.summary = '';
    const frozen = deepFreeze(structuredClone(snapshot));
    const findings = await submissionSchemaRule.evaluate(snapshot);
    expect(findings).toEqual([expect.objectContaining({
      code: 'submission_schema_invalid', locator: packageLocator('/summary'),
    })]);

    snapshot.draft.data.summary = 'Corrected summary';
    expect(await submissionSchemaRule.evaluate(snapshot)).toEqual([]);
    expect(await submissionSchemaRule.evaluate(frozen)).toEqual(findings);
  });

  it('preserves resource findings and assets across frozen rules without sharing separate snapshots', () => {
    const draft = draftWithAssets(['assets/snow.webp'], '.hero { background: url("./snow.webp"); }');
    draft.readme = '![Missing](./assets/missing.webp)';
    const snapshot = createValidValidationSnapshot({ draft, assetSources: assetSourcesForDraft(draft) });
    deepFreeze(snapshot);
    const expected = {
      findings: [expect.objectContaining({ code: 'resource_reference_dangling' })],
      referencedAssetIds: new Set(Object.keys(draft.assets)),
      // A dangling reference leaves the asset closure incomplete.
      complete: false,
    };

    expect(analyzeSnapshotResourceReferences(snapshot)).toEqual(expected);
    // A second rule reading the same frozen snapshot sees the same analysis.
    expect(analyzeSnapshotResourceReferences(snapshot)).toEqual(expected);

    const separatelyReadSnapshot = structuredClone(snapshot);
    separatelyReadSnapshot.draft.data.readme = '![Snow](./assets/snow.webp)';
    expect(analyzeSnapshotResourceReferences(deepFreeze(separatelyReadSnapshot))).toEqual({
      findings: [], referencedAssetIds: new Set(Object.keys(draft.assets)), complete: true,
    });
  });

  it('reports Markdown its parser cannot read as a finding on that text', async () => {
    const draft = createValidValidationDraft();
    // Quotes nested past the parser's stack; authors can save any README text.
    draft.readme = `${'>'.repeat(20_000)} [Snow](./assets/snow.webp)`;
    const findings = await resourceReferencesRule.evaluate(createValidValidationSnapshot({ draft }));

    expect(findings).toContainEqual(expect.objectContaining({ code: 'readme_parse_failed', locator: readmeLocator() }));
  });

  it('reanalyzes a mutable snapshot after its resource references change', () => {
    const draft = draftWithAssets(['assets/snow.webp'], '.hero { background: url("./snow.webp"); }');
    const snapshot = createValidValidationSnapshot({ draft, assetSources: assetSourcesForDraft(draft) });
    const before = analyzeSnapshotResourceReferences(snapshot);
    snapshot.draft.data.styles['assets/theme.css'] = '';
    snapshot.draft.data.readme = '![Missing](./assets/missing.webp)';

    const after = analyzeSnapshotResourceReferences(snapshot);
    expect(after.complete).toBe(false);
    expect(after.findings).toEqual([expect.objectContaining({ code: 'resource_reference_dangling' })]);
    expect([...after.referencedAssetIds]).toEqual([]);
    expect(before.findings).toEqual([]);
    expect([...before.referencedAssetIds]).toEqual(Object.keys(draft.assets));
  });

  it('reports a readable historical preset that exceeds the directory budget at its own locator', async () => {
    const preset = { displayName: '旧边界预设', scope: 'partial' as const, values: {
      protagonist: { appearance: '界'.repeat(OPENING_PARAGRAPH_MAX_LENGTH), identity: '界'.repeat(OPENING_PARAGRAPH_MAX_LENGTH) },
      opening: { kind: 'generated' as const, scene: '' },
    } };
    preset.values.opening.scene = 'x'.repeat(OPENING_PRESET_MAX_BYTES - Buffer.byteLength(JSON.stringify(preset), 'utf8'));
    const draft = createValidValidationDraft();
    const id = validationTestIds.entryId;
    draft.openingPresets = { [id]: openingPresetContentSchema.parse(preset) };
    draft.ordering.openingPresetOrder = [id];
    const snapshot = createValidValidationSnapshot({ draft });
    expect(await submissionSchemaRule.evaluate(snapshot)).toEqual([
      expect.objectContaining({ locator: { area: 'package', target: { kind: 'package' }, pointer: `/openingPresets/${id}` } }),
    ]);
  });

  it('normalizes and reports multiple strict submission schema issues', async () => {
    const draft = createValidValidationDraft();
    const entry = draft.entries[validationTestIds.entryId];
    if (entry?.type !== 'worldbook' || entry.operation !== 'add') throw new Error('Expected fixture entry');
    const snapshot = createValidValidationSnapshot({
      draft: {
        ...draft,
        displayName: '',
        summary: '',
        entries: {
          ...draft.entries,
          [validationTestIds.entryId]: {
            ...entry,
            content: {
              ...entry.content,
              worldbook: { ...entry.content.worldbook, insertion_order: 'invalid' },
            },
          },
        },
      },
    });

    const findings = await submissionSchemaRule.evaluate(snapshot);

    expect(findings.map(({ locator }) => (
      `${locator.area}:${'pointer' in locator ? (locator.pointer ?? '') : ''}`
    )))
      .toEqual(expect.arrayContaining([
        'package:/displayName',
        'package:/summary',
        'entries:/content/worldbook/insertion_order',
      ]));
  });

  it('requires canonical SemVer strictly above the frozen base release', async () => {
    const snapshot = createValidValidationSnapshot({
      baseRelease: {
        releaseId: '01890d57-02d8-7cc1-98a1-123456789ac0',
        version: '1.0.0',
      },
    });
    expect(await packageIdentitySemverRule.evaluate(snapshot)).toEqual([
      expect.objectContaining({ code: 'version_not_newer' }),
    ]);
  });

  it('locates script module loads at their entry code range without flagging look-alike text', async () => {
    const draft = createValidValidationDraft();
    const scriptEntryId = 'entry_01890d57-02d8-7cc1-98a1-123456789ad1';
    const scriptDraft = materializedAuthoringDraftDataSchema.parse({
      ...draft,
      entries: {
        ...draft.entries,
        [scriptEntryId]: {
          type: 'script',
          operation: 'add',
          content: {
            name: 'Round counter',
            enabled: false,
            content: [
              'const note = "import x from \'y\'";',
              'const api = { import: () => 1 };',
              'export * from "./elsewhere.js";',
            ].join('\n'),
            info: '',
            button: { enabled: true, buttons: [] },
            data: {},
            export_with: { data: true, button: true },
          },
        },
      },
      ordering: { ...draft.ordering, scriptOrder: [scriptEntryId] },
    });
    expect(await scriptCodeRule.evaluate(createValidValidationSnapshot({ draft: scriptDraft }))).toEqual([
      expect.objectContaining({
        code: 'script_reexport_unsupported',
        locator: {
          area: 'entries',
          target: { kind: 'entry', entryId: scriptEntryId },
          pointer: '/content/content',
          textRange: { start: { line: 3, column: 1 }, end: { line: 3, column: 32 } },
        },
      }),
    ]);
    expect(await scriptCodeRule.evaluate(createValidValidationSnapshot({ draft }))).toEqual([]);
  });

  it('accepts supported Tavern behavior and locates target bounds', async () => {
    const draft = createValidValidationDraft();
    const entry = draft.entries[validationTestIds.entryId];
    if (entry?.type !== 'worldbook' || entry.operation !== 'add') throw new Error('Expected fixture entry');
    const groupedDraft = materializedAuthoringDraftDataSchema.parse({
      ...draft,
      entries: {
        ...draft.entries,
        [validationTestIds.entryId]: {
          ...entry,
          content: {
            ...entry.content,
            worldbook: {
              ...entry.content.worldbook,
              extensions: {
                ...entry.content.worldbook.extensions,
                group: 'weighted-group',
                group_override: true,
                group_weight: 250,
                use_group_scoring: true,
                match_whole_words: true,
                match_scenario: true,
              },
            },
          },
        },
      },
    });
    expect(await tavernInstallabilityRule.evaluate(
      createValidValidationSnapshot({ draft: groupedDraft }),
    )).toEqual([]);

    const regexEntryId = 'entry_01890d57-02d8-7cc1-98a1-123456789ac1';
    const incompatibleDraft = materializedAuthoringDraftDataSchema.parse({
      ...groupedDraft,
      entries: {
        ...groupedDraft.entries,
        [validationTestIds.entryId]: {
          ...entry,
          content: {
            ...entry.content,
            worldbook: {
              ...entry.content.worldbook,
              extensions: {
                ...entry.content.worldbook.extensions,
                match_whole_words: true,
              },
              keys: Array.from({ length: WORKSHOP_CONTENT_LIMITS.keywords + 1 }, (_, index) => `key-${index}`),
            },
          },
        },
        [regexEntryId]: {
          type: 'regex',
          operation: 'add',
          content: {
            id: '123e4567-e89b-42d3-a456-426614174000',
            scriptName: '替换模式',
            disabled: false,
            runOnEdit: false,
            findRegex: 'x',
            trimStrings: Array.from(
              { length: WORKSHOP_CONTENT_LIMITS.keywords + 1 },
              (_, index) => `trim-${index}`,
            ),
            replaceString: 'y',
            placement: [2],
            substituteRegex: 2,
            minDepth: null,
            maxDepth: null,
            markdownOnly: false,
            promptOnly: false,
          },
        },
      },
      ordering: {
        ...groupedDraft.ordering,
        regexOrder: [regexEntryId],
      },
    });

    expect(await tavernInstallabilityRule.evaluate(
      createValidValidationSnapshot({ draft: incompatibleDraft }),
    )).toEqual(expect.arrayContaining([
      expect.objectContaining({
        code: 'worldbook_primary_keywords_out_of_range',
        locator: {
          area: 'entries',
          target: { kind: 'entry', entryId: validationTestIds.entryId },
          pointer: '/content/worldbook/keys',
        },
      }),
      expect.objectContaining({
        code: 'regex_trim_strings_out_of_range',
        locator: {
          area: 'entries',
          target: { kind: 'entry', entryId: regexEntryId },
          pointer: '/content/trimStrings',
        },
      }),
    ]));
  });

  it('validates relation syntax, overlap, self references and unknown targets together', async () => {
    const draft = createValidValidationDraft();
    const snapshot = createValidValidationSnapshot({
      draft: {
        ...draft,
        dependencies: {
          [validationTestIds.packageId]: '^1.0.0',
          unknown: 'not-semver',
        },
        conflicts: { unknown: '^1.0.0-beta.1' },
      },
    });

    const findings = await relationsGraphRule.evaluate(snapshot);

    expect(findings.map(({ code }) => code))
      .toEqual(expect.arrayContaining([
        'relation_self_reference',
        'relation_range_invalid',
        'relation_target_unknown',
        'relation_prerelease_forbidden',
        'relation_overlap',
      ]));
    expect(findings.find(({ code }) => code === 'relation_overlap')).toMatchObject({
      locator: { target: { relation: 'dependency', targetId: 'unknown' } },
      relatedLocators: [{ target: { relation: 'conflict', targetId: 'unknown' } }],
    });
  });

  it('runs the complete resolver and rejects a frozen catalog graph with no core closure', async () => {
    const orphanId = 'dlc:daoyuan.orphan';
    const catalog = createValidTrustedCatalog();
    const draft = createValidValidationDraft();
    const snapshot = createValidValidationSnapshot({
      draft: { ...draft, dependencies: { [orphanId]: '^1.0.0' } },
      catalog: {
        ...catalog,
        packages: [{
          availability: 'available',
          id: orphanId,
          type: 'dlc',
          releases: [{
            contentVersion: 1,
            availability: 'available',
            version: '1.0.0',
            artifactSha256: 'a'.repeat(64),
            blobIds: [],
            dependencies: { [orphanId]: '^1.0.0' },
            conflicts: {},
            entries: [],
          }],
        }],
      },
    });

    expect(await relationsGraphRule.evaluate(snapshot)).toEqual([
      expect.objectContaining({ code: 'dependency_graph_unresolvable' }),
    ]);
  });

  it('accepts safe external links and resolves entry Markdown, README and CSS images', async () => {
    const draft = draftWithAssets(
      ['assets/snow.webp'],
      '.hero { background: image-set("./snow.webp" 1x, SRC("./snow.webp") 2x); }',
    );
    const entry = draft.entries[validationTestIds.entryId];
    if (entry?.type !== 'worldbook' || entry.operation !== 'add') throw new Error('Expected fixture entry');
    const worldbookId = 'entry_01890d57-02d8-7cc1-98a1-123456789ac1';
    const snapshot = createValidValidationSnapshot({
      draft: materializedAuthoringDraftDataSchema.parse({
        ...draft,
        readme: '[Docs](https://example.com?q=safe)\n',
        entries: {
          [worldbookId]: {
            type: 'worldbook',
            operation: 'add',
            content: {
              displayName: 'Snow',
              worldbook: {
                ...entry.content.worldbook,
                content: '[Image docs](https://example.com/image)\n\n![Snow](./assets/snow.webp)',
              },
              images: [],
            },
          },
        },
        ordering: {
          ...draft.ordering,
          worldbookOrder: [worldbookId],
        },
      }),
      assetSources: assetSourcesForDraft(draft),
    });

    expect(await resourceReferencesRule.evaluate(snapshot)).toEqual([]);
    expect(await unusedAssetsRule.evaluate(snapshot)).toEqual([]);
  });

  it('allows raw HTML in entry Markdown', async () => {
    const draft = createValidValidationDraft();
    const entry = draft.entries[validationTestIds.entryId];
    if (entry?.type !== 'worldbook' || entry.operation !== 'add') throw new Error('Expected fixture entry');
    const snapshot = createValidValidationSnapshot({
      draft: {
        ...draft,
        entries: {
          ...draft.entries,
          [validationTestIds.entryId]: {
            ...entry,
            content: {
              ...entry.content,
              worldbook: {
                ...entry.content.worldbook,
                content: '<context data-origin="author">Snow falls.</context>',
              },
            },
          },
        },
      },
    });

    expect(await resourceReferencesRule.evaluate(snapshot)).toEqual([]);
  });

  it('blocks unsafe resources, README raw HTML, CSS @import and dangling references', async () => {
    const draft = draftWithAssets(
      ['assets/snow.webp'],
      [
        '@import "https://evil.example/theme.css";',
        '.a { background: url(https://evil.example/a.webp); }',
        '.b { background: u\\72l(https://evil.example/b.webp); }',
      ].join('\n'),
    );
    const entry = draft.entries[validationTestIds.entryId];
    if (entry?.type !== 'worldbook' || entry.operation !== 'add') throw new Error('Expected fixture entry');
    const snapshot = createValidValidationSnapshot({
      draft: {
        ...draft,
        readme: [
          '![]()',
          '![External](https://evil.example/a.webp)',
          '![Missing](./assets/missing.webp)',
          '<img src="https://evil.example/raw.webp">',
        ].join('\n\n'),
        entries: {
          ...draft.entries,
          [validationTestIds.entryId]: {
            ...entry,
            content: {
              ...entry.content,
              worldbook: {
                ...entry.content.worldbook,
                content: [
                  '![External](https://evil.example/entry.webp)',
                  '![Missing](./assets/entry-missing.webp)',
                  '<img src="./assets/snow.webp">',
                ].join('\n\n'),
              },
            },
          },
        },
      },
      assetSources: assetSourcesForDraft(draft),
    });

    const findings = await resourceReferencesRule.evaluate(snapshot);

    expect(findings.map(({ code }) => code)).toEqual(expect.arrayContaining([
      'resource_destination_empty',
      'external_image_not_allowed',
      'resource_reference_dangling',
      'readme_raw_html_forbidden',
      'css_parse_failed',
    ]));
    expect(findings.find(({ code, locator }) => (
      code === 'external_image_not_allowed' && locator.area === 'readme'
    ))?.locator)
      .toMatchObject({ area: 'readme', textRange: expect.any(Object) });
  });

  it('blocks CSS resource destinations hidden behind dynamic substitution', async () => {
    const draft = draftWithAssets(
      ['assets/snow.webp'],
      ':root { --image: none; } .hero { background: var(--image); }',
    );
    const snapshot = createValidValidationSnapshot({
      draft,
      assetSources: assetSourcesForDraft(draft),
    });

    expect(await resourceReferencesRule.evaluate(snapshot)).toEqual([
      expect.objectContaining({
        code: 'resource_destination_invalid',
        locator: expect.objectContaining({ area: 'styles' }),
      }),
    ]);
  });

  it('locates bounded-analysis truncation at the source that exceeded the limit', async () => {
    const css = Array.from(
      { length: 2_100 },
      (_, index) => `.image-${index}{background:url("https://evil.example/${index}.webp")}`,
    ).join('\n');
    const draft = draftWithAssets([], css);
    const snapshot = createValidValidationSnapshot({ draft });

    const findings = await resourceReferencesRule.evaluate(snapshot);

    expect(findings.find(({ code }) => code === 'resource_findings_truncated')?.locator)
      .toMatchObject({ area: 'styles', target: { kind: 'file', path: 'assets/theme.css' } });
  });

  it('rejects more than 1,024 referenced images and 1 GiB of distinct blobs', async () => {
    const paths = Array.from({ length: 1_025 }, (_, index) => `assets/image_${index + 1}.webp`);
    const css = paths.map((path) => `.i${path.length} { background: url("./${path.slice('assets/'.length)}"); }`)
      .join('\n');
    const draft = draftWithAssets(paths, css);
    const snapshot = createValidValidationSnapshot({
      draft,
      assetSources: assetSourcesForDraft(draft, 1_100_000),
    });

    const findings = await resourceReferencesRule.evaluate(snapshot);

    expect(findings.map(({ code }) => code)).toEqual(expect.arrayContaining([
      'resource_count_exceeded',
      'resource_bytes_exceeded',
    ]));
  });

  it('warns for unused assets', async () => {
    const draft = draftWithAssets(['assets/snow.webp'], '.hero { color: white; }');
    const snapshot = createValidValidationSnapshot({
      draft,
      assetSources: assetSourcesForDraft(draft),
    });

    expect(await unusedAssetsRule.evaluate(snapshot)).toEqual([
      expect.objectContaining({ code: 'asset_unused' }),
    ]);
  });

  it('retains the package cover without requiring a content reference', async () => {
    const draft = draftWithAssets([WORKSHOP_DYMOD_COVER_ASSET_PATH], '.hero { color: white; }');
    const snapshot = createValidValidationSnapshot({
      draft,
      assetSources: assetSourcesForDraft(draft),
    });

    expect(await unusedAssetsRule.evaluate(snapshot)).toEqual([]);
  });

  it('rejects duplicate Blob identities including the package cover root', async () => {
    const draft = draftWithAssets(
      [WORKSHOP_DYMOD_COVER_ASSET_PATH, 'assets/two.webp'],
      '.hero{background:url("./two.webp")}',
    );
    const ids = Object.keys(draft.assets);
    const duplicateHash = 'e'.repeat(64);
    const duplicatedDraft = materializedAuthoringDraftDataSchema.parse({
      ...draft,
      assets: Object.fromEntries(Object.entries(draft.assets).map(([id, asset], index) => [id, {
        ...asset,
        blobId: `sha256:${duplicateHash}`,
        source: {
          kind: 'draft_private',
          privateObjectId: privateObjectId(index + 1),
          blobId: `sha256:${duplicateHash}`,
        },
      }])),
    });
    const snapshot = createValidValidationSnapshot({
      draft: duplicatedDraft,
      assetSources: Object.fromEntries(ids.map((id, index) => [id, privateAssetSource({
        privateObjectId: privateObjectId(index + 1),
        sha256: duplicateHash,
      })])),
    });

    expect(await archiveClosureRule.evaluate(snapshot)).toEqual([
      expect.objectContaining({ code: 'asset_blob_duplicate' }),
    ]);
  });
});

describe('archive submission closure', () => {
  const { entryId, scriptEntryId } = validationTestIds;
  const finding = (code: string, message: string, pointer: string) => ({
    code,
    message,
    locator: packageLocator(pointer),
    relatedLocators: [],
  });
  const worldbookOrderIncomplete = finding(
    'worldbook_order_incomplete',
    'Worldbook order must be a complete duplicate-free entry permutation',
    '/ordering/worldbookOrder',
  );
  const scriptOrderIncomplete = finding(
    'script_order_incomplete',
    'Script order must be a complete duplicate-free entry permutation',
    '/ordering/scriptOrder',
  );

  it.each([
    ['mixed', createValidScriptValidationDraft],
    ['script-only', () => {
      const draft = createValidScriptValidationDraft();
      delete draft.entries[entryId];
      return { ...draft, ordering: { ...draft.ordering, worldbookOrder: [] } };
    }],
  ])('closes the scripts of a %s Draft against their own order', async (_, createDraft) => {
    expect(await archiveClosureRule.evaluate(createValidValidationSnapshot({ draft: createDraft() })))
      .toEqual([]);
  });

  it.each([
    ['missing', []],
    ['duplicated', [scriptEntryId, scriptEntryId]],
    ['foreign', [scriptEntryId, entryId]],
  ])('reports a %s script order in the script group only', async (_, scriptOrder) => {
    const snapshot = createValidValidationSnapshot({ draft: createValidScriptValidationDraft() });
    snapshot.draft.data.ordering.scriptOrder = scriptOrder;

    expect(await archiveClosureRule.evaluate(snapshot)).toEqual([scriptOrderIncomplete]);
  });

  it('reports each incomplete order group of a script-bearing Draft in signed order', async () => {
    const snapshot = createValidValidationSnapshot({ draft: createValidScriptValidationDraft() });
    snapshot.draft.data.ordering.worldbookOrder = [entryId, scriptEntryId];
    snapshot.draft.data.ordering.scriptOrder = [];

    expect(await archiveClosureRule.evaluate(snapshot)).toEqual([
      worldbookOrderIncomplete,
      scriptOrderIncomplete,
    ]);
  });

  // Exact scriptless output of `archive.submission-closure@2` before script order closure.
  it.each([
    ['the valid fixture', () => createValidValidationSnapshot(), []],
    ['a Worldbook entry missing from its order', () => {
      const snapshot = createValidValidationSnapshot();
      snapshot.draft.data.ordering.worldbookOrder = [];
      return snapshot;
    }, [worldbookOrderIncomplete]],
    ['every incomplete order and an empty archive', () => {
      const draft = draftWithAssets([], '.hero { color: white; }');
      const snapshot = createValidValidationSnapshot({ draft });
      snapshot.draft.data.entries = {};
      snapshot.draft.data.styles = {};
      snapshot.draft.data.ordering.regexOrder = [entryId];
      return snapshot;
    }, [
      worldbookOrderIncomplete,
      finding(
        'regex_order_incomplete',
        'Regex order must be a complete duplicate-free entry permutation',
        '/ordering/regexOrder',
      ),
      finding(
        'style_order_incomplete',
        'Style order must be a complete duplicate-free file permutation',
        '/ordering/styleOrder',
      ),
      finding(
        'archive_empty',
        'A submission archive must contain runtime content or an opening preset',
        '/entries',
      ),
    ]],
  ])('keeps the scriptless findings for %s', async (_, createSnapshot, expected) => {
    expect(await archiveClosureRule.evaluate(createSnapshot())).toEqual(expected);
  });
});


describe('archive payload rule', () => {
  // Several individually valid scripts can exhaust the aggregate payload budget.
  const scriptBody = 'x'.repeat(2_900_000);

  function snapshotWithScripts(count: number, extra: Readonly<{ readme?: string; css?: string }> = {}) {
    const base = createValidScriptValidationDraft();
    const script = base.entries[validationTestIds.scriptEntryId]!;
    const scriptIds = Array.from({ length: count }, (_, index) => (
      `entry_01890d57-02d8-7cc1-98a1-${(0xabc000 + index).toString(16).padStart(12, '0')}`
    ));
    const styles = extra.css === undefined ? {} : { 'assets/theme.css': extra.css };
    const draft = materializedAuthoringDraftDataSchema.parse({
      ...base,
      entries: {
        [validationTestIds.entryId]: base.entries[validationTestIds.entryId],
        ...Object.fromEntries(scriptIds.map((id) => [id, {
          ...script,
          content: { ...(script as { content: object }).content, content: scriptBody },
        }])),
      },
      ordering: { ...base.ordering, scriptOrder: scriptIds, styleOrder: Object.keys(styles) },
      readme: extra.readme ?? null,
      styles,
    });
    return createValidValidationSnapshot({ draft });
  }

  it('passes content inside the writer limits', async () => {
    expect(await archivePayloadRule.evaluate(createValidValidationSnapshot())).toEqual([]);
    expect(await archivePayloadRule.evaluate(snapshotWithScripts(5))).toEqual([]);
  });

  it('counts every kind of content toward the payload budget', async () => {
    const readme = `${'a'.repeat(99)}\n`.repeat(19_000);
    const css = `.hero { color: white; }\n${'/* pad */\n'.repeat(45_000)}`;

    expect(await archivePayloadRule.evaluate(snapshotWithScripts(5, { readme }))).toEqual([]);
    expect(await archivePayloadRule.evaluate(snapshotWithScripts(5, { readme, css }))).toEqual([
      {
        code: 'archive_payload_exceeded',
        message: 'Release content exceeds the archive size limits',
        locator: packageLocator('/entries'),
        relatedLocators: [],
      },
    ]);
  });
});

describe('opening preset submission rules', () => {
  it('accepts a pure data submission without inventing dependency or runtime entries', async () => {
    const base = createValidValidationDraft();
    const presetId = 'entry_01890d57-02d8-7cc1-98a1-123456789ad1';
    const draft = { ...base, dependencies: {}, entries: {}, openingPresets: { [presetId]: { displayName: '山中起步', scope: 'partial' as const, values: { protagonist: { identity: '山中人' } } } }, ordering: { worldbookOrder: [], regexOrder: [], styleOrder: [], openingPresetOrder: [presetId], scriptOrder: [] } };
    const snapshot = createValidValidationSnapshot({ draft });
    expect(await relationsGraphRule.evaluate(snapshot)).toEqual([]);
    expect(await submissionSchemaRule.evaluate(snapshot)).toEqual([]);
    expect(await archiveClosureRule.evaluate(snapshot)).toEqual([]);
  });
});
