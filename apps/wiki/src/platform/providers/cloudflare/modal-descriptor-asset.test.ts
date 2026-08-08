import { describe, expect, it, vi } from 'vitest';

import { modalRouteDescriptorCodec } from '@/modules/catalog/client-data/domain';
import {
  prepareModalDescriptorRequest,
  decodeTrustedModalRouteDescriptor,
  rejectDirectModalDescriptorRequest,
} from './modal-descriptor-asset';

const revision = `sha256:${'a'.repeat(64)}` as const;
const routeName = '林若悠';
const pathname = `/v53/characters/${encodeURIComponent(routeName)}`;
const descriptor = modalRouteDescriptorCodec.encodeJson({
  sourceVersion: 'v53',
  routeName,
  resolution: {
    kind: 'found',
    version: 'v53',
    canonicalName: routeName,
    matchedBy: 'name',
    characterAsset: {
      pathname: `/_daoyuan/catalog-modal/v53/characters/2.${'a'.repeat(64)}.json`,
      identity: {
        sourceVersion: 'v53',
        generatedAt: '2026-08-07T15:34:40.000Z',
        revision,
      },
    },
    linksAsset: {
      pathname: `/_daoyuan/catalog-modal/v53/links.${'a'.repeat(64)}.json`,
      identity: {
        sourceVersion: 'v53',
        generatedAt: '2026-08-07T15:34:40.000Z',
        revision,
      },
    },
  },
});

function contextualRequest(extraHeaders?: HeadersInit) {
  return new Request(`https://wiki.example${pathname}?_rsc=context`, {
    headers: {
      RSC: '1',
      'Next-Url': '/v53',
      ...extraHeaders,
    },
  });
}

describe('Cloudflare modal descriptor assets', () => {
  it('injects one validated build descriptor into contextual Flight requests', async () => {
    const fetch = vi.fn(async (_request: Request) => new Response(descriptor));
    const prepared = await prepareModalDescriptorRequest(
      contextualRequest(),
      { fetch },
    );

    expect(prepared).toBeInstanceOf(Request);
    if (!(prepared instanceof Request)) throw new Error('Expected a prepared request');
    expect(new URL(fetch.mock.calls[0]?.[0].url ?? '').pathname).toBe(
      `/_daoyuan/modal-descriptor/v53/characters/${encodeURIComponent(routeName)}.json`,
    );
    expect(decodeTrustedModalRouteDescriptor(prepared.headers, {
      version: 'v53',
      name: routeName,
    })).toMatchObject({
      resolution: {
        kind: 'found',
        canonicalName: routeName,
        characterAsset: { identity: { revision } },
      },
    });
  });

  it('turns an absent descriptor into a lightweight not-found hint', async () => {
    const prepared = await prepareModalDescriptorRequest(
      contextualRequest(),
      { fetch: vi.fn(async () => new Response(null, { status: 404 })) },
    );

    expect(prepared).toBeInstanceOf(Request);
    if (!(prepared instanceof Request)) throw new Error('Expected a prepared request');
    expect(decodeTrustedModalRouteDescriptor(prepared.headers, {
      version: 'v53',
      name: routeName,
    })).toEqual({ resolution: null });
  });

  it('strips forged headers and fails closed for corrupt descriptor assets', async () => {
    const untrusted = await prepareModalDescriptorRequest(
      new Request(`https://wiki.example${pathname}`, {
        headers: { 'X-Daoyuan-Modal-Descriptor': 'forged' },
      }),
      { fetch: vi.fn() },
    );
    const corrupt = await prepareModalDescriptorRequest(
      contextualRequest(),
      { fetch: vi.fn(async () => new Response('{"schemaVersion":99}')) },
    );

    expect(untrusted).toBeInstanceOf(Request);
    expect(untrusted instanceof Request
      ? untrusted.headers.get('X-Daoyuan-Modal-Descriptor')
      : 'response').toBeNull();
    expect(corrupt).toBeInstanceOf(Response);
    expect(corrupt instanceof Response ? corrupt.status : 0).toBe(503);
  });

  it('rejects direct access to the private descriptor namespace', () => {
    const response = rejectDirectModalDescriptorRequest(new Request(
      `https://wiki.example/_daoyuan/modal-descriptor/v53/characters/${encodeURIComponent(routeName)}.json`,
    ));

    expect(response?.status).toBe(404);
    expect(response?.headers.get('Cloudflare-CDN-Cache-Control')).toBe('no-store');
  });
});
