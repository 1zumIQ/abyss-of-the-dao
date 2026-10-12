import { describe, expect, it } from 'vitest';
import {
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

  it('reads fixed shipped v1 and v2 bytes and strips additive fields', () => {
    const frozenLegacyBytes = '{"version":1,"source":"daoyuan-embed","type":"route-change","payload":{"path":"/v52/characters/%E6%9E%97%E9%9B%AA"}}';
    const frozenEnvelopeBytes = '{"schemaVersion":2,"data":{"source":"daoyuan-embed","type":"share","payload":{"path":"/v52"}}}';

    expect(decodeDaoyuanEmbedMessage(JSON.parse(frozenLegacyBytes))).toEqual({
      source: 'daoyuan-embed',
      type: 'route-change',
      payload: { path: '/v52/characters/%E6%9E%97%E9%9B%AA' },
    });
    expect(decodeDaoyuanEmbedMessage(JSON.parse(frozenEnvelopeBytes))).toEqual({
      source: 'daoyuan-embed',
      type: 'share',
      payload: { path: '/v52' },
    });

    const routeChange = { source: 'daoyuan-embed', type: 'route-change', payload: { path: '/v52' } };
    const additiveMessage = {
      ...routeChange, extra: true, payload: { ...routeChange.payload, extra: true },
    };
    expect(decodeDaoyuanEmbedMessage({ version: 1, ...additiveMessage })).toEqual(routeChange);
    expect(decodeDaoyuanEmbedMessage({ schemaVersion: 2, extra: true, data: additiveMessage }))
      .toEqual(routeChange);
  });

  it('rejects future versions and malformed payloads', () => {
    expect(decodeDaoyuanEmbedMessage({
      schemaVersion: DAOYUAN_EMBED_MESSAGE_VERSION + 1,
      data: createEmbedReadyMessage(),
    })).toBeNull();
    expect(isDaoyuanEmbedMessage({
      version: 1,
      source: 'evil',
      type: 'ready',
    })).toBe(false);
    expect(isDaoyuanEmbedMessage({
      source: 'daoyuan-embed',
      type: 'unknown',
      version: 1,
    })).toBe(false);
    expect(isDaoyuanEmbedMessage({
      source: 'daoyuan-embed',
      type: 'route-change',
      version: 1,
      payload: { path: false },
    })).toBe(false);
    expect(isDaoyuanEmbedMessage({
      source: 'daoyuan-embed',
      type: 'route-change',
      version: 1,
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
      version: 1,
      payload: { path },
    })).toBeNull();
  });

  it('decodes only the allowed direction for each endpoint', () => {
    const iframeMessage = encodeDaoyuanEmbedMessage(createEmbedShareMessage('/v52'));
    const parentMessage = { version: 1, source: 'daoyuan-embed', type: 'close-request' };

    expect(decodeIframeToParentEmbedMessage(iframeMessage))
      .toEqual(createEmbedShareMessage('/v52'));
    expect(decodeParentToIframeEmbedMessage(iframeMessage)).toBeNull();
    expect(decodeParentToIframeEmbedMessage(parentMessage))
      .toEqual(createEmbedCloseRequestMessage());
    expect(decodeIframeToParentEmbedMessage(parentMessage)).toBeNull();
    expect(isIframeToParentEmbedMessage(iframeMessage)).toBe(true);
    expect(isParentToIframeEmbedMessage(parentMessage)).toBe(true);
  });
});
