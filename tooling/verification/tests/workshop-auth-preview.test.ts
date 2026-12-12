import { createServer } from 'node:net';
import type { ChildProcess } from 'node:child_process';

import { describe, expect, it, vi } from 'vitest';

import {
  assertLoopbackPortsAvailable,
  isWorkshopReady,
  runPreviewProcesses,
  waitForWorkshop,
  type ChildResult,
  type PreviewProcess,
  type RunEvent,
} from '../../dev/run-workshop-vinext-auth-preview';

function fixtureProcess(
  label: string,
  completion: Promise<ChildResult>,
): PreviewProcess {
  return {
    child: { label } as unknown as ChildProcess,
    completion,
  };
}

function pendingResult(): Promise<ChildResult> {
  return new Promise(() => undefined);
}

describe('Workshop auth preview preflight', () => {
  it('accepts available loopback ports and rejects an occupied port', async () => {
    const server = createServer();
    await new Promise<void>((resolve, reject) => {
      server.once('error', reject);
      server.listen(0, '127.0.0.1', resolve);
    });
    try {
      const address = server.address();
      if (address === null || typeof address === 'string') {
        throw new Error('Fixture did not bind a TCP port');
      }
      await expect(assertLoopbackPortsAvailable([address.port])).rejects.toThrow(
        `127.0.0.1:${address.port} is already in use`,
      );
    } finally {
      await new Promise<void>((resolve, reject) => {
        server.close((error) => {
          if (error) reject(error);
          else resolve();
        });
      });
    }

    await expect(assertLoopbackPortsAvailable([0])).resolves.toBeUndefined();
  });
});

describe('Workshop auth preview readiness', () => {
  it('requires both a successful response and the Workshop zone header', async () => {
    const fetchWorkshop = vi.fn(async () => new Response(null, {
      headers: { 'X-Daoyuan-Zone': 'workshop' },
      status: 500,
    }));
    await expect(isWorkshopReady(fetchWorkshop)).resolves.toBe(false);

    fetchWorkshop.mockResolvedValueOnce(new Response(null, {
      headers: { 'X-Daoyuan-Zone': 'wiki' },
      status: 200,
    }));
    await expect(isWorkshopReady(fetchWorkshop)).resolves.toBe(false);

    fetchWorkshop.mockResolvedValueOnce(new Response(null, {
      headers: { 'X-Daoyuan-Zone': 'workshop' },
      status: 200,
    }));
    await expect(isWorkshopReady(fetchWorkshop)).resolves.toBe(true);
  });
});

describe('Workshop auth preview startup wait', () => {
  const workshopResponse = (zone: string, status: number) => new Response(null, { headers: { 'X-Daoyuan-Zone': zone }, status });

  it('ends as soon as the Workshop answers', async () => {
    const fetchWorkshop = vi.fn(async () => workshopResponse('workshop', 200));

    await expect(waitForWorkshop(new AbortController().signal, { fetchWorkshop })).resolves.toBeUndefined();
    expect(fetchWorkshop).toHaveBeenCalledTimes(1);
  });

  it('fails with a timeout that names the preview once its window has passed', async () => {
    const fetchWorkshop = vi.fn(async () => workshopResponse('workshop', 503));

    await expect(waitForWorkshop(new AbortController().signal, { fetchWorkshop, timeoutMs: 0 })).rejects.toMatchObject({
      _tag: 'WorkshopStartTimedOut',
      waitedFor: 'Workshop artifact preview',
    });
  });
});

describe('Workshop auth preview process lifecycle', () => {
  it('preserves an early Workshop failure and cleans its process', async () => {
    const workshop = fixtureProcess('workshop', Promise.resolve({
      code: 7,
      label: 'Workshop artifact preview',
      signal: null,
    }));
    const stopChild = vi.fn(async () => undefined);
    const spawnWiki = vi.fn();

    await expect(runPreviewProcesses({
      assertPortsAvailable: vi.fn(async () => undefined),
      signal: new Promise<RunEvent>(() => undefined),
      spawnWiki,
      spawnWorkshop: () => workshop,
      stopChild,
      waitForWorkshop: () => new Promise(() => undefined),
    })).resolves.toBe(7);

    expect(spawnWiki).not.toHaveBeenCalled();
    expect(stopChild).toHaveBeenCalledWith(workshop.child);
  });

  it('preserves a Wiki failure and cleans both process trees', async () => {
    const workshop = fixtureProcess('workshop', pendingResult());
    const wiki = fixtureProcess('wiki', Promise.resolve({
      code: 9,
      label: 'Wiki vinext development',
      signal: null,
    }));
    const stopChild = vi.fn(async () => undefined);

    await expect(runPreviewProcesses({
      assertPortsAvailable: vi.fn(async () => undefined),
      signal: new Promise<RunEvent>(() => undefined),
      spawnWiki: () => wiki,
      spawnWorkshop: () => workshop,
      stopChild,
      waitForWorkshop: async () => undefined,
    })).resolves.toBe(9);

    expect(stopChild).toHaveBeenCalledWith(workshop.child);
    expect(stopChild).toHaveBeenCalledWith(wiki.child);
  });

  it('maps an interrupt to 130 and cleans both process trees', async () => {
    let resolveSignal: (event: RunEvent) => void = () => undefined;
    const signal = new Promise<RunEvent>((resolve) => {
      resolveSignal = resolve;
    });
    const workshop = fixtureProcess('workshop', pendingResult());
    const wiki = fixtureProcess('wiki', pendingResult());
    const stopChild = vi.fn(async () => undefined);

    await expect(runPreviewProcesses({
      assertPortsAvailable: vi.fn(async () => undefined),
      signal,
      spawnWiki: () => {
        queueMicrotask(() => resolveSignal({ signal: 'SIGINT' }));
        return wiki;
      },
      spawnWorkshop: () => workshop,
      stopChild,
      waitForWorkshop: async () => undefined,
    })).resolves.toBe(130);

    expect(stopChild).toHaveBeenCalledWith(workshop.child);
    expect(stopChild).toHaveBeenCalledWith(wiki.child);
  });
});
