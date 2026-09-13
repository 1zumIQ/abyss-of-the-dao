import { afterEach, describe, expect, it, vi } from 'vitest';
import { resolveWorkshopTavernCharacterRefresh } from './character-refresh';

function source(context: Record<string, unknown>): Window {
  return { SillyTavern: { getContext: () => context } } as unknown as Window;
}

afterEach(() => {
  document.head.replaceChildren();
  vi.useRealTimers();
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

  it('rejects a missing native script without inventing a module URL', async () => {
    await expect(resolveWorkshopTavernCharacterRefresh(source({}), window))
      .rejects.toThrow('native script module is unavailable');
  });

  it('bounds waiting when the host never evaluates the injected module', async () => {
    vi.useFakeTimers();
    const script = document.createElement('script');
    script.type = 'module';
    script.src = new URL('script.js', document.baseURI).href;
    document.head.append(script);
    const outcome = resolveWorkshopTavernCharacterRefresh(source({}), window);
    const rejected = expect(outcome).rejects.toThrow('did not become ready');
    await vi.advanceTimersByTimeAsync(20_000);
    await rejected;
  });
});
