import { createResolvedTermMatcher } from '@daoyuan/content/terms/domain';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createWorkshopEntryIndexV1 } from '@daoyuan/domain/entry-index';

import { WORKSHOP_ENTRY_INDEX_STATE_EVENT } from '@daoyuan/domain/entry-index/state-event';
import {
  createHostOperationScope,
  type HostOperationScope,
} from '@daoyuan/tavern-runtime/host-operations';
import { attachWorkshopEntrySource } from './workshop-entry-source';

const packageId = `mod:pub_v1_${'a'.repeat(32)}.snow`;
const characterEntryId = 'entry_01890d57-02d8-7cc1-98a1-123456789abc';
const worldbookEntryId = 'entry_01890d57-02d8-7cc1-98a1-123456789abd';
const workshopOrigin = 'https://workshop.daoyuan.example.com';
const exactReleaseHref = `${workshopOrigin}/workshop/packages/${encodeURIComponent(packageId)}/releases/1.2.3`;

function snapshot(revision: number, origin = workshopOrigin) {
  return createWorkshopEntryIndexV1({
    revision,
    workshopOrigin: origin,
    entries: [
      {
        packageId,
        packageDisplayName: '雪境奇谭',
        version: '1.2.3',
        entryId: characterEntryId,
        kind: 'character',
        displayName: '雪女',
        primaryKeys: ['雪姬', '  雪女  ', '', '雪姬'],
      },
      {
        packageId,
        packageDisplayName: '雪境奇谭',
        version: '1.2.3',
        entryId: worldbookEntryId,
        kind: 'worldbook',
        displayName: '雪原志',
        primaryKeys: ['雪原', '霜原'],
      },
    ],
  });
}

function emptySnapshot(revision: number) {
  return createWorkshopEntryIndexV1({
    revision,
    workshopOrigin,
    entries: [],
  });
}

/**
 * A widget instance scope that records the Workshop reads it starts. Each read
 * is a child scope that ends once its result has been handled (or a newer read
 * supersedes it), so an ended read is the completion signal for its outcome.
 */
function observedScope(): { scope: HostOperationScope; reads: HostOperationScope[] } {
  const scope = createHostOperationScope({ operation: 'term widget instance' });
  const reads: HostOperationScope[] = [];
  const observed = Object.create(scope, {
    child: {
      value: (operation: string) => {
        const read = scope.child(operation);
        reads.push(read);
        return read;
      },
    },
  }) as HostOperationScope;
  return { scope: observed, reads };
}

/** Waits until `count` reads have started and every one of them has finished. */
async function readsSettled(reads: readonly HostOperationScope[], count: number): Promise<void> {
  await vi.waitFor(() => {
    expect(reads).toHaveLength(count);
    expect(reads.every((read) => read.ended)).toBe(true);
  });
}

function publishApi(getEntry: () => Promise<unknown>): void {
  Object.defineProperty(window, 'DaoyuanWorkshopAPI', {
    configurable: true,
    value: Object.freeze({
      open: vi.fn(),
      getEntry,
      getImages: vi.fn(),
    }),
  });
}

