import { createHash, randomUUID } from 'node:crypto';
import {
  closeSync,
  futimesSync,
  linkSync,
  mkdirSync,
  openSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { dirname } from 'node:path';

/**
 * A content-addressed file cache whose entry one process produces while the
 * others wait for it. Test workers start together, so on a cold cache every
 * worker would otherwise run the same expensive production at once.
 *
 * An entry is the produced bytes followed by their SHA-256. A reader accepts
 * only an entry whose digest matches, so a truncated or damaged file is never
 * returned, and a writer publishes by renaming a complete file into place.
 *
 * The producer holds `<entry>.lock`, a file naming its process and refreshed
 * while it works. A waiter takes the lock over when its owner has exited or
 * stopped refreshing it, and produces the entry itself when the cache
 * directory is unusable or the wait exceeds its bound, so a stuck or killed
 * producer delays the others but never hangs them. A takeover can race with
 * another waiter's; the cost is one extra production, never a wrong entry.
 */
export type SnapshotCacheOptions = Readonly<{
  /** How often a waiter looks for the entry or a released lock. */
  pollMs?: number;
  /** How often the producer refreshes its lock. */
  heartbeatMs?: number;
  /** A lock not refreshed for this long belongs to a stuck producer. */
  staleMs?: number;
  /** How long a waiter waits for a live producer before producing itself. */
  maxWaitMs?: number;
  /** Whether a process on this machine is still running. */
  isProcessAlive?: (pid: number) => boolean;
}>;

const defaults = {
  pollMs: 25,
  heartbeatMs: 1_000,
  staleMs: 10_000,
  // Leaves a waiter of a stuck producer time to produce within the shared
  // 30 s hook timeout.
  maxWaitMs: 20_000,
};

type LockOwner = Readonly<{ pid: number; token: string }>;

function isProcessAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    // EPERM: the process exists but belongs to another user.
    return (error as NodeJS.ErrnoException).code === 'EPERM';
  }
}

function errorCode(error: unknown): string | undefined {
  return (error as NodeJS.ErrnoException | undefined)?.code;
}

/** The entry's bytes, or `undefined` when it is missing or fails its digest. */
export function readSnapshot(cachePath: string): Uint8Array<ArrayBuffer> | undefined {
  let bytes: Buffer<ArrayBuffer>;
  try {
    bytes = readFileSync(cachePath);
  } catch {
    // A missing or unreadable entry is produced again.
    return undefined;
  }
  // The trailing digest detects truncated archives and damaged pages before a
  // consumer reads them; Postgres reads most pages only on demand.
  const content = bytes.subarray(0, -32);
  if (createHash('sha256').update(content).digest().equals(bytes.subarray(-32))) {
    return content;
  }
  try {
    rmSync(cachePath, { force: true });
  // oxlint-disable-next-line daoyuan-errors/no-silent-swallow -- The damaged entry is rejected either way; the next producer replaces it.
  } catch {}
  return undefined;
}

/** Publishes an entry atomically; an unwritable cache only loses the reuse. */
export function publishSnapshot(cachePath: string, content: Uint8Array): void {
  const temporary = `${cachePath}.${process.pid}.${randomUUID()}.tmp`;
  try {
    mkdirSync(dirname(cachePath), { recursive: true, mode: 0o700 });
    const digest = createHash('sha256').update(content).digest();
    writeFileSync(temporary, Buffer.concat([content, digest]), { flag: 'wx', mode: 0o600 });
    renameSync(temporary, cachePath);
  } catch {
    try {
      rmSync(temporary, { force: true });
    // oxlint-disable-next-line daoyuan-errors/no-silent-swallow -- An inaccessible cache directory leaves nothing to remove; the content is still returned.
    } catch {}
  }
}

type Acquired = Readonly<{ kind: 'acquired'; descriptor: number; token: string }>;

/** Creates the lock with its content in one step, so no reader sees it empty. */
function tryAcquire(lockPath: string): Acquired | { kind: 'held' } | { kind: 'unavailable' } {
  const token = randomUUID();
  const draft = `${lockPath}.${process.pid}.${token}.tmp`;
  try {
    mkdirSync(dirname(lockPath), { recursive: true, mode: 0o700 });
    writeFileSync(draft, JSON.stringify({ pid: process.pid, token } satisfies LockOwner), { flag: 'wx', mode: 0o600 });
  } catch {
    return { kind: 'unavailable' };
  }
  try {
    linkSync(draft, lockPath);
    return { kind: 'acquired', descriptor: openSync(lockPath, 'r'), token };
  } catch (error) {
    return errorCode(error) === 'EEXIST' ? { kind: 'held' } : { kind: 'unavailable' };
  } finally {
    rmSync(draft, { force: true });
  }
}

