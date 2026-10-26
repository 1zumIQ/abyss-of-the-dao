import { describe, expect, it, vi } from 'vitest';
import {
  createTavernBridgeFromWindow,
  findAccessibleParentTavernWindow,
  installTavernBridge,
} from './tavern-window-bridge';
import { injectWindowModule } from '@daoyuan/ui/embed/window-module';
import {
  runtimeModuleUrlFor,
  termIndexUrlFor,
} from '../../entrypoint/runtime-url';
import type { TavernBridge } from './scan-eligibility';

describe('daoyuan term widget loader helpers', () => {
  it('resolves the runtime module next to the public loader URL', () => {
    expect(runtimeModuleUrlFor('http://127.0.0.1:3000/scripts/prod/latest/daoyuan-term-widget.js'))
      .toBe('http://127.0.0.1:3000/scripts/prod/latest/daoyuan-term-widget.runtime.js');
    expect(runtimeModuleUrlFor('https://cdn.daoyuan.mayuworld.com/scripts/prod/latest/daoyuan-term-widget.min.js?v=20260706'))
      .toBe('https://cdn.daoyuan.mayuworld.com/scripts/prod/latest/daoyuan-term-widget.runtime.min.js?v=20260706');
  });

  it('resolves the term index next to loader and runtime bundle URLs', () => {
    expect(termIndexUrlFor(
      'https://cdn.daoyuan.mayuworld.com/scripts/preview/latest/daoyuan-term-widget.min.js?v=20260722',
    )).toBe(
      'https://cdn.daoyuan.mayuworld.com/scripts/preview/latest/term-index/latest.json?v=20260722',
    );
    expect(termIndexUrlFor(
      'http://127.0.0.1:3000/scripts/preview/latest/daoyuan-term-widget.runtime.js',
      'v52',
    )).toBe('http://127.0.0.1:3000/scripts/preview/latest/term-index/v52.json');
  });

  it('captures JS-Slash-Runner Tavern Helper APIs from the script iframe window', () => {
    const eventOn = vi.fn();
    const eventMakeFirst = vi.fn();
    const retrieveDisplayedMessage = vi.fn();
    const getChatMessages = vi.fn();
    const sourceWindow = {
      eventOn,
      eventMakeFirst,
      tavern_events: {
        CHARACTER_MESSAGE_RENDERED: 'character_message_rendered',
      },
      retrieveDisplayedMessage,
      getChatMessages,
    } as unknown as Window;

    const bridge = createTavernBridgeFromWindow(sourceWindow);

    expect(bridge).toEqual({
      eventOn,
      eventMakeFirst,
      tavern_events: {
        CHARACTER_MESSAGE_RENDERED: 'character_message_rendered',
      },
      retrieveDisplayedMessage,
      getChatMessages,
    });
  });

  it('stores the captured bridge on the parent runtime window', () => {
    const bridge: TavernBridge = {
      eventOn: vi.fn(() => undefined),
      tavern_events: { MESSAGE_UPDATED: 'message_updated' },
    };
    const parentWindow = {} as Window & {
      __DaoYuanTermWidgetTavernBridge__?: typeof bridge;
    };

    installTavernBridge(parentWindow, bridge);

    expect(parentWindow.__DaoYuanTermWidgetTavernBridge__).toBe(bridge);
  });

  it('detects the accessible SillyTavern parent surface', () => {
    const parentWindow = {
      document: {
        querySelector: vi.fn(() => ({})),
      },
    } as unknown as Window;
    const childWindow = { parent: parentWindow } as unknown as Window;

    expect(findAccessibleParentTavernWindow(childWindow)).toBe(parentWindow);
  });

  it('walks through nested frames until it finds the SillyTavern surface', () => {
    const tavernWindow = {
      document: {
        querySelector: vi.fn(() => ({})),
      },
      parent: undefined,
    } as unknown as Window;
    const wrapperWindow = {
      document: {
        querySelector: vi.fn(() => null),
      },
      parent: tavernWindow,
    } as unknown as Window;
    const childWindow = { parent: wrapperWindow } as unknown as Window;

    expect(findAccessibleParentTavernWindow(childWindow)).toBe(tavernWindow);
  });

  it('injects namespaced widget modules with caller-owned configuration', async () => {
    await injectWindowModule(window, 'export {};', {
      appOrigin: 'https://preview.daoyuan.example',
      daoyuanApplause: '',
    });

    const script = document.querySelector<HTMLScriptElement>('script[data-daoyuan-applause]');
    expect(script?.type).toBe('module');
    expect(script?.dataset.appOrigin).toBe('https://preview.daoyuan.example');
    script?.remove();
  });
});
