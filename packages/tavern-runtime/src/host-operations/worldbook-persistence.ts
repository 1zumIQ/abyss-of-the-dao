import { withHostReadDeadline } from './deadline';
import { throwMutationConflict, WorkshopTavernHostError } from './errors';
import { hostCapabilityUnavailable, requireHostFunction } from './host-function';
import { postTavernJson } from './http';
import type { HostOperationScope } from './scope';
import { isHostRecord } from './values';

export type WorldInfoModuleLoader = (owner: Window) => Promise<unknown>;
export type WorldbookSaveOptions = Readonly<{
  onSubmissionStarted: () => void;
  /** Whether the current working copy holds the preflight document without an unsaved local edit. */
  matchesCached: (raw: unknown) => boolean;
  /** Bounds pre-submission host flush work so an unrelated listener cannot deadlock admission. */
  scope?: HostOperationScope;
}>;

/** The bridge runs in the Tavern page, which already evaluated this module. */
export const loadWorldInfoModule: WorldInfoModuleLoader = (owner) => (
  import(/* @vite-ignore */ new URL('scripts/world-info.js', owner.document.baseURI).href)
);

const updated = 'worldinfo_updated';

type Fields = readonly (readonly [string, unknown])[];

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

/** Gives `target` exactly `fields` as its enumerable own fields, sharing their values. */
function replaceFields(target: Record<string, unknown>, fields: Fields): void {
  for (const key of Object.keys(target)) delete target[key];
  for (const [key, value] of fields) {
    Object.defineProperty(target, key, { value, writable: true, enumerable: true, configurable: true });
  }
}

/** The fields of a private deep copy of the document, or undefined when the host cannot clone it. */
function copiedFields(data: unknown): Fields | undefined {
  try {
    const copy: unknown = structuredClone(data);
    return isHostRecord(copy) ? Object.entries(copy) : undefined;
  } catch {
    return undefined;
  }
}

/**
 * A native save caches the object it is given and serializes that same object
 * only when its debounced callback runs: SillyTavern 1.18–1.19 queue it in
 * `saveWorldInfo` for `_save`, TauriTavern keeps it in `dirtyWorldInfos`. A
 * queued save whose bytes equal the preflight passes every cache comparison,
 * and replacing the cache entry would leave it free to post the old document
 * after this edit. So from submission the retained object holds a copy of the
 * Workshop document, and a detached copy of the old one answers cache reads
 * until the edit settles. A failed edit restores the retained object, unless a
 * native save has cached it again on top of the Workshop document.
 */
function handOverWorkingCopy(
  cache: Record<string, unknown>,
  set: (...args: unknown[]) => unknown,
  name: string,
  data: unknown,
) {
  const retained = storedWorkingCopy(cache, name);
  if (!isReplaceable(retained)) return undefined;
  const written = copiedFields(data);
  if (written === undefined) return undefined;
  const previous: Fields = Object.entries(retained);
  let detached: unknown;
  let adopted = false;
  return {
    /** Runs at submission, after the caller confirmed the action is still current. */
    adopt(): void {
      try {
        set.call(cache, name, Object.fromEntries(previous));
      } catch {
        return;
      }
      detached = storedWorkingCopy(cache, name);
      replaceFields(retained, written);
      adopted = true;
    },
    /** After acknowledgement: whether the cache answers the retained object again. */
    reattach(): boolean {
      if (!adopted) return false;
      const stored = storedWorkingCopy(cache, name);
      if (stored === detached) set.call(cache, name, retained);
      return stored === detached || stored === retained;
    },
    restore(): void {
      if (!adopted) return;
      const stored = storedWorkingCopy(cache, name);
      if (stored === retained) return;
      replaceFields(retained, previous);
      if (stored === detached) set.call(cache, name, retained);
    },
  };
}

export async function persistWorldbook(
  owner: Window,
  context: Record<string, unknown>,
  load: WorldInfoModuleLoader,
  name: string,
  data: unknown,
  { matchesCached, onSubmissionStarted, scope }: WorldbookSaveOptions,
): Promise<void> {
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
  const source = context.eventSource;
  if (!isHostRecord(source)) throw hostCapabilityUnavailable('World Info events');
  const emit = requireHostFunction(source, 'emit');

  const hasWorkingCopy = () => has.call(cache, name) === true;
  const matchesPreflight = () => matchesCached(get.call(cache, name));
  const assertCacheMatches = () => {
    const cached = hasWorkingCopy();
    if (cached && !matchesPreflight()) throwMutationConflict('Workshop Worldbook has a different local edit', 'cache-diverged');
    return cached;
  };
  let wasCached = assertCacheMatches();
  const flush = module.flushWorldInfoSaves;
  if (typeof flush === 'function') {
    // Drain TauriTavern's pending native edits without staging our revision for a later retry.
    const drain = async (): Promise<void> => { await flush.call(module, 'workshop'); };
    await (scope ? withHostReadDeadline(scope, { hostOperation: 'flushWorldInfoSaves' }, drain) : drain());
    wasCached = assertCacheMatches();
  }
  const handover = wasCached ? handOverWorkingCopy(cache, set, name, data) : undefined;
  try {
    const receipt = await postTavernJson(owner, context, '/api/worldinfo/edit', { name, data }, undefined, undefined, () => {
      onSubmissionStarted();
      handover?.adopt();
    });
    if (!isHostRecord(receipt) || receipt.ok !== true) {
      throw new WorkshopTavernHostError('host-response-invalid', 'SillyTavern did not acknowledge the Worldbook edit');
    }
  } catch (error) {
    try {
      handover?.restore();
    } catch {
      // The failure that reached here is the one to report.
    }
    throw error;
  }
  // While the edit was in flight a read may have populated the old document
  // or the editor may have staged a new one. Replace only the former, in
  // place, since a native save may retain it too. A deliberate eviction stays
  // cold and the next native read sees the file. Native code keeps changing
  // the objects it caches, so it receives a copy of the caller's document.
  try {
    if (handover?.reattach() !== true && (hasWorkingCopy() ? matchesPreflight() : !wasCached)) {
      const stored = storedWorkingCopy(cache, name);
      const fields = copiedFields(data);
      if (fields === undefined) set.call(cache, name, data);
      else if (hasWorkingCopy() && isReplaceable(stored)) replaceFields(stored, fields);
      else set.call(cache, name, Object.fromEntries(fields));
    }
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
