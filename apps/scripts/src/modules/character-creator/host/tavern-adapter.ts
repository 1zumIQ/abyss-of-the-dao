import { z } from 'zod';
import { getOpeningCardIdentity } from '@daoyuan/catalog-data/opening';
import { OPENING_CORE_VERSIONS, formatCardCoreVersionLabel } from '@daoyuan/catalog/versioning/cards';
import { WORKSHOP_TAVERN_READ_LIMITS } from '@daoyuan/catalog/embed/protocol/workshop-tavern-read-limits';
import { canonicalizeJson } from '@daoyuan/schema/canonical-json';
import { postTavernJson } from '@/modules/workshop/tavern/shared/persistence-http';
import { jsonObjectSchema, openingCompletionCodec, OPENING_OWNERSHIP_KEY, openingMessageSchema, openingTargetSchema, type OpeningTarget } from '../persistence/contracts';
import type { OpeningMvuCommand } from './mvu-update';
import { openingMemoryJsonSchema } from './memory-json';

const functionSchema = z.custom<(...args: unknown[]) => unknown>((value) => typeof value === 'function');
const recordSchema = z.record(z.string(), z.unknown());
const chatHeaderSchema = z.object({ chat_metadata: jsonObjectSchema }).catchall(z.json());
export const worldbookSchema = z.object({
  entries: z.record(z.string(), jsonObjectSchema),
}).catchall(z.json());
export type OpeningWorldbook = z.infer<typeof worldbookSchema>;
export type OpeningMessage = z.infer<typeof openingMessageSchema>;
export type OpeningCapture = {
  target: OpeningTarget; message: OpeningMessage; messageCount: number;
  metadata: z.infer<typeof jsonObjectSchema>; worldbookName: string | null;
};

function persistedChatMetadata(value: unknown): z.infer<typeof jsonObjectSchema> {
  const metadata = jsonObjectSchema.parse(openingMemoryJsonSchema.parse(value));
  // TauriTavern excludes this display-only cursor from native chat saves.
  delete metadata.lastInContextMessageId;
  return metadata;
}

/** Prompt Template marks the active swipe after rendering. Only that flag may
 * advance before an explicit native save; every other captured field must match. */
export function canSaveOpeningRenderState(server: OpeningCapture, memory: OpeningCapture): boolean {
  const parsed = z.array(z.boolean().nullable()).optional().safeParse(server.message.is_ejs_processed);
  if (!parsed.success) return false;
  const flags = [...(parsed.data ?? [])];
  const swipeId = memory.target.swipeId;
  if (flags[swipeId] === true) return false;
  while (flags.length <= swipeId) flags.push(null);
  flags[swipeId] = true;
  return canonicalizeJson({ ...server, message: { ...server.message, is_ejs_processed: flags } })
    === canonicalizeJson(memory);
}

export function messageValues(message: OpeningMessage): z.infer<typeof jsonObjectSchema> {
  if (Array.isArray(message.variables)) return message.variables[message.swipe_id ?? 0] ?? {};
  return message.variables?.[String(message.swipe_id ?? 0)] ?? {};
}

