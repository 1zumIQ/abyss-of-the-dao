import { createHash } from 'node:crypto';

import { describe, expect, it, vi } from 'vitest';

import type { ReleaseDocument } from '@daoyuan/domain/registry/release-document';
import { WorkshopIdentityError } from '@daoyuan/workshop-governance/identity/domain';

import {
  expectPrivateNoStore,
  workshopRequest,
} from '@/app/workshop/api/_lib/__tests__/handler-http';

import {
  createWikiReleaseImagesHttpHandlers,
  wikiReleaseImagesResponseSchema,
  type WikiReleaseImagesHandlerDependencies,
} from './handlers';

const baseUrl = 'https://objects.example/';
const sourceBytes = Buffer.from('published image');
const sha256 = createHash('sha256').update(sourceBytes).digest('hex');
const pathname = `packages/018f0000-0000-7000-8000-000000000002/releases/1.0.0/assets/${sha256}.webp`;
const document = {
  assets: {
    portrait: {
      pathname, sha256, byteLength: sourceBytes.byteLength, width: 600, height: 900,
      blurDataURL: 'data:image/webp;base64,UklGRg==',
    },
  },
  entries: {
    'entry_018f0000-0000-7000-8000-00000000000a': { type: 'character', content: { images: [{ url: `${baseUrl}${pathname}`, theme: '夜行', tags: [] }] } },
  },
} as unknown as ReleaseDocument;

function handlers(overrides: Partial<WikiReleaseImagesHandlerDependencies> = {}) {
  const stored = new Map<string, string>([[pathname, 'image/webp']]);
  const publicStore = {
    head: vi.fn(async (target: string) => (
      stored.has(target) ? { contentType: stored.get(target), size: 1 } : null
    )),
    get: vi.fn(async () => ({ stream: new Blob([Uint8Array.from(sourceBytes)]).stream() })),
    put: vi.fn(async (input: { pathname: string; contentType: string }) => {
      stored.set(input.pathname, input.contentType);
      return {};
    }),
  };
  const dependencies = {
    environment: { DAOYUAN_WORKSHOP_ZONE_ENABLED: 'true' },
    evaluateMutationRequest: vi.fn(() => ({ ok: true as const })),
    requireAccess: vi.fn(async () => undefined),
    loadRelease: vi.fn(async () => ({ contentBaseUrl: baseUrl, document })),
    publicStore: () => publicStore as never,
    derive: vi.fn(async (_source: Uint8Array, { width, height }: { width: number; height: number }) => Uint8Array.of(
      0xff, 0xd8, 0xff, 0xc0, 0x00, 0x11, 0x08, height >> 8, height & 0xff, width >> 8, width & 0xff,
      0x03, 0x01, 0x11, 0x00, 0x02, 0x11, 0x01, 0x03, 0x11, 0x01,
    )),
    ...overrides,
  } satisfies WikiReleaseImagesHandlerDependencies;
  return { ...dependencies, stored, http: createWikiReleaseImagesHttpHandlers(dependencies) };
}

function post(body: unknown) {
  return workshopRequest('/workshop/api/admin/wiki/release-images', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ schemaVersion: 1, data: body }),
  });
}

describe('Wiki release image preparation', () => {
  it('prepares the OG derivatives of a release and returns its complete images', async () => {
    const subject = handlers();

    const response = await subject.http.prepare(post({ packageId: 'dlc:daoyuan.example', version: '1.0.0', apply: true }));

    expect(response.status).toBe(200);
    expectPrivateNoStore(response);
    const { data } = wikiReleaseImagesResponseSchema.parse(await response.json());
    expect(data).toMatchObject({ imageCount: 1, created: 1, reused: 0, pending: 0 });
    expect(data.entries).toEqual([{
      entryId: 'entry_018f0000-0000-7000-8000-00000000000a',
      kind: 'character',
      externalImageCount: 0,
      images: [{
        url: `${baseUrl}${pathname}`,
        theme: '夜行',
        tags: [],
        width: 600,
        height: 900,
        blurDataURL: 'data:image/webp;base64,UklGRg==',
        og: { url: `${baseUrl}${pathname.replace('.webp', '.og-512w-q88.jpg')}`, width: 512, height: 768 },
      }],
    }]);
    expect(subject.stored.get(pathname.replace('.webp', '.og-512w-q88.jpg'))).toBe('image/jpeg');
    expect(subject.loadRelease).toHaveBeenCalledWith({ packageId: 'dlc:daoyuan.example', version: '1.0.0' });
  });

  it('plans without deriving or writing', async () => {
    const subject = handlers();
    const response = await subject.http.prepare(post({ packageId: 'dlc:daoyuan.example', version: '1.0.0', apply: false }));
    const { data } = wikiReleaseImagesResponseSchema.parse(await response.json());
    expect(data).toMatchObject({ imageCount: 1, created: 0, reused: 0, pending: 1 });
    expect(data.entries[0]!.images).toHaveLength(1);
    expect(subject.derive).not.toHaveBeenCalled();
    expect(subject.stored.size).toBe(1);
  });

  it('answers 404 for a release the Registry does not offer', async () => {
    const subject = handlers({ loadRelease: vi.fn(async () => null) });
    const response = await subject.http.prepare(post({ packageId: 'dlc:daoyuan.example', version: '9.9.9', apply: true }));
    expect(response.status).toBe(404);
    expect(subject.derive).not.toHaveBeenCalled();
  });

  it('requires moderation access before it reads the request or the release', async () => {
    const subject = handlers({
      requireAccess: vi.fn(async () => {
        throw new WorkshopIdentityError('FORBIDDEN', 'denied');
      }),
    });
    const response = await subject.http.prepare(post({ packageId: 'dlc:daoyuan.example', version: '1.0.0', apply: true }));
    expect(response.status).toBe(403);
    expect(subject.loadRelease).not.toHaveBeenCalled();
  });

  it('hides the route from a cross-site browser request and rejects malformed commands', async () => {
    const crossSite = handlers({ evaluateMutationRequest: () => ({ ok: false, reason: 'ORIGIN_FORBIDDEN' }) });
    expect((await crossSite.http.prepare(post({ packageId: 'dlc:daoyuan.example', version: '1.0.0', apply: true }))).status).toBe(404);
    expect(crossSite.requireAccess).not.toHaveBeenCalled();

    const subject = handlers();
    expect((await subject.http.prepare(post({ packageId: 'dlc:daoyuan.example' }))).status).toBe(400);
    expect(subject.loadRelease).not.toHaveBeenCalled();
  });
});
