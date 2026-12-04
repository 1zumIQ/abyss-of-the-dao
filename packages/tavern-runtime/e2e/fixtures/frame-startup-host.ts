import { tavernText } from '../../src/messages';
import { WORKSHOP_TAVERN_BRIDGE_KEY } from '../../src/runtime/contracts';
import { installWorkshopTavernHost } from '../../src/runtime/host';

/**
 * Tavern's owner bridge is a fixture that reads one empty character; the host
 * runtime, its modal, frame transport and startup deadlines are real. Returns
 * the host catalog's recovery copy for assertions.
 */
export function openFrameStartupHost(workshopOrigin: string) {
  const unexpectedWrite = () => { throw new Error('The startup fixture does not support mutations'); };
  Reflect.set(window, WORKSHOP_TAVERN_BRIDGE_KEY, {
    getCurrentCharacterId: () => 'startup.png',
    getCurrentCharacterName: () => 'Startup fixture',
    getWorldbookNames: () => [],
    getCharWorldbookNames: () => ({ primary: null, additional: [] }),
    getWorldbook: () => [],
    readWorkshopWorldbookSnapshot: () => ({ status: 'absent' }),
    captureWorkshopCharacterRegexes: () => ({
      target: { sessionIndex: 1, avatar: 'startup.png' },
      rawRegexes: [],
    }),
    captureWorkshopRegexExecution: () => ({
      extensionEnabled: true, characterAllowed: true, activePreset: null,
    }),
    getWorkshopGlobalRegexes: () => [],
    getWorkshopPresetRegexes: () => [],
    mutateWorkshopCharacterRegexes: unexpectedWrite,
    setWorkshopWorldbookEntriesEnabled: unexpectedWrite,
    rebindWorkshopCharacterWorldbooks: unexpectedWrite,
    createOrReplaceWorldbook: unexpectedWrite,
    onChatChanged: () => ({ stop: () => undefined }),
  });
  installWorkshopTavernHost({
    releaseId: 'startup-fixture', channel: 'preview', workshopOrigin,
  }).open();
  return {
    reload: tavernText("Reload"),
    startupFailed: tavernText("Workshop did not finish loading. Check your connection, then reload."),
  };
}