export function getTavernSourceWindow(frameWindow: Window): Window {
  let current = frameWindow;
  let owner: Window | undefined;
  for (let depth = 0; depth < 8; depth += 1) {
    const candidate = current as Window & Record<string, unknown>;
    // The helper exposes a SillyTavern projection in every message iframe.
    // Continue to the outer owner so storage events, locks and reload share it.
    if (recordSchema.safeParse(candidate.SillyTavern).success) owner = current;
    if (current.parent === current) break;
    try { void current.parent.document; current = current.parent; }
    catch { break; }
  }
  if (owner) return owner;
  throw new Error('无法连接酒馆，请在酒馆聊天中重新打开创建器。');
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
    if (context.groupId !== null && context.groupId !== undefined && context.groupId !== '') throw new Error('群聊不能在此开始游戏，请新建单角色聊天。');
    const characterId = z.union([z.string(), z.number()]).parse(context.characterId);
    const characters = z.array(z.unknown()).parse(context.characters);
    const character = z.object({ name: z.string(), avatar: z.string(), chat: z.string(), data: z.object({
      name: z.string(), alternate_greetings: z.array(z.string()),
    }) }).parse(characters[Number(characterId)]);
    const identity = getOpeningCardIdentity(character.data.name);
    if (!identity || !character.data.alternate_greetings.includes('[重塑仙缘]')) {
      const supported = OPENING_CORE_VERSIONS.map((version) => `v${formatCardCoreVersionLabel(version)}`).join('／');
      throw new Error(`仅支持已核对的道渊 ${supported} 备用开局，请使用受支持角色卡。`);
    }
    const chat = z.array(z.unknown()).parse(context.chat);
    if (!chat.length) throw new Error('当前聊天尚无初始楼层。');
    const message = openingMessageSchema.parse(openingMemoryJsonSchema.parse(chat[0]));
    const chatId = z.string().parse(functionSchema.parse(context.getCurrentChatId).call(context));
    if (chatId !== character.chat) throw new Error('当前聊天身份不一致，请重新载入。');
    return openingTargetSchema.parse({ avatar: character.avatar, chatId, characterName: character.name,
      coreVersion: identity.coreVersion,
      messageId: 0, swipeId: message.swipe_id ?? 0 });
  };
  const capture = (): OpeningCapture => {
    const target = identity();
    const context = getContext();
    const message = z.array(openingMessageSchema).length(1).parse(openingMemoryJsonSchema.parse(context.chat))[0]!;
    if (functionSchema.parse(frame.getCurrentMessageId).call(frameWindow) !== 0
      || message.is_user || message.is_system || message.extra?.type === 'narrator') {
      throw new Error('此聊天已有剧情或不是初始楼层，请保留存档并新建聊天。');
    }
    const metadata = persistedChatMetadata(context.chatMetadata);
    const worldbookName = z.string().min(1).nullable().parse(metadata.world_info ?? null);
    return { target, message, messageCount: 1, metadata, worldbookName };
  };
  const readChat = async (target: OpeningTarget, signal: AbortSignal): Promise<OpeningCapture> => {
    const raw = await postTavernJson(sourceWindow, getContext(), '/api/chats/get', {
      ch_name: target.characterName, file_name: target.chatId, avatar_url: target.avatar,
    }, signal);
    const list = z.array(z.unknown()).min(2).parse(raw);
    const header = chatHeaderSchema.parse(list[0]);
    const metadata = persistedChatMetadata(header.chat_metadata);
    const message = openingMessageSchema.parse(list[1]);
    if (message.is_user || message.is_system || (message.swipe_id ?? 0) !== target.swipeId) throw new Error('服务端聊天目标已改变。');
    return { target, message, messageCount: list.length - 1, metadata,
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
    unbindOpeningWorldbook: async (name: string): Promise<void> => {
      const context = getContext();
      if (recordSchema.parse(context.chatMetadata).world_info === name) {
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
    generate: async (attemptId: string, userInput: string, setting: string): Promise<string> => z.string().parse(await helper('generate', {
      preset_name: 'in_use', generation_id: attemptId, overrides: { chat_history: { prompts: [] } },
      user_input: userInput, injects: [{ position: 'in_chat', depth: 0, role: 'system', content: setting, should_scan: false }],
    })),
    validateMvu: async (variables: z.infer<typeof jsonObjectSchema>, commands: OpeningMvuCommand[]): Promise<void> => {
      // registerMvuSchema owns this native command-validation phase. It mutates
      // the supplied copy and removes accepted commands; no listener means no acceptance.
      await functionSchema.parse(frame.eventEmit).call(frameWindow, 'mag_command_parsed_for_zod', variables, commands);
    },
    notifySkippedMvu: (skipped: string[]): void => {
      if (!skipped.length) return;
      const toast = z.object({ warning: functionSchema }).parse(source.toastr);
      toast.warning.call(source.toastr, skipped.join('\n'), '部分开局字段未写入 MVU；完整设定已保留在开局说明书',
        { timeOut: 0, extendedTimeOut: 0, closeButton: true, escapeHtml: true });
    },
    stopGeneration: (attemptId: string) => { helper('stopGenerationById', attemptId); },
    createEmptyWorldbook: async (name: string): Promise<void> => {
      if (await helper('createWorldbook', name, []) !== true) throw new Error('目标世界书已经存在，请换一本书重试。');
    },
    writeWorldbook: async (name: string, worldbook: OpeningWorldbook): Promise<void> => {
      const context = getContext();
      // The immediate native writer updates its cache and awaits the matching
      // worldinfo_updated event. A separate HTTP read still proves persistence.
      await functionSchema.parse(context.saveWorldInfo).call(context, name, worldbook, true);
    },
    setMessage: async (target: OpeningTarget, message: OpeningMessage): Promise<void> => {
      if (canonicalizeJson(capture().target) !== canonicalizeJson(target)) throw new Error('当前聊天目标已改变。');
      const chat = z.custom<unknown[]>(Array.isArray).parse(getContext().chat);
      // Keep native swipe_info wrappers intact. The helper's message overload
      // resets that array, and its swiped overload unwraps extra incorrectly.
      // This synchronous slot update is persisted by the host's saveChat lock.
      chat[target.messageId] = openingMessageSchema.parse(message);
    },
    saveChat: async (): Promise<void> => {
      const context = getContext(); await functionSchema.parse(context.saveChat).call(context);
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
