import { afterEach, describe, expect, it, vi } from 'vitest';
import type { EffectRunner } from '@daoyuan/effect-kit/run';
import { makeTestRunner } from '@daoyuan/effect-kit/testing';
import { cleanModalRoutePath, resolveModalRoute } from './route-path';
import { isRootModalSlotPath, parseCanonicalModalRoute, rootModalSlotPath } from './canonical-modal-route';
import { scheduleModalDisplayPath } from './route-history';

describe('modal route contracts', () => {
  it('removes display query state while retaining hashes', () => {
    expect(resolveModalRoute('/v51?foo=bar#top')).toEqual({ href: '/v51#top' });
    expect(cleanModalRoutePath('/v51/characters/%E6%9E%97?foo=bar#bio')).toBe('/v51/characters/%E6%9E%97#bio');
  });

  it('parses canonical character routes and keeps only valid display state', () => {
    const route = parseCanonicalModalRoute(
      '/v52/characters/%E9%9F%A9%E7%AB%8B?portrait=female&share=x#portrait',
    );

    expect(route).toEqual({
      kind: 'character',
      version: 'v52',
      name: '%E9%9F%A9%E7%AB%8B',
      hash: '#portrait',
      displayPath: '/v52/characters/%E9%9F%A9%E7%AB%8B?portrait=female#portrait',
    });
    expect(route && rootModalSlotPath(route, '?q=%E9%9F%A9')).toBe(
      '/modal/v52/characters/%E9%9F%A9%E7%AB%8B?q=%E9%9F%A9#portrait',
    );
  });

  it('parses canonical lore routes without leaking display query state', () => {
    const route = parseCanonicalModalRoute(
      '/v51/lore/%E5%A2%83%E7%95%8C%E4%BD%93%E7%B3%BB/10-%E5%A2%83%E7%95%8C?ignored=1#entry',
    );

    expect(route).toEqual({
      kind: 'lore',
      version: 'v51',
      category: '%E5%A2%83%E7%95%8C%E4%BD%93%E7%B3%BB',
      entry: '10-%E5%A2%83%E7%95%8C',
      hash: '#entry',
      displayPath: '/v51/lore/%E5%A2%83%E7%95%8C%E4%BD%93%E7%B3%BB/10-%E5%A2%83%E7%95%8C#entry',
    });
    expect(route && rootModalSlotPath(route)).toBe(
      '/modal/v51/lore/%E5%A2%83%E7%95%8C%E4%BD%93%E7%B3%BB/10-%E5%A2%83%E7%95%8C#entry',
    );
  });

  it('recognizes only the shared modal slot path shape', () => {
    expect(isRootModalSlotPath('/modal/v51/characters/%E6%9E%97')).toBe(true);
    expect(isRootModalSlotPath('/modal/v51/lore/%E5%A2%83%E7%95%8C/10-%E5%A2%83%E7%95%8C')).toBe(true);
    expect(isRootModalSlotPath('/v49/modal/v51/characters/%E6%9E%97')).toBe(false);
    expect(isRootModalSlotPath('/modal/v51/characters')).toBe(false);
    expect(isRootModalSlotPath('/modal/v51/characters/%E6%9E%97/extra')).toBe(false);
    expect(isRootModalSlotPath('/modal/v51/lore/%E5%A2%83%E7%95%8C/10-%E5%A2%83%E7%95%8C/extra')).toBe(false);
    expect(parseCanonicalModalRoute('/v51')).toBeUndefined();
  });
});

describe('modal display path scheduling', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  /** Animation frames requested and not yet run, run on demand as paints would. */
  function stubAnimationFrames() {
    const frames = new Map<number, FrameRequestCallback>();
    let nextFrame = 1;
    vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => {
      const handle = nextFrame++;
      frames.set(handle, callback);
      return handle;
    });
    vi.stubGlobal('cancelAnimationFrame', (handle: number) => {
      frames.delete(handle);
    });
    return {
      /** Runs the frames due now, as one paint does; frames they request wait for the next paint. */
      paint() {
        const due = [...frames];
        frames.clear();
        for (const [, callback] of due) callback(0);
      },
    };
  }

  function scheduleFemalePortrait(runner?: EffectRunner) {
    window.history.replaceState({}, '', '/v51');
    const canonicalPath = '/v51/characters/%E6%9E%97%E8%8B%A5%E6%82%A0';
    const cancel = scheduleModalDisplayPath(
      `${canonicalPath}?portrait=female` as import('next').Route,
      `/modal${canonicalPath}` as import('next').Route,
      runner === undefined ? {} : { runner },
    );
    return { canonicalPath, cancel };
  }

  it('projects the canonical portrait address as soon as the localized modal transport commits', () => {
    const frames = stubAnimationFrames();
    const { canonicalPath } = scheduleFemalePortrait();
    window.history.replaceState({}, '', `/zh/modal${canonicalPath}`);

    frames.paint();

    expect(window.location.pathname).toBe(canonicalPath);
    expect(window.location.search).toBe('?portrait=female');
  });

  it('cancels animation-frame retries before they can overwrite a later portrait selection', () => {
    const frames = stubAnimationFrames();
    const { canonicalPath, cancel } = scheduleFemalePortrait();
    frames.paint();
    cancel?.();
    window.history.replaceState({}, '', `${canonicalPath}?portrait=male`);

    for (let paint = 0; paint < 60; paint += 1) frames.paint();

    expect(window.location.pathname).toBe(canonicalPath);
    expect(window.location.search).toBe('?portrait=male');
  });

  it('cancels timed retries before they can overwrite a later portrait selection on a page without animation frames', async () => {
    vi.stubGlobal('requestAnimationFrame', undefined);
    const test = makeTestRunner();
    const { canonicalPath, cancel } = scheduleFemalePortrait(test.runner);
    await test.advance(20);
    cancel?.();
    window.history.replaceState({}, '', `${canonicalPath}?portrait=male`);

    await test.advance(1_000);

    expect(window.location.pathname).toBe(canonicalPath);
    expect(window.location.search).toBe('?portrait=male');
    await test.dispose();
  });
});
