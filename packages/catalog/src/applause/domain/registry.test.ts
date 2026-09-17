import { describe, expect, it } from 'vitest';
import { decodeFrozenBytes } from '@daoyuan/schema/versioned-envelope-testing';
import {
  applauseCharacterRegistryCodec,
  projectPublishedActiveApplauseCharacters,
  type ApplauseCharacterIdentity,
} from './registry';

const characters: ApplauseCharacterIdentity[] = [
  { characterId: 2, name: '已发布人物', status: 'active' },
  { characterId: 3, name: '已退休人物', status: 'retired' },
  { characterId: 4, name: '仅 staged 人物', status: 'active' },
];

describe('published applause registry projection', () => {
  it('normalizes legacy and extensible current registry envelopes', () => {
    const characters = [{ characterId: 2, name: '已发布人物', status: 'active' as const }];
    expect(applauseCharacterRegistryCodec.decode({ schemaVersion: 1, characters })).toEqual({
      schemaVersion: 2,
      data: { characters },
    });
    expect(applauseCharacterRegistryCodec.decode({
      schemaVersion: 2,
      futureRoot: true,
      data: { characters, futureData: true },
    })).toEqual({ schemaVersion: 2, data: { characters } });
    expect(applauseCharacterRegistryCodec.safeDecode({
      schemaVersion: 3,
      data: { characters },
    }).success).toBe(false);
  });

  it('reads frozen shipped v1 flat and v2 envelope registry bytes', () => {
    // Frozen bytes of the shipped flat v1 writer and the v2 envelope writer;
    // each decode normalizes onto the current v2 envelope (schema-evolution.md §7.2).
    const frozenLegacyBytes = '{"schemaVersion":1,"characters":[{"characterId":2,"name":"林若悠","status":"active"},{"characterId":3,"name":"宫银叶","status":"active"}]}';
    const frozenEnvelopeBytes = '{"schemaVersion":2,"data":{"characters":[{"characterId":2,"name":"林若悠","status":"active"}]}}';
    expect(decodeFrozenBytes(applauseCharacterRegistryCodec, frozenLegacyBytes)).toEqual({
      schemaVersion: 2,
      data: {
        characters: [
          { characterId: 2, name: '林若悠', status: 'active' },
          { characterId: 3, name: '宫银叶', status: 'active' },
        ],
      },
    });
    expect(decodeFrozenBytes(applauseCharacterRegistryCodec, frozenEnvelopeBytes)).toEqual({
      schemaVersion: 2,
      data: { characters: [{ characterId: 2, name: '林若悠', status: 'active' }] },
    });
  });

  it('keeps full tombstones separate from published active identities', () => {
    expect(projectPublishedActiveApplauseCharacters(characters, {
      已发布人物: 2,
    })).toEqual([
      { characterId: 2, name: '已发布人物', status: 'active' },
    ]);
  });

  it('rejects a public projection that includes retired or mismatched identities', () => {
    expect(() => projectPublishedActiveApplauseCharacters(characters, {
      已退休人物: 3,
    })).toThrow('not an active source projection');
    expect(() => projectPublishedActiveApplauseCharacters(characters, {
      错误名称: 2,
    })).toThrow('not an active source projection');
  });
});
