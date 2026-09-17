import { describe, expect, it } from 'vitest';
import {
  DAOYUAN_EMBED_LEGACY_MESSAGE_VERSION,
  DAOYUAN_EMBED_MESSAGE_SOURCE,
  DAOYUAN_EMBED_MESSAGE_VERSION,
  createEmbedCloseMessage,
  createEmbedCloseRequestMessage,
  createEmbedErrorMessage,
  createEmbedFocusRequestMessage,
  createEmbedReadyMessage,
  createEmbedRouteChangeMessage,
  createEmbedShareMessage,
  decodeDaoyuanEmbedMessage,
  decodeIframeToParentEmbedMessage,
  decodeParentToIframeEmbedMessage,
  encodeDaoyuanEmbedMessage,
  isDaoyuanEmbedMessage,
  isIframeToParentEmbedMessage,
  isParentToIframeEmbedMessage,
  type DaoyuanEmbedMessage,
} from './embed-messages';

function legacyMessage<T extends object>(message: T): T & {
  version: typeof DAOYUAN_EMBED_LEGACY_MESSAGE_VERSION;
} {
  return { ...message, version: DAOYUAN_EMBED_LEGACY_MESSAGE_VERSION };
}

describe('embed message protocol', () => {
  it('writes only v2 envelopes for every message variant', () => {
    const messages: DaoyuanEmbedMessage[] = [
      createEmbedReadyMessage(),
      createEmbedCloseMessage(),
      createEmbedRouteChangeMessage('/v52/characters/%E6%9E%97%E9%9B%AA'),
      createEmbedShareMessage('/v52/characters/%E6%9E%97%E9%9B%AA'),
      createEmbedShareMessage(),
      createEmbedErrorMessage('missing target', '/embed/v52/characters/missing'),
      createEmbedCloseRequestMessage(),
      createEmbedFocusRequestMessage(),
    ];

    for (const message of messages) {
      const encoded = encodeDaoyuanEmbedMessage(message);
      expect(encoded).toEqual({
        schemaVersion: DAOYUAN_EMBED_MESSAGE_VERSION,
        data: message,
      });
      expect(decodeDaoyuanEmbedMessage(encoded)).toEqual(message);
    }
  });

  it('normalizes legacy flat v1 and strips additive fields', () => {
    const routeChange = createEmbedRouteChangeMessage('/v52');

    expect(decodeDaoyuanEmbedMessage({
      ...legacyMessage(routeChange),
      futureRootField: true,
      payload: { ...routeChange.payload, futurePayloadField: true },
    })).toEqual(routeChange);

    const encoded = encodeDaoyuanEmbedMessage(routeChange);
    expect(decodeDaoyuanEmbedMessage({
      ...encoded,
      futureEnvelopeField: true,
      data: {
        ...encoded.data,
        futureDataField: true,
        payload: { ...routeChange.payload, futurePayloadField: true },
      },
    })).toEqual(routeChange);
  });

  it('rejects future versions and malformed payloads', () => {
    expect(decodeDaoyuanEmbedMessage({
      schemaVersion: DAOYUAN_EMBED_MESSAGE_VERSION + 1,
      data: createEmbedReadyMessage(),
    })).toBeNull();
    expect(isDaoyuanEmbedMessage({
      ...legacyMessage(createEmbedReadyMessage()),
      source: 'evil',
    })).toBe(false);
    expect(isDaoyuanEmbedMessage({
      source: 'daoyuan-embed',
      type: 'unknown',
      version: DAOYUAN_EMBED_LEGACY_MESSAGE_VERSION,
    })).toBe(false);
    expect(isDaoyuanEmbedMessage({
      source: 'daoyuan-embed',
      type: 'route-change',
      version: DAOYUAN_EMBED_LEGACY_MESSAGE_VERSION,
      payload: { path: false },
    })).toBe(false);
    expect(isDaoyuanEmbedMessage({
      source: 'daoyuan-embed',
      type: 'route-change',
      version: DAOYUAN_EMBED_LEGACY_MESSAGE_VERSION,
      payload: { path: 'https://example.test' },
    })).toBe(false);
  });

  it.each([
    '//evil.com/path',
    '/\\evil.com/path',
    '/safe\npath',
    '/safe\u007fpath',
  ])('rejects unsafe internal paths: %j', (path) => {
    expect(() => createEmbedRouteChangeMessage(path)).toThrow();
    expect(() => createEmbedShareMessage(path)).toThrow();
    expect(() => createEmbedErrorMessage('invalid path', path)).toThrow();

    expect(decodeDaoyuanEmbedMessage({
      schemaVersion: DAOYUAN_EMBED_MESSAGE_VERSION,
      data: {
        source: 'daoyuan-embed',
        type: 'route-change',
        payload: { path },
      },
    })).toBeNull();
    expect(decodeDaoyuanEmbedMessage({
      source: 'daoyuan-embed',
      type: 'route-change',
      version: DAOYUAN_EMBED_LEGACY_MESSAGE_VERSION,
      payload: { path },
    })).toBeNull();
  });

  it('decodes only the allowed direction for each endpoint', () => {
    const iframeMessage = encodeDaoyuanEmbedMessage(createEmbedShareMessage('/v52'));
    const parentMessage = legacyMessage(createEmbedCloseRequestMessage());

    expect(decodeIframeToParentEmbedMessage(iframeMessage))
      .toEqual(createEmbedShareMessage('/v52'));
    expect(decodeParentToIframeEmbedMessage(iframeMessage)).toBeNull();
    expect(decodeParentToIframeEmbedMessage(parentMessage))
      .toEqual(createEmbedCloseRequestMessage());
    expect(decodeIframeToParentEmbedMessage(parentMessage)).toBeNull();
    expect(isIframeToParentEmbedMessage(iframeMessage)).toBe(true);
    expect(isParentToIframeEmbedMessage(parentMessage)).toBe(true);
  });

  it('reads frozen shipped flat v1 and envelope v2 message bytes', () => {
    // Frozen bytes of the shipped flat v1 writer and the v2 envelope writer;
    // each decode normalizes onto the same message body
    // (schema-evolution.md §7.2).
    const frozenLegacyBytes = '{"version":1,"source":"daoyuan-embed","type":"route-change","payload":{"path":"/v52/characters/%E6%9E%97%E9%9B%AA"}}';
    const frozenEnvelopeBytes = '{"schemaVersion":2,"data":{"source":"daoyuan-embed","type":"share","payload":{"path":"/v52"}}}';

    expect(decodeDaoyuanEmbedMessage(JSON.parse(frozenLegacyBytes))).toEqual({
      source: DAOYUAN_EMBED_MESSAGE_SOURCE,
      type: 'route-change',
      payload: { path: '/v52/characters/%E6%9E%97%E9%9B%AA' },
    });
    expect(decodeDaoyuanEmbedMessage(JSON.parse(frozenEnvelopeBytes))).toEqual({
      source: DAOYUAN_EMBED_MESSAGE_SOURCE,
      type: 'share',
      payload: { path: '/v52' },
    });
  });
});
