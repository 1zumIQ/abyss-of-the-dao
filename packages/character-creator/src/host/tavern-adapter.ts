import { z } from 'zod';
import { getOpeningCardIdentity } from '@daoyuan/card-data/opening';
import { OPENING_CORE_VERSIONS, formatCardCoreVersionLabel } from '@daoyuan/content/versioning/cards';
import { WORKSHOP_TAVERN_READ_LIMITS } from '@daoyuan/domain/tavern/read-limits';
import { postTavernJson } from '@daoyuan/tavern-runtime/shared/persistence-http';
import { jsonObjectSchema, openingCompletionCodec, OPENING_OWNERSHIP_KEY, openingMessageSchema, openingTargetSchema, type OpeningTarget } from '../persistence/contracts';
import type { OpeningMvuCommand } from './mvu-update';
import { openingMemoryJsonSchema } from './memory-json';
import { ccText, CreatorError } from '../i18n';

const functionSchema = z.custom<(...args: unknown[]) => unknown>((value) => typeof value === 'function');
const recordSchema = z.record(z.string(), z.unknown());
const chatHeaderSchema = z.object({ chat_metadata: jsonObjectSchema }).catchall(z.json());
export const worldbookSchema = z.object({
  entries: z.record(z.string(), jsonObjectSchema),
}).catchall(z.json());
export type OpeningWorldbook = z.infer<typeof worldbookSchema>;
export type OpeningMessage = z.infer<typeof openingMessageSchema>;
export type OpeningCapture = {
  target: OpeningTarget; message: OpeningMessage; reply: OpeningMessage | null; messageCount: number;
  metadata: z.infer<typeof jsonObjectSchema>; worldbookName: string | null;
};

function persistedChatMetadata(value: unknown): z.infer<typeof jsonObjectSchema> {
  const metadata = jsonObjectSchema.parse(openingMemoryJsonSchema.parse(value));
  // TauriTavern excludes this display-only cursor from native chat saves.
  delete metadata.lastInContextMessageId;
  return metadata;
}

export function messageValues(message: OpeningMessage): z.infer<typeof jsonObjectSchema> {
  if (Array.isArray(message.variables)) return message.variables[message.swipe_id ?? 0] ?? {};
  return message.variables?.[String(message.swipe_id ?? 0)] ?? {};
}

function getTavernSourceWindow(frameWindow: Window): Window {
  let current = frameWindow;
  let owner: Window | undefined;
  for (let depth = 0; depth < 8; depth += 1) {
    const candidate = current as Window & Record<string, unknown>;
    // The helper exposes a SillyTavern projection in every message iframe.
    // Continue to the outer owner so storage, locks and reload share it.
    if (recordSchema.safeParse(candidate.SillyTavern).success) owner = current;
    if (current.parent === current) break;
    try { void current.parent.document; current = current.parent; }
    catch { break; }
  }
  if (owner) return owner;
  throw new CreatorError('Cannot connect to Tavern. Reopen the creator in a Tavern chat.');
}

