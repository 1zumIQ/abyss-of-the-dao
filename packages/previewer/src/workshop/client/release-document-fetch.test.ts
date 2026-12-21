import { afterEach, describe, expect, it, vi } from 'vitest';

import { makeTestRunner, type TestRunner } from '@daoyuan/effect-kit/testing';
import {
  REGISTRY_PREVIEW_MAX_RELEASE_DOCUMENT_BYTES,
  REGISTRY_PREVIEW_MAX_RELEASES,
} from '@daoyuan/domain/registry/snapshot';
import { RELEASE_DOCUMENT_MAX_CANONICAL_BYTES } from '@daoyuan/domain/registry/snapshot-limits';
import {
  RELEASE_DOCUMENT_FETCH_CONCURRENCY,
  createWorkshopPreviewRegistryResourceBytesPort,
  resolveReleaseDocumentFetchConcurrency,
} from './release-document-fetch';

const runners: TestRunner[] = [];

afterEach(async () => {
  for (const test of runners.splice(0)) await test.dispose();
});

function testRunner(): TestRunner {
  const test = makeTestRunner();
  runners.push(test);
  return test;
}

describe('Preview closure resource admission and scheduling', () => {
  it('uses a smaller ReleaseDocument window on low-memory clients', () => {
    expect(resolveReleaseDocumentFetchConcurrency(8, 8)).toBe(RELEASE_DOCUMENT_FETCH_CONCURRENCY);
    expect(resolveReleaseDocumentFetchConcurrency(8, 4)).toBe(2);
    expect(resolveReleaseDocumentFetchConcurrency(1, 2)).toBe(1);
    expect(resolveReleaseDocumentFetchConcurrency(8)).toBe(RELEASE_DOCUMENT_FETCH_CONCURRENCY);
  });

  it('rejects per-document and aggregate budget violations before reading resources', async () => {
    const readBytes = vi.fn();
    const port = createWorkshopPreviewRegistryResourceBytesPort({
      assertResource: (resource) => resource,
      readBytes,
    });
    const signal = new AbortController().signal;
    const resource = { url: 'https://content.example/release.json', byteLength: 1 };
    await expect(port.fetchReleaseDocuments(
      Array.from({ length: REGISTRY_PREVIEW_MAX_RELEASES + 1 }, () => resource), { signal },
    )).rejects.toMatchObject({ profileViolation: { budget: 'releases' } });
    await expect(port.fetchReleaseDocuments([
      { ...resource, byteLength: RELEASE_DOCUMENT_MAX_CANONICAL_BYTES + 1 },
    ], { signal })).rejects.toThrow();
    await expect(port.fetchReleaseDocuments(Array.from({
      length: Math.floor(REGISTRY_PREVIEW_MAX_RELEASE_DOCUMENT_BYTES / RELEASE_DOCUMENT_MAX_CANONICAL_BYTES) + 1,
    }, () => ({ ...resource, byteLength: RELEASE_DOCUMENT_MAX_CANONICAL_BYTES })), { signal }))
      .rejects.toMatchObject({ profileViolation: { budget: 'releaseDocumentBytes' } });
    expect(readBytes).not.toHaveBeenCalled();
  });

  it('limits an authenticated closure plan to six concurrent fetches', async () => {
    let active = 0;
    let maximumActive = 0;
    const releases: Array<() => void> = [];
    const fetchResource = vi.fn(async (resource: { url: string }) => {
      const ordinal = Number(
        new URL(resource.url).pathname.slice(1, -'.json'.length),
      );
      active += 1;
      maximumActive = Math.max(maximumActive, active);
      await new Promise<void>((resolve) => releases.push(resolve));
      active -= 1;
      return new Uint8Array([ordinal + 1]);
    });
    const resources = Array.from({ length: 8 }, (_, index) => ({
      url: `https://workshop-content.example/${index}.json`,
      byteLength: 1,
    }));
    const port = createWorkshopPreviewRegistryResourceBytesPort({
      assertResource: (resource) => resource,
      readBytes: fetchResource,
    });
    const fetching = port.fetchReleaseDocuments(resources, {
      signal: new AbortController().signal,
    });

    await vi.waitFor(() => {
      expect(fetchResource).toHaveBeenCalledTimes(
        RELEASE_DOCUMENT_FETCH_CONCURRENCY,
      );
    });
    releases.splice(0).reverse().forEach((release) => release());
    await vi.waitFor(() => expect(fetchResource).toHaveBeenCalledTimes(8));
    releases.splice(0).reverse().forEach((release) => release());

    await expect(fetching).resolves.toEqual(resources.map(
      (_resource, index) => new Uint8Array([index + 1]),
    ));
    expect(maximumActive).toBe(
      RELEASE_DOCUMENT_FETCH_CONCURRENCY,
    );
  });

  it('times out a stalled active read without starting queued documents', async () => {
    const test = testRunner();
    const signals: AbortSignal[] = [];
    const port = createWorkshopPreviewRegistryResourceBytesPort({
      assertResource: (resource) => resource,
      readBytes: (_resource, { signal }) => new Promise((_resolve, reject) => {
        signals.push(signal);
        signal.addEventListener('abort', () => reject(signal.reason), { once: true });
      }),
    }, { runner: test.runner });
    const fetching = port.fetchReleaseDocuments(Array.from({ length: 8 }, (_, index) => ({
      url: `https://content.example/${index}.json`, byteLength: 1,
    })), { signal: new AbortController().signal });
    const outcome = expect(fetching).rejects.toMatchObject({
      cause: { name: 'TimeoutError' },
      workload: { completedDocumentCount: 0 },
    });
    await vi.waitFor(() => expect(signals).toHaveLength(6));
    await test.advance(29_999);
    expect(signals.some((signal) => signal.aborted)).toBe(false);
    await test.advance(1);
    await outcome;
    expect(signals).toHaveLength(6);
    expect(signals.every((signal) => signal.aborted)).toBe(true);
  });
});

