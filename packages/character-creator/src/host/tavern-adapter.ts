import * as z from 'zod';
import { getOpeningCardIdentity } from '@daoyuan/card-data/opening';
import { OPENING_CREATOR_GREETING } from '@daoyuan/domain/opening/contracts';
import { OPENING_CORE_VERSIONS, formatCardCoreVersionLabel } from '@daoyuan/content/versioning/cards';
import { WORKSHOP_TAVERN_READ_LIMITS } from '@daoyuan/domain/tavern/read-limits';
import { connectTavernHost, type HostOperationScope, type TavernHost } from '@daoyuan/tavern-runtime/host-operations';
import { jsonObjectSchema, openingCompletionCodec, OPENING_OWNERSHIP_KEY, openingMessageSchema, openingTargetSchema, type OpeningPending, type OpeningTarget } from '../persistence/contracts';
import type { OpeningMvuCommand } from './mvu-update';
import { hostValueType, openingMemoryJsonSchema, openingMemoryMessageJsonSchema } from './memory-json';
import { ccText, CreatorError } from '../i18n';

const hostListSchema = z.custom<unknown[]>(Array.isArray, 'Expected an array');
const characterIdSchema = z.union([z.string(), z.number()]);
const characterSchema = z.object({
  name: z.string(), avatar: z.string(), chat: z.string(),
  data: z.object({ name: z.string(), alternate_greetings: z.array(z.string()) }),
});
const swipeSchema = z.object({ swipe_id: openingMessageSchema.shape.swipe_id });
const replyProbeSchema = swipeSchema.extend({ mes: z.string(), variables: z.unknown() });
const mvuVariablesSchema = z.object({ stat_data: z.object({}), schema: z.unknown().nonoptional() });
const chatMetadataSchema = openingMemoryJsonSchema.transform((metadata, ctx) => {
  if (metadata === null || typeof metadata !== 'object' || Array.isArray(metadata)) {
    ctx.addIssue({ code: 'invalid_type', expected: 'record', input: metadata });
    return z.NEVER;
  }
  // TauriTavern excludes this display-only cursor from native chat saves.
  delete metadata.lastInContextMessageId;
  return metadata;
});
// Like the native reader, a header without metadata (an imported legacy chat) holds none.
const chatHeaderSchema = z.object({ chat_metadata: z.preprocess((value) => value ?? {}, chatMetadataSchema) }).catchall(z.json());
const worldbookNameSchema = z.string().min(1).nullable();
export const worldbookSchema = z.object({
  entries: z.record(z.string(), jsonObjectSchema),
}).catchall(z.json());
export type OpeningWorldbook = z.infer<typeof worldbookSchema>;
export type OpeningMessage = z.infer<typeof openingMessageSchema>;
export type OpeningMessages = {
  target: OpeningTarget; message: OpeningMessage;
  /** What Tavern recorded between floor zero and the reply for tool calls; `messageCount` leaves these out. */
  toolMessages: OpeningMessage[];
  reply: OpeningMessage | null; messageCount: number;
};
export type OpeningCapture = OpeningMessages & { metadata: z.infer<typeof jsonObjectSchema>; worldbookName: string | null };

const MVU_REPLY_MARKER = '<StatusPlaceHolderImpl/>';
/** Host reads and writes wait this long before their outcome is unknown. */
const HOST_TIMEOUT_MS = 20_000;
/** Stop waiting for reply confirmation while native message and MVU processing continue. */
export const REPLY_CONFIRMATION_TIMEOUT_MS = 180_000;
/** No chat file holds this slug, so a native save under it is refused until a read replaces it. */
const OPENING_RELOAD_INTEGRITY = 'daoyuan-opening-reload-pending';
const OPENING_REFUSED_INTEGRITY = 'daoyuan-opening-chat-changed';
type OpeningPendingLayout = OpeningPending['layout'];

function parseHost<T>(boundary: readonly (string | number)[], schema: z.ZodType<T>, value: unknown): T {
  const result = schema.safeParse(value, {
    error(issue) {
      // Zod omits the input when finalizing a failure. Keep only its type for the copied report.
      if (issue.code === 'invalid_type' && !('received' in issue)) Object.assign(issue, { received: hostValueType(issue.input) });
      return undefined;
    },
  });
  if (result.success) return result.data;
  throw new z.ZodError(result.error.issues.map((issue) => ({ ...issue, path: [...boundary, ...issue.path] })));
}

