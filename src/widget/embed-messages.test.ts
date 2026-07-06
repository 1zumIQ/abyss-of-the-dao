import {
  createEmbedCloseMessage,
  createEmbedCloseRequestMessage,
  createEmbedFocusRequestMessage,
  createEmbedReadyMessage,
  createEmbedRouteChangeMessage,
  isDaoyuanEmbedMessage,
  isParentToIframeEmbedMessage,
} from './embed-messages';

describe('embed message helpers', () => {
  it('creates iframe-to-parent lifecycle messages', () => {
    expect(createEmbedReadyMessage()).toEqual({
      source: 'daoyuan-embed',
      type: 'ready',
      version: 1,
    });
    expect(createEmbedCloseMessage()).toEqual({
      source: 'daoyuan-embed',
      type: 'close',
      version: 1,
    });
    expect(createEmbedRouteChangeMessage('/v52/characters/%E6%9E%97%E9%9B%AA')).toEqual({
      source: 'daoyuan-embed',
      type: 'route-change',
      version: 1,
      payload: { path: '/v52/characters/%E6%9E%97%E9%9B%AA' },
    });
  });

  it('creates parent-to-iframe request messages', () => {
    expect(createEmbedCloseRequestMessage()).toEqual({
      source: 'daoyuan-embed',
      type: 'close-request',
      version: 1,
    });
    expect(createEmbedFocusRequestMessage()).toEqual({
      source: 'daoyuan-embed',
      type: 'focus-request',
      version: 1,
    });
  });

  it('validates only locked known message shapes', () => {
    expect(isDaoyuanEmbedMessage(createEmbedReadyMessage())).toBe(true);
    expect(isDaoyuanEmbedMessage(createEmbedRouteChangeMessage('/v52'))).toBe(true);
    expect(isDaoyuanEmbedMessage({ source: 'evil', type: 'ready', version: 1 })).toBe(false);
    expect(isDaoyuanEmbedMessage({ source: 'daoyuan-embed', type: 'unknown', version: 1 })).toBe(false);
    expect(isDaoyuanEmbedMessage({ source: 'daoyuan-embed', type: 'ready', version: 2 })).toBe(false);
    expect(isDaoyuanEmbedMessage({
      source: 'daoyuan-embed',
      type: 'route-change',
      version: 1,
    })).toBe(false);
    expect(isDaoyuanEmbedMessage({
      source: 'daoyuan-embed',
      type: 'route-change',
      version: 1,
      payload: { path: 52 },
    })).toBe(false);
    expect(isDaoyuanEmbedMessage({
      source: 'daoyuan-embed',
      type: 'focus-request',
      version: 1,
      payload: { html: '<button>unsafe</button>' },
    })).toBe(false);
  });

  it('narrows iframe-side parent request messages', () => {
    expect(isParentToIframeEmbedMessage(createEmbedCloseRequestMessage())).toBe(true);
    expect(isParentToIframeEmbedMessage(createEmbedFocusRequestMessage())).toBe(true);
    expect(isParentToIframeEmbedMessage(createEmbedReadyMessage())).toBe(false);
    expect(isParentToIframeEmbedMessage({ source: 'daoyuan-embed', type: 'focus-request', version: 2 })).toBe(false);
  });
});
