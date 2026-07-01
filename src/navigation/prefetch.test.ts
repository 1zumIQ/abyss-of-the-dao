import { prefetchFullRoute, prefetchModalThumbnail, resetPrefetchedRoutes } from './prefetch';

describe('prefetchFullRoute', () => {
  beforeEach(() => {
    resetPrefetchedRoutes();
  });

  it('issues a single full-route prefetch for a given href', () => {
    const prefetch = jest.fn();

    prefetchFullRoute({ prefetch }, '/v51/modal/v51/characters/林若悠');

    expect(prefetch).toHaveBeenCalledTimes(1);
    expect(prefetch).toHaveBeenCalledWith('/v51/modal/v51/characters/林若悠', { kind: 'full' });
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

  it('is a no-op when the router cannot prefetch', () => {
    expect(() => prefetchFullRoute({}, '/v51/modal/v51/characters/林若悠')).not.toThrow();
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
