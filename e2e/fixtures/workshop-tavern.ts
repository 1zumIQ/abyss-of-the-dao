import type { Page } from '@playwright/test';
import { installJsSlashRunnerParentProtection } from './js-slash-runner-parent';

export type TavernFixture = {
  characterId: string;
  calls: Record<string, number>;
  buttons: ScriptButtonFixture[];
  initialPublicApi?: unknown;
  publicApiWait?: Promise<void>;
  slashCommands: Record<string, SlashCommandFixture>;
  slashCommandRegistrations: SlashCommandFixture[];
  emitButtonClicked(name: string): void;
  emitChatChanged(): void;
};

export type ScriptButtonFixture = Readonly<{ name: string; visible: boolean }>;

type SlashCommandFixture = Readonly<{
  name: string;
  callback(): unknown;
  helpString: string;
}>;

export type SlashCommandSourceWindowFixture = Window & Readonly<{
  SillyTavern?: Readonly<{
    SlashCommandParser?: Readonly<{
      commands: Record<string, SlashCommandFixture>;
    }>;
  }>;
}>;

export async function installWorkshopBootstrap(
  page: Page,
  bundleUrl: string,
  options: Readonly<{
    waitForPublicApiBeforeLoad?: boolean;
    newRunner?: boolean;
    jsSlashRunnerCleanup?: boolean;
    nativeCharacterRefresh?: boolean;
  }> = {},
): Promise<void> {
  const cleanupProtectorSource = options.jsSlashRunnerCleanup
    ? installJsSlashRunnerParentProtection.toString()
    : undefined;
  await page.evaluate(installWorkshopBootstrapInDocument, {
    bundleUrl, ...options, cleanupProtectorSource,
  });
}

