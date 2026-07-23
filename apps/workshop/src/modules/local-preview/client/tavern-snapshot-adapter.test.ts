import { describe, expect, it } from 'vitest';

import { decodeLocalSnapshotBytes } from '@/modules/local-preview/domain';

import { encodeWorkshopTavernSnapshotForLocalPreview } from './tavern-snapshot-adapter';

const regexId = '123e4567-e89b-42d3-a456-426614174000';

function snapshot() {
  return {
    snapshotId: 'snapshot_0123456789',
    cardName: '桃幽',
    installation: null,
    diagnostics: [],
    worldbookEntries: [{
      sourceId: 'source_0123456789',
      source: 'managed-additional',
      managed: null,
      entry: {
        uid: 7,
        name: '[MOD][雪][1.0.0][mod:pub.snow#aaaaaaaaaaaaaaaa][entry-snow]',
        enabled: true,
        strategy: {
          type: 'selective',
          keys: ['雪'],
          keysSecondary: { logic: 'and_all', keys: ['冬'] },
          scanDepth: 4,
        },
        position: {
          type: 'after_character_definition',
          role: 'system',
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
        scriptName: '[MOD][雪][1.0.0][mod:pub.snow#aaaaaaaaaaaaaaaa][entry-regex]',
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
        destination: { display: true, prompt: false },
        runOnEdit: false,
        minDepth: null,
        maxDepth: null,
      },
    }],
  };
}

describe('Workshop Tavern snapshot V1 adapter', () => {
  it('feeds the existing V1 local snapshot decoder without exposing host locators', () => {
    const bytes = encodeWorkshopTavernSnapshotForLocalPreview(snapshot());
    const decoded = decodeLocalSnapshotBytes(bytes);

    expect(decoded.projection.cardName).toBe('桃幽');
    expect(decoded.projection.worldbooks[0]).toMatchObject({
      locator: {
        sourceId: 7,
        sourceName: expect.stringContaining('[MOD][雪]'),
      },
      enabled: true,
    });
    expect(decoded.projection.regexes[0]).toMatchObject({
      locator: { sourceId: regexId },
      enabled: false,
    });
    const serialized = new TextDecoder().decode(bytes);
    expect(serialized).not.toContain('snapshot_0123456789');
    expect(serialized).not.toContain('source_0123456789');
  });

  it('fails closed on unknown future or arbitrary snapshot fields', () => {
    expect(() => encodeWorkshopTavernSnapshotForLocalPreview({
      ...snapshot(),
      characterId: 'private-character-id',
    })).toThrow();
  });
});
