import { withHostReadDeadline } from './deadline';
import type { WorkshopTavernConflictCheckpoint } from '@daoyuan/domain/tavern';

import { readAbortReason, throwMutationConflict, WorkshopTavernHostError } from './errors';
import { hostCapabilityUnavailable, requireHostFunction } from './host-function';
import { postTavernJson } from './http';
import type { HostOperationScope } from './scope';
import { isHostRecord } from './values';

export type WorldInfoModuleLoader = (owner: Window, module?: 'world-info' | 'world-info-persistence') => Promise<unknown>;
/** A nullish result admits the working copy. Any other value is the owner's refusal evidence. */
export type WorldbookCacheChecker = (raw: unknown) => unknown;
export type WorldbookSaveOptions = Readonly<{
  onSubmissionStarted: () => void;
  /** Checks whether the current working copy holds the preflight document. */
  checkCached: WorldbookCacheChecker;
  /** Bounds pre-submission host flush work so an unrelated listener cannot deadlock admission. */
  scope?: HostOperationScope;
}>;

/** The bridge runs in the Tavern page, which already evaluated this module. */
export const loadWorldInfoModule: WorldInfoModuleLoader = (owner, module = 'world-info') => (
  import(/* @vite-ignore */ new URL(`scripts/${module}.js`, owner.document.baseURI).href)
);

const nativeSaves = Symbol.for('@daoyuan/workshop/tavern/native-saves');
const allBooks = Symbol('unknown Worldbook');
const conditionalSettings = Symbol('revision-bearing settings save');
const indexChange = Symbol('settings or Worldbook index change');
const characterEdit = '/api/characters/edit';
const indexWrites = new Set(['/api/worldinfo/delete', '/api/worldinfo/import', '/api/settings/restore-snapshot']);
type SaveTarget = string | typeof allBooks | typeof conditionalSettings | typeof indexChange | null; // null denotes unversioned settings.
type CharacterSave = Readonly<{ avatar: string; extensions: string | null }>;
export type CharacterSaveReceipt = CharacterSave & Readonly<{ delivered: Promise<boolean> }>;
type CharacterSaveListener = (receipt: CharacterSaveReceipt) => void;
type NativeSaveObservation = Readonly<{
  /** A page may still host the observer installed by an earlier Scripts build. */
  assertCharacterIdle?(avatar: string): void;
  beginCharacterMerge?(avatar: string): (confirmed: boolean) => void;
  watchCharacterSaves?(listener: CharacterSaveListener): () => void;
  assertWorldbookIdle(name: string): void;
  /** Unavailable while a settings or Worldbook save can still land. */
  settingsGeneration?(): number | undefined;
  /** A promise drains observed work. Null keeps an unconfirmed claim when
   * the debounce has yet to dispatch or the response was indeterminate. */
  beginBindingSave(): () => Promise<void> | null | undefined;
  checkSettingsWrites(drain?: boolean): Promise<(revisionAware: boolean) => void>;
}>;

function nativeSaveTarget(owner: Window, input: RequestInfo | URL, init?: RequestInit): SaveTarget | CharacterSave | undefined {
  const request = typeof input === 'object' && 'url' in input ? input : undefined;
  if ((init?.method ?? request?.method)?.toUpperCase() !== 'POST') return;
  const href = typeof input === 'string' ? input : request?.url ?? (input as URL).href;
  // Native writers use root-relative paths. Accept equivalent same-origin URLs.
  let path = href;
  if (path !== '/api/settings/save' && path !== '/api/worldinfo/edit' && path !== characterEdit && !indexWrites.has(path)) {
    const base = owner.document?.baseURI;
    if (!base) return;
    const url = new URL(href, base);
    if (url.origin !== new URL(owner.location?.href ?? base).origin) return;
    path = url.pathname;
  }
  if (path === characterEdit) {
    // Helper posts a FormData extension snapshot, unlike the card editor's full JSON.
    const body = init?.body;
    if (!body || typeof body !== 'object' || !('get' in body) || !('has' in body)) return;
    const avatar = body.get('avatar_url');
    const extensions = body.get('extensions');
    if (typeof avatar === 'string') return { avatar, extensions: typeof extensions === 'string' && !body.has('json_data') ? extensions : null };
    return;
  }
  if (indexWrites.has(path)) return indexChange;
  if (path === '/api/settings/save') {
    // The revision-aware route rejects malformed and null revision headers.
    return new Headers(init?.headers ?? request?.headers).has('X-TauriTavern-Settings-Revision') ? conditionalSettings : null;
  }
  if (path !== '/api/worldinfo/edit') return;
  if (typeof init?.body === 'string') {
    try {
      const body: unknown = JSON.parse(init.body);
      if (isHostRecord(body) && typeof body.name === 'string') return body.name;
      // oxlint-disable-next-line daoyuan-errors/no-silent-swallow -- A host request body that is not JSON names no book; the save is then tracked as touching every book.
    } catch { /* Do not consume or change the host request. */ }
  }
  return allBooks;
}

