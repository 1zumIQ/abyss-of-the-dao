import {
  resolveDirectShareLanding,
  resolveShortShareLanding,
  SHARE_LANDING_EXPIRED_TOAST,
} from './share-landing';
import type { SharePayload, ShareStore } from './share-repository';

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

describe('share landing resolution', () => {
  it('resolves stored short links to canonical modal data without exposing stored text in OG params', async () => {
    const store = createMemoryStore({
      frag123xyz: {
        schemaVersion: 1,
        name: '玉灵宫圣女',
        version: 'v49',
        rev: 2,
        portrait: 'female',
        message: '这段很关键',
        fragment: '功法/能力：空明幻体',
        createdAt: '2026-06-10T00:00:00.000Z',
      },
    });

    const result = await resolveShortShareLanding('frag123xyz', { store });

    expect(result).toMatchObject({
      kind: 'ready',
      source: 'short',
      backgroundVersion: 'v52',
      version: 'v49',
      shareId: 'frag123xyz',
      modalClosePath: '/v52',
      title: '林若悠 的角色设定片段 - 《道渊》人物小全',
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
    const result = await resolveShortShareLanding('expired1', { store: createMemoryStore({}) });

    expect(result).toEqual({
      kind: 'expired',
      backgroundVersion: 'v52',
      modalClosePath: '/v52',
      toastMessage: SHARE_LANDING_EXPIRED_TOAST,
      title: '分享已过期 - 《道渊》人物小全',
      description: '这条分享链接已过期，点击进入《道渊》人物小全首页。',
      ogImagePath: '/api/og?expired=1',
    });
  });

  it('uses the legacy concrete version for stored payloads without a version', async () => {
    const store = createMemoryStore({
      legacy123: {
        schemaVersion: 1,
        name: '林若悠',
        createdAt: '2026-06-10T00:00:00.000Z',
      },
    });

    const result = await resolveShortShareLanding('legacy123', { store });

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
    const result = await resolveDirectShareLanding(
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
      backgroundVersion: 'v52',
      version: 'v49',
      modalClosePath: '/v52',
      title: '林若悠 的角色设定片段 - 《道渊》人物小全',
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

  it('rejects direct share params without a concrete version', async () => {
    await expect(resolveDirectShareLanding(new URLSearchParams({ name: '林若悠' }))).resolves.toEqual({
      kind: 'invalid',
      reason: 'version-required',
    });
    await expect(resolveDirectShareLanding(new URLSearchParams({ name: '林若悠', version: 'latest' }))).resolves.toEqual({
      kind: 'invalid',
      reason: 'invalid-version',
    });
  });
});
