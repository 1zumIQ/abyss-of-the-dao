import {
  createEmbedCloseMessage,
  createEmbedCloseRequestMessage,
  createEmbedErrorMessage,
  createEmbedFocusRequestMessage,
  createEmbedReadyMessage,
  createEmbedRouteChangeMessage,
  createEmbedShareMessage,
  isDaoyuanEmbedMessage,
  isIframeToParentEmbedMessage,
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
    expect(createEmbedShareMessage('/v52/characters/%E6%9E%97%E9%9B%AA')).toEqual({
      source: 'daoyuan-embed',
      type: 'share',
      version: 1,
      payload: { path: '/v52/characters/%E6%9E%97%E9%9B%AA' },
    });
    expect(createEmbedShareMessage()).toEqual({
      source: 'daoyuan-embed',
      type: 'share',
      version: 1,
    });
    expect(createEmbedErrorMessage('missing target', '/embed/v52/characters/missing')).toEqual({
      source: 'daoyuan-embed',
      type: 'error',
      version: 1,
      payload: {
        message: 'missing target',
        path: '/embed/v52/characters/missing',
      },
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
    expect(isDaoyuanEmbedMessage(createEmbedShareMessage())).toBe(true);
    expect(isDaoyuanEmbedMessage(createEmbedShareMessage('/v52'))).toBe(true);
    expect(isDaoyuanEmbedMessage(createEmbedErrorMessage('missing target'))).toBe(true);
    expect(isDaoyuanEmbedMessage({
      source: 'daoyuan-embed',
      type: 'share',
      version: 1,
      payload: { path: 52 },
    })).toBe(false);
    expect(isDaoyuanEmbedMessage({
      source: 'daoyuan-embed',
      type: 'error',
      version: 1,
      payload: { message: '<b />', html: '<button>unsafe</button>' },
    })).toBe(false);
  });

  it('narrows iframe-side parent request messages', () => {
    expect(isParentToIframeEmbedMessage(createEmbedCloseRequestMessage())).toBe(true);
    expect(isParentToIframeEmbedMessage(createEmbedFocusRequestMessage())).toBe(true);
    expect(isParentToIframeEmbedMessage(createEmbedReadyMessage())).toBe(false);
    expect(isParentToIframeEmbedMessage({ source: 'daoyuan-embed', type: 'focus-request', version: 2 })).toBe(false);
  });

  it('narrows iframe-to-parent share and error messages', () => {
    expect(isIframeToParentEmbedMessage(createEmbedShareMessage('/v52'))).toBe(true);
    expect(isIframeToParentEmbedMessage(createEmbedErrorMessage('missing target'))).toBe(true);
    expect(isIframeToParentEmbedMessage(createEmbedCloseRequestMessage())).toBe(false);
  });
});
