import type { TimerPort } from '@daoyuan/effect-kit/timer-port';

import type { TavernFrame } from '../host-operations/tavern-frame';
import { isHostRecord } from '../host-operations/values';
import { tavernText } from '../messages';

/** SillyTavern's own waits on `isChatSaving` poll at this interval. */
const CHAT_SAVE_POLL_MS = 100;
/** A native chat save still running after this is not waited on further. */
const CHAT_SAVE_WAIT_MS = 60_000;

/** Loads SillyTavern's evaluated `script.js`, whose exported `isChatSaving` is live. */
export type SillyTavernScriptLoader = (owner: Window) => Promise<unknown>;

/**
 * The bridge runs in the Tavern page. The exact loaded URL, query included,
 * makes the import return the evaluated module rather than run it again.
 */
export const loadSillyTavernScript: SillyTavernScriptLoader = async (owner) => {
  const entry = new URL('script.js', owner.document.baseURI);
  const url = Array.from(owner.document.scripts).find((script) => {
    if (script.type !== 'module' || script.src === '') return false;
    const source = new URL(script.src);
    return source.origin === entry.origin && source.pathname === entry.pathname;
  })?.src;
  if (url === undefined) return undefined;
  const module: unknown = await import(/* @vite-ignore */ url);
  return module;
};

type ChatIdentity = Readonly<{ characterId: unknown; chatId: unknown }>;

export type WorkshopChatRefresh = Readonly<{
  /** Whether a `chat_id_changed` now comes from this refresh's own reload. */
  isOwnReload(): boolean;
  /**
   * Reloads the current chat once, if `expectedCharacterId` is still current.
   * A native chat save in flight carries messages storage may not hold yet,
   * and the reload reads the chat back from storage, so the reload waits for
   * that save to land and then reloads only the chat it was asked for. A
   * failed reload, or a save that does not land, leaves a notice that reloads
   * the chat on click; nothing is written again.
   *
   * A chat load asks for consent to a card's Regexes the first time it has
   * some, and SillyTavern reloads the chat once more when the user allows
   * them. Its reload lock skips that reload while this one still runs, so the
   * refresh runs it instead.
   */
  refresh(expectedCharacterId: unknown): Promise<void>;
}>;

export function createWorkshopChatRefresh(
  frame: TavernFrame,
  timers: TimerPort,
  loadScript: SillyTavernScriptLoader,
): WorkshopChatRefresh {
  let ownReload: ChatIdentity | null = null;
  const readChat = (): ChatIdentity => Object.freeze({
    characterId: frame.readCurrentCharacterId(),
    chatId: frame.has('getCurrentChatId') ? frame.readCurrentChatId() : undefined,
  });
  const allowsCardRegexes = (characterId: unknown): boolean => {
    const settings = frame.readExtensionSettings();
    return isHostRecord(settings) && Array.isArray(settings.character_allowed_regex)
      && settings.character_allowed_regex.includes(characterId);
  };
  const isCurrent = (chat: ChatIdentity): boolean => {
    const current = readChat();
    return current.characterId === chat.characterId && current.chatId === chat.chatId;
  };
  const readChatSaving = async (): Promise<() => boolean> => {
    let script: unknown;
    try {
      script = await loadScript(frame.ownerWindow);
    } catch {
      // Without SillyTavern's module no save can be detected; the reload then
      // runs as on a settled chat, which is what the apply expects.
      return () => false;
    }
    return isHostRecord(script) && typeof script.isChatSaving === 'boolean'
      ? () => script.isChatSaving === true
      : () => false;
  };
  const offerReload = (chat: ChatIdentity): void => {
    try {
      frame.toast('warning', tavernText(
        "Changes saved, but the chat was not refreshed. Click here to refresh it so earlier messages use the new Regex rules.",
      ), tavernText("DaoYuan Workshop"), {
        timeOut: 0,
        extendedTimeOut: 0,
        closeButton: true,
        escapeHtml: true,
        preventDuplicates: true,
        // oxlint-disable-next-line daoyuan-errors/no-silent-swallow -- A failed manual reload offers the notice again; the first failure was already reported.
        onclick: () => { void reload(chat).catch(() => undefined); },
      });
      // oxlint-disable-next-line daoyuan-errors/no-silent-swallow -- Toastr is a host plugin that may be absent or broken; the notice is best effort and the caller reports the reload failure.
    } catch {
      // The recorded result stands without the notice.
    }
  };
  const reload = async (chat: ChatIdentity): Promise<void> => {
    const isChatSaving = await readChatSaving();
    const deadline = timers.now() + CHAT_SAVE_WAIT_MS;
    while (isChatSaving()) {
      if (!isCurrent(chat)) return;
      if (timers.now() >= deadline) {
        offerReload(chat);
        return;
      }
      await new Promise<void>((resolve) => { timers.setTimeout(resolve, CHAT_SAVE_POLL_MS); });
    }
    if (!isCurrent(chat)) return;
    const allowedBefore = allowsCardRegexes(chat.characterId);
    ownReload = chat;
    try {
      await frame.reloadChat();
      if (!allowedBefore && allowsCardRegexes(chat.characterId) && isCurrent(chat)) await frame.reloadChat();
    } catch (error) {
      offerReload(chat);
      throw error;
    } finally {
      if (ownReload === chat) ownReload = null;
    }
  };
  return Object.freeze({
    isOwnReload: () => ownReload !== null && isCurrent(ownReload),
    refresh: async (expectedCharacterId: unknown) => {
      const chat = readChat();
      if (chat.characterId == null || chat.characterId !== expectedCharacterId) return;
      await reload(chat);
    },
  });
}
