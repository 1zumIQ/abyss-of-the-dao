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
  const receipt = await postTavernJson(
    owner, context, '/api/worldinfo/edit', { name, data }, undefined, undefined, onSubmissionStarted,
  );
  if (!isHostRecord(receipt) || receipt.ok !== true) {
    throw new WorkshopTavernHostError('host-response-invalid', 'SillyTavern did not acknowledge the Worldbook edit');
  }
  // While the edit was in flight a read may have populated the old document
  // or the editor may have staged a new one. Replace only the former. A
  // deliberate eviction stays cold and the next native read sees the file.
  let publishToCache: boolean;
  try {
    publishToCache = hasWorkingCopy() ? matchesPreflight() : !wasCached;
  } catch {
    // The host may no longer be able to clone its working copy. The edit already committed.
    publishToCache = false;
  }
  if (publishToCache) set.call(cache, name, data);
  // Native listeners run in order. Their postprocessing is independent of
  // this completed edit; the controller owns the final durable comparison.
  try {
    void Promise.resolve(emit.call(source, updated, name, data)).catch(() => undefined);
  } catch {
    // A custom emitter can also fail synchronously after persistence.
  }
}
