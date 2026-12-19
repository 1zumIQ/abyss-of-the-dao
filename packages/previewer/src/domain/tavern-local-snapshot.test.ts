import { emptyTavernSnapshot } from '../../testing/tavern-snapshot';
import { describe, expect, it } from 'vitest';
import {
  decodeWorkshopTavernSnapshotBytes,
  encodeWorkshopTavernSnapshotBytesV3,
  encodeWorkshopTavernSnapshotBytes,
  normalizeWorkshopTavernSnapshot,
} from '@daoyuan/domain/tavern';
import { WORKSHOP_TAVERN_READ_LIMITS } from '@daoyuan/domain/tavern/read-limits';
import { observeTavernHelperScriptTreesV1 } from '@daoyuan/domain/tavern/helper-script';

import { decodeLocalSnapshotBytes } from './local-snapshot';
import {
  createLocalSnapshotFromVerifiedWorkshopTavern,
  createLocalSnapshotFromWorkshopTavern,
} from './tavern-local-snapshot';

const regexId = '123e4567-e89b-42d3-a456-426614174000';

function snapshot() {
  return {
    ...emptyTavernSnapshot(),
    snapshotId: 'snapshot_0123456789',
    cardName: '桃幽',
    worldbookEntries: [{
      sourceId: 'source_0123456789',
      source: 'managed-additional' as const,
      managed: null,
      entry: {
        uid: 7,
        name: 'Managed marker',
        enabled: true,
        strategy: {
          type: 'selective' as const,
          keys: ['雪'],
          keysSecondary: { logic: 'and_all' as const, keys: ['冬'] },
          scanDepth: 4,
        },
        position: {
          type: 'after_character_definition' as const,
          role: 'system' as const,
          depth: 0,
          order: 12,
        },
        content: 'private local body',
        probability: 100,
        recursion: {
          preventIncoming: false,
          preventOutgoing: true,
          delayUntil: null,
        },
        effect: { sticky: null, cooldown: null, delay: null },
        outletName: '剧情出口',
        group: '欧阳灵',
        groupOverride: true,
        groupWeight: 250,
        useGroupScoring: true,
        matchWholeWords: true,
        caseSensitive: false,
        automationId: 'automation-1',
        matchPersonaDescription: true,
        matchCharacterDescription: true,
        matchCharacterPersonality: true,
        matchCharacterDepthPrompt: true,
        matchScenario: true,
        matchCreatorNotes: true,
        triggers: ['normal', 'continue'] as const,
        ignoreBudget: true,
      },
    }],
    regexes: [{
      sourceId: 'regex-source_0123456789',
      managed: null,
      regex: {
        id: regexId,
        scriptName: 'Managed Regex marker',
        enabled: false,
        findRegex: 'snow',
        replaceString: 'winter',
        trimStrings: [],
        source: {
          userInput: true,
          aiOutput: false,
          slashCommand: false,
          worldInfo: true,
          reasoning: false,
        },
        destination: { display: true, prompt: true },
        runOnEdit: false,
        substituteRegex: 2,
        minDepth: null,
        maxDepth: null,
      },
    }],
    environment: {
      runtime: {
        sillyTavernVersion: '1.18.0',
        tavernHelperVersion: '4.8.19',
      },
      extensions: [{
        id: 'JS-Slash-Runner',
        versionRange: '>=4.8.14',
        installed: true,
        enabled: true,
        type: 'local' as const,
        version: '4.8.19',
      }],
      regexExecution: {
        extensionEnabled: true,
        characterAllowed: true,
        activePreset: {
          apiId: 'openai',
          name: 'Workshop preset',
          allowed: false,
        },
      },
    },
  };
}

