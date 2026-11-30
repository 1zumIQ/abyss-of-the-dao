import { describe, expect, it } from 'vitest';
import type { CharacterRecord } from '@daoyuan/content/character/domain/contracts';
import type { VersionKey } from '@daoyuan/content/versioning';
import { generatedCatalogSource } from '@daoyuan/data/server';
import { findCharacterByName, loadCharacterTermSummary } from '@daoyuan/data/server/catalog';
import {
  createShareLandingResolver,
  SHARE_LANDING_EXPIRED_TOAST,
  shareOgImagePathForLocale,
} from './landing';
import type { SharePayload, ShareStore } from '.';

const catalog = {
  findDatasetCharacterByName: (version: VersionKey, name: string) => (
    findCharacterByName(generatedCatalogSource, version, name)
  ),
  getCharacterTermSummary: (version: VersionKey, character: CharacterRecord) => (
    loadCharacterTermSummary(generatedCatalogSource, version, character)
  ),
};
const site = {
  name: 'Daoyuan WIKI',
  formatTitle: (...parts: string[]) => [...parts, 'Daoyuan WIKI'].join(' - '),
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
  return createShareLandingResolver({ store, catalog, site });
}

describe('share landing resolution', () => {
  it('resolves stored short links to canonical modal data without exposing stored text in OG params', async () => {
    const store = createMemoryStore({
      frag123xyz: {
        name: '玉灵宫圣女',
        version: 'v49',
        rev: 2,
        portrait: 'female',
        message: '这段很关键',
        fragment: '功法/能力：空明幻体',
        createdAt: '2026-06-10T00:00:00.000Z',
      },
    });

    const result = await resolver(store).resolveShortShareLanding('frag123xyz');

    expect(result).toMatchObject({
      kind: 'ready',
      source: 'short',
      version: 'v49',
      shareId: 'frag123xyz',
      title: '林若悠 character lore excerpt - Daoyuan WIKI',
      description: '玉灵宫圣女，空明幻体令她虚实难测，迷糊又常迷路。',
      ogImagePath: '/api/og?share=frag123xyz',
      shareLanding: {
        name: '林若悠',
        version: 'v49',
        rev: 2,
        portrait: 'female',
        message: '这段很关键',
        fragment: '功法/能力：空明幻体',
      },
    });
    expect(result.kind === 'ready' ? result.character.name : '').toBe('林若悠');
    expect(result.kind === 'ready' ? result.ogImagePath : '').not.toContain('这段很关键');
    expect(result.kind === 'ready' ? result.ogImagePath : '').not.toContain('fragment=');
  });

  it('returns an expired landing for missing short links', async () => {
    const result = await resolver().resolveShortShareLanding('expired1');

    expect(result).toEqual({
      kind: 'expired',
      toastMessage: SHARE_LANDING_EXPIRED_TOAST,
      title: 'Share expired - Daoyuan WIKI',
      description: "This share link has expired. Visit the Daoyuan WIKI home page.",
      ogImagePath: '/api/og?expired=1',
    });
  });

  it('uses the legacy concrete version for stored payloads without a version', async () => {
    const store = createMemoryStore({
      legacy123: {
        name: '林若悠',
        createdAt: '2026-06-10T00:00:00.000Z',
      },
    });

    const result = await resolver(store).resolveShortShareLanding('legacy123');

    expect(result).toMatchObject({
      kind: 'ready',
      version: 'v51',
      shareLanding: {
        name: '林若悠',
        version: 'v51',
      },
    });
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
      source: 'direct',
      version: 'v49',
      title: '林若悠 character lore excerpt - Daoyuan WIKI',
      description: '玉灵宫圣女，空明幻体令她虚实难测，迷糊又常迷路。',
      shareLanding: {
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

  it.each([
    ['/api/og?share=frag123xyz', 'zh', '/api/og?share=frag123xyz&lang=zh'],
    ['/api/og?expired=1', 'en', '/api/og?expired=1&lang=en'],
    [
      '/api/og?name=%E6%9E%97%E8%8B%A5%E6%82%A0&version=v49&message=A%2BB&fragment=C%2B%2B+A%2BB',
      'zh',
      '/api/og?name=%E6%9E%97%E8%8B%A5%E6%82%A0&version=v49&message=A%2BB&fragment=C%2B%2B+A%2BB&lang=zh',
    ],
  ] as const)('names the page language on the OG image %s', (ogImagePath, locale, localized) => {
    expect(shareOgImagePathForLocale(ogImagePath, locale)).toBe(localized);
  });

  it('rejects direct share params without a concrete version', async () => {
    await expect(resolver().resolveDirectShareLanding(new URLSearchParams({ name: '林若悠' }))).resolves.toEqual({
      kind: 'invalid',
      reason: 'version-required',
    });
    await expect(resolver().resolveDirectShareLanding(new URLSearchParams({ name: '林若悠', version: 'latest' }))).resolves.toEqual({
      kind: 'invalid',
      reason: 'invalid-version',
    });
  });
});
