import type { WorkshopTavernRecordedCacheConflictEvidenceV1 } from '@daoyuan/domain/tavern';

import { withHostReadDeadline } from './deadline';
import { throwMutationConflict, WorkshopTavernHostError } from './errors';
import { hostCapabilityUnavailable, requireHostFunction } from './host-function';
import { postTavernJson } from './http';
import type { HostOperationScope } from './scope';
import { isHostRecord } from './values';

export type WorldInfoModuleLoader = (owner: Window) => Promise<unknown>;
/**
 * Null when the cached working copy matches the preflight document; otherwise
 * bounded differences that caused the refusal.
 */
export type WorldbookCacheChecker = (raw: unknown) => WorkshopTavernRecordedCacheConflictEvidenceV1 | null;
export type WorldbookSaveOptions = Readonly<{
  onSubmissionStarted: () => void;
  /** Checks whether the current working copy holds the preflight document. */
  checkCached: WorldbookCacheChecker;
  /** Bounds pre-submission host flush work so an unrelated listener cannot deadlock admission. */
  scope?: HostOperationScope;
}>;

/** The bridge runs in the Tavern page, which already evaluated this module. */
export const loadWorldInfoModule: WorldInfoModuleLoader = (owner) => (
  import(/* @vite-ignore */ new URL('scripts/world-info.js', owner.document.baseURI).href)
);

const updated = 'worldinfo_updated';

/** Nesting kept in place: the book, its entry map and each entry, which the editor reaches by UID. */
const DOCUMENT_DEPTH = 2;

/** The object a host Map stores, bypassing a cloning `get`; undefined when the cache is no Map. */
function storedWorkingCopy(cache: Record<string, unknown>, name: string): unknown {
  try {
    return Map.prototype.get.call(cache, name);
  } catch {
    return undefined;
  }
}

/** Whether every enumerable own field of `value` can be replaced without failing partway. */
function isReplaceable(value: unknown): value is Record<string, unknown> {
  return isHostRecord(value) && Object.isExtensible(value) && Object.keys(value).every((key) => {
    const field = Reflect.getOwnPropertyDescriptor(value, key);
    return field?.configurable === true && field.writable === true;
  });
}

/**
 * Gives `target` exactly the fields of `source`. A record both hold, to
 * `depth` levels, keeps its identity and takes the source's fields, so the
 * entry objects native code reaches through the book stay attached to it.
 */
function replaceInPlace(target: Record<string, unknown>, source: Readonly<Record<string, unknown>>, depth: number): void {
  const fields = Object.entries(source).map(([key, value]): readonly [string, unknown] => {
    const current = Object.prototype.hasOwnProperty.call(target, key) ? target[key] : undefined;
    if (depth > 0 && isReplaceable(current) && isHostRecord(value)) {
      replaceInPlace(current, value, depth - 1);
      return [key, current];
    }
    return [key, value];
  });
  for (const key of Object.keys(target)) delete target[key];
  for (const [key, value] of fields) {
    Object.defineProperty(target, key, { value, writable: true, enumerable: true, configurable: true });
  }
}

/** A private deep copy of a document, or undefined when it cannot be cloned. */
function copiedDocument(value: unknown): Record<string, unknown> | undefined {
  try {
    const copy: unknown = structuredClone(value);
    return isHostRecord(copy) ? copy : undefined;
  } catch {
    return undefined;
  }
}

/**
 * Whether the host refused the edit before writing it. SillyTavern rejects an
 * invalid edit with 400 before its atomic write (`src/endpoints/worldinfo.js`),
 * and a client error also covers the page's rejected token or an oversized
 * body. A server error can come from a proxy after the edit was written, and
 * a missing or malformed response proves nothing either way.
 */
function isRefusal(error: unknown): boolean {
  return error instanceof WorkshopTavernHostError && error.reason === 'host-http-error'
    && error.providerStatus !== undefined && error.providerStatus >= 400 && error.providerStatus < 500;
}

