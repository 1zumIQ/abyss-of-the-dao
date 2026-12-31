import { createSillyTavernWorkshopAdapter } from '../../src/adapters/silly-tavern';
import { createWorkshopReadScope } from '../../src/entrypoint/capture-read-scope';
import { connectTavernFrame } from '../../src/host-operations/tavern-frame';
import { WORKSHOP_TAVERN_BRIDGE_KEY } from '../../src/runtime/contracts';
import { installWorkshopTavernHost } from '../../src/runtime/host';
import { runPromise } from '@daoyuan/effect-kit/run';

/** Host memory is a fixture; scope ownership, HTTP, deadlines and runtime are real. */
export function startRefreshReadHost(workshopOrigin = location.origin, sentryDsn?: string) {
  const book = 'DaoYuan Workshop · Transport fixture';
  const listeners = new Set<(name: string) => void>();
  const chatListeners = new Set<() => void>();
  const hostLoads = new Map<string, Promise<unknown>>();
  const source = Object.assign(window, {
    SillyTavern: {
      getContext: () => ({
        characterId: 0,
        characters: [{
          avatar: 'transport.png',
          name: 'Transport fixture',
          data: { extensions: { world: book, regex_scripts: [] } },
        }],
        getRequestHeaders: () => ({ 'content-type': 'application/json' }),
      }),
    },
    getCharWorldbookNames: () => ({ primary: book, additional: [] }),
    getWorldbookNames: () => [book],
  });
  const frame = connectTavernFrame(source);
  const unexpectedWrite = () => { throw new Error('The read fixture does not support mutations'); };
  const bridge = {
    ...createWorkshopReadScope(frame, 'session', hostLoads),
    getCurrentCharacterId: () => 'transport.png',
    getCurrentCharacterName: () => 'Transport fixture',
    createWorkshopReadScope: (options: { freshness?: 'session' | 'durable' } = {}) => (
      createWorkshopReadScope(frame, options.freshness ?? 'durable', hostLoads)
    ),
    captureWorkshopRegexExecution: () => ({
      extensionEnabled: true, characterAllowed: true, activePreset: null,
    }),
    getWorkshopGlobalRegexes: () => [],
    getWorkshopPresetRegexes: () => [],
    mutateWorkshopCharacterRegexes: unexpectedWrite,
    setWorkshopWorldbookEntriesEnabled: unexpectedWrite,
    createOrReplaceWorldbook: unexpectedWrite,
    rebindWorkshopCharacterWorldbooks: unexpectedWrite,
    onChatChanged: (listener: () => void) => {
      chatListeners.add(listener);
      return { stop: () => { chatListeners.delete(listener); } };
    },
    onWorldbookChanged: (listener: (name: string) => void) => {
      listeners.add(listener);
      return { stop: () => { listeners.delete(listener); } };
    },
  };
  Reflect.set(window, WORKSHOP_TAVERN_BRIDGE_KEY, bridge);
  const runtime = installWorkshopTavernHost({
    releaseId: 'transport-fixture', channel: 'preview', workshopOrigin,
  }, window, null, sentryDsn);
  return {
    open: () => runtime.open(),
    /** The book was saved: a refresh of the same chat. */
    refresh: () => { for (const listener of listeners) listener(book); },
    /** The chat changed: the running read is obsolete. */
    changeChat: () => { for (const listener of chatListeners) listener(); },
    async capture() {
      const reader = createSillyTavernWorkshopAdapter(bridge).createReadScope({ freshness: 'session' });
      try {
        const scan = await runPromise(reader.scanOwnership());
        return { characterId: scan.characterId, worldbookNames: scan.worldbookNames };
      } finally {
        reader.close();
      }
    },
    entries: () => runtime.api.getEntry(),
    uninstall: () => runtime.uninstall(),
  };
}
