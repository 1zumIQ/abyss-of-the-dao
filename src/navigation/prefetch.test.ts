import { prefetchFullModalRoute, prefetchFullRoute, prefetchModalThumbnail, prefetchRoute, resetPrefetchedRoutes } from './prefetch';

describe('prefetchFullRoute', () => {
  beforeEach(() => {
    resetPrefetchedRoutes();
  });

  it('issues a single full-route prefetch for a given href', () => {
    const prefetch = jest.fn();

    prefetchFullRoute({ prefetch }, '/v51/modal/v51/characters/林若悠');

    expect(prefetch).toHaveBeenCalledTimes(1);
    expect(prefetch).toHaveBeenCalledWith(
      '/v51/modal/v51/characters/林若悠',
      { kind: 'full', onInvalidate: expect.any(Function) },
    );
  });

  it('deduplicates repeated prefetches for the same href across remounts', () => {
    const prefetch = jest.fn();
    const router = { prefetch };

    prefetchFullRoute(router, '/v51/modal/v51/characters/林若悠');
    prefetchFullRoute(router, '/v51/modal/v51/characters/林若悠');
    prefetchFullRoute(router, '/v51/modal/v51/characters/林若悠');

    expect(prefetch).toHaveBeenCalledTimes(1);
  });

  it('still prefetches distinct hrefs', () => {
    const prefetch = jest.fn();
    const router = { prefetch };

    prefetchFullRoute(router, '/v51/modal/v51/characters/林若悠');
    prefetchFullRoute(router, '/v51/modal/v51/characters/苏明月');

    expect(prefetch).toHaveBeenCalledTimes(2);
  });

  it('allows a route to be prefetched again after Next invalidates the cached data', () => {
    const prefetch = jest.fn();
    const router = { prefetch };
    const href = '/v51/modal/v51/characters/林若悠';

    prefetchFullRoute(router, href);
    const options = prefetch.mock.calls[0]?.[1];
    options.onInvalidate();
    prefetchFullRoute(router, href);

    expect(prefetch).toHaveBeenCalledTimes(2);
    expect(prefetch).toHaveBeenLastCalledWith(
      href,
      { kind: 'full', onInvalidate: expect.any(Function) },
    );
  });

  it('allows a full route prefetch to upgrade an earlier automatic prefetch', () => {
    const prefetch = jest.fn();
    const router = { prefetch };
    const href = '/v51/modal/v51/characters/林若悠';

    prefetchRoute(router, href, { kind: 'auto' });
    prefetchFullRoute(router, href);

    expect(prefetch).toHaveBeenCalledTimes(2);
    expect(prefetch).toHaveBeenNthCalledWith(1, href, { onInvalidate: expect.any(Function) });
    expect(prefetch).toHaveBeenNthCalledWith(2, href, { kind: 'full', onInvalidate: expect.any(Function) });
  });

  it('is a no-op when the router cannot prefetch', () => {
    expect(() => prefetchFullRoute({}, '/v51/modal/v51/characters/林若悠')).not.toThrow();
  });
});

describe('prefetchFullModalRoute', () => {
  beforeEach(() => {
    resetPrefetchedRoutes();
  });

  it('deduplicates non-gallery modal hrefs that only differ by client-only query or hash state', () => {
    const prefetch = jest.fn();
    const router = { prefetch };

    prefetchFullModalRoute(router, '/v51/characters/%E6%9E%97?portrait=female#bio');
    prefetchFullModalRoute(router, '/v51/characters/%E6%9E%97?share=x#portrait');
    prefetchFullModalRoute(router, '/v51/characters/%E6%9E%97');

    expect(prefetch).toHaveBeenCalledTimes(1);
    expect(prefetch).toHaveBeenCalledWith(
      '/v51/characters/%E6%9E%97',
      { kind: 'full', onInvalidate: expect.any(Function) },
    );
  });

  it('preserves gallery background search when prefetching hidden modal routes', () => {
    const prefetch = jest.fn();
    const router = { prefetch };

    prefetchFullModalRoute(router, '/v51/modal/v51/characters/%E6%9E%97?q=%E7%8E%89&share=x#bio');
    prefetchFullModalRoute(router, '/v51/modal/v51/characters/%E6%9E%97?q=%E7%8E%89#portrait');

    expect(prefetch).toHaveBeenCalledTimes(1);
    expect(prefetch).toHaveBeenCalledWith(
      '/v51/modal/v51/characters/%E6%9E%97?q=%E7%8E%89',
      { kind: 'full', onInvalidate: expect.any(Function) },
    );
  });
});

describe('prefetchModalThumbnail', () => {
  beforeEach(() => {
    document.head.replaceChildren();
    document.body.replaceChildren();
  });

  it('preloads thumbnail before the same image is present in the document', () => {
    const imageHref = 'https://cdn.daoyuan.mayuworld.com/characters/images/lin.thumb.webp';

    prefetchModalThumbnail(imageHref);

    expect(document.head.querySelector(`link[rel="preload"][as="image"][href="${imageHref}"]`)).not.toBeNull();
  });

  it('skips thumbnail preload when the same image is already in the document but not loaded yet', () => {
    const imageHref = 'https://cdn.daoyuan.mayuworld.com/characters/images/lin.thumb.webp';
    const image = document.createElement('img');
    image.src = imageHref;
    document.body.append(image);

    prefetchModalThumbnail(imageHref);

    expect(document.head.querySelector('link[rel="preload"][as="image"]')).toBeNull();
  });

  it('skips thumbnail preload when the same image is already loaded in the document', () => {
    const imageHref = 'https://cdn.daoyuan.mayuworld.com/characters/images/lin.thumb.webp';
    const image = document.createElement('img');
    image.src = imageHref;
    Object.defineProperties(image, {
      complete: { configurable: true, value: true },
      naturalWidth: { configurable: true, value: 450 },
    });
    document.body.append(image);

    prefetchModalThumbnail(imageHref);

    expect(document.head.querySelector('link[rel="preload"][as="image"]')).toBeNull();
  });
});
