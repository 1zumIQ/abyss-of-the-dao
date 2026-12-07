import { z } from 'zod';
import { getOpeningCardIdentity } from '@daoyuan/card-data/opening';
import { OPENING_CORE_VERSIONS, formatCardCoreVersionLabel } from '@daoyuan/content/versioning/cards';
import { WORKSHOP_TAVERN_READ_LIMITS } from '@daoyuan/domain/tavern/read-limits';
import { canonicalJsonEquals } from '@daoyuan/schema/canonical-json';
import { connectTavernHost, type HostOperationScope, type TavernHost } from '@daoyuan/tavern-runtime/host-operations';
import { jsonObjectSchema, openingCompletionCodec, OPENING_OWNERSHIP_KEY, openingMessageSchema, openingTargetSchema, type OpeningTarget } from '../persistence/contracts';
import type { OpeningMvuCommand } from './mvu-update';
import { openingMemoryJsonSchema } from './memory-json';
import { ccText, CreatorError } from '../i18n';

const recordSchema = z.record(z.string(), z.unknown());
const hostListSchema = z.custom<unknown[]>(Array.isArray, 'Expected an array');
const swipeSchema = z.object({ swipe_id: openingMessageSchema.shape.swipe_id });
const replyProbeSchema = swipeSchema.extend({ mes: z.string(), variables: z.unknown() });
const mvuVariablesSchema = z.object({ stat_data: z.object({}), schema: z.unknown().nonoptional() });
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

/** Host reads and writes wait this long before their outcome is unknown. */
const HOST_TIMEOUT_MS = 20_000;
/** Stop waiting for reply confirmation while native message and MVU processing continue. */
export const REPLY_CONFIRMATION_TIMEOUT_MS = 180_000;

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

/** Reads only MVU's marker and the active swipe's variable envelope, even for a live host message. */
export function hasMvuReplyData(reply: unknown): boolean {
  const message = replyProbeSchema.safeParse(reply);
  if (!message.success || !message.data.mes.includes('<StatusPlaceHolderImpl/>')) return false;
  const { variables, swipe_id } = message.data;
  return typeof variables === 'object' && variables !== null
    && mvuVariablesSchema.safeParse(Reflect.get(variables, swipe_id ?? 0)).success;
}

