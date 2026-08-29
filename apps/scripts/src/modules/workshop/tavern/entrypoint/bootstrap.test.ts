import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  DAOYUAN_WORKSHOP_PUBLIC_API_KEY,
  WORKSHOP_TAVERN_BRIDGE_KEY,
  WORKSHOP_TAVERN_RUNTIME_KEY,
  type DaoyuanWorkshopRuntime,
} from '../runtime/contracts';
import { WORKSHOP_ENTRY_INDEX_STATE_EVENT } from '../runtime/entry-index-state';
import { createWorkshopTavernOwnerBridge } from './owner-bridge';
import { registerWorkshopOpenButtonEvent } from './open-button-event';
import { registerWorkshopSlashCommand } from './slash-command';

import {
  bootstrapWorkshopTavern,
  controllerUrlForBootstrap,
  runWorkshopTavernBootstrap,
} from './bootstrap';

vi.mock('./owner-bridge', () => ({
  createWorkshopTavernOwnerBridge: vi.fn(() => Object.freeze({})),
}));

vi.mock('./open-button-event', () => ({
  registerWorkshopOpenButtonEvent: vi.fn(),
}));

vi.mock('./slash-command', () => ({
  registerWorkshopSlashCommand: vi.fn(),
}));

function registration() {
  return {
    releaseId: 'release-1',
    channel: 'preview' as const,
    workshopOrigin: window.location.origin,
  };
}

function sourceWindow(): Window {
  return { parent: window } as unknown as Window;
}

function ownedRuntime(): DaoyuanWorkshopRuntime {
  const open = vi.fn();
  const api = Object.freeze({
    open,
    getEntry: vi.fn(),
    getImages: vi.fn(),
  });
  return Object.freeze({
    api,
    characters: Object.freeze({
      rand: vi.fn(),
      randLegacy: vi.fn(),
    }),
    registerBridge: vi.fn(),
    open,
    close: vi.fn(),
    uninstall: vi.fn(),
  });
}

function mountRuntime(runtime: DaoyuanWorkshopRuntime): void {
  (window as unknown as Record<string, unknown>)[
    WORKSHOP_TAVERN_RUNTIME_KEY
  ] = runtime;
}

afterEach(() => {
  document.body.replaceChildren();
  delete (window as unknown as Record<string, unknown>)[
    WORKSHOP_TAVERN_RUNTIME_KEY
  ];
  delete (window as unknown as Record<string, unknown>)[
    WORKSHOP_TAVERN_BRIDGE_KEY
  ];
  delete (window as unknown as Record<string, unknown>)[
    DAOYUAN_WORKSHOP_PUBLIC_API_KEY
  ];
  vi.clearAllMocks();
});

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

  it('reports a rejected bootstrap promise at the entrypoint owner', async () => {
    const consoleError = vi.spyOn(console, 'error')
      .mockImplementation(() => undefined);

    try {
      runWorkshopTavernBootstrap({
        sourceWindow: window,
        moduleUrl: 'https://cdn.example.com/daoyuan-workshop-controller.js',
        registration: registration(),
        initializeGlobal: undefined,
      });

      await vi.waitFor(() => {
        expect(consoleError).toHaveBeenCalledWith(
          expect.stringContaining('bootstrap'),
          expect.any(TypeError),
        );
      });
    } finally {
      consoleError.mockRestore();
    }
  });
});