describe('ReleaseDocument reads on engines without AbortSignal.any', () => {
  // Android WebView 114 lacks AbortSignal.any (#624); reads must still run and stay cancellable.
  function withoutAbortSignalAny(run: () => Promise<void>): Promise<void> {
    const any = Object.getOwnPropertyDescriptor(AbortSignal, 'any');
    Reflect.deleteProperty(AbortSignal, 'any');
    return run().finally(() => {
      if (any) Object.defineProperty(AbortSignal, 'any', any);
    });
  }

  it('reads every document', () => withoutAbortSignalAny(async () => {
    const readBytes = vi.fn(async () => new Uint8Array([1]));
    const port = createWorkshopPreviewRegistryResourceBytesPort({
      assertResource: (resource) => resource,
      readBytes,
    });

    await expect(port.fetchReleaseDocuments([
      { url: 'https://content.example/release.json', byteLength: 1 },
    ], { signal: new AbortController().signal })).resolves.toEqual([new Uint8Array([1])]);
    expect(readBytes).toHaveBeenCalledTimes(1);
  }));

  it('forwards caller cancellation to the active read', () => withoutAbortSignalAny(async () => {
    const caller = new AbortController();
    const reason = new DOMException('caller left', 'AbortError');
    let readSignal: AbortSignal | undefined;
    const port = createWorkshopPreviewRegistryResourceBytesPort({
      assertResource: (resource) => resource,
      readBytes: (_resource, { signal }) => new Promise((_resolve, reject) => {
        readSignal = signal;
        signal.addEventListener('abort', () => reject(signal.reason), { once: true });
        caller.abort(reason);
      }),
    });

    await expect(port.fetchReleaseDocuments([
      { url: 'https://content.example/release.json', byteLength: 1 },
    ], { signal: caller.signal })).rejects.toThrow();
    expect(readSignal?.aborted).toBe(true);
    expect(readSignal?.reason).toBe(reason);
  }));
});
