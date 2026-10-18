import { describe, expect, it, vi } from 'vitest';

import {
  controllerUrlForBootstrap,
  createWorkshopTavernBridge,
} from './bootstrap';

describe('Workshop Tavern bootstrap URL', () => {
  it.each([
    [
      'https://cdn.example.com/scripts/prod/latest/daoyuan-workshop.js',
      'https://cdn.example.com/scripts/prod/latest/daoyuan-workshop-controller.js',
    ],
    [
      'https://cdn.example.com/scripts/preview/latest/daoyuan-workshop.min.js',
      'https://cdn.example.com/scripts/preview/latest/daoyuan-workshop-controller.min.js',
    ],
    [
      'https://cdn.example.com/scripts/prod/releases/release-1/daoyuan-workshop.min.js',
      'https://cdn.example.com/scripts/prod/releases/release-1/daoyuan-workshop-controller.min.js',
    ],
  ])('keeps bootstrap and controller on the same channel/release', (input, expected) => {
    expect(controllerUrlForBootstrap(input)).toBe(expected);
  });

  it('rejects a non-Workshop bootstrap URL', () => {
    expect(() => controllerUrlForBootstrap(
      'https://cdn.example.com/scripts/prod/latest/other.js',
    )).toThrow('not canonical');
  });
});

describe('Workshop Tavern lifecycle bridge', () => {
  it('exposes a narrow chat-change subscription and preserves cleanup', () => {
    const stop = vi.fn();
    const listener = vi.fn();
    const eventOn = vi.fn(() => ({ stop }));
    const getTavernVersion = vi.fn(() => '1.18.0');
    const source = {
      eventOn,
      getTavernVersion,
      getCurrentCharacterId: vi.fn(),
      getCurrentCharacterName: vi.fn(),
      getWorldbookNames: vi.fn(),
      getCharWorldbookNames: vi.fn(),
      getWorldbook: vi.fn(),
      getTavernRegexes: vi.fn(),
      replaceTavernRegexes: vi.fn(),
      createOrReplaceWorldbook: vi.fn(),
      rebindCharWorldbooks: vi.fn(),
    } as unknown as Window;

    const bridge = createWorkshopTavernBridge(source);
    const subscription = (
      bridge.onChatChanged as (callback: () => void) => { stop(): void }
    )(listener);
    subscription.stop();

    expect(eventOn).toHaveBeenCalledWith('chat_id_changed', listener);
    expect(stop).toHaveBeenCalledOnce();
    expect(bridge.getTavernVersion).toEqual(expect.any(Function));
    expect((bridge.getTavernVersion as () => string)()).toBe('1.18.0');
    expect(getTavernVersion).toHaveBeenCalledOnce();
    expect(bridge).not.toHaveProperty('eventOn');
  });
});
