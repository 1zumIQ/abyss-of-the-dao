import { describe, expect, it } from 'vitest';
import { decodeFrozenBytes } from '@daoyuan/schema/versioned-envelope-testing';
import {
  applauseCharacterRegistryCodec,
  getApplauseCharacterById,
  getApplauseCharacterByName,
} from './registry';

describe('applause registry codec', () => {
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

  it('looks up a permanent identity by its canonical name', () => {
    expect(getApplauseCharacterByName('林若悠')).toBe(getApplauseCharacterById(2));
    expect(getApplauseCharacterByName('林若悠')?.characterId).toBe(2);
    expect(getApplauseCharacterByName('不存在的人物')).toBeUndefined();
  });
});