describe('Workshop Tavern local snapshot projection', () => {
  it('records the actual historical transfer bytes after canonical decoding', () => {
    const bytes = encodeWorkshopTavernSnapshotBytesV3(snapshot());
    const local = createLocalSnapshotFromVerifiedWorkshopTavern(
      decodeWorkshopTavernSnapshotBytes(bytes),
      bytes.byteLength,
    );

    expect(local.resourceUsage).toEqual({
      utf8Bytes: bytes.byteLength,
      worldbookEntries: 1,
      regexEntries: 1,
      scriptEntries: 0,
      localEntries: 2,
    });
  });

  it('projects a rich 3,500-entry snapshot without applying arbitrary JSON node limits', () => {
    const input = snapshot();
    const template = input.worldbookEntries[0]!;
    input.worldbookEntries = Array.from({ length: 3_500 }, (_, index) => ({
      ...template,
      sourceId: `source_rich_${index}`,
      entry: { ...template.entry, uid: index },
    }));

    const local = createLocalSnapshotFromWorkshopTavern(input);

    expect(local.projection.worldbooks).toHaveLength(3_500);
    expect(local.projection.worldbooks[3_499]?.locator?.sourceId).toBe(3_499);
    expect(local.resourceUsage).toEqual({
      // The current encoding of the normalized snapshot.
      utf8Bytes: encodeWorkshopTavernSnapshotBytes(normalizeWorkshopTavernSnapshot(input)).byteLength,
      worldbookEntries: 3_500,
      regexEntries: 1,
      scriptEntries: 0,
      localEntries: 3_501,
    });
  });

  it('accepts a snapshot above the former 64 MiB ceiling through the unknown snapshot entry', () => {
    const input = snapshot();
    const template = input.worldbookEntries[0]!;
    input.worldbookEntries = Array.from({ length: 24 }, (_, index) => ({
      ...template,
      sourceId: `source_large_${index}`,
      entry: { ...template.entry, uid: index, content: '中'.repeat(1_024 * 1_024) },
    }));

    const local = createLocalSnapshotFromWorkshopTavern(input);

    expect(local.resourceUsage.utf8Bytes).toBeGreaterThan(64 * 1_024 * 1_024);
    expect(local.projection.worldbooks).toHaveLength(24);
    expect(local.projection.worldbooks[23]?.contentIdentity.value).toMatchObject({
      content: { content: '中'.repeat(1_024 * 1_024) },
    });
  });

  it('rejects an unknown snapshot whose canonical bytes exceed the Tavern budget', () => {
    const input = snapshot();
    const template = input.worldbookEntries[0]!;
    const content = '中'.repeat(1_024 * 1_024);
    const entries = Math.floor(WORKSHOP_TAVERN_READ_LIMITS.snapshotBytes / new TextEncoder().encode(content).byteLength) + 1;
    input.worldbookEntries = Array.from({ length: entries }, (_, index) => ({
      ...template,
      sourceId: `source_oversized_${index}`,
      entry: { ...template.entry, uid: index, content },
    }));

    expect(() => createLocalSnapshotFromWorkshopTavern(input)).toThrowError(
      expect.objectContaining({ resource: 'snapshotBytes', limit: WORKSHOP_TAVERN_READ_LIMITS.snapshotBytes }),
    );
  });

  it('validates the current text and combined-entry limits on unknown snapshots', () => {
    const input = snapshot();
    const template = input.worldbookEntries[0]!;
    template.entry.content = 'x'.repeat(4 * 1_024 * 1_024);
    const local = createLocalSnapshotFromWorkshopTavern(input);
    expect(local.projection.worldbooks[0]?.contentIdentity.value).toMatchObject({
      content: { content: template.entry.content },
    });

    template.entry.content = 'body';
    input.worldbookEntries = Array.from({ length: 16_384 }, (_, index) => ({
      ...template,
      sourceId: `source_aggregate_${index}`,
      entry: { ...template.entry, uid: index },
    }));
    expect(() => createLocalSnapshotFromWorkshopTavern(input)).toThrow();
  });

  it('keeps every current observable field in identity and compatibility content', () => {
    const local = createLocalSnapshotFromWorkshopTavern(snapshot());

    expect(local).toMatchObject({
      format: 'workshop-tavern-snapshot',
      coverage: {
        globalRegexes: true,
        presetRegexes: true,
        runtime: true,
        extensions: true,
        regexExecution: true,
      },
      projection: {
        cardName: '桃幽',
        worldbooks: [{
          locator: { sourceId: 7, sourceName: 'Managed marker' },
          enabled: true,
          contentIdentity: {
            kind: 'tavern-observable',
            value: {
              kind: 'worldbook',
              content: {
                probability: 100,
                group: '欧阳灵',
                outletName: '剧情出口',
                matchScenario: true,
              },
            },
          },
        }],
        regexes: [{
          locator: { sourceId: regexId },
          enabled: false,
          effectiveEnabled: false,
          contentIdentity: {
            kind: 'tavern-observable',
            value: {
              kind: 'regex',
              content: {
                destination: { display: true, prompt: true },
                substituteRegex: 2,
              },
            },
          },
        }],
      },
    });
    expect(local.environment.extensions[0]).toMatchObject({
      id: 'JS-Slash-Runner',
      version: '4.8.19',
    });
    expect(local.environment.extensions[0]).not.toHaveProperty('upToDate');
    expect(local.tavern?.regexSources).toEqual([{
      sourceId: 'regex-source_0123456789',
      managed: null,
    }]);
    expect(JSON.stringify(local.raw)).not.toContain('snapshot_0123456789');
    expect(JSON.stringify(local.raw)).not.toContain('source_0123456789');
    expect(local.raw).toMatchObject({
      data: {
        character_book: {
          entries: [{
            extensions: {
              group: '欧阳灵',
              outlet_name: '剧情出口',
              match_scenario: true,
            },
          }],
        },
        extensions: {
          regex_scripts: [{ substituteRegex: 2 }],
        },
      },
    });
  });

  it('reads a historical component selection as nothing and keeps every native switch', () => {
    const historical = {
      ...snapshot(),
      componentSelection: {
        kind: 'component-selection' as const,
        installationId: '123e4567-e89b-42d3-a456-426614174000',
        revision: 1,
        planHash: 'a'.repeat(64),
        coreVersion: '5.2.0',
        cardManifestHash: `sha256:${'b'.repeat(64)}`,
        selectedComponentIds: ['daoyuan.regex.legacy_character_injection'],
      },
    };

    const local = createLocalSnapshotFromWorkshopTavern(historical);

    expect(local.tavern).not.toHaveProperty('componentSelection');
    expect(local.projection.regexes.map(({ enabled }) => enabled)).toEqual([false]);
    expect(local.projection.worldbooks.map(({ enabled }) => enabled)).toEqual([true]);
  });

  it('keeps the in-place replacements a captured Ledger records', () => {
    const installation = {
      installationId: '123e4567-e89b-42d3-a456-426614174000',
      revision: 2,
      registry: { trustDomain: 'preview' as const, generation: '1', indexSha256: 'a'.repeat(64) },
      planHash: 'a'.repeat(64),
      packages: [{
        packageId: 'dlc:daoyuan.workshop_character_pool',
        displayName: 'Character pool',
        installationOwnership: 'automatic' as const,
        version: '5.2.0',
        artifactSha256: 'b'.repeat(64),
        releaseDocumentSha256: 'c'.repeat(64),
        entries: [],
      }],
      replacements: [{
        target: { packageId: 'daoyuan.core', entryId: 'daoyuan.regex.status_bar' },
        kind: 'regex' as const,
        ownerVersion: '5.2.0',
        declarations: [{
          packageId: 'dlc:daoyuan.workshop_character_pool',
          version: '5.2.0',
          entryId: 'entry_019ac375-2a81-7c02-9019-7ed13a459270',
        }],
      }],
    };
    const local = createLocalSnapshotFromWorkshopTavern({
      ...normalizeWorkshopTavernSnapshot(snapshot()),
      installation,
    });

    expect(local.tavern?.installation).toEqual(installation);
  });

  it('keeps raw Regex switches while deriving every effective scope', () => {
    const baseline = snapshot();
    const regex = { ...baseline.regexes[0]!.regex, enabled: true };
    const input = {
      ...baseline,
      regexes: [{ ...baseline.regexes[0]!, regex }],
      environment: {
        ...baseline.environment,
        regexExecution: {
          ...baseline.environment.regexExecution,
          characterAllowed: false,
        },
      },
      externalRegexes: [
        {
          scope: 'global' as const,
          regex: { ...regex, id: 'global-regex' },
        },
        {
          scope: 'preset' as const,
          regex: { ...regex, id: 'preset-regex' },
        },
      ],
    };

    const local = createLocalSnapshotFromWorkshopTavern(input);

    expect(local.projection.regexes[0]).toMatchObject({
      enabled: true,
      effectiveEnabled: false,
    });
    expect(local.externalRegexes).toMatchObject([
      { scope: 'global', id: 'global-regex', effectiveEnabled: true },
      { scope: 'preset', id: 'preset-regex', effectiveEnabled: false },
    ]);
  });

  it('places unusable global Regex among the usable ones in host order', () => {
    const baseline = normalizeWorkshopTavernSnapshot(snapshot());
    const regex = { ...baseline.regexes[0]!.regex, enabled: true };
    const unusableItems = [
      { scope: 'globalRegexes' as const, position: 2, id: 'unusable', name: null, enabled: false },
    ];
    const local = createLocalSnapshotFromWorkshopTavern({
      ...baseline,
      coverage: { ...baseline.coverage, globalRegexes: true },
      externalRegexes: [
        { scope: 'global', regex: { ...regex, id: 'first', findRegex: 'PRIVATE_BODY' } },
        { scope: 'global', regex: { ...regex, id: 'third' } },
      ],
      unusableItems,
    });

    expect(local.externalRegexes).toEqual([
      { scope: 'global', position: 1, id: 'first', name: regex.scriptName, effectiveEnabled: true },
      { scope: 'global', position: 2, id: 'unusable', name: null, effectiveEnabled: false },
      { scope: 'global', position: 3, id: 'third', name: regex.scriptName, effectiveEnabled: true },
    ]);
    expect(local.tavern?.unusableItems).toEqual(unusableItems);
    // Only what an ID conflict needs leaves the snapshot.
    expect(JSON.stringify(local.externalRegexes)).not.toContain('PRIVATE_BODY');
  });

  it('keeps every Regex execution result unknown when its gate is unavailable', () => {
    const baseline = snapshot();
    const regex = { ...baseline.regexes[0]!.regex, enabled: true };
    const local = createLocalSnapshotFromWorkshopTavern({
      ...baseline,
      coverage: { ...baseline.coverage, regexExecution: false },
      regexes: [{ ...baseline.regexes[0]!, regex }],
      environment: { ...baseline.environment, regexExecution: null },
      externalRegexes: [{
        scope: 'global',
        regex: { ...regex, id: 'global-regex' },
      }],
    });

    expect(local.projection.regexes[0]).toMatchObject({
      enabled: true,
      effectiveEnabled: null,
    });
    expect(local.externalRegexes).toEqual([{
      scope: 'global',
      position: 1,
      id: 'global-regex',
      name: regex.scriptName,
      effectiveEnabled: null,
    }]);
  });

  it('preserves safe controller diagnostics outside the compatibility body', () => {
    const local = createLocalSnapshotFromWorkshopTavern({
      ...snapshot(),
      diagnostics: [{ code: 'ownership-ambiguous' as const }],
    });

    expect(local.tavern?.diagnostics).toEqual([{
      code: 'ownership-ambiguous',
    }]);
    expect(JSON.stringify(local.raw)).not.toContain('ownership-ambiguous');
  });

  it('fails closed on arbitrary snapshot fields', () => {
    expect(() => createLocalSnapshotFromWorkshopTavern({
      ...snapshot(),
      characterId: 'private-character-id',
    })).toThrow();
  });
});

