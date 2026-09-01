import { describe, expect, it } from 'vitest';

import { createLocalSnapshotFromWorkshopTavern } from './tavern-local-snapshot';

const regexId = '123e4567-e89b-42d3-a456-426614174000';

function snapshot() {
  return {
    snapshotId: 'snapshot_0123456789',
    cardName: '桃幽',
    installation: null,
    componentSelection: null,
    diagnostics: [],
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
    externalRegexes: [],
    coverage: {
      primaryWorldbook: true,
      managedWorldbooks: true,
      characterRegexes: true,
      globalRegexes: true,
      presetRegexes: true,
      runtime: true,
      extensions: true,
      regexExecution: true,
    },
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
      { scope: 'global', regex: { enabled: true }, effectiveEnabled: true },
      { scope: 'preset', regex: { enabled: true }, effectiveEnabled: false },
    ]);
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
      regex: expect.objectContaining({ enabled: true }),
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