/**
 * SillyTavern 1.18–1.19 cache the object a native save is given and serialize
 * that object only when the save's debounce, one timer shared by every book,
 * fires. Neither the timer nor the save function is exported, so the owner can
 * neither flush nor await a queued save. One queued with the bytes already on
 * disk passes every cache check, and replacing the cache entry would leave it
 * free to post the old document after this edit.
 *
 * So from submission the cached object, usually the editor's working copy,
 * holds a copy of the Workshop document. Its entry map and the entry objects
 * of surviving UIDs keep their identity, so the editor's handlers keep
 * resolving and changing live entries. A detached deep copy of the old
 * document answers cache reads until the edit settles. The editor is not
 * reloaded at submission: it would reload from that detached copy and save a
 * new object built from the old document. Its view stays stale until the
 * reload after the save.
 *
 * Only a refusal restores the old document, unless a native save has cached the
 * object again on top of the Workshop document. A native save of the same
 * object sends the same body with the same headers and meets the same refusal.
 */
function handOverWorkingCopy(
  cache: Record<string, unknown>,
  set: (...args: unknown[]) => unknown,
  name: string,
  data: unknown,
) {
  const retained = storedWorkingCopy(cache, name);
  if (!isReplaceable(retained)) return undefined;
  const written = copiedDocument(data);
  const previous = copiedDocument(retained);
  const detached = copiedDocument(retained);
  if (written === undefined || previous === undefined || detached === undefined) return undefined;
  let cachedDetached: unknown;
  let adopted = false;
  return {
    /** Runs at submission, after the caller confirmed the action is still current. */
    adopt(): void {
      try {
        set.call(cache, name, detached);
      } catch {
        return;
      }
      cachedDetached = storedWorkingCopy(cache, name);
      replaceInPlace(retained, written, DOCUMENT_DEPTH);
      adopted = true;
    },
    /** Whether the cache answers the retained object, which keeps the Workshop document. */
    reattach(): boolean {
      if (!adopted) return false;
      const stored = storedWorkingCopy(cache, name);
      if (stored === cachedDetached) set.call(cache, name, retained);
      return stored === cachedDetached || stored === retained;
    },
    restore(): void {
      if (!adopted) return;
      const stored = storedWorkingCopy(cache, name);
      if (stored === retained) return;
      replaceInPlace(retained, previous, DOCUMENT_DEPTH);
      if (stored === cachedDetached) set.call(cache, name, retained);
    },
  };
}

async function loadActiveWorldInfoCache(
  owner: Window,
  context: Record<string, unknown>,
  load: WorldInfoModuleLoader,
) {
  const read = requireHostFunction(context, 'loadWorldInfo');
  const module = await load(owner);
  if (!isHostRecord(module) || module.loadWorldInfo !== read) {
    throw hostCapabilityUnavailable('active World Info module');
  }
  const cache = module.worldInfoCache;
  if (!isHostRecord(cache)) throw hostCapabilityUnavailable('World Info cache');
  const has = requireHostFunction(cache, 'has');
  const get = requireHostFunction(cache, 'get');
  const set = requireHostFunction(cache, 'set');
  return { module, cache, has, get, set };
}

/**
 * Read-only preflight check of SillyTavern's active `worldInfoCache` against
 * the durable preflight document. Leaves the cache and pending saves untouched;
 * throws a `cache-diverged` conflict carrying bounded differences on mismatch.
 */
export async function checkWorldbookCache(
  owner: Window,
  context: Record<string, unknown>,
  load: WorldInfoModuleLoader,
  name: string,
  checkCached: WorldbookCacheChecker,
): Promise<void> {
  const { cache, has, get } = await loadActiveWorldInfoCache(owner, context, load);
  if (has.call(cache, name) !== true) return;
  const conflict = checkCached(get.call(cache, name));
  if (conflict !== null) {
    throwMutationConflict('Workshop Worldbook cache differs from persisted book', 'cache-diverged', conflict);
  }
}

