import { canonicalizeJson } from '@daoyuan/schema/canonical-json';
import { z } from 'zod';
import { CreatorError, type CreatorMessageKey } from '../i18n';
import { openingChatDraftCodec, type OpeningChatDraft, type OpeningTarget } from './contracts';

export class OpeningStorageError extends CreatorError {
  constructor(
    readonly code: 'unavailable' | 'quota' | 'corrupt' | 'future' | 'conflict' | 'unconfirmed',
    key: CreatorMessageKey,
    options?: ErrorOptions,
  ) {
    super(key, undefined, undefined, options); this.name = 'OpeningStorageError';
  }
}
/** Matched by name: the error can come from another realm, and older Firefox names it NS_ERROR_DOM_QUOTA_REACHED. */
export function isStorageQuotaError(error: unknown): boolean {
  const parsed = z.object({ name: z.string() }).safeParse(error);
  return parsed.success && /quota/i.test(parsed.data.name);
}
export function openingDraftKey(target: Pick<OpeningTarget, 'avatar' | 'chatId'>): string {
  return `daoyuan.opening.draft.v1:${encodeURIComponent(target.avatar)}:${encodeURIComponent(target.chatId)}`;
}
export function createOpeningDraftStore(storage: Storage, target: Pick<OpeningTarget, 'avatar' | 'chatId'>) {
  const key = openingDraftKey(target);
  let observed: string | null | undefined;
  let readable = false;
  // The load failure that made the stored value unreadable; later saves cite it.
  let unreadable: unknown;
  const readRaw = (): string | null => {
    try { return storage.getItem(key); }
    catch (error) { throw new OpeningStorageError('unavailable', 'The browser did not allow saving this chat draft. Export a backup first.', { cause: error }); }
  };
  return {
    key,
    raw: readRaw,
    load(): OpeningChatDraft | null {
      readable = false; unreadable = undefined;
      let raw: string | null;
      try { raw = readRaw(); } catch (error) { unreadable = error; throw error; }
      observed = raw;
      if (raw === null) { readable = true; return null; }
      let input: unknown;
      try { input = JSON.parse(raw); }
      catch (error) {
        unreadable = new OpeningStorageError('corrupt', 'This chat draft is corrupt. Export its original content before explicitly resetting it.', { cause: error });
        throw unreadable;
      }
      const result = openingChatDraftCodec.safeDecode(input);
      if (!result.success) {
        const future = typeof input === 'object' && input !== null
          && 'schemaVersion' in input && typeof input.schemaVersion === 'number'
          && input.schemaVersion > openingChatDraftCodec.schemaVersion;
        unreadable = new OpeningStorageError(future ? 'future' : 'corrupt', future
          ? 'This draft is from a newer version. Update the creator. Its original content is preserved.' : 'This chat draft cannot be read. Export its original content before explicitly resetting it.', { cause: result.error });
        throw unreadable;
      }
      readable = true;
      return result.data.data;
    },
    save(value: OpeningChatDraft): void {
      if (observed === undefined) this.load();
      if (!readable) {
        const code = unreadable instanceof OpeningStorageError && unreadable.code !== 'corrupt' ? unreadable.code : 'corrupt';
        throw new OpeningStorageError(code, 'The original draft cannot be read. Export it before explicitly resetting it.', { cause: unreadable });
      }
      const next = canonicalizeJson(openingChatDraftCodec.encode(value));
      const current = readRaw();
      // A previous write can succeed even when its immediate readback failed.
      if (current === next) { observed = next; return; }
      if (current !== observed) throw new OpeningStorageError('conflict', 'Another window changed this draft. Preserve your edits and reload.');
      try { storage.setItem(key, next); }
      catch (error) {
        const quota = isStorageQuotaError(error);
        throw new OpeningStorageError(quota ? 'quota' : 'unavailable', quota
          ? 'Browser storage is full. Export the draft before retrying.' : 'The draft was not saved in this browser. Export a backup before retrying.', { cause: error });
      }
      // The write was accepted; without a matching readback its result is unknown.
      // A retry can confirm these exact bytes, but cannot overwrite another value.
      let readback: string | null;
      try { readback = storage.getItem(key); }
      catch (error) { throw new OpeningStorageError('unconfirmed', 'The browser did not confirm that the draft was saved. Export a backup before retrying.', { cause: error }); }
      if (readback !== next) {
        throw new OpeningStorageError('unconfirmed', 'The browser did not confirm that the draft was saved. Export a backup before retrying.',
          { cause: new Error(`Draft readback mismatch: expected ${next.length} characters, read ${readback === null ? 'no value' : `${readback.length} characters`}.`) });
      }
      observed = next;
    },
    reset(): void {
      // Like save, never remove a value another window wrote after this one read it.
      if (observed !== undefined && readRaw() !== observed) throw new OpeningStorageError('conflict', 'Another window changed this draft. Preserve your edits and reload.');
      try { storage.removeItem(key); observed = null; readable = true; }
      catch (error) { throw new OpeningStorageError('unavailable', 'Could not reset the current chat draft.', { cause: error }); }
    },
    hasExternalChange(): boolean { return observed !== undefined && readRaw() !== observed; },
  };
}
export type OpeningDraftStore = ReturnType<typeof createOpeningDraftStore>;