describe('Workshop Tavern global discovery', () => {
  it('publishes the exact owned facade through initializeGlobal', async () => {
    document.body.innerHTML = '<main id="chat"></main>';
    const runtime = ownedRuntime();
    mountRuntime(runtime);
    const initializeGlobal = vi.fn((name: string, value: unknown) => {
      (window as unknown as Record<string, unknown>)[name] = value;
    });
    const bootstrapSourceWindow = sourceWindow();
    const observedPublicApis: unknown[] = [];
    const onEntryState = () => {
      observedPublicApis.push((window as unknown as Record<string, unknown>)[
        DAOYUAN_WORKSHOP_PUBLIC_API_KEY
      ]);
    };
    window.addEventListener(WORKSHOP_ENTRY_INDEX_STATE_EVENT, onEntryState);

    let result: DaoyuanWorkshopRuntime;
    let repeated: DaoyuanWorkshopRuntime;
    try {
      result = await bootstrapWorkshopTavern({
        sourceWindow: bootstrapSourceWindow,
        moduleUrl: 'https://cdn.example.com/daoyuan-workshop-controller.js',
        registration: registration(),
        initializeGlobal,
      });
      repeated = await bootstrapWorkshopTavern({
        sourceWindow: bootstrapSourceWindow,
        moduleUrl: 'https://cdn.example.com/daoyuan-workshop-controller.js',
        registration: registration(),
        initializeGlobal,
      });
    } finally {
      window.removeEventListener(WORKSHOP_ENTRY_INDEX_STATE_EVENT, onEntryState);
    }

    expect(result).toBe(runtime);
    expect(repeated).toBe(runtime);
    expect(runtime.registerBridge).toHaveBeenCalledTimes(2);
    expect(initializeGlobal).toHaveBeenCalledWith(
      DAOYUAN_WORKSHOP_PUBLIC_API_KEY,
      runtime.api,
    );
    expect(initializeGlobal).toHaveBeenCalledTimes(2);
    expect((window as unknown as Record<string, unknown>)[
      DAOYUAN_WORKSHOP_PUBLIC_API_KEY
    ]).toBe(runtime.api);
    expect(observedPublicApis).toEqual([runtime.api]);
    expect(registerWorkshopSlashCommand).toHaveBeenCalledTimes(2);
    expect(registerWorkshopSlashCommand).toHaveBeenCalledWith(
      bootstrapSourceWindow,
      runtime.open,
    );
    expect(registerWorkshopOpenButtonEvent).toHaveBeenCalledTimes(2);
    expect(registerWorkshopOpenButtonEvent).toHaveBeenCalledWith(
      bootstrapSourceWindow,
      runtime.open,
    );
  });

  it('rejects a missing publisher before creating host side effects', async () => {
    document.body.innerHTML = '<main id="chat"></main>';
    const runtime = ownedRuntime();
    mountRuntime(runtime);

    await expect(bootstrapWorkshopTavern({
      sourceWindow: sourceWindow(),
      moduleUrl: 'https://cdn.example.com/daoyuan-workshop-controller.js',
      registration: registration(),
      initializeGlobal: undefined,
    })).rejects.toThrow('initializeGlobal');

    expect(createWorkshopTavernOwnerBridge).not.toHaveBeenCalled();
    expect(runtime.registerBridge).not.toHaveBeenCalled();
    expect((window as unknown as Record<string, unknown>)[
      WORKSHOP_TAVERN_BRIDGE_KEY
    ]).toBeUndefined();
  });

  it('rejects a foreign public name before registering the bridge', async () => {
    document.body.innerHTML = '<main id="chat"></main>';
    const runtime = ownedRuntime();
    const foreignApi = Object.freeze({ open: vi.fn() });
    mountRuntime(runtime);
    (window as unknown as Record<string, unknown>)[
      DAOYUAN_WORKSHOP_PUBLIC_API_KEY
    ] = foreignApi;
    const initializeGlobal = vi.fn();

    await expect(bootstrapWorkshopTavern({
      sourceWindow: sourceWindow(),
      moduleUrl: 'https://cdn.example.com/daoyuan-workshop-controller.js',
      registration: registration(),
      initializeGlobal,
    })).rejects.toThrow('public API is already owned');

    expect(createWorkshopTavernOwnerBridge).not.toHaveBeenCalled();
    expect(runtime.registerBridge).not.toHaveBeenCalled();
    expect(initializeGlobal).not.toHaveBeenCalled();
    expect((window as unknown as Record<string, unknown>)[
      DAOYUAN_WORKSHOP_PUBLIC_API_KEY
    ]).toBe(foreignApi);
  });

  it('removes only a failed first publication exact value', async () => {
    document.body.innerHTML = '<main id="chat"></main>';
    const runtime = ownedRuntime();
    mountRuntime(runtime);
    const publicationError = new TypeError('publisher failed');
    const initializeGlobal = vi.fn((name: string, value: unknown) => {
      (window as unknown as Record<string, unknown>)[name] = value;
      throw publicationError;
    });
    const onEntryState = vi.fn();
    window.addEventListener(WORKSHOP_ENTRY_INDEX_STATE_EVENT, onEntryState);

    try {
      await expect(bootstrapWorkshopTavern({
        sourceWindow: sourceWindow(),
        moduleUrl: 'https://cdn.example.com/daoyuan-workshop-controller.js',
        registration: registration(),
        initializeGlobal,
      })).rejects.toBe(publicationError);
    } finally {
      window.removeEventListener(WORKSHOP_ENTRY_INDEX_STATE_EVENT, onEntryState);
    }

    expect((window as unknown as Record<string, unknown>)[
      WORKSHOP_TAVERN_RUNTIME_KEY
    ]).toBe(runtime);
    expect((window as unknown as Record<string, unknown>)[
      DAOYUAN_WORKSHOP_PUBLIC_API_KEY
    ]).toBeUndefined();
    expect(onEntryState).not.toHaveBeenCalled();
  });

  it('does not remove a foreign replacement after publisher failure', async () => {
    document.body.innerHTML = '<main id="chat"></main>';
    const runtime = ownedRuntime();
    const foreignApi = Object.freeze({ open: vi.fn() });
    mountRuntime(runtime);
    const publicationError = new TypeError('publisher failed');
    const initializeGlobal = vi.fn((name: string) => {
      (window as unknown as Record<string, unknown>)[name] = foreignApi;
      throw publicationError;
    });

    await expect(bootstrapWorkshopTavern({
      sourceWindow: sourceWindow(),
      moduleUrl: 'https://cdn.example.com/daoyuan-workshop-controller.js',
      registration: registration(),
      initializeGlobal,
    })).rejects.toBe(publicationError);

    expect((window as unknown as Record<string, unknown>)[
      DAOYUAN_WORKSHOP_PUBLIC_API_KEY
    ]).toBe(foreignApi);
  });
});