function targetUnavailable(field: string): CreatorError {
  return new CreatorError('The active character or chat is temporarily unavailable or changed. Wait for the chat to reload or reopen the creator.',
    undefined, `The active character or chat is temporarily unavailable or changed. Changed fields: /target (${field} unavailable).`);
}

/** Tavern Helper leaves an unwritten swipe's variable slot empty or null; both mean no variables. */
const hostMessageSchema = z.preprocess((value) => {
  if (value === null || typeof value !== 'object' || !('variables' in value)) return value;
  const { variables } = value;
  if (variables === null || typeof variables !== 'object') return value;
  const filled = Array.isArray(variables) ? Array.from(variables, (slot: unknown) => slot ?? {})
    : Object.fromEntries(Object.entries(variables).map(([key, slot]) => [key, slot ?? {}]));
  return { ...value, variables: filled };
}, openingMessageSchema);

const toolRecordSchema = z.object({ is_system: z.literal(true), extra: z.object({ tool_invocations: z.array(z.unknown()) }) });
const writtenTextSchema = z.object({ is_user: z.literal(false), is_system: z.literal(false).optional() });

/**
 * Where the opening's reply is, or would be. When the model calls a registered
 * tool, Tavern records the call as a system message ahead of the reply that
 * uses its result, after any text the model wrote with the call.
 */
function openingReplyIndex(chat: readonly unknown[]): number {
  const isRecord = (index: number) => toolRecordSchema.safeParse(chat[index]).success;
  let index = 1;
  while (isRecord(index) || (isRecord(index + 1) && writtenTextSchema.safeParse(chat[index]).success)) index += 1;
  return index;
}

function liveMessage(chat: unknown[], index: number): OpeningMessage {
  const boundary = ['chat', index];
  return parseHost(boundary, hostMessageSchema, parseHost(boundary, openingMemoryMessageJsonSchema, chat[index]));
}

export function messageValues(message: OpeningMessage): z.infer<typeof jsonObjectSchema> {
  if (Array.isArray(message.variables)) return message.variables[message.swipe_id ?? 0] ?? {};
  return message.variables?.[String(message.swipe_id ?? 0)] ?? {};
}

/**
 * The evidence of native MVU processing on a reply. MVU appends its status
 * marker to every non-user message it processes, and only then saves that
 * swipe's variables. Variables alone can be inherited or copied, so they never
 * prove processing without the marker.
 */
export type MvuReplyEvidence = { marker: boolean; variables: boolean };

/** Reads only MVU's marker and the active swipe's variable envelope, even for a live host message. */
export function readMvuReplyEvidence(reply: unknown): MvuReplyEvidence {
  const message = replyProbeSchema.safeParse(reply);
  if (!message.success) return { marker: false, variables: false };
  const { mes, variables, swipe_id } = message.data;
  return {
    marker: mes.includes(MVU_REPLY_MARKER),
    variables: typeof variables === 'object' && variables !== null
      && mvuVariablesSchema.safeParse(Reflect.get(variables, swipe_id ?? 0)).success,
  };
}

