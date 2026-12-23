import { createVirtualTimers } from '@daoyuan/effect-kit/testing/virtual-timers';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { resolveWorkshopTavernCharacterRefresh } from './character-refresh';

function source(context: Record<string, unknown>): Window {
  return { SillyTavern: { getContext: () => context } } as unknown as Window;
}

afterEach(() => {
  document.head.replaceChildren();
});

describe('Workshop native character refresh', () => {
  it('uses the context function with its receiver without requiring a native script', async () => {
    const refreshed: string[] = [];
    const context = {
      refreshed,
      getOneCharacter(this: { refreshed: string[] }, avatar: string) {
        this.refreshed.push(avatar);
      },
    };
    const refresh = await resolveWorkshopTavernCharacterRefresh(source(context), window);
    await refresh('exact-avatar.png');
    expect(refreshed).toEqual(['exact-avatar.png']);
  });

  it('rejects a missing context as context-unavailable after one getContext()', async () => {
    const getContext = vi.fn(() => null);
    const outcome = resolveWorkshopTavernCharacterRefresh({ SillyTavern: { getContext } } as unknown as Window, window);

    await expect(outcome).rejects.toMatchObject({ reason: 'context-unavailable' });
    expect(getContext).toHaveBeenCalledOnce();
  });

  it('rejects a missing native script without inventing a module URL', async () => {
    await expect(resolveWorkshopTavernCharacterRefresh(source({}), window))
      .rejects.toThrow('native script module is unavailable');
  });

  it('bounds waiting when the host never evaluates the injected module', async () => {
    const timers = createVirtualTimers();
    const script = document.createElement('script');
    script.type = 'module';
    script.src = new URL('script.js', document.baseURI).href;
    document.head.append(script);
    const outcome = resolveWorkshopTavernCharacterRefresh(source({}), window, timers.port);
    const rejected = expect(outcome).rejects.toThrow('did not become ready');
    timers.advance(20_000);
    await rejected;
    expect(Object.keys(window).filter((key) => key.startsWith('__daoyuanCharacterRefresh_'))).toEqual([]);
  });

  it.each([
    ['could not be loaded', new TypeError('Failed to fetch'), 'character-refresh-load-failed'],
    ['has no refresh function', undefined, 'character-refresh-unavailable'],
  ])('tells a native script that %s from the other', async (_case, cause, reason) => {
    const script = document.createElement('script');
    script.type = 'module';
    script.src = new URL('script.js', document.baseURI).href;
    document.head.append(script);
    const outcome = resolveWorkshopTavernCharacterRefresh(source({}), window, createVirtualTimers().port).catch((error: unknown) => error);
    // The injected module answers through this callback.
    const key = Object.getOwnPropertyNames(window).find((name) => name.startsWith('__daoyuanCharacterRefresh_'))!;
    (Reflect.get(window, key) as (value: unknown, error?: unknown) => void)(undefined, cause);
    expect(await outcome).toMatchObject({ reason, ...(cause && { cause }) });
  });
});
