import { execFile, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  utimesSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';

import { afterEach, describe, expect, it, vi } from 'vitest';

import { publishSnapshot, readOrProduceSnapshot, readSnapshot } from './snapshot-cache';

const run = promisify(execFile);
const directories: string[] = [];

afterEach(() => {
  for (const directory of directories.splice(0)) rmSync(directory, { recursive: true, force: true });
});

function cacheDirectory(): string {
  const directory = mkdtempSync(join(tmpdir(), 'daoyuan-snapshot-cache-test-'));
  directories.push(directory);
  return directory;
}

function bytes(text: string): Uint8Array<ArrayBuffer> {
  return new TextEncoder().encode(text);
}

function text(content: Uint8Array | undefined): string | undefined {
  return content && new TextDecoder().decode(content);
}

function writeLock(lockPath: string, pid: number, modified = new Date()): void {
  writeFileSync(lockPath, JSON.stringify({ pid, token: 'other-producer' }));
  utimesSync(lockPath, modified, modified);
}

function deferred<Value>() {
  let resolve!: (value: Value) => void;
  const promise = new Promise<Value>((settle) => { resolve = settle; });
  return { promise, resolve };
}

/** A process ID that is certainly not running: a child that already exited. */
function exitedProcessId(): number {
  const child = spawnSync(process.execPath, ['-e', '']);
  return child.pid!;
}

const fastPolling = { pollMs: 1 } as const;

describe('snapshot cache single-flight', () => {
  it('runs one production for concurrent cold callers in separate processes', async () => {
    const directory = cacheDirectory();
    const cachePath = join(directory, 'entry.tar');
    const logPath = join(directory, 'producers.log');
    const arrivals = join(directory, 'arrivals');
    const callers = 4;
    const child = join(directory, 'caller.mjs');
    // Production waits until every caller has arrived, so each one finds the
    // entry missing or its lock held rather than already published.
    writeFileSync(child, `
      import { appendFileSync, mkdirSync, readdirSync, writeFileSync } from 'node:fs';
      import { join } from 'node:path';
      const [moduleUrl, cachePath, logPath, arrivals, callers] = process.argv.slice(2);
      const { readOrProduceSnapshot } = await import(moduleUrl);
      mkdirSync(arrivals, { recursive: true });
      writeFileSync(join(arrivals, String(process.pid)), '');
      const content = await readOrProduceSnapshot(cachePath, async () => {
        appendFileSync(logPath, process.pid + '\\n');
        while (readdirSync(arrivals).length < Number(callers)) {
          await new Promise((resolve) => setTimeout(resolve, 5));
        }
        return new TextEncoder().encode('produced by ' + process.pid);
      }, { pollMs: 5 });
      process.stdout.write(new TextDecoder().decode(content));
    `);
    const moduleUrl = new URL('./snapshot-cache.ts', import.meta.url).href;

    const outputs = await Promise.all(Array.from({ length: callers }, () => run(
      process.execPath,
      [child, moduleUrl, cachePath, logPath, arrivals, String(callers)],
    )));

    const producers = readFileSync(logPath, 'utf8').trim().split('\n');
    expect(producers).toHaveLength(1);
    expect(new Set(outputs.map(({ stdout }) => stdout))).toEqual(new Set([`produced by ${producers[0]}`]));
    expect(text(readSnapshot(cachePath))).toBe(`produced by ${producers[0]}`);
    expect(existsSync(`${cachePath}.lock`)).toBe(false);
  });

  it('waits for a live producer in the same process and reuses its entry', async () => {
    const cachePath = join(cacheDirectory(), 'entry.tar');
    const release = deferred<Uint8Array<ArrayBuffer>>();
    const produce = vi.fn(() => release.promise);

    const first = readOrProduceSnapshot(cachePath, produce, fastPolling);
    const second = readOrProduceSnapshot(cachePath, produce, fastPolling);
    release.resolve(bytes('migrated'));

    expect(text(await first)).toBe('migrated');
    expect(text(await second)).toBe('migrated');
    expect(produce).toHaveBeenCalledTimes(1);
  });

  it('returns a valid published entry without producing', async () => {
    const cachePath = join(cacheDirectory(), 'entry.tar');
    publishSnapshot(cachePath, bytes('warm'));
    const produce = vi.fn(async () => bytes('cold'));

    expect(text(await readOrProduceSnapshot(cachePath, produce))).toBe('warm');
    expect(produce).not.toHaveBeenCalled();
  });
});

describe('snapshot cache recovery', () => {
  it.each([
    ['an exited owner', () => exitedProcessId(), new Date()],
    ['a live owner that stopped refreshing its lock', () => process.pid, new Date(Date.now() - 60_000)],
  ])('takes over the lock of %s', async (_case, ownerPid, modified) => {
    const cachePath = join(cacheDirectory(), 'entry.tar');
    writeLock(`${cachePath}.lock`, ownerPid(), modified);

    const content = await readOrProduceSnapshot(cachePath, async () => bytes('recovered'), fastPolling);

    expect(text(content)).toBe('recovered');
    expect(text(readSnapshot(cachePath))).toBe('recovered');
    expect(existsSync(`${cachePath}.lock`)).toBe(false);
  });

  it('takes over a lock whose content names no owner', async () => {
    const cachePath = join(cacheDirectory(), 'entry.tar');
    writeFileSync(`${cachePath}.lock`, '');

    expect(text(await readOrProduceSnapshot(cachePath, async () => bytes('recovered'), fastPolling)))
      .toBe('recovered');
  });

  it('releases the lock when production fails so the next caller produces', async () => {
    const cachePath = join(cacheDirectory(), 'entry.tar');

    await expect(readOrProduceSnapshot(cachePath, async () => {
      throw new Error('migration failed');
    })).rejects.toThrow('migration failed');

    expect(existsSync(`${cachePath}.lock`)).toBe(false);
    expect(text(await readOrProduceSnapshot(cachePath, async () => bytes('second attempt'))))
      .toBe('second attempt');
  });

  it('produces locally when a live producer exceeds the wait bound', async () => {
    const cachePath = join(cacheDirectory(), 'entry.tar');
    writeLock(`${cachePath}.lock`, process.pid);

    const content = await readOrProduceSnapshot(cachePath, async () => bytes('local'), { maxWaitMs: 0 });

    expect(text(content)).toBe('local');
    // The live producer still owns its lock.
    expect(existsSync(`${cachePath}.lock`)).toBe(true);
  });

  it('produces without publishing when the cache directory cannot be created', async () => {
    const parent = join(cacheDirectory(), 'not-a-directory');
    writeFileSync(parent, '');
    const cachePath = join(parent, 'entry.tar');

    expect(text(await readOrProduceSnapshot(cachePath, async () => bytes('uncached')))).toBe('uncached');
    expect(readSnapshot(cachePath)).toBeUndefined();
  });
});

describe('snapshot cache integrity', () => {
  function corrupt(content: Buffer): Buffer {
    const damaged = Buffer.from(content);
    damaged[0] = damaged[0]! ^ 0xff;
    return damaged;
  }

  it.each([
    ['a damaged byte', (entry: Buffer) => corrupt(entry)],
    ['a truncated file', (entry: Buffer) => entry.subarray(0, entry.length - 1)],
    ['a missing digest', (entry: Buffer) => entry.subarray(0, entry.length - 32)],
  ])('replaces an entry with %s instead of returning it', async (_case, damage) => {
    const cachePath = join(cacheDirectory(), 'entry.tar');
    publishSnapshot(cachePath, bytes('original entry'));
    writeFileSync(cachePath, damage(readFileSync(cachePath)));

    expect(text(await readOrProduceSnapshot(cachePath, async () => bytes('fresh')))).toBe('fresh');
    expect(text(readSnapshot(cachePath))).toBe('fresh');
  });

  it('does not take a damaged entry left by a producer it waited for', async () => {
    const cachePath = join(cacheDirectory(), 'entry.tar');
    const lockPath = `${cachePath}.lock`;
    writeLock(lockPath, process.pid);
    const produce = vi.fn(async () => bytes('waiter produced'));

    const waiting = readOrProduceSnapshot(cachePath, produce, fastPolling);
    const content = Buffer.from('interrupted');
    const digest = createHash('sha256').update('something else').digest();
    writeFileSync(cachePath, Buffer.concat([content, digest]));
    rmSync(lockPath);

    expect(text(await waiting)).toBe('waiter produced');
    expect(produce).toHaveBeenCalledTimes(1);
  });
});