export async function persistWorldbook(
  owner: Window,
  context: Record<string, unknown>,
  load: WorldInfoModuleLoader,
  name: string,
  data: unknown,
  { checkCached, onSubmissionStarted, scope }: WorldbookSaveOptions,
): Promise<void> {
  const { module, cache, has, get, set } = await loadActiveWorldInfoCache(owner, context, load);
  const source = context.eventSource;
  if (!isHostRecord(source)) throw hostCapabilityUnavailable('World Info events');
  const emit = requireHostFunction(source, 'emit');

  const hasWorkingCopy = () => has.call(cache, name) === true;
  const checkPreflight = () => checkCached(get.call(cache, name));
  const assertCacheMatches = () => {
    const cached = hasWorkingCopy();
    if (cached) {
      const conflict = checkPreflight();
      if (conflict !== null) {
        throwMutationConflict('Workshop Worldbook cache differs from persisted book', 'cache-diverged', conflict);
      }
    }
    return cached;
  };
  let wasCached = assertCacheMatches();
  const flush = module.flushWorldInfoSaves;
  // TauriTavern 2.3–2.5 can drain their pending native edits, so they need no handover.
  const retainsQueuedSaves = typeof flush !== 'function';
  if (!retainsQueuedSaves) {
    // Drain TauriTavern's pending native edits without staging our revision for a later retry.
    const drain = async (): Promise<void> => { await flush.call(module, 'workshop'); };
    await (scope ? withHostReadDeadline(scope, { hostOperation: 'flushWorldInfoSaves' }, drain) : drain());
    wasCached = assertCacheMatches();
  }
  const handover = wasCached && retainsQueuedSaves ? handOverWorkingCopy(cache, set, name, data) : undefined;
  // While the edit was in flight a read may have populated the old document
  // or the editor may have staged a new one. Replace only the former; on
  // SillyTavern in place, since a native save may retain it too. A deliberate
  // eviction stays cold and the next native read sees the file. Native code
  // keeps changing the objects it caches, so it receives a copy of the
  // caller's document.
  const keepWorkshopDocument = (acknowledged: boolean): void => {
    if (handover?.reattach() === true) return;
    const cached = hasWorkingCopy();
    if (cached ? checkPreflight() !== null : wasCached || !acknowledged) return;
    const stored = storedWorkingCopy(cache, name);
    const copy = copiedDocument(data);
    if (copy === undefined) set.call(cache, name, data);
    else if (cached && retainsQueuedSaves && isReplaceable(stored)) replaceInPlace(stored, copy, DOCUMENT_DEPTH);
    else set.call(cache, name, copy);
  };
  let submitted = false;
  try {
    const receipt = await postTavernJson(owner, context, '/api/worldinfo/edit', { name, data }, undefined, undefined, () => {
      onSubmissionStarted();
      submitted = true;
      handover?.adopt();
    });
    if (!isHostRecord(receipt) || receipt.ok !== true) {
      throw new WorkshopTavernHostError('host-response-invalid', 'SillyTavern did not acknowledge the Worldbook edit');
    }
  } catch (error) {
    try {
      // A refused edit wrote nothing. Any other failure after submission may
      // follow the write, so no native save may post the old document over
      // it; the caller reports its outcome as unknown.
      if (isRefusal(error)) handover?.restore();
      else if (submitted && retainsQueuedSaves) keepWorkshopDocument(false);
    } catch {
      // The failure that reached here is the one to report.
    }
    throw error;
  }
  try {
    keepWorkshopDocument(true);
  } catch {
    // The host may no longer be able to clone its working copy. The edit already committed.
  }
  // Native listeners run in order. Their postprocessing is independent of
  // this completed edit; the controller owns the final durable comparison.
  try {
    void Promise.resolve(emit.call(source, updated, name, data)).catch(() => undefined);
  } catch {
    // A custom emitter can also fail synchronously after persistence.
  }
}