export function hasMvuReplyData(reply: unknown): boolean {
  const { marker, variables } = readMvuReplyEvidence(reply);
  return marker && variables;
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
    if (state.characterId === undefined || state.characterId === null || (typeof state.characterId === 'string' && state.characterId.trim() === '')) {
      throw targetUnavailable('chatState.characterId');
    }
    const characterId = parseHost(['chatState', 'characterId'], characterIdSchema, state.characterId);
    const characters = parseHost(['chatState', 'characters'], hostListSchema, state.characters);
    const index = Number(characterId);
    const rawCharacter = Number.isInteger(index) && index >= 0 ? characters[index] : undefined;
    if (rawCharacter === undefined || rawCharacter === null) throw targetUnavailable('chatState.characters');
    if (state.chatId === undefined || state.chatId === null || state.chatId === '') throw targetUnavailable('chatState.chatId');
    const character = parseHost(['chatState', 'characters', index], characterSchema, rawCharacter);
    const identity = getOpeningCardIdentity(character.data.name);
    if (!identity || !character.data.alternate_greetings.includes(OPENING_CREATOR_GREETING)) {
      const supported = OPENING_CORE_VERSIONS.map((version) => `v${formatCardCoreVersionLabel(version)}`).join('／');
      throw new CreatorError('Use a supported DaoYuan character card ({versions}).', { versions: supported },
        `Only verified DaoYuan ${supported} alternate openings are supported. Use a supported character card.`);
    }
    const chatId = parseHost(['chatState', 'chatId'], z.string(), state.chatId);
    const chat = parseHost(['chatState', 'chat'], hostListSchema, state.chat);
    if (!chat.length) throw new CreatorError('The current chat has no initial message.');
    const swipe = parseHost(['chat', 0], swipeSchema, chat[0]);
    if (chatId !== character.chat) throw new CreatorError('The current chat identity does not match. Reload.');
    const target = parseHost(['target'], openingTargetSchema, { avatar: character.avatar, chatId, characterName: character.name,
      coreVersion: identity.coreVersion,
      messageId: 0, swipeId: swipe.swipe_id ?? 0 });
    return { state, chat, target };
  };
  const messagesOf = ({ chat, target }: ReturnType<typeof currentChat>): OpeningMessages => {
    // Later messages belong to the chat; an opening reads only its setup and reply.
    const message = liveMessage(chat, 0);
    if (host.readCurrentMessageId() !== 0) {
      throw new CreatorError('The current message is not the initial message. Preserve the save and create a new chat. Changed fields: /target/messageId.');
    }
    const replyIndex = openingReplyIndex(chat);
    const reply = chat[replyIndex] === undefined ? null : liveMessage(chat, replyIndex);
    const toolMessages = chat.slice(1, replyIndex).map((_message, index) => liveMessage(chat, index + 1));
    return { target, message, toolMessages, reply, messageCount: chat.length - replyIndex + 1 };
  };
  const capture = (): OpeningCapture => {
    const current = currentChat();
    const messages = messagesOf(current);
    const metadata = parseHost(['chatMetadata'], chatMetadataSchema, current.state.chatMetadata);
    const worldbookName = parseHost(['chatMetadata', 'world_info'], worldbookNameSchema, metadata.world_info ?? null);
    return { ...messages, metadata, worldbookName };
  };
  const readChat = async (scope: HostOperationScope, target: OpeningTarget): Promise<OpeningCapture> => {
    const raw = await host.readChatFile(scope, { characterName: target.characterName, chatId: target.chatId, avatar: target.avatar });
    const list = parseHost(['chatFile'], z.array(z.unknown()).min(2), raw);
    const { chat_metadata: metadata } = parseHost(['chatFile', 0], chatHeaderSchema, list[0]);
    const message = parseHost(['chatFile', 1], hostMessageSchema, list[1]);
    const replyIndex = openingReplyIndex(list.slice(1));
    const savedReply = list[replyIndex + 1];
    const reply = savedReply === undefined ? null : parseHost(['chatFile', replyIndex + 1], hostMessageSchema, savedReply);
    const toolMessages = list.slice(2, replyIndex + 1).map((saved, index) => parseHost(['chatFile', index + 2], hostMessageSchema, saved));
    return { target, message, toolMessages, reply, messageCount: list.length - replyIndex, metadata,
      worldbookName: parseHost(['chatFile', 0, 'chat_metadata', 'world_info'], worldbookNameSchema, metadata.world_info ?? null) };
  };
  const readWorldbook = async (scope: HostOperationScope, name: string): Promise<OpeningWorldbook | null> => {
    const book = parseHost(['worldbook'], worldbookSchema, await host.readWorldbook(scope, name));
    // SillyTavern answers `{ entries: {} }` for a missing book, so only that
    // answer needs the name index, which arrives with every setting and preset.
    if (Object.keys(book).length > 1 || Object.keys(book.entries).length > 0) return book;
    const settings = parseHost(['settings'], z.object({ world_names: z.array(z.string()).max(WORKSHOP_TAVERN_READ_LIMITS.worldbookNames) }),
      await host.readSettings(scope));
    return settings.world_names.includes(name) ? book : null;
  };
  const setMetadata = (metadata: OpeningCapture['metadata'], removed: readonly string[] = []) => {
    // Keep later native saves from restoring stale metadata. Preserve live
    // display-only fields; the opening writer may remove its own binding and
    // the fields whose deletion it saves.
    host.updateChatMetadata((live) => {
      if (!Object.hasOwn(metadata, 'world_info')) delete live.world_info;
      for (const key of removed) if (!Object.hasOwn(metadata, key)) delete live[key];
      Object.defineProperties(live, Object.getOwnPropertyDescriptors(metadata));
    });
  };
  const completedOpening = () => {
    const message = parseHost(['chatState', 'chat'], hostListSchema, host.readChatState().chat)[0];
    const memory = openingMemoryMessageJsonSchema.safeParse(message);
    const parsed = openingMessageSchema.safeParse(memory.success ? memory.data : undefined);
    const completion = openingCompletionCodec.safeDecode(parsed.success ? parsed.data.extra?.[OPENING_OWNERSHIP_KEY] : undefined);
    return completion.success ? completion.data.data : null;
  };
  const finishedOnPage = () => {
    try { return completedOpening() !== null; }
    catch {
      // A page whose chat cannot be read shows no finished opening.
      return false;
    }
  };
  return {
    sourceWindow: host.window, setMetadata, identifyTarget: () => currentChat().target, capture, readChat, readWorldbook,
    /**
     * Identifies the live chat once. Its messages are decoded on request and
     * its metadata never, for checks that compare only the opening messages.
     */
    liveOpening: () => {
      const current = currentChat();
      return { target: current.target, messages: () => messagesOf(current) };
    },
    /** Tavern can still continue a reply, by the player's settings, after MVU processed it. */
    mvuReplyReady: () => {
      if (host.isGenerating()) return false;
      const chat = parseHost(['chatState', 'chat'], hostListSchema, host.readChatState().chat);
      return hasMvuReplyData(chat[openingReplyIndex(chat)]);
    },
    completedOpening,
    unbindOpeningWorldbook: async (scope: HostOperationScope, name: string, assertTarget: () => void): Promise<void> => {
      // Clearing a chat binding saves the page's chat metadata without a revision check.
      // The opening commit clears its own binding when it saves the opening message.
      const globalBooks = parseHost(['globalWorldbooks'], z.array(z.string()), host.readGlobalWorldbookNames());
      if (globalBooks.includes(name)) {
        assertTarget();
        await host.rebindGlobalWorldbooks(scope, globalBooks.filter((book) => book !== name));
      }
      const characterBooks = parseHost(['characterWorldbooks'], z.object({ primary: z.string().nullable(), additional: z.array(z.string()) }),
        host.readCharacterWorldbookNames());
      if (characterBooks.primary === name || characterBooks.additional.includes(name)) {
        assertTarget();
        await host.rebindCharacterWorldbooks(scope, {
          primary: characterBooks.primary === name ? null : characterBooks.primary,
          additional: characterBooks.additional.filter((book) => book !== name),
        });
      }
    },
    /**
     * Has Tavern write floor one as an ordinary turn, so the player's preset
     * and extensions handle it. The saved setup stands in for floor zero, whose
     * text holds the creator marker until the opening ends. `beforeSave` runs
     * before Tavern saves the page's chat with the reply.
     */
    generateReply: async (
      scope: HostOperationScope, setupText: string, extra: z.infer<typeof jsonObjectSchema>, validate: (text: string) => void,
      beforeSave: () => Promise<void>,
    ): Promise<void> => {
      if (!host.isConnected()) throw new CreatorError('Tavern is not connected to a model API. Connect it, then regenerate the first turn.');
      await host.generateReply(scope, {
        hiddenMessageId: 0,
        prompts: [
          { role: 'system', text: setupText },
          { role: 'user', text: '根据当前预设和世界书规则，结合第零楼的开局资料与情景撰写开局首轮。' },
        ],
        extra,
        // MVU marks every reply it receives, an empty one included.
        validate: (text) => { validate(text.replaceAll(MVU_REPLY_MARKER, '')); },
        beforeSave,
      });
    },
    /** Has the server refuse every later save of this page's chat; Tavern then offers the player a page reload. */
    refuseSaves: (): void => { host.updateChatMetadata((live) => { live.integrity = OPENING_REFUSED_INTEGRITY; }); },
    validateMvu: async (scope: HostOperationScope, variables: z.infer<typeof jsonObjectSchema>, commands: OpeningMvuCommand[]): Promise<void> => {
      // registerMvuSchema owns this native command-validation phase. It mutates
      // the supplied copy and removes accepted commands; no listener means no acceptance.
      await host.validateMvuCommands(scope, variables, commands);
    },
    /**
     * Lists the fields MVU did not accept. A two-message opening shows the full
     * settings on floor zero; a historical single-message one keeps them only in its guide.
     */
    notifySkippedMvu: (skipped: string[], layout: OpeningPendingLayout): void => {
      if (!skipped.length) return;
      console.warn('[DaoYuan Character Creator] Some opening fields were not written to MVU:', skipped);
      const fields = [...new Set(skipped.map((notice) => {
        const separator = notice.lastIndexOf(': ');
        return separator < 0 ? notice : notice.slice(0, separator);
      }))].join('\n');
      host.warn(
        layout === 'two-message' ? ccText('Your full settings are in the opening setup at the top of the chat.\n{fields}', { fields })
          : ccText('Your full settings are saved in the opening guide.\n{fields}', { fields }),
        ccText('Some character settings could not be applied'),
        { timeOut: 0, extendedTimeOut: 0, closeButton: true, escapeHtml: true });
    },
    /** The opening was saved without its reference guide; floor zero still shows the full settings. */
    notifyGuideNotSaved: (): void => {
      host.warn(
        ccText('The opening guide worldbook could not be saved. Your full settings are in the opening setup at the top of the chat, where you can copy them.'),
        ccText('The opening guide was not saved'),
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
    setMessage: async (target: { messageId: number }, message: OpeningMessage): Promise<void> => {
      // Keep native swipe_info wrappers intact. The helper's message overload
      // resets that array, and its swiped overload unwraps extra incorrectly.
      // This synchronous slot update is persisted by the host's saveChat lock.
      host.replaceChatMessage(target.messageId, message);
    },
    waitForMvu: (scope: HostOperationScope, assertTarget: () => void): Promise<void> => host.waitForMvu(scope, { assertTarget }),
    appendReply: async (scope: HostOperationScope, text: string, extra: z.infer<typeof jsonObjectSchema>): Promise<void> => {
      await host.createAssistantMessage(scope, text, extra, { timeoutMs: REPLY_CONFIRMATION_TIMEOUT_MS });
    },
    saveChat: async (scope: HostOperationScope, metadata?: OpeningCapture['metadata'], removed?: readonly string[]): Promise<void> => {
      if (metadata) setMetadata(metadata, removed);
      await host.saveChat(scope);
    },
    chatChanged: (scope: HostOperationScope, listener: () => void): void => { host.onChatChanged(scope, listener); },
    reload: async (scope: HostOperationScope): Promise<void> => {
      // A native reload whose read fails leaves the page empty, then saves the
      // card greeting under the page's integrity slug, which the server accepts.
      // Only a successful read replaces the page's header and its slug, so
      // until then the server refuses any save from this page.
      let original: unknown;
      host.updateChatMetadata((live) => {
        original = live.integrity;
        live.integrity = OPENING_RELOAD_INTEGRITY;
      });
      try { await host.reloadChat(scope); }
      finally {
        // A reload that never cleared the page still holds the verified chat.
        host.updateChatMetadata((live) => {
          if (live.integrity !== OPENING_RELOAD_INTEGRITY || !finishedOnPage()) return;
          if (original === undefined) delete live.integrity;
          else live.integrity = original;
        });
      }
    },
    exclusive: (scope: HostOperationScope, key: string, work: () => Promise<void>): Promise<void> => host.exclusive(scope, key, work),
  };
}
export type TavernOpeningAdapter = ReturnType<typeof createTavernOpeningAdapter>;