/** Installs business/helper fixtures in a runner without changing host geometry. */
async function installWorkshopBootstrapInDocument({
  bundleUrl,
  waitForPublicApiBeforeLoad,
  newRunner,
  cleanupProtectorSource,
  nativeCharacterRefresh,
}: Readonly<{
  bundleUrl: string;
  waitForPublicApiBeforeLoad?: boolean;
  newRunner?: boolean;
  cleanupProtectorSource?: string;
  nativeCharacterRefresh?: boolean;
}>): Promise<void> {
  type Subscription = Readonly<{ stop(): void }>;
  // Workshop subscribes to chat and Worldbook changes, and character-pool
  // preparation follows generation and World Info activation.
  const SUBSCRIBED_HOST_EVENTS = new Set([
    'chat_id_changed',
    'worldinfo_updated',
    'GENERATION_AFTER_COMMANDS',
    'generation_ended',
    'generation_stopped',
    'world_info_activated',
  ]);
  type FixtureState = TavernFixture & {
    cardName: string;
    bindings: { primary: string | null; additional: string[] };
    globalEvents: EventTarget;
    listeners: Map<string, Set<(...args: unknown[]) => void>>;
    regexes: unknown[];
    worldbooks: Record<string, unknown[]>;
  };
  const target = window as typeof window & {
    __workshopTavernFixture?: FixtureState;
  };
  const fixture: FixtureState = target.__workshopTavernFixture ?? {
    characterId: 'character-avatar.png',
    cardName: '桃幽',
    bindings: { primary: null, additional: [] },
    calls: {},
    globalEvents: new EventTarget(),
    listeners: new Map<string, Set<(...args: unknown[]) => void>>(),
    regexes: [],
    worldbooks: {},
    buttons: [{ name: '道渊工坊', visible: true }],
    slashCommands: {},
    slashCommandRegistrations: [],
    emitButtonClicked(name: string) {
      for (const listener of this.listeners.get(`button-event:${name}`) ?? []) {
        listener();
      }
    },
    emitChatChanged() {
      for (const listener of this.listeners.get('chat_id_changed') ?? []) {
        listener();
      }
    },
  };
  target.__workshopTavernFixture = fixture;
  const count = (name: string) => {
    fixture.calls[name] = (fixture.calls[name] ?? 0) + 1;
  };
  const currentCharacterData = () => {
    const data = {
      extensions: {
        regex_scripts: structuredClone(fixture.regexes),
        ...(fixture.bindings.primary === null
          ? {}
          : { world: fixture.bindings.primary }),
      },
    };
    const editor = document.querySelector<HTMLTextAreaElement>(
      '#character_json_data',
    );
    if (!editor) throw new TypeError('Missing character editor fixture');
    editor.value = JSON.stringify({ data });
    return data;
  };
  let runner = newRunner ? null : document.querySelector<HTMLIFrameElement>(
    'iframe[data-js-slash-runner]',
  );
  if (!runner) {
    runner = document.createElement('iframe');
    runner.id = `workshop-runner-${document.querySelectorAll('iframe[data-js-slash-runner]').length}`;
    runner.dataset.jsSlashRunner = '';
    runner.hidden = true;
    document.body.append(runner);
  }
  const runnerWindow = runner.contentWindow as Window & Record<string, unknown>;
  const bindGlobal = (name: string): void => {
    Object.defineProperty(runnerWindow, name, {
      configurable: true,
      get: () => (window as unknown as Record<string, unknown>)[name],
    });
  };
  Object.assign(runnerWindow, {
    // JS-Slash-Runner iframe/predefine.js copies the host's notification API.
    toastr: Reflect.get(window, 'toastr') as unknown,
    initializeGlobal(name: string, value: unknown) {
      (window as unknown as Record<string, unknown>)[name] = value;
      fixture.globalEvents.dispatchEvent(
        new Event(`global_${name}_initialized`),
      );
    },
    waitGlobalInitialized(name: string): Promise<void> {
      if (Object.hasOwn(window, name)) {
        bindGlobal(name);
        return Promise.resolve();
      }
      return new Promise((resolve) => {
        fixture.globalEvents.addEventListener(
          `global_${name}_initialized`,
          () => {
            bindGlobal(name);
            resolve();
          },
          { once: true },
        );
      });
    },
    getCurrentCharacterId() {
      count('getCurrentCharacterId');
      return fixture.characterId;
    },
    getCurrentCharacterName() {
      count('getCurrentCharacterName');
      return fixture.cardName;
    },
    getCharWorldbookNames() {
      count('getCharWorldbookNames');
      return structuredClone(fixture.bindings);
    },
    createOrReplaceWorldbook(name: string, entries: unknown[]) {
      count('createOrReplaceWorldbook');
      fixture.worldbooks[name] = structuredClone(entries);
      setTimeout(() => {
        for (
          const listener of fixture.listeners.get('worldinfo_updated') ?? []
        ) {
          listener(name, structuredClone(fixture.worldbooks[name]));
        }
      });
    },
    builtin: {
      saveSettings: async () => undefined,
    },
    eventOn(
      event: string,
      listener: (...args: unknown[]) => void,
    ): Subscription {
      count('eventOn');
      const isConfiguredButtonEvent = event.startsWith('button-event:')
        && fixture.buttons.some((button) => (
          `button-event:${button.name}` === event
        ));
      if (!SUBSCRIBED_HOST_EVENTS.has(event) && !isConfiguredButtonEvent) {
        throw new Error('Unexpected fixture event');
      }
      const listeners = fixture.listeners.get(event) ?? new Set();
      listeners.add(listener);
      fixture.listeners.set(event, listeners);
      return {
        stop() {
          count('stop');
          listeners.delete(listener);
          if (listeners.size === 0) fixture.listeners.delete(event);
        },
      };
    },
    eventRemoveListener(
      event: string,
      listener: (...args: unknown[]) => void,
    ) {
      count('eventRemoveListener');
      const listeners = fixture.listeners.get(event);
      listeners?.delete(listener);
      if (listeners?.size === 0) fixture.listeners.delete(event);
    },
    setCurrentCharLorebooks(input: unknown) {
      count('setCurrentCharLorebooks');
      if (
        typeof input !== 'object'
        || input === null
        || !Array.isArray((input as { additional?: unknown }).additional)
      ) {
        throw new TypeError('Invalid character Worldbook bindings');
      }
      fixture.bindings.additional = structuredClone(
        (input as { additional: string[] }).additional,
      );
    },
    getButtonEvent(name: string) {
      count('getButtonEvent');
      return `button-event:${name}`;
    },
    SillyTavern: {
      SlashCommandParser: {
        commands: fixture.slashCommands,
        addCommandObject(command: SlashCommandFixture) {
          count('addCommandObject');
          fixture.slashCommands[command.name] = command;
          fixture.slashCommandRegistrations.push(command);
        },
      },
      SlashCommand: {
        fromProps(properties: SlashCommandFixture) {
          count('fromProps');
          return { ...properties };
        },
      },
      getContext() {
        const characterData = currentCharacterData();
        return {
          characterId: 0,
          characters: [{
            avatar: fixture.characterId,
            data: characterData,
            json_data: JSON.stringify({ data: characterData }),
          }],
          extensionSettings: {
            disabledExtensions: [],
            character_allowed_regex: [fixture.characterId],
            preset_allowed_regex: {},
            regex: [],
          },
          getRequestHeaders: () => ({ 'Content-Type': 'application/json' }),
          getPresetManager: () => null,
          getOneCharacter: nativeCharacterRefresh ? undefined : async () => undefined,
          selectCharacterById: async () => undefined,
          reloadCurrentChat: async () => undefined,
          saveSettingsDebounced: () => {
            setTimeout(() => {
              for (const listener of fixture.listeners.get('settings_updated') ?? []) listener();
            });
          },
        };
      },
    },
    async fetch(input: RequestInfo | URL, init?: RequestInit) {
      const inputUrl = typeof input === 'string'
        ? input
        : input instanceof URL
          ? input.href
          : input.url;
      const pathname = new URL(inputUrl, window.location.href).pathname;
      const body = typeof init?.body === 'string'
        ? JSON.parse(init.body) as { name?: unknown }
        : {};
      let ok = true;
      let value: unknown;
      if (pathname === '/api/characters/get') {
        value = {
          data: currentCharacterData(),
        };
      } else if (pathname === '/api/settings/get') {
        value = {
          settings: JSON.stringify({
            world_info_settings: {
              world_info: {
                charLore: [{
                  name: fixture.characterId.replace(/\.[^/.]+$/u, ''),
                  extraBooks: fixture.bindings.additional,
                }],
              },
            },
          }),
          world_names: Object.keys(fixture.worldbooks),
        };
      } else if (pathname === '/api/worldinfo/get') {
        value = typeof body.name === 'string'
          ? fixture.worldbooks[body.name] ?? []
          : [];
      } else {
        ok = false;
        value = { error: 'Unexpected Tavern fixture route' };
      }
      return {
        ok,
        json: async () => structuredClone(value),
      };
    },
  });
  if (waitForPublicApiBeforeLoad) {
    fixture.publicApiWait = (
      runnerWindow.waitGlobalInitialized as (name: string) => Promise<void>
    )('DaoyuanWorkshopAPI');
  }
  const runnerDocument = runner.contentDocument;
  if (!runnerDocument) throw new Error('Missing JS-Slash-Runner document');
  if (cleanupProtectorSource && !runner.dataset.cleanupProtector) {
    // Install in the script realm, so native teardown also destroys its
    // proxy functions and event handlers just as the actual helper does.
    const protector = runnerDocument.createElement('script');
    protector.textContent = `(${cleanupProtectorSource})(window, ${JSON.stringify(runner.id)});`;
    runnerDocument.head.append(protector);
    runner.dataset.cleanupProtector = 'true';
  }
  const script = runnerDocument.createElement('script');
  script.type = 'module';
  script.src = bundleUrl;
  await new Promise<void>((resolve, reject) => {
    script.addEventListener('load', () => resolve(), { once: true });
    script.addEventListener(
      'error',
      () => reject(new Error('Workshop bootstrap failed to load')),
      { once: true },
    );
    runnerDocument.head.append(script);
  });
}