/** Creator's projections of the Tavern host; Runtime's entry executes every host call. */
export function createTavernOpeningAdapter(frameWindow: Window) {
  let host: TavernHost;
  try {
    host = connectTavernHost(frameWindow, { readTimeoutMs: HOST_TIMEOUT_MS, writeTimeoutMs: HOST_TIMEOUT_MS });
  } catch (error) {
    throw new CreatorError('Cannot connect to Tavern. Reopen the creator in a Tavern chat.', undefined, undefined, { cause: error });
  }
  const currentChat = () => {
    const state = host.readChatState();
    if (state.groupId !== null && state.groupId !== undefined && state.groupId !== '') throw new CreatorError('Group chats cannot start a game here. Create a single-character chat.');
    const characterId = z.union([z.string(), z.number()]).parse(state.characterId);
    const characters = hostListSchema.parse(state.characters);
    const character = z.object({ name: z.string(), avatar: z.string(), chat: z.string(), data: z.object({
      name: z.string(), alternate_greetings: z.array(z.string()),
    }) }).parse(characters[Number(characterId)]);
    const identity = getOpeningCardIdentity(character.data.name);
    if (!identity || !character.data.alternate_greetings.includes('[重塑仙缘]')) {
      const supported = OPENING_CORE_VERSIONS.map((version) => `v${formatCardCoreVersionLabel(version)}`).join('／');
      throw new CreatorError('Use a supported DaoYuan character card ({versions}).', { versions: supported },
        `Only verified DaoYuan ${supported} alternate openings are supported. Use a supported character card.`);
    }
    const chat = hostListSchema.parse(state.chat);
    if (!chat.length) throw new CreatorError('The current chat has no initial message.');
    const swipe = swipeSchema.parse(chat[0]);
    const chatId = z.string().parse(state.chatId);
    if (chatId !== character.chat) throw new CreatorError('The current chat identity does not match. Reload.');
    const target = openingTargetSchema.parse({ avatar: character.avatar, chatId, characterName: character.name,
      coreVersion: identity.coreVersion,
      messageId: 0, swipeId: swipe.swipe_id ?? 0 });
    return { state, chat, target };
  };
  const capture = (): OpeningCapture => {
    const { state, chat, target } = currentChat();
    // Later messages belong to the chat; an opening reads only its first two.
    const message = openingMessageSchema.parse(openingMemoryJsonSchema.parse(chat[0]));
    if (host.readCurrentMessageId() !== 0) {
      throw new CreatorError('The current message is not the initial message. Preserve the save and create a new chat. Changed fields: /target/messageId.');
    }
    const metadata = persistedChatMetadata(state.chatMetadata);
    const worldbookName = z.string().min(1).nullable().parse(metadata.world_info ?? null);
    const reply = chat[1] === undefined ? null : openingMessageSchema.parse(openingMemoryJsonSchema.parse(chat[1]));
    return { target, message, reply, messageCount: chat.length, metadata, worldbookName };
  };
  const readChat = async (scope: HostOperationScope, target: OpeningTarget): Promise<OpeningCapture> => {
    const raw = await host.readChatFile(scope, { characterName: target.characterName, chatId: target.chatId, avatar: target.avatar });
    const list = z.array(z.unknown()).min(2).parse(raw);
    const header = chatHeaderSchema.parse(list[0]);
    const metadata = persistedChatMetadata(header.chat_metadata);
    const message = openingMessageSchema.parse(list[1]);
    const reply = list[2] === undefined ? null : openingMessageSchema.parse(list[2]);
    return { target, message, reply, messageCount: list.length - 1, metadata,
      worldbookName: z.string().min(1).nullable().parse(metadata.world_info ?? null) };
  };
  const canUnbindChatWorldbook = async (scope: HostOperationScope, expectedWorldbook: string): Promise<boolean> => {
    try {
      const before = currentChat();
      const { characterName, chatId, avatar } = before.target;
      const raw = await host.readChatFile(scope, { characterName, chatId, avatar });
      scope.throwIfEnded();
      const list = z.array(z.json()).min(2).parse(raw);
      const header = chatHeaderSchema.parse(list[0]);
      const persistedMetadata = header.chat_metadata;
      const after = currentChat();
      if (!canonicalJsonEquals(after.target, before.target)) return false;
      const liveMetadata = jsonObjectSchema.parse(openingMemoryJsonSchema.parse(after.state.chatMetadata));
      if (liveMetadata.world_info !== expectedWorldbook) return false;
      if (!Object.hasOwn(persistedMetadata, 'lastInContextMessageId')) delete liveMetadata.lastInContextMessageId;
      const liveMessages = z.array(openingMemoryJsonSchema).safeParse(after.chat);
      return liveMessages.success && canonicalJsonEquals(persistedMetadata, liveMetadata)
        && canonicalJsonEquals(list.slice(1), liveMessages.data);
    } catch {
      scope.throwIfEnded();
      console.warn('Could not verify the saved chat before unlinking its opening guide.');
      return false;
    }
  };
  const readWorldbook = async (scope: HostOperationScope, name: string): Promise<OpeningWorldbook | null> => {
    const settings = z.object({ world_names: z.array(z.string()).max(WORKSHOP_TAVERN_READ_LIMITS.worldbookNames) })
      .parse(await host.readSettings(scope));
    if (!settings.world_names.includes(name)) return null;
    return worldbookSchema.parse(await host.readWorldbook(scope, name));
  };
  const setMetadata = (metadata: OpeningCapture['metadata']) => {
    // Keep later native saves from restoring stale metadata. Preserve live
    // display-only fields; the opening writer may remove its own binding.
    host.updateChatMetadata((live) => {
      if (!Object.hasOwn(metadata, 'world_info')) delete live.world_info;
      Object.defineProperties(live, Object.getOwnPropertyDescriptors(metadata));
    });
  };
  return {
    sourceWindow: host.window, setMetadata, identifyTarget: () => currentChat().target, capture, readChat, readWorldbook,
    mvuReplyReady: () => hasMvuReplyData(hostListSchema.parse(host.readChatState().chat)[1]),
    completedOpening: () => {
      const message = z.array(z.unknown()).parse(host.readChatState().chat)[0];
      const memory = openingMemoryJsonSchema.safeParse(message);
      const parsed = openingMessageSchema.safeParse(memory.success ? memory.data : undefined);
      const completion = openingCompletionCodec.safeDecode(parsed.success ? parsed.data.extra?.[OPENING_OWNERSHIP_KEY] : undefined);
      return completion.success ? completion.data.data : null;
    },
    unbindOpeningWorldbook: async (scope: HostOperationScope, name: string, includeChat = true): Promise<void> => {
      if (includeChat && recordSchema.parse(host.readChatState().chatMetadata).world_info === name
        && await canUnbindChatWorldbook(scope, name)) {
        // Helper's setChatLorebook awaits saveMetadata(), which saves the full chat
        // in SillyTavern and only its header in TauriTavern.
        await host.setChatWorldbook(scope, null);
      }
      // Inspect bindings only, never load the other books' contents.
      const globalBooks = z.array(z.string()).parse(host.readGlobalWorldbookNames());
      if (globalBooks.includes(name)) await host.rebindGlobalWorldbooks(scope, globalBooks.filter((book) => book !== name));
      const characterBooks = z.object({ primary: z.string().nullable(), additional: z.array(z.string()) })
        .parse(host.readCharacterWorldbookNames());
      if (characterBooks.primary === name || characterBooks.additional.includes(name)) {
        await host.rebindCharacterWorldbooks(scope, {
          primary: characterBooks.primary === name ? null : characterBooks.primary,
          additional: characterBooks.additional.filter((book) => book !== name),
        });
      }
    },
    generate: async (scope: HostOperationScope, generationId: string, userInput: string, setting: string): Promise<string> => {
      // Project the saved narrator summary without its temporary recovery UI.
      // The native history contains the creator marker until the opening ends,
      // and ending the opening stops this generation.
      return z.string().parse(await host.generate(scope, generationId, {
        preset_name: 'in_use', user_input: userInput,
        overrides: { chat_history: { prompts: [{ role: 'system', content: setting }] } },
      }));
    },
    validateMvu: async (scope: HostOperationScope, variables: z.infer<typeof jsonObjectSchema>, commands: OpeningMvuCommand[]): Promise<void> => {
      // registerMvuSchema owns this native command-validation phase. It mutates
      // the supplied copy and removes accepted commands; no listener means no acceptance.
      await host.validateMvuCommands(scope, variables, commands);
    },
    notifySkippedMvu: (skipped: string[]): void => {
      if (!skipped.length) return;
      console.warn('[DaoYuan Character Creator] Some opening fields were not written to MVU:', skipped);
      const fields = [...new Set(skipped.map((notice) => {
        const separator = notice.lastIndexOf(': ');
        return separator < 0 ? notice : notice.slice(0, separator);
      }))].join('\n');
      host.warn(
        ccText('Your full settings are saved in the opening guide.\n{fields}', { fields }),
        ccText('Some character settings could not be applied'),
        { timeOut: 0, extendedTimeOut: 0, closeButton: true, escapeHtml: true });
    },
    createEmptyWorldbook: async (scope: HostOperationScope, name: string): Promise<void> => {
      if (!await host.createWorldbook(scope, name)) throw new CreatorError('A worldbook with this opening’s name already exists.');
    },
    writeWorldbook: async (scope: HostOperationScope, name: string, worldbook: OpeningWorldbook): Promise<void> => {
      // The native writer awaits its worldinfo_updated event. A separate HTTP
      // read still proves persistence.
      await host.saveWorldbook(scope, name, worldbook);
    },
    setMessage: async (target: OpeningTarget, message: OpeningMessage): Promise<void> => {
      // Keep native swipe_info wrappers intact. The helper's message overload
      // resets that array, and its swiped overload unwraps extra incorrectly.
      // This synchronous slot update is persisted by the host's saveChat lock.
      host.replaceChatMessage(target.messageId, message);
    },
    waitForMvu: (scope: HostOperationScope): Promise<void> => host.waitForMvu(scope),
    appendReply: async (scope: HostOperationScope, text: string, extra: z.infer<typeof jsonObjectSchema>): Promise<void> => {
      await host.createAssistantMessage(scope, text, extra, { timeoutMs: REPLY_CONFIRMATION_TIMEOUT_MS });
    },
    saveChat: async (scope: HostOperationScope, metadata?: OpeningCapture['metadata']): Promise<void> => {
      if (metadata) setMetadata(metadata);
      await host.saveChat(scope);
    },
    chatChanged: (scope: HostOperationScope, listener: () => void): void => { host.onChatChanged(scope, listener); },
    reload: (scope: HostOperationScope): Promise<void> => host.reloadChat(scope),
    exclusive: (scope: HostOperationScope, key: string, work: () => Promise<void>): Promise<void> => host.exclusive(scope, key, work),
  };
}
export type TavernOpeningAdapter = ReturnType<typeof createTavernOpeningAdapter>;
