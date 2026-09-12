import { canonicalizeJson } from '@daoyuan/schema/canonical-json';
import { z } from 'zod';
import { openingChatDraftCodec, type OpeningChatDraft, type OpeningTarget } from './contracts';

export class OpeningStorageError extends Error {
  constructor(readonly code: 'unavailable' | 'quota' | 'corrupt' | 'future' | 'conflict', message: string) {
    super(message); this.name = 'OpeningStorageError';
  }
}
export function openingDraftKey(target: Pick<OpeningTarget, 'avatar' | 'chatId'>): string {
  return `daoyuan.opening.draft.v1:${encodeURIComponent(target.avatar)}:${encodeURIComponent(target.chatId)}`;
}
export function createOpeningDraftStore(storage: Storage, target: Pick<OpeningTarget, 'avatar' | 'chatId'>) {
  const key = openingDraftKey(target);
  let observed: string | null | undefined;
  let readable = false;
  const readRaw = (): string | null => {
    try { return storage.getItem(key); }
    catch { throw new OpeningStorageError('unavailable', '浏览器未允许保存当前聊天草稿，请先导出备份。'); }
  };
  return {
    key,
    raw: readRaw,
    load(): OpeningChatDraft | null {
      const raw = readRaw(); observed = raw;
      readable = false;
      if (raw === null) { readable = true; return null; }
      let input: unknown;
      try { input = JSON.parse(raw); }
      catch { throw new OpeningStorageError('corrupt', '当前聊天草稿已损坏，请导出原文后明确重置。'); }
      const result = openingChatDraftCodec.safeDecode(input);
      if (!result.success) {
        const future = typeof input === 'object' && input !== null
          && 'schemaVersion' in input && typeof input.schemaVersion === 'number'
          && input.schemaVersion > openingChatDraftCodec.schemaVersion;
        throw new OpeningStorageError(future ? 'future' : 'corrupt', future
          ? '此草稿来自较新版本，请更新创建器；原文已保留。' : '当前聊天草稿无法读取，请导出原文后明确重置。');
      }
      readable = true;
      return result.data.data;
    },
    save(value: OpeningChatDraft): void {
      if (observed === undefined) this.load();
      if (!readable) throw new OpeningStorageError('corrupt', '原草稿无法读取，请先导出原文并明确重置。');
      if (readRaw() !== observed) throw new OpeningStorageError('conflict', '另一窗口修改了此草稿，请保留当前编辑并重新载入。');
      const next = canonicalizeJson(openingChatDraftCodec.encode(value));
      try {
        storage.setItem(key, next);
        if (storage.getItem(key) !== next) throw new Error('Readback mismatch');
        observed = next;
      } catch (error) {
        const parsed = z.object({ name: z.string() }).safeParse(error);
        const quota = parsed.success && /quota/i.test(parsed.data.name);
        throw new OpeningStorageError(quota ? 'quota' : 'unavailable', quota
          ? '浏览器存储空间不足，请导出草稿后重试。' : '草稿未保存到此浏览器，请导出备份后重试。');
      }
    },
    reset(): void {
      try { storage.removeItem(key); observed = null; readable = true; }
      catch { throw new OpeningStorageError('unavailable', '无法重置当前聊天草稿。'); }
    },
    hasExternalChange(): boolean { return observed !== undefined && readRaw() !== observed; },
  };
}
export type OpeningDraftStore = ReturnType<typeof createOpeningDraftStore>;