describe('Tavern Helper scripts in local snapshots', () => {
  const statusId = '7c0e4a9b-3d2f-4e1a-8b6c-5d4e3f2a1b0c';
  const toolId = '7c0e4a9b-3d2f-4e1a-8b6c-5d4e3f2a1b0d';
  /** One stored collection: Helper defaults, coercion, a folder and an unknown field. */
  const storedCollection = [
    {
      type: 'script',
      id: statusId,
      name: 'Status panel',
      enabled: true,
      content: 'globalThis.status = 1;',
      button: { buttons: [{ name: 7, visible: true }] },
      data: { round: 3 },
      unknown_future_field: true,
    },
    {
      type: 'folder',
      id: 'folder-tools',
      name: 'Tools',
      scripts: [{ type: 'script', id: 'nested-tool', name: 'Nested tool' }],
    },
    { type: 'script', id: toolId, name: 'Disabled tool', data: 'not an object' },
  ];

  function cardFile(tavernHelper: unknown) {
    return new TextEncoder().encode(JSON.stringify({
      data: {
        name: '桃幽',
        character_book: { entries: [] },
        extensions: { regex_scripts: [], tavern_helper: tavernHelper },
      },
    }));
  }

  /** What Tavern Runtime captures from the same stored collection. */
  function capturedScripts() {
    const trees = observeTavernHelperScriptTreesV1(storedCollection);
    if (trees === null) throw new TypeError('Expected a readable fixture collection');
    return trees.flatMap((item, index) => (item.kind === 'script'
      ? [{ sourceId: `script-source_${index}`, managed: null, script: item.script }]
      : []));
  }

  function tavernCapture(characterEnabled: boolean) {
    const base = snapshot();
    return createLocalSnapshotFromWorkshopTavern({
      ...base,
      scripts: capturedScripts(),
      unusableItems: [],
      coverage: { ...base.coverage, characterScripts: true, scriptExecution: true },
      environment: { ...base.environment, scriptExecution: { characterEnabled } },
    });
  }

  it('projects one stored collection identically from a card file and a Tavern capture', () => {
    const file = decodeLocalSnapshotBytes(cardFile({ scripts: storedCollection, variables: {} }));
    const tavern = tavernCapture(true);
    const withoutHostGate = (local: typeof file) => local.projection.scripts.map(
      ({ effectiveEnabled: _effectiveEnabled, ...script }) => script,
    );

    expect(withoutHostGate(file)).toEqual(withoutHostGate(tavern));
    expect(file.projection.scripts.map(({ locator, enabled, contentIdentity }) => ({
      locator,
      enabled,
      button: contentIdentity.value.button,
      data: contentIdentity.value.data,
    }))).toEqual([{
      locator: { sourceId: statusId, sourceName: 'Status panel' },
      enabled: true,
      button: { enabled: true, buttons: [{ name: '7', visible: true }] },
      data: { round: 3 },
    }, {
      locator: { sourceId: toolId, sourceName: 'Disabled tool' },
      enabled: false,
      button: { enabled: true, buttons: [] },
      data: {},
    }]);
    expect(file.coverage.characterScripts).toBe(true);
    // A card file proves no Helper switch, and no Ledger names its scripts.
    expect(file.projection.scripts.map(({ effectiveEnabled }) => effectiveEnabled))
      .toEqual([null, false]);
    expect(file.tavern).toBeNull();
    expect(tavern.tavern?.scriptSources.map(({ managed }) => managed)).toEqual([null, null]);
  });

  it('reads entry-list settings and keeps valid scripts beside an unreadable item', () => {
    const entryList = decodeLocalSnapshotBytes(cardFile([['scripts', storedCollection]]));
    expect(entryList.projection.scripts.map(({ locator }) => locator.sourceId))
      .toEqual([statusId, toolId]);

    const unreadable = decodeLocalSnapshotBytes(cardFile({
      scripts: [...storedCollection, { id: 'missing-type' }],
    }));
    expect(unreadable.projection.scripts.map(({ locator }) => locator.sourceId)).toEqual([statusId, toolId]);
    expect(unreadable.coverage.characterScripts).toBe(true);
    expect(unreadable.scriptIssues).toMatchObject([{ position: 4, id: 'missing-type' }]);
  });

  it('reads failed script names from existing v6 notices while retaining valid scripts', () => {
    const base = snapshot();
    const failed = { position: 2, id: 'broken-script', name: 'Broken tool', enabled: null };
    const local = createLocalSnapshotFromWorkshopTavern({
      ...base, scripts: capturedScripts(), unusableItems: [],
      coverage: { ...base.coverage, characterScripts: true, scriptExecution: true },
      environment: { ...base.environment, scriptExecution: { characterEnabled: true } },
      diagnostics: [{ code: 'third-party-scripts-unreadable', ...failed }],
    });
    expect(local.scriptIssues).toEqual([failed]);
    expect(local.projection.scripts.map(({ locator }) => locator.sourceId)).toEqual([statusId, toolId]);
  });

  it('separates an enabled script from one Helper actually runs', () => {
    expect(tavernCapture(true).projection.scripts.map(({ effectiveEnabled }) => effectiveEnabled))
      .toEqual([true, false]);
    expect(tavernCapture(false).projection.scripts.map(({ effectiveEnabled }) => effectiveEnabled))
      .toEqual([false, false]);
  });
});