export type EditRequest = Parameters<typeof fetch>;
export type QueuedEditCoverage = (first: EditRequest, queued: EditRequest, next: EditRequest) => boolean;

/** Stock starts its one-shot gzip worker in the same synchronous call that
 * captures accountStorage. A JSON serialization alone creates no work here. */
function observeSettingsCompression(owner: Window, context: Record<string, unknown>) {
  const page = owner as Window & typeof globalThis;
  const storage = context.accountStorage;
  const jobs = new Map<Promise<void>, 'compressing' | 'dispatching'>();
  if (!isHostRecord(storage) || typeof storage.getState !== 'function' || typeof page.Worker !== 'function') return jobs;

  const getState = storage.getState;
  let armed = false;
  storage.getState = function (this: unknown, ...args: unknown[]) {
    const snapshot: unknown = getState.apply(this, args);
    if (armed) return snapshot;
    armed = true;
    const prototype = page.Worker.prototype;
    const post = prototype.postMessage;
    const scoped = function (this: Worker, ...args: Parameters<Worker['postMessage']>) {
      // fflate posts [inputBytes, options]. Only a real one-shot gzip job
      // containing the stock settings envelope needs a pre-fetch fence.
      const bytes: unknown = Array.isArray(args[0]) ? args[0][0] : undefined;
      const prefix = ArrayBuffer.isView(bytes)
        ? new TextDecoder().decode(new Uint8Array(bytes.buffer, bytes.byteOffset, Math.min(bytes.byteLength, 36))) : '';
      if (!/^\{"firstRun":(?:true|false),"accountStorage":/u.test(prefix)) return post.apply(this, args);
      let done!: () => void;
      const settled = new Promise<void>(resolve => { done = resolve; });
      jobs.set(settled, 'compressing');
      const terminate = this.terminate;
      const finish = () => {
        this.terminate = terminate;
        jobs.set(settled, 'dispatching');
        // On success, failure or timeout, fflate terminates the worker. The
        // next task follows compressRequest's continuation into the observed fetch.
        (owner.document.defaultView ?? owner).setTimeout(() => { jobs.delete(settled); done(); }, 0);
      };
      this.terminate = function () { try { terminate.call(this); } finally { finish(); } };
      try { return post.apply(this, args); } catch (error) { finish(); throw error; }
    } as Worker['postMessage'];
    prototype.postMessage = scoped;
    queueMicrotask(() => {
      if (prototype.postMessage === scoped) prototype.postMessage = post;
      armed = false;
    });
    return snapshot;
  };
  return jobs;
}

/** Observe actual HTTP completion on the Tavern page, across runner/owner recreation. */
export function observeNativeSaves(
  owner: Window, context: Record<string, unknown>,
  coversQueuedScripts?: QueuedEditCoverage,
): NativeSaveObservation {
  const page = owner as Window & { [nativeSaves]?: NativeSaveObservation };
  if (page[nativeSaves]) return page[nativeSaves];
  const compressions = observeSettingsCompression(owner, context);
  const pending = new Map<Promise<void>, SaveTarget>();
  // A whole-card save dispatched during a narrow merge must land after it.
  // Keep the tail even if the caller's write scope expires before the response.
  type Tail = { done: Promise<void>; edit?: EditRequest; join?: (next: EditRequest) => Promise<Response> | undefined };
  const characterWrites = new Map<string, Tail>();
  const unconfirmedCharacters = new Set<string>();
  function beginCharacterWrite(avatar: string, edit?: EditRequest) {
    let release!: () => void;
    const tail: Tail = { done: new Promise<void>(resolve => { release = resolve; }), edit };
    characterWrites.set(avatar, tail);
    const finish = (confirmed: boolean) => {
      if (!confirmed) unconfirmedCharacters.add(avatar);
      if (characterWrites.get(avatar) === tail) characterWrites.delete(avatar);
      release();
    };
    return { tail, finish };
  }
  function assertCharacterIdle(avatar: string) {
    // An unconfirmed write stays until a reload, so it is named before a pending one.
    if (unconfirmedCharacters.has(avatar)) {
      throwMutationConflict('An earlier character write is unconfirmed', {
        origin: 'character-save-indeterminate', checkpoint: 'character-save-fence', conflict: 'cache-diverged',
      });
    }
    if (characterWrites.has(avatar)) {
      throwMutationConflict('An earlier character write is pending', {
        origin: 'character-save-pending', checkpoint: 'character-save-fence', conflict: 'cache-diverged',
      });
    }
  }
  const characterSaves = new Set<CharacterSaveListener>();
  const bindingSaves = new Set<(receipt: Promise<void>) => void>();
  const uncertain = new Set<SaveTarget>();
  let settingsRevision = 0;
  let conditionalRevision = 0;
  let saveRevision = 0;
  const original = owner.fetch;
  owner.fetch = function (this: Window, ...args: Parameters<typeof fetch>) {
    let target: SaveTarget | CharacterSave | undefined;
    // oxlint-disable-next-line daoyuan-errors/no-silent-swallow -- Arguments no save target can be read from are not a Tavern save; the host's own fetch receives them unchanged and rejects them to its caller.
    try { target = nativeSaveTarget(owner, ...args); } catch { /* Delegate invalid fetch arguments unchanged. */ }
    if (target === undefined) return original.apply(this, args);
    if (target !== null && typeof target === 'object') {
      const previous = characterWrites.get(target.avatar);
      const edit = args[0] === characterEdit && target.extensions !== null ? args : undefined;
      const joined = edit && previous?.join?.(edit);
      if (joined) return joined;
      const { tail, finish } = beginCharacterWrite(target.avatar, edit);
      const submit = async () => {
        tail.join = undefined;
        return original.apply(this, tail.edit ?? args);
      };
      const response = previous ? previous.done.then(submit) : submit();
      const first = previous?.edit;
      if (first && edit && coversQueuedScripts) {
        tail.join = next => {
          if (characterSaves.size || !coversQueuedScripts(first, tail.edit!, next)) return;
          tail.edit = next;
          return response.then(result => result.clone());
        };
      }
      const delivered = response.then(result => {
        finish(result.ok || (result.status >= 400 && result.status < 500));
        return result.ok;
      }, () => {
        finish(false);
        return false;
      });
      for (const listener of characterSaves) listener({ ...target, delivered });
      // A joined caller clones the response before the original caller can consume it.
      return response.then(result => result);
    }
    saveRevision++;
    if (target === null) settingsRevision++;
    if (target === conditionalSettings) conditionalRevision++;
    let settleReceipt!: () => void;
    const write = new Promise<void>(resolve => { settleReceipt = resolve; });
    pending.set(write, target);
    if (target === null || target === conditionalSettings) {
      for (const track of bindingSaves) track(write);
    }
    const settle = (response?: Response) => {
      // A transport failure or proxy error may precede delivery to the native writer.
      if (!(response?.ok || (response && response.status >= 400 && response.status < 500))) uncertain.add(target);
      settleReceipt();
      if (target === conditionalSettings) conditionalRevision++;
      pending.delete(write);
    };
    try {
      const response = original.apply(this, args);
      void response.then(settle, () => settle());
      return response;
    } catch (error) {
      settle();
      throw error;
    }
  };
  const assertIdle = (name: string | null | typeof conditionalSettings, checkpoint: WorkshopTavernConflictCheckpoint) => {
    const blocks = (target: SaveTarget) => target === name || (typeof name === 'string' && target === allBooks);
    const subject = typeof name === 'string' ? 'worldbook' : 'settings';
    // An outcome-unknown save holds until a reload; a pending one ends when its response arrives.
    if ([...uncertain].some(blocks)) {
      throwMutationConflict('An earlier Tavern save is unconfirmed', { origin: `${subject}-save-indeterminate`, checkpoint });
    }
    if ([...pending.values()].some(blocks)) {
      throwMutationConflict('An earlier Tavern save is pending', { origin: `${subject}-save-pending`, checkpoint });
    }
  };
  return page[nativeSaves] = {
    assertCharacterIdle,
    beginCharacterMerge: avatar => beginCharacterWrite(avatar).finish,
    watchCharacterSaves(listener) {
      characterSaves.add(listener);
      return () => { characterSaves.delete(listener); };
    },
    assertWorldbookIdle: (name) => assertIdle(name, 'worldbook-save-fence'),
    settingsGeneration: () => pending.size || compressions.size || uncertain.size ? undefined : saveRevision,
    beginBindingSave() {
      const receipts = new Set<Promise<void>>();
      let dispatched = false;
      const track = (receipt: Promise<void>) => {
        dispatched = true;
        receipts.add(receipt);
        void receipt.then(() => receipts.delete(receipt));
      };
      bindingSaves.add(track);
      return () => {
        if (!receipts.size && !compressions.size) {
          bindingSaves.delete(track);
          // Tavern may reschedule the debounce beyond our confirmation deadline.
          return !dispatched || uncertain.has(null) || uncertain.has(conditionalSettings) ? null : undefined;
        }
        return (async () => {
          try {
            // A captured compression may dispatch after the caller's deadline.
            // Keep tracking arrivals until the last observed request settles.
            while (receipts.size || compressions.size) await Promise.all([...receipts, ...compressions.keys()]);
            if (!dispatched) throw new WorkshopTavernHostError('readback-mismatch', 'The native settings POST was not observed');
            assertIdle(null, 'settings-receipt');
            assertIdle(conditionalSettings, 'settings-receipt');
          } finally { bindingSaves.delete(track); }
        })();
      };
    },
    async checkSettingsWrites(drain = false) {
      await Promise.all([...compressions].filter(([, phase]) => drain || phase === 'dispatching').map(([done]) => done));
      if (drain) await Promise.all([...pending].filter(([, target]) => target === null).map(([done]) => done));
      assertIdle(null, 'settings-admission');
      const before = settingsRevision;
      const conditionalBefore = conditionalRevision;
      return (revisionAware) => {
        assertIdle(null, 'settings-pre-setter');
        if (!revisionAware) {
          assertIdle(conditionalSettings, 'settings-pre-setter');
          if (compressions.size) {
            throwMutationConflict('A native Tavern settings request is being compressed', {
              origin: 'settings-save-compressing', checkpoint: 'settings-pre-setter',
            });
          }
        }
        if (before !== settingsRevision || (!revisionAware && conditionalBefore !== conditionalRevision)) {
          throwMutationConflict('Tavern settings changed during binding admission', {
            origin: 'settings-changed', checkpoint: 'settings-pre-setter',
          });
        }
      };
    },
  };
}

const updated = 'worldinfo_updated';

/** Nesting kept in place: the book, its entry map and each entry, which the editor reaches by UID. */
const DOCUMENT_DEPTH = 2;

/** The object a host Map stores, bypassing a cloning `get`; undefined when the cache is no Map. */
function storedWorkingCopy(cache: Record<string, unknown>, name: string): unknown {
  try {
    return Map.prototype.get.call(cache, name);
  } catch {
    // `get` throws on anything but a real Map, which holds no working copy.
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
    // Undefined is documented above; the caller then hands nothing over.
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
        // A cache that refuses the entry keeps its own object, so nothing was handed over.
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

export async function loadActiveWorldInfoModule(
  owner: Window,
  context: Record<string, unknown>,
  load: WorldInfoModuleLoader,
  identity: 'loadWorldInfo' | 'updateWorldInfoList' = 'loadWorldInfo',
) {
  const read = requireHostFunction(context, identity);
  const module = await load(owner);
  if (!isHostRecord(module) || module[identity] !== read) {
    throw hostCapabilityUnavailable('active World Info module');
  }
  return module;
}

async function loadActiveWorldInfoCache(
  owner: Window,
  context: Record<string, unknown>,
  load: WorldInfoModuleLoader,
) {
  const module = await loadActiveWorldInfoModule(owner, context, load);
  return activeCache(module);
}

function activeCache(module: Record<string, unknown>) {
  const cache = module.worldInfoCache;
  if (!isHostRecord(cache)) throw hostCapabilityUnavailable('World Info cache');
  const has = requireHostFunction(cache, 'has');
  const get = requireHostFunction(cache, 'get');
  const set = requireHostFunction(cache, 'set');
  return { module, cache, has, get, set };
}

function assertActiveCacheMatches(
  { cache, has, get }: Awaited<ReturnType<typeof loadActiveWorldInfoCache>>,
  name: string,
  checkCached: WorldbookCacheChecker,
): boolean {
  if (has.call(cache, name) !== true) return false;
  const conflict = checkCached(get.call(cache, name));
  if (conflict != null) {
    throwMutationConflict('Workshop Worldbook cache differs from persisted book', {
      origin: 'working-copy-diverged', checkpoint: 'worldbook-cache', conflict: 'cache-diverged', cacheConflict: conflict,
    });
  }
  return true;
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
  signal?: AbortSignal,
): Promise<void> {
  const active = await loadActiveWorldInfoCache(owner, context, load);
  if (signal?.aborted === true) throw readAbortReason(signal);
  assertActiveCacheMatches(active, name, checkCached);
}

/**
 * What a retired working copy serializes as: no document. SillyTavern's edit
 * route requires `entries` and TauriTavern's an object, so both refuse it
 * with 400 before they write.
 */
function retiredWorldbookBody(): null {
  return null;
}

/** Whether the cache also stores `value` under a name other than `name`, as a stock duplicate leaves it. */
function isSharedWorkingCopy(cache: Record<string, unknown>, name: string, value: unknown): boolean {
  try {
    for (const [key, stored] of Map.prototype.entries.call(cache) as Iterable<[unknown, unknown]>) {
      if (key !== name && stored === value) return true;
    }
    return false;
  } catch {
    // A cache that cannot be enumerated may share the object; leave it unretired.
    return true;
  }
}

/**
 * Stock SillyTavern queues a debounced save with the very object it caches
 * and serializes that object only when the shared timer fires. Its deletion
 * drops the cache entry but not the queued call, and its edit route writes a
 * file that no longer exists, so the queued save would recreate the book.
 *
 * From submission, the object the page caches for the book serializes as no
 * document, which the edit route refuses before it writes. The submission
 * check proved that object holds the persisted document, so a refused save of
 * it loses nothing. Its fields stay intact for native code that still reads
 * them, and the structured clones the cache answers reads with do not copy
 * the marker. An object the cache also stores under another name stays as it
 * is. `restore` removes the marker, for a deletion SillyTavern did not
 * acknowledge.
 */
function retireCachedWorkingCopy(cache: Record<string, unknown>, name: string): { restore(): void } | undefined {
  const retained = storedWorkingCopy(cache, name);
  if (
    !isHostRecord(retained) || !Object.isExtensible(retained) || Object.hasOwn(retained, 'toJSON')
    || isSharedWorkingCopy(cache, name, retained)
  ) return undefined;
  try {
    Object.defineProperty(retained, 'toJSON', { value: retiredWorldbookBody, configurable: true });
  } catch {
    // An object that refuses the marker keeps stock behaviour.
    return undefined;
  }
  return {
    restore() {
      if (Object.getOwnPropertyDescriptor(retained, 'toJSON')?.value === retiredWorldbookBody) {
        Reflect.deleteProperty(retained, 'toJSON');
      }
    },
  };
}

/** Native deletion uses the same verified module and cache at the Helper boundary. */
export async function loadWorldbookDeletion(
  owner: Window, context: Record<string, unknown>, load: WorldInfoModuleLoader, name: string,
) {
  const identity = typeof context.loadWorldInfo === 'function' ? 'loadWorldInfo' : 'updateWorldInfoList';
  if (typeof context[identity] !== 'function') {
    throwMutationConflict('The native Worldbook save state is unavailable', {
      origin: 'host-api-unavailable', checkpoint: 'worldbook-deletion-admission',
    });
  }
  const active = activeCache(await loadActiveWorldInfoModule(owner, context, load, identity));
  const flush = active.module.flushWorldInfoSaves;
  const check = (checkCached: WorldbookCacheChecker) => assertActiveCacheMatches(active, name, checkCached);
  if (typeof flush !== 'function') {
    return { check, flush: null, serialized: false, retire: () => retireCachedWorkingCopy(active.cache, name) };
  }
  // The separate module owns serialized deletion on newer Tauri hosts. Probe
  // that exact queue; v2.3 implements its flush directly inside world-info.js.
  // oxlint-disable-next-line daoyuan-errors/no-silent-swallow -- Feature probe: a host without the separate persistence module fails this import, which means its deletion is not serialized.
  const queue = await load(owner, 'world-info-persistence').catch(() => undefined);
  const serialized = isHostRecord(queue) && typeof queue.loadWorldInfo === 'function'
    && queue.loadWorldInfo === active.module.loadWorldInfo
    && queue.flushWorldInfoSaves === flush && queue.worldInfoCache === active.cache
    && typeof queue.deleteWorldInfoDocument === 'function';
  // Tauri drains or serializes its own queued edits, so it needs no retirement.
  return {
    check, serialized, retire: null,
    flush: serialized ? null : async () => { await flush.call(active.module, 'workshop', [name]); },
  };
}

export async function persistWorldbook(
  owner: Window,
  context: Record<string, unknown>,
  load: WorldInfoModuleLoader,
  name: string,
  data: unknown,
  { checkCached, onSubmissionStarted, scope }: WorldbookSaveOptions,
): Promise<void> {
  const active = await loadActiveWorldInfoCache(owner, context, load);
  const { module, cache, has, get, set } = active;
  const source = context.eventSource;
  if (!isHostRecord(source)) throw hostCapabilityUnavailable('World Info events');
  const emit = requireHostFunction(source, 'emit');

  let wasCached = assertActiveCacheMatches(active, name, checkCached);
  const flush = module.flushWorldInfoSaves;
  // TauriTavern 2.3–2.5 can drain their pending native edits, so they need no handover.
  const retainsQueuedSaves = typeof flush !== 'function';
  if (!retainsQueuedSaves) {
    // Drain TauriTavern's pending native edits without staging our revision for a later retry.
    const drain = async (): Promise<void> => { await flush.call(module, 'workshop', [name]); };
    await (scope ? withHostReadDeadline(scope, { hostOperation: 'flushWorldInfoSaves' }, drain) : drain());
    wasCached = assertActiveCacheMatches(active, name, checkCached);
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
    const cached = has.call(cache, name) === true;
    if (cached ? checkCached(get.call(cache, name)) != null : wasCached || !acknowledged) return;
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
      // oxlint-disable-next-line daoyuan-errors/no-silent-swallow -- The edit's own failure is rethrown below and reported by its caller; a failed cache restore must not replace it.
    } catch {
      // The failure that reached here is the one to report.
    }
    throw error;
  }
  try {
    keepWorkshopDocument(true);
    // oxlint-disable-next-line daoyuan-errors/no-silent-swallow -- The edit already committed and this call returns it; the controller's durable comparison, not this cache handover, decides whether it persisted.
  } catch {
    // The host may no longer be able to clone its working copy. The edit already committed.
  }
  // Native listeners run in order. Their postprocessing is independent of
  // this completed edit; the controller owns the final durable comparison.
  try {
    // oxlint-disable-next-line daoyuan-errors/no-silent-swallow -- Native Worldbook update listeners belong to the host and its extensions; their asynchronous failures do not change the committed edit.
    void Promise.resolve(emit.call(source, updated, name, data)).catch(() => undefined);
    // oxlint-disable-next-line daoyuan-errors/no-silent-swallow -- A host emitter that throws synchronously after the committed edit does not change it either.
  } catch {
    // A custom emitter can also fail synchronously after persistence.
  }
}