describe('Workshop term entry source', () => {
  afterEach(() => {
    Reflect.deleteProperty(window, 'DaoyuanWorkshopAPI');
    vi.restoreAllMocks();
  });

  it('decodes one snapshot into frozen current-install records and ignores the same revision', async () => {
    const getEntry = vi.fn(async () => snapshot(7));
    publishApi(getEntry);
    const onChange = vi.fn();
    const { scope, reads } = observedScope();
    attachWorkshopEntrySource({ scope, sourceWindow: window, onChange });

    await readsSettled(reads, 1);
    expect(onChange).toHaveBeenCalledTimes(1);
    const overlay = onChange.mock.calls[0]?.[0];
    expect(overlay).toMatchObject({
      revision: 7,
      workshopOrigin: 'https://workshop.daoyuan.example.com',
      records: [
        {
          id: `workshop:${packageId}:1.2.3:${characterEntryId}`,
          kind: 'character',
          title: '雪女',
          terms: ['雪女', '雪姬', '  雪女  ', '', '雪姬'],
          summary: '——「雪境奇谭」',
          href: exactReleaseHref,
          embedHref: `${workshopOrigin}/workshop/embed/packages/${encodeURIComponent(packageId)}/releases/1.2.3/entries/${characterEntryId}`,
          priority: 0,
        },
        {
          id: `workshop:${packageId}:1.2.3:${worldbookEntryId}`,
          kind: 'lore',
          title: '雪原志',
          terms: ['雪原志', '雪原', '霜原'],
          summary: '——「雪境奇谭」',
          href: exactReleaseHref,
          embedHref: `${workshopOrigin}/workshop/embed/packages/${encodeURIComponent(packageId)}/releases/1.2.3/entries/${worldbookEntryId}`,
          priority: 0,
        },
      ],
    });
    // The matcher the overlay feeds trims, drops and deduplicates those terms.
    expect(createResolvedTermMatcher(overlay.records).findMatches('雪姬 与雪女').map(({ text }) => text)).toEqual(['雪姬', '雪女']);

    window.dispatchEvent(new Event(WORKSHOP_ENTRY_INDEX_STATE_EVENT));
    await readsSettled(reads, 2);

    expect(getEntry).toHaveBeenCalledTimes(2);
    expect(onChange).toHaveBeenCalledTimes(1);
    scope.end('disposed');
  });

  it('reads the first snapshot when the public API is published after attachment', async () => {
    const onChange = vi.fn();
    const { scope, reads } = observedScope();
    attachWorkshopEntrySource({ scope, sourceWindow: window, onChange });

    await readsSettled(reads, 1);
    expect(onChange).not.toHaveBeenCalled();

    publishApi(vi.fn(async () => snapshot(1)));
    window.dispatchEvent(new Event(WORKSHOP_ENTRY_INDEX_STATE_EVENT));
    await readsSettled(reads, 2);

    expect(onChange).toHaveBeenCalledOnce();
    expect(onChange.mock.lastCall?.[0]).toMatchObject({ revision: 1 });
    scope.end('disposed');
  });

  it('fails closed for a canonical but unadmitted Workshop origin', async () => {
    publishApi(vi.fn(async () => snapshot(1, 'https://evil.example')));
    const onChange = vi.fn();
    const { scope, reads } = observedScope();
    attachWorkshopEntrySource({ scope, sourceWindow: window, onChange });

    await readsSettled(reads, 1);

    expect(onChange).toHaveBeenCalledOnce();
    expect(onChange).toHaveBeenLastCalledWith(undefined);
    scope.end('disposed');
  });

  it('publishes empty revisions as Wiki-only while preserving all source transitions', async () => {
    const getEntry = vi.fn()
      .mockResolvedValueOnce(emptySnapshot(1))
      .mockResolvedValueOnce(emptySnapshot(2))
      .mockResolvedValueOnce(emptySnapshot(2))
      .mockResolvedValueOnce(snapshot(3))
      .mockResolvedValueOnce(emptySnapshot(4));
    publishApi(getEntry);
    const onChange = vi.fn();
    const { scope, reads } = observedScope();
    attachWorkshopEntrySource({ scope, sourceWindow: window, onChange });
    await readsSettled(reads, 1);

    expect(onChange).toHaveBeenLastCalledWith(undefined);

    window.dispatchEvent(new Event(WORKSHOP_ENTRY_INDEX_STATE_EVENT));
    await readsSettled(reads, 2);
    expect(onChange).toHaveBeenCalledTimes(2);
    expect(onChange).toHaveBeenLastCalledWith(undefined);

    window.dispatchEvent(new Event(WORKSHOP_ENTRY_INDEX_STATE_EVENT));
    await readsSettled(reads, 3);
    expect(onChange).toHaveBeenCalledTimes(2);

    window.dispatchEvent(new Event(WORKSHOP_ENTRY_INDEX_STATE_EVENT));
    await readsSettled(reads, 4);
    expect(onChange).toHaveBeenCalledTimes(3);
    expect(onChange.mock.lastCall?.[0]?.records).toHaveLength(2);

    window.dispatchEvent(new Event(WORKSHOP_ENTRY_INDEX_STATE_EVENT));
    await readsSettled(reads, 5);
    expect(onChange).toHaveBeenCalledTimes(4);
    expect(onChange).toHaveBeenLastCalledWith(undefined);
    scope.end('disposed');
  });

  it('drops a late old request when a newer event-driven read wins', async () => {
    let resolveFirst!: (value: unknown) => void;
    let resolveSecond!: (value: unknown) => void;
    const first = new Promise<unknown>((resolve) => { resolveFirst = resolve; });
    const second = new Promise<unknown>((resolve) => { resolveSecond = resolve; });
    const getEntry = vi.fn()
      .mockReturnValueOnce(first)
      .mockReturnValueOnce(second)
      .mockResolvedValueOnce(snapshot(2));
    publishApi(getEntry);
    const onChange = vi.fn();
    const { scope, reads } = observedScope();
    attachWorkshopEntrySource({ scope, sourceWindow: window, onChange });
    await vi.waitFor(() => expect(getEntry).toHaveBeenCalledTimes(1));

    window.dispatchEvent(new Event(WORKSHOP_ENTRY_INDEX_STATE_EVENT));
    await vi.waitFor(() => expect(getEntry).toHaveBeenCalledTimes(2));
    resolveSecond(snapshot(2));
    await readsSettled(reads, 2);
    resolveFirst(snapshot(1));
    // The late first result is handled within microtasks of its resolution. A
    // later read of the same revision, started after it and publishing nothing,
    // can only finish after that handling has run.
    window.dispatchEvent(new Event(WORKSHOP_ENTRY_INDEX_STATE_EVENT));
    await readsSettled(reads, 3);

    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange.mock.calls[0]?.[0]?.revision).toBe(2);
    scope.end('disposed');
  });

  it('clears a published overlay on rejection and removes its listener when its owner ends', async () => {
    const getEntry = vi.fn()
      .mockResolvedValueOnce(snapshot(1))
      .mockRejectedValue(new Error('stale'));
    publishApi(getEntry);
    const onChange = vi.fn();
    const { scope, reads } = observedScope();
    attachWorkshopEntrySource({ scope, sourceWindow: window, onChange });
    await readsSettled(reads, 1);

    window.dispatchEvent(new Event(WORKSHOP_ENTRY_INDEX_STATE_EVENT));
    await readsSettled(reads, 2);
    expect(onChange).toHaveBeenLastCalledWith(undefined);

    scope.end('disposed');
    window.dispatchEvent(new Event(WORKSHOP_ENTRY_INDEX_STATE_EVENT));
    // A read starts synchronously on the event, and getEntry is reached only
    // through a started read, so no new read means no later getEntry call.
    expect(reads).toHaveLength(2);
    expect(getEntry).toHaveBeenCalledTimes(2);
  });

  it('does not publish an in-flight response after disposal', async () => {
    let resolveEntry!: (value: unknown) => void;
    const getEntry = vi.fn(() => new Promise((resolve) => {
      resolveEntry = resolve;
    }));
    publishApi(getEntry);
    const onChange = vi.fn();
    const scope = createHostOperationScope({ operation: 'term widget instance' });
    attachWorkshopEntrySource({ scope, sourceWindow: window, onChange });
    await vi.waitFor(() => expect(getEntry).toHaveBeenCalledOnce());

    scope.end('disposed');
    resolveEntry(snapshot(1));
    // The in-flight result is handled within microtasks of its resolution. A
    // second instance attached afterwards publishes only after that has run.
    publishApi(vi.fn(async () => snapshot(2)));
    const laterOnChange = vi.fn();
    const laterScope = createHostOperationScope({ operation: 'term widget instance' });
    attachWorkshopEntrySource({ scope: laterScope, sourceWindow: window, onChange: laterOnChange });
    await vi.waitFor(() => expect(laterOnChange).toHaveBeenCalledOnce());

    expect(onChange).not.toHaveBeenCalled();
    laterScope.end('disposed');
  });
});