function release(lockPath: string, lock: Acquired): void {
  try {
    // Remove the lock only while it is still this producer's; a waiter that
    // judged it stale may have replaced it.
    const owner = JSON.parse(readFileSync(lockPath, 'utf8')) as Partial<LockOwner>;
    if (owner.token === lock.token) rmSync(lockPath, { force: true });
  // oxlint-disable-next-line daoyuan-errors/no-silent-swallow -- A lock that is gone or unreadable is no longer this producer's to remove.
  } catch {}
  closeSync(lock.descriptor);
}

type LockState = 'released' | 'live' | 'stale';

function inspectLock(
  lockPath: string,
  { staleMs, isAlive }: Readonly<{ staleMs: number; isAlive: (pid: number) => boolean }>,
): LockState {
  let modifiedMs: number;
  let owner: Partial<LockOwner>;
  try {
    modifiedMs = statSync(lockPath).mtimeMs;
    owner = JSON.parse(readFileSync(lockPath, 'utf8')) as Partial<LockOwner>;
  } catch (error) {
    if (errorCode(error) === 'ENOENT') return 'released';
    // Content this protocol never writes, or a lock that cannot be read.
    return 'stale';
  }
  if (typeof owner.pid !== 'number' || !Number.isSafeInteger(owner.pid) || owner.pid <= 0) return 'stale';
  if (!isAlive(owner.pid)) return 'stale';
  return Date.now() - modifiedMs > staleMs ? 'stale' : 'live';
}

/** Whether the stale lock is gone; one that cannot be removed leaves the waiter to its bounded wait. */
function takeOver(lockPath: string): boolean {
  try {
    rmSync(lockPath, { force: true });
    return true;
  } catch {
    // The directory refuses the removal; the waiter then runs out its bounded wait.
    return false;
  }
}

function produceAndPublish(
  cachePath: string,
  produce: () => Promise<Uint8Array<ArrayBuffer>>,
): Promise<Uint8Array<ArrayBuffer>> {
  return produce().then((content) => {
    publishSnapshot(cachePath, content);
    return content;
  });
}

/**
 * Returns the cached entry, producing and publishing it when it is missing.
 * Across processes sharing the cache directory, one producer runs at a time
 * and the others reuse its entry.
 */
export async function readOrProduceSnapshot(
  cachePath: string,
  produce: () => Promise<Uint8Array<ArrayBuffer>>,
  options: SnapshotCacheOptions = {},
): Promise<Uint8Array<ArrayBuffer>> {
  const { pollMs, heartbeatMs, staleMs, maxWaitMs } = { ...defaults, ...options };
  const isAlive = options.isProcessAlive ?? isProcessAlive;
  const lockPath = `${cachePath}.lock`;
  const deadline = Date.now() + maxWaitMs;

  for (;;) {
    const cached = readSnapshot(cachePath);
    if (cached) return cached;

    const lock = tryAcquire(lockPath);
    if (lock.kind === 'unavailable') return produceAndPublish(cachePath, produce);
    if (lock.kind === 'acquired') {
      const heartbeat = setInterval(() => {
        try {
          const now = new Date();
          futimesSync(lock.descriptor, now, now);
        // oxlint-disable-next-line daoyuan-errors/no-silent-swallow -- A missed refresh at worst lets a waiter produce too.
        } catch {}
      }, heartbeatMs);
      heartbeat.unref();
      try {
        // Another producer may have published between the read and the lock.
        const published = readSnapshot(cachePath);
        if (published) return published;
        return await produceAndPublish(cachePath, produce);
      } finally {
        clearInterval(heartbeat);
        release(lockPath, lock);
      }
    }

    const state = inspectLock(lockPath, { staleMs, isAlive });
    if (state === 'released' || (state === 'stale' && takeOver(lockPath))) continue;
    if (Date.now() >= deadline) return produceAndPublish(cachePath, produce);
    await new Promise((resolve) => setTimeout(resolve, pollMs));
  }
}
