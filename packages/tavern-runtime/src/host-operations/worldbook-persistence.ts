import { throwMutationConflict, WorkshopTavernHostError } from './errors';
import { hostCapabilityUnavailable, requireHostFunction } from './host-function';
import { nativeTavernEvents } from './host-window';
import { postTavernJson } from './http';
import { isHostRecord } from './values';

export type WorldInfoModuleLoader = (owner: Window) => Promise<unknown>;
export type WorldbookSaveOptions = Readonly<{
  onSubmissionStarted: () => void;
  /** Whether the current working copy still matches the preflight document. */
  matchesCached: (raw: unknown) => boolean;
}>;

/** The bridge runs in the Tavern page, which already evaluated this module. */
export const loadWorldInfoModule: WorldInfoModuleLoader = (owner) => (
  import(/* @vite-ignore */ new URL('scripts/world-info.js', owner.document.baseURI).href)
);

const updated = 'worldinfo_updated';

/**
 * TauriTavern stages a dirty document per name. Its event is emitted only after a
 * successful edit, with the exact staged document. Other listeners may keep
 * the flush pending after this save has already committed.
 */
async function flushWorldbook(
  context: Record<string, unknown>,
  module: Record<string, unknown>,
  name: string,
  data: unknown,
  onSubmissionStarted: () => void,
): Promise<void> {
  const save = requireHostFunction(context, 'saveWorldInfo');
  const flush = requireHostFunction(module, 'flushWorldInfoSaves');
  const subscribe = nativeTavernEvents(context, true);
  if (!subscribe) throw hostCapabilityUnavailable('worldinfo_updated');
  let acknowledge!: () => void;
  const committed = new Promise<void>((resolve) => { acknowledge = resolve; });
  const unsubscribe = subscribe(updated, (book, document) => {
    if (book === name && document === data) acknowledge();
  });
  try {
    onSubmissionStarted();
    // Hosts with the external-write refresh API have the per-book immediate
    // writer. Earlier hosts cancel their shared flush timer inside an
    // immediate save; instead put our edit in their map and flush the map.
    const saving = typeof module.refreshWorldInfoAfterExternalWrite === 'function'
      ? Promise.resolve(save.call(context, name, data, true))
      : Promise.resolve(save.call(context, name, data)).then(() => flush.call(module, 'workshop'));
    // Both host versions emit the committed document before their save resolves.
    const acknowledged = await Promise.race([committed.then(() => true), saving.then(() => false)]);
    if (!acknowledged) {
      throw new WorkshopTavernHostError('host-response-invalid', 'Tavern did not save the submitted Worldbook');
    }
  } finally {
    unsubscribe();
  }
}

export async function persistWorldbook(
  owner: Window,
  context: Record<string, unknown>,
  load: WorldInfoModuleLoader,
  name: string,
  data: unknown,
  { matchesCached, onSubmissionStarted }: WorldbookSaveOptions,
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
  const hasWorkingCopy = () => has.call(cache, name) === true;
  const matchesPreflight = () => matchesCached(get.call(cache, name));
  const wasCached = hasWorkingCopy();
  if (wasCached && !matchesPreflight()) throwMutationConflict('Workshop Worldbook has a different local edit');
  if (typeof module.flushWorldInfoSaves === 'function') {
    await flushWorldbook(context, module, name, data, onSubmissionStarted);
    return;
  }

  // Upstream's one debounce can drop another book, even when saveWorldInfo
  // is called with immediately=true. Own this one edit and its response.
  const source = context.eventSource;
  if (!isHostRecord(source)) throw hostCapabilityUnavailable('World Info events');
  const set = requireHostFunction(cache, 'set');
  const emit = requireHostFunction(source, 'emit');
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
  void Promise.resolve(emit.call(source, updated, name, data)).catch(() => undefined);
}
