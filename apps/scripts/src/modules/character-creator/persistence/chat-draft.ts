import { canonicalizeJson } from '@daoyuan/schema/canonical-json';
import { z } from 'zod';
import { CreatorError, type CreatorMessageKey } from '../i18n';
import { openingChatDraftCodec, type OpeningChatDraft, type OpeningTarget } from './contracts';

export class OpeningStorageError extends CreatorError {
  constructor(
    readonly code: 'unavailable' | 'quota' | 'corrupt' | 'future' | 'conflict',
    key: CreatorMessageKey,
    options?: ErrorOptions,
  ) {
    super(key, undefined, undefined, options); this.name = 'OpeningStorageError';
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
    catch { throw new OpeningStorageError('unavailable', 'The browser did not allow saving this chat draft. Export a backup first.'); }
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
      catch { throw new OpeningStorageError('corrupt', 'This chat draft is corrupt. Export its original content before explicitly resetting it.'); }
      const result = openingChatDraftCodec.safeDecode(input);
      if (!result.success) {
        const future = typeof input === 'object' && input !== null
          && 'schemaVersion' in input && typeof input.schemaVersion === 'number'
          && input.schemaVersion > openingChatDraftCodec.schemaVersion;
        throw new OpeningStorageError(future ? 'future' : 'corrupt', future
          ? 'This draft is from a newer version. Update the creator. Its original content is preserved.' : 'This chat draft cannot be read. Export its original content before explicitly resetting it.');
      }
      readable = true;
      return result.data.data;
    },
    save(value: OpeningChatDraft): void {
      if (observed === undefined) this.load();
      if (!readable) throw new OpeningStorageError('corrupt', 'The original draft cannot be read. Export it before explicitly resetting it.');
      if (readRaw() !== observed) throw new OpeningStorageError('conflict', 'Another window changed this draft. Preserve your edits and reload.');
      const next = canonicalizeJson(openingChatDraftCodec.encode(value));
      try {
        storage.setItem(key, next);
        if (storage.getItem(key) !== next) throw new Error('Readback mismatch');
        observed = next;
      } catch (error) {
        const parsed = z.object({ name: z.string() }).safeParse(error);
        const quota = parsed.success && /quota/i.test(parsed.data.name);
        throw new OpeningStorageError(quota ? 'quota' : 'unavailable', quota
          ? 'Browser storage is full. Export the draft before retrying.' : 'The draft was not saved in this browser. Export a backup before retrying.', { cause: error });
      }
    },
    reset(): void {
      try { storage.removeItem(key); observed = null; readable = true; }
      catch { throw new OpeningStorageError('unavailable', 'Could not reset the current chat draft.'); }
    },
    hasExternalChange(): boolean { return observed !== undefined && readRaw() !== observed; },
  };
}
export type OpeningDraftStore = ReturnType<typeof createOpeningDraftStore>;