export async function createTavernOpeningAdapter(frameWindow: Window) {
  const sourceWindow = getTavernSourceWindow(frameWindow);
  const source = sourceWindow as Window & Record<string, unknown>;
  const frame = frameWindow as Window & Record<string, unknown>;
  const getContext = () => {
    const silly = recordSchema.parse(source.SillyTavern);
    return recordSchema.parse(functionSchema.parse(silly.getContext).call(silly));
  };
  const helper = (name: string, ...args: unknown[]) => functionSchema.parse(recordSchema.parse(source.TavernHelper)[name]).call(sourceWindow, ...args);
  const identity = (): OpeningTarget => {
    const context = getContext();
    if (context.groupId !== null && context.groupId !== undefined && context.groupId !== '') throw new CreatorError('Group chats cannot start a game here. Create a single-character chat.');
    const characterId = z.union([z.string(), z.number()]).parse(context.characterId);
    const characters = z.array(z.unknown()).parse(context.characters);
    const character = z.object({ name: z.string(), avatar: z.string(), chat: z.string(), data: z.object({
      name: z.string(), alternate_greetings: z.array(z.string()),
    }) }).parse(characters[Number(characterId)]);
    const identity = getOpeningCardIdentity(character.data.name);
    if (!identity || !character.data.alternate_greetings.includes('[重塑仙缘]')) {
      const supported = OPENING_CORE_VERSIONS.map((version) => `v${formatCardCoreVersionLabel(version)}`).join('／');
      throw new CreatorError('Use a supported DaoYuan character card ({versions}).', { versions: supported },
        `Only verified DaoYuan ${supported} alternate openings are supported. Use a supported character card.`);
    }
    const chat = z.array(z.unknown()).parse(context.chat);
    if (!chat.length) throw new CreatorError('The current chat has no initial message.');
    const message = openingMessageSchema.parse(openingMemoryJsonSchema.parse(chat[0]));
    const chatId = z.string().parse(functionSchema.parse(context.getCurrentChatId).call(context));
    if (chatId !== character.chat) throw new CreatorError('The current chat identity does not match. Reload.');
    return openingTargetSchema.parse({ avatar: character.avatar, chatId, characterName: character.name,
      coreVersion: identity.coreVersion,
      messageId: 0, swipeId: message.swipe_id ?? 0 });
  };
  const capture = (): OpeningCapture => {
    const target = identity();
    const context = getContext();
    // Later messages belong to the chat; an opening reads only its first two.
    const chat = z.array(z.unknown()).min(1).parse(context.chat);
    const message = openingMessageSchema.parse(openingMemoryJsonSchema.parse(chat[0]));
    if (functionSchema.parse(frame.getCurrentMessageId).call(frameWindow) !== 0) {
      throw new CreatorError('The current message is not the initial message. Preserve the save and create a new chat. Changed fields: /target/messageId.');
    }
    const metadata = persistedChatMetadata(context.chatMetadata);
    const worldbookName = z.string().min(1).nullable().parse(metadata.world_info ?? null);
    const reply = chat[1] === undefined ? null : openingMessageSchema.parse(openingMemoryJsonSchema.parse(chat[1]));
    return { target, message, reply, messageCount: chat.length, metadata, worldbookName };
  };
  const readChat = async (target: OpeningTarget, signal: AbortSignal): Promise<OpeningCapture> => {
    const raw = await postTavernJson(sourceWindow, getContext(), '/api/chats/get', {
      ch_name: target.characterName, file_name: target.chatId, avatar_url: target.avatar,
    }, signal);
    const list = z.array(z.unknown()).min(2).parse(raw);
    const header = chatHeaderSchema.parse(list[0]);
    const metadata = persistedChatMetadata(header.chat_metadata);
    const message = openingMessageSchema.parse(list[1]);
    const reply = list[2] === undefined ? null : openingMessageSchema.parse(list[2]);
    return { target, message, reply, messageCount: list.length - 1, metadata,
      worldbookName: z.string().min(1).nullable().parse(metadata.world_info ?? null) };
  };
  const readWorldbook = async (name: string, signal: AbortSignal): Promise<OpeningWorldbook | null> => {
    const settings = z.object({ world_names: z.array(z.string()).max(WORKSHOP_TAVERN_READ_LIMITS.worldbookNames) }).parse(
      await postTavernJson(sourceWindow, getContext(), '/api/settings/get', {}, signal));
    if (!settings.world_names.includes(name)) return null;
    return worldbookSchema.parse(await postTavernJson(sourceWindow, getContext(), '/api/worldinfo/get', { name }, signal));
  };
  return {
    sourceWindow, identifyTarget: identity, capture, readChat, readWorldbook,
    completedOpening: () => {
      const message = z.array(z.unknown()).parse(getContext().chat)[0];
      const memory = openingMemoryJsonSchema.safeParse(message);
      const parsed = openingMessageSchema.safeParse(memory.success ? memory.data : undefined);
      const completion = openingCompletionCodec.safeDecode(parsed.success ? parsed.data.extra?.[OPENING_OWNERSHIP_KEY] : undefined);
      return completion.success ? completion.data.data : null;
    },
    unbindOpeningWorldbook: async (name: string, includeChat = true): Promise<void> => {
      const context = getContext();
      if (includeChat && recordSchema.parse(context.chatMetadata).world_info === name) {
        await helper('setChatLorebook', null);
        await functionSchema.parse(context.saveChat).call(context);
      }
      // Inspect bindings only, never load the other books' contents.
      const globalBooks = z.array(z.string()).parse(helper('getGlobalWorldbookNames'));
      if (globalBooks.includes(name)) await helper('rebindGlobalWorldbooks', globalBooks.filter((book) => book !== name));
      const characterBooks = z.object({ primary: z.string().nullable(), additional: z.array(z.string()) })
        .parse(helper('getCharWorldbookNames', 'current'));
      if (characterBooks.primary === name || characterBooks.additional.includes(name)) {
        await helper('rebindCharWorldbooks', 'current', {
          primary: characterBooks.primary === name ? null : characterBooks.primary,
          additional: characterBooks.additional.filter((book) => book !== name),
        });
      }
    },
    generate: async (attemptId: string, userInput: string, setting: string): Promise<string> => {
      // Project the saved narrator summary without its temporary recovery UI.
      // The native history contains the creator marker until the opening ends.
      return z.string().parse(await helper('generate', {
        preset_name: 'in_use', generation_id: attemptId, user_input: userInput,
        overrides: { chat_history: { prompts: [{ role: 'system', content: setting }] } },
      }));
    },
    validateMvu: async (variables: z.infer<typeof jsonObjectSchema>, commands: OpeningMvuCommand[]): Promise<void> => {
      // registerMvuSchema owns this native command-validation phase. It mutates
      // the supplied copy and removes accepted commands; no listener means no acceptance.
      await functionSchema.parse(frame.eventEmit).call(frameWindow, 'mag_command_parsed_for_zod', variables, commands);
    },
    notifySkippedMvu: (skipped: string[]): void => {
      if (!skipped.length) return;
      console.warn('[DaoYuan Character Creator] Some opening fields were not written to MVU:', skipped);
      const fields = [...new Set(skipped.map((notice) => {
        const separator = notice.lastIndexOf(': ');
        return separator < 0 ? notice : notice.slice(0, separator);
      }))].join('\n');
      const toast = z.object({ warning: functionSchema }).parse(source.toastr);
      toast.warning.call(source.toastr,
        ccText('Your full settings are saved in the opening guide.\n{fields}', { fields }),
        ccText('Some character settings could not be applied'),
        { timeOut: 0, extendedTimeOut: 0, closeButton: true, escapeHtml: true });
    },
    stopGeneration: (attemptId: string): void => { helper('stopGenerationById', attemptId); },
    createEmptyWorldbook: async (name: string): Promise<void> => {
      if (await helper('createWorldbook', name, []) !== true) throw new CreatorError('The target worldbook already exists. Retry with another worldbook.');
    },
    writeWorldbook: async (name: string, worldbook: OpeningWorldbook): Promise<void> => {
      const context = getContext();
      // The immediate native writer updates its cache and awaits the matching
      // worldinfo_updated event. A separate HTTP read still proves persistence.
      await functionSchema.parse(context.saveWorldInfo).call(context, name, worldbook, true);
      functionSchema.parse(context.reloadWorldInfoEditor).call(context, name);
    },
    setMessage: async (target: OpeningTarget, message: OpeningMessage): Promise<void> => {
      const chat = z.custom<unknown[]>(Array.isArray).parse(getContext().chat);
      // Keep native swipe_info wrappers intact. The helper's message overload
      // resets that array, and its swiped overload unwraps extra incorrectly.
      // This synchronous slot update is persisted by the host's saveChat lock.
      chat[target.messageId] = message;
    },
    appendReply: async (text: string, extra: z.infer<typeof jsonObjectSchema>): Promise<void> => {
      // Affected-message refresh emits the native MESSAGE_RECEIVED event. A full
      // reload with two messages does not emit that event for the new reply.
      await helper('createChatMessages', [{ role: 'assistant', message: text, extra }], {
        insert_before: 'end', refresh: 'affected',
      });
    },
    saveChat: async (metadata?: OpeningCapture['metadata']): Promise<void> => {
      const context = getContext();
      if (metadata) {
        // Keep later native saves from restoring stale metadata. Preserve live
        // display-only fields; the opening writer may remove its own binding.
        const live = context.chatMetadata as Record<string, unknown>;
        if (!Object.hasOwn(metadata, 'world_info')) delete live.world_info;
        Object.defineProperties(live, Object.getOwnPropertyDescriptors(metadata));
      }
      await functionSchema.parse(context.saveChat).call(context);
    },
    subscribe: (listener: () => void): (() => void) => {
      const emitter = getContext().eventSource;
      const events = z.object({ on: functionSchema, removeListener: functionSchema }).parse(emitter);
      events.on.call(emitter, 'chat_id_changed', listener);
      return () => { events.removeListener.call(emitter, 'chat_id_changed', listener); };
    },
    reload: async (): Promise<void> => {
      const context = getContext();
      await functionSchema.parse(context.reloadCurrentChat).call(context);
    },
  };
}
export type TavernOpeningAdapter = Awaited<ReturnType<typeof createTavernOpeningAdapter>>;
