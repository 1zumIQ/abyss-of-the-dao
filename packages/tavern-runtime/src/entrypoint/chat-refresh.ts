import * as Cause from 'effect/Cause';
import * as Effect from 'effect/Effect';
import * as Schedule from 'effect/Schedule';

import { fork, type EffectRunner } from '@daoyuan/effect-kit/run';

import { WorkshopTavernHostError } from '../host-operations/errors';
import { findSillyTavernScriptUrl, type TavernFrame } from '../host-operations/tavern-frame';
import { isHostRecord } from '../host-operations/values';
import { tavernText } from '../messages';
import { hostCall } from '../shared/host-effect';

/** SillyTavern's own waits on `isChatSaving` poll at this interval. */
const CHAT_SAVE_POLL = '100 millis';
/** A native chat save still running after this is not waited on further. */
const CHAT_SAVE_WAIT = '60 seconds';

/** Loads SillyTavern's evaluated `script.js`, whose exported `isChatSaving` is live. */
export type SillyTavernScriptLoader = (owner: Window) => Promise<unknown>;

/** The bridge runs in the Tavern page, so its import shares the page's modules. */
export const loadSillyTavernScript: SillyTavernScriptLoader = (owner) => {
  const url = findSillyTavernScriptUrl(owner);
  return url === undefined ? Promise.resolve(undefined) : import(/* @vite-ignore */ url) as Promise<unknown>;
};

type ChatIdentity = Readonly<{ characterId: unknown; chatId: unknown }>;

/** Where a wait for a native chat save ended. */
type ChatSaveWait = 'settled' | 'chat-changed' | 'timed-out';

export type WorkshopChatRefresh = Readonly<{
  /** Whether a `chat_id_changed` comes from this refresh. */
  isOwnReload(): boolean;
  /**
   * Repaints the displayed part of an authorized chat in place when the
   * active script exposes its renderer. The native reload remains available
   * for consent and other hosts. Both paths wait for any chat save already
   * in flight and only refresh the same chat. A failure or a save that does
   * not land offers a manual refresh without repeating the installation.
   *
   * A chat load asks for consent to a card's Regexes the first time it has
   * some, and SillyTavern reloads the chat once more when the user allows
   * them. Its reload lock skips that reload while this one still runs, so the
   * refresh runs it instead.
   */
  refresh(expectedCharacterId: unknown): Effect.Effect<void, unknown>;
}>;

export function createWorkshopChatRefresh(
  frame: TavernFrame,
  loadScript: SillyTavernScriptLoader,
  runner: EffectRunner,
  /** Receives a failed manual refresh, which has no caller of its own. */
  onManualFailure: (error: unknown) => void,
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
  // Without SillyTavern's module no save can be detected; the reload then runs
  // as on a settled chat, which is what the apply expects.
  const readScript = hostCall(() => loadScript(frame.ownerWindow)).pipe(
    Effect.map(script => isHostRecord(script) ? script : undefined),
    Effect.orElseSucceed(() => undefined),
  );
  /** Polls SillyTavern's save flag, as its own waits do, for at most a minute. */
  const waitForChatSave = (isChatSaving: () => boolean, chat: ChatIdentity) => Effect.sync((): ChatSaveWait | 'saving' => {
    if (!isChatSaving()) return 'settled';
    return isCurrent(chat) ? 'saving' : 'chat-changed';
  }).pipe(
    Effect.repeat({ schedule: Schedule.spaced(CHAT_SAVE_POLL), until: (wait) => wait !== 'saving' }),
    Effect.map((wait) => wait as ChatSaveWait),
    Effect.timeoutOrElse({ duration: CHAT_SAVE_WAIT, orElse: () => Effect.succeed<ChatSaveWait>('timed-out') }),
  );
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
        onclick: () => {
          // A failed manual reload offers the notice again and is a failure of its own.
          fork(reload(chat), { runner, onFailure: ({ primary }) => { onManualFailure(primary?.error); } });
        },
      });
      // oxlint-disable-next-line daoyuan-errors/no-silent-swallow -- Toastr is a host plugin that may be absent or broken; the notice is best effort and the caller reports the reload failure.
    } catch {
      // The recorded result stands without the notice.
    }
  };
  // A full chat load selects the character again and fires CHAT_LOADED.
  // Both schedule a whole settings save. For an already authorized card,
  // repaint the displayed slice and refresh the Regex panel as Helper does.
  const reloadAsOwn = (chat: ChatIdentity, allowedBefore: boolean, script?: Record<string, unknown>) => Effect.gen(function* () {
    const renderer = allowedBefore ? frame.readChatRenderer(script) : undefined;
    if (renderer) {
      yield* hostCall(renderer.redisplay);
      if (isCurrent(chat)) yield* hostCall(() => renderer.notify(chat.chatId));
      return;
    }
    yield* hostCall(() => frame.reloadChat());
    if (!allowedBefore && allowsCardRegexes(chat.characterId) && isCurrent(chat)) {
      yield* hostCall(() => frame.reloadChat());
    }
  }).pipe(
    // Any failure but an interruption, a broken host read included, leaves the notice.
    Effect.tapCause((cause) => (Cause.hasInterruptsOnly(cause) ? Effect.void : Effect.sync(() => { offerReload(chat); }))),
    Effect.ensuring(Effect.sync(() => { if (ownReload === chat) ownReload = null; })),
  );
  const reload: (chat: ChatIdentity) => Effect.Effect<void, unknown> = Effect.fn('tavern.chat-refresh')(function* (chat: ChatIdentity) {
    const script = yield* readScript;
    const wait = yield* waitForChatSave(() => script?.isChatSaving === true, chat);
    if (wait === 'timed-out') {
      offerReload(chat);
      return yield* Effect.fail(new WorkshopTavernHostError(
        'host-operation-timeout', 'SillyTavern was still saving the chat, so it was not refreshed',
      ));
    }
    if (wait === 'chat-changed' || !isCurrent(chat)) return;
    const allowedBefore = allowsCardRegexes(chat.characterId);
    ownReload = chat;
    yield* reloadAsOwn(chat, allowedBefore, script);
  });
  return Object.freeze({
    isOwnReload: () => ownReload !== null && isCurrent(ownReload),
    refresh: (expectedCharacterId: unknown) => Effect.suspend(() => {
      const chat = readChat();
      if (chat.characterId == null || chat.characterId !== expectedCharacterId) return Effect.void;
      return reload(chat);
    }),
  });
}
