import { describe, expect, it, vi } from 'vitest';
import {
  installTavernBridge,
  readTavernBridge,
  type TavernBridge,
} from './tavern-window-bridge';
import { importWindowModule } from '@daoyuan/embed/host/window-module';
import {
  runtimeModuleUrlFor,
  termIndexUrlFor,
} from '../../entrypoint/runtime-url';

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

  it('reads the installed bridge before the runtime window Helper globals', () => {
    const installed: TavernBridge = { tavern_events: { MESSAGE_UPDATED: 'message_updated' } };
    const ownEventOn = vi.fn();
    const runtimeWindow = { eventOn: ownEventOn } as unknown as Window;

    expect(readTavernBridge(runtimeWindow)).toEqual({ eventOn: ownEventOn });
    installTavernBridge(runtimeWindow, installed);
    expect(readTavernBridge(runtimeWindow)).toBe(installed);
  });

  it('injects namespaced widget modules with caller-owned configuration', () => {
    importWindowModule(window, 'https://cdn.daoyuan.example/widget.js', {
      dataset: { appOrigin: 'https://preview.daoyuan.example', daoyuanApplause: '' },
      onSettled: () => undefined,
    });

    const script = document.querySelector<HTMLScriptElement>('script[data-daoyuan-applause]');
    expect(script?.type).toBe('module');
    expect(script?.dataset.appOrigin).toBe('https://preview.daoyuan.example');
    script?.remove();
  });
});
