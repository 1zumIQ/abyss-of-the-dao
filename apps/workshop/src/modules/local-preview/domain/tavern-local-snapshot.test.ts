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
        upToDate: true,
      }],
    },
  };
}

describe('Workshop Tavern local snapshot projection', () => {
  it('keeps observable identity independent from the compatibility V1 body', () => {
    const local = createLocalSnapshotFromWorkshopTavern(snapshot());

    expect(local).toMatchObject({
      format: 'workshop-tavern-snapshot',
      coverage: {
        globalRegexes: true,
        presetRegexes: true,
        runtime: true,
        extensions: true,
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
              content: { probability: 100 },
            },
          },
        }],
        regexes: [{
          locator: { sourceId: regexId },
          enabled: false,
          contentIdentity: {
            kind: 'tavern-observable',
            value: {
              kind: 'regex',
              content: {
                destination: { display: true, prompt: true },
              },
            },
          },
        }],
      },
    });
    expect(local.environment.extensions[0]).toMatchObject({
      id: 'JS-Slash-Runner',
      version: '4.8.19',
      upToDate: true,
    });
    expect(local.tavern?.regexSources).toEqual([{
      sourceId: 'regex-source_0123456789',
    }]);
    expect(JSON.stringify(local.raw)).not.toContain('snapshot_0123456789');
    expect(JSON.stringify(local.raw)).not.toContain('source_0123456789');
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
