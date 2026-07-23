import { afterEach, describe, expect, it } from 'vitest';

import {
  WORKSHOP_TAVERN_BRIDGE_KEY,
  WORKSHOP_TAVERN_HOST_API_KEY,
} from './contracts';
import { installWorkshopTavernHost } from './host';

const buttonId = 'daoyuan-workshop-open-button';
const modalId = 'daoyuan-workshop-modal';

class FakeMessagePort extends EventTarget {
  postMessage(): void {}
  start(): void {}
  close(): void {}
}

class FakeMessageChannel {
  readonly port1 = new FakeMessagePort();
  readonly port2 = new FakeMessagePort();
}

function installBridge(): void {
  const noArgs = () => undefined;
  Object.assign(window as unknown as Record<string, unknown>, {
    [WORKSHOP_TAVERN_BRIDGE_KEY]: {
      getCurrentCharacterId: noArgs,
      getCurrentCharacterName: noArgs,
      getWorldbookNames: noArgs,
      getCharWorldbookNames: noArgs,
      getWorldbook: noArgs,
      getTavernRegexes: noArgs,
      replaceTavernRegexes: noArgs,
      createOrReplaceWorldbook: noArgs,
      rebindCharWorldbooks: noArgs,
    },
  });
}

function registration(releaseId: string) {
  return {
    releaseId,
    channel: 'preview' as const,
    workshopOrigin: window.location.origin,
  };
}

afterEach(() => {
  document.getElementById(buttonId)?.remove();
  document.getElementById(modalId)?.remove();
  document.getElementById('daoyuan-workshop-host-styles')?.remove();
  delete (window as unknown as Record<string, unknown>)[
    WORKSHOP_TAVERN_HOST_API_KEY
  ];
  delete (window as unknown as Record<string, unknown>)[
    WORKSHOP_TAVERN_BRIDGE_KEY
  ];
});

describe('Workshop Tavern parent host', () => {
  it('keeps one button across repeated bootstrap registration', () => {
    installBridge();
    const first = installWorkshopTavernHost(registration('release-1'));
    const second = installWorkshopTavernHost(registration('release-2'));

    expect(second).toBe(first);
    expect(document.querySelectorAll(`#${buttonId}`)).toHaveLength(1);

    first.uninstall();
    expect(document.getElementById(buttonId)).toBeNull();
    first.registerBridge(registration('release-3'));
    expect(document.querySelectorAll(`#${buttonId}`)).toHaveLength(1);
  });

  it('keeps the modal blocked after controller hot reload', () => {
    const originalMessageChannel = globalThis.MessageChannel;
    Object.assign(globalThis, { MessageChannel: FakeMessageChannel });
    try {
      installBridge();
      const api = installWorkshopTavernHost(registration('release-1'));
      document.getElementById(buttonId)?.click();

      const modal = document.getElementById(modalId);
      expect(modal?.hidden).toBe(false);
      expect(modal?.querySelector('iframe')).not.toBeNull();

      api.registerBridge(registration('release-2'));
      expect(modal?.hidden).toBe(false);
      expect(modal?.querySelector('iframe')).toBeNull();
      expect(modal?.textContent).toContain('控制器已重新加载');
      const reload = [...(modal?.querySelectorAll('button') ?? [])]
        .find((button) => button.textContent === '重新加载');
      expect(reload?.hidden).toBe(false);
    } finally {
      Object.assign(globalThis, { MessageChannel: originalMessageChannel });
    }
  });
});
