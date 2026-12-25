import { describe, expect, it } from 'vitest';
import type { CharacterRecord } from '@daoyuan/content/character/domain/contracts';
import type { VersionKey } from '@daoyuan/content/versioning';
import { generatedCatalogSource } from '@daoyuan/data/testing/generated-catalog';
import { findCharacterByName, loadCharacterTermSummary } from '@daoyuan/data/server/catalog';
import { createShareLandingResolver } from './landing';
import type { SharePayload, ShareStore } from '.';

const catalog = {
  findDatasetCharacterByName: (version: VersionKey, name: string) => (
    findCharacterByName(generatedCatalogSource, version, name)
  ),
  getCharacterTermSummary: (version: VersionKey, character: CharacterRecord) => (
    loadCharacterTermSummary(generatedCatalogSource, version, character)
  ),
};

function createMemoryStore(records: Record<string, SharePayload | null>): ShareStore {
  return {
    async create() {
      throw new Error('create is not used by share landing resolution');
    },
    async get(id: string) {
      return records[id] ?? null;
    },
  };
}

function resolver(store: ShareStore = createMemoryStore({})) {
  return createShareLandingResolver({ store, catalog });
}

describe('share landing resolution', () => {
  it('resolves stored short links to canonical modal data without exposing stored text in OG params', async () => {
    const store = createMemoryStore({
      frag123xyz: {
        kind: 'character',
        name: '玉灵宫圣女',
        version: 'v49',
        rev: 2,
        portrait: 'female',
        message: '这段很关键',
        fragment: '功法/能力：空明幻体',
        locale: 'zh',
        createdAt: '2026-06-10T00:00:00.000Z',
      },
    });

    // The record's own time and language stay on the server.
    await expect(resolver(store).resolveShortShareLanding('frag123xyz')).resolves.toEqual({
      kind: 'ready',
      description: '玉灵宫圣女，空明幻体令她虚实难测，迷糊又常迷路。',
      ogImagePath: '/api/og?share=frag123xyz',
      shareLanding: {
        kind: 'character',
        name: '林若悠',
        version: 'v49',
        rev: 2,
        portrait: 'female',
        message: '这段很关键',
        fragment: '功法/能力：空明幻体',
      },
    });
  });

  it('returns an expired landing for missing short links', async () => {
    const result = await resolver().resolveShortShareLanding('expired1');

    expect(result).toEqual({ kind: 'expired', ogImagePath: '/api/og?expired=1' });
  });

  it('refuses a stored share whose character its version no longer has', async () => {
    const store = createMemoryStore({
      gone123456: { kind: 'character', name: '不存在的角色', version: 'v51', rev: 1, createdAt: '2026-06-10T00:00:00.000Z' },
    });

    await expect(resolver(store).resolveShortShareLanding('gone123456')).resolves.toEqual({ kind: 'invalid' });
  });

  it('resolves direct share params while preserving literal plus signs', async () => {
    const result = await resolver().resolveDirectShareLanding(
      new URLSearchParams({
        name: '林若悠',
        version: 'v49',
        rev: '2',
        portrait: 'female',
        message: 'A+B',
        fragment: '功法/能力：C++ A+B',
      }),
    );

    expect(result).toMatchObject({
      kind: 'ready',
      description: '玉灵宫圣女，空明幻体令她虚实难测，迷糊又常迷路。',
      shareLanding: {
        kind: 'character',
        name: '林若悠',
        version: 'v49',
        rev: 2,
        portrait: 'female',
        message: 'A+B',
        fragment: '功法/能力：C++ A+B',
      },
    });
    expect(result.kind === 'ready' ? result.ogImagePath : '').toContain('message=A%2BB');
    expect(result.kind === 'ready' ? result.ogImagePath : '').toContain('portrait=female');
    expect(result.kind === 'ready' ? result.ogImagePath : '').toContain('fragment=%E5%8A%9F%E6%B3%95%2F%E8%83%BD%E5%8A%9B%EF%BC%9AC%2B%2B+A%2BB');
    expect(result.kind === 'ready' ? result.ogImagePath : '').not.toContain('A+B');
  });

  it('hands a Workshop entry to its page and refuses a subject the Wiki has no page for', async () => {
    const entry = {
      kind: 'wiki-entry',
      entryKind: 'lore',
      entryId: 'workshop:0198f2a0-0000-7000-8000-000000000001',
      message: '看这里',
    } as const;
    const store = createMemoryStore({
      entry12345: { ...entry, locale: 'zh', createdAt: '2026-06-10T00:00:00.000Z' },
      package123: { kind: 'package', packageId: 'dlc:daoyuan.snow', createdAt: '2026-06-10T00:00:00.000Z' },
    });

    await expect(resolver(store).resolveShortShareLanding('entry12345')).resolves.toEqual({
      kind: 'entry',
      shareLanding: entry,
      ogImagePath: '/api/og?share=entry12345',
    });
    await expect(resolver(store).resolveShortShareLanding('package123')).resolves.toEqual({ kind: 'invalid' });
  });

  it('rejects direct share params without a concrete version', async () => {
    await expect(resolver().resolveDirectShareLanding(new URLSearchParams({ name: '林若悠' }))).resolves.toEqual({ kind: 'invalid' });
    await expect(resolver().resolveDirectShareLanding(new URLSearchParams({ name: '林若悠', version: 'latest' }))).resolves.toEqual({ kind: 'invalid' });
  });
});
