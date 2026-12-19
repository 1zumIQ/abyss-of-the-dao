import { describe, expect, it } from 'vitest';

import {
  isRetryableWikiPublicationFailure,
  observeWikiPublicationRun,
  publishWikiCatalog,
  runWikiPublicationTask,
  WIKI_PUBLICATION_LAG_WARNING_MS,
  WikiPublicationSourceError,
  WikiTakedownRefusedError,
  type WikiPublicationRun,
  type WikiPublishedDatasets,
  type WikiPublicationSelections,
  type WikiPublicationWorkflowInput,
} from '@daoyuan/wiki-authoring/publication';
import { createMemoryWikiDatasetStore } from './testing/memory-store';
import { selectedEntry, selectionReaders } from './testing/selections';

const first = selectedEntry(1);
const second = selectedEntry(2);
const takedown: WikiPublicationWorkflowInput = {
  task: 'takedown',
  entry: { packageId: first.packageId, entryId: first.entryId },
};

function selecting(...entries: WikiPublicationSelections['entries']) {
  return (datasets: WikiPublishedDatasets) => publishWikiCatalog({ ...datasets, ...selectionReaders({ builtin: [], entries }) });
}

describe('runWikiPublicationTask', () => {
  it('projects the removal that precedes a takedown in the same run', async () => {
    const store = createMemoryWikiDatasetStore();
    const published = await runWikiPublicationTask(
      { task: 'publish', origin: 'editor' },
      { store, pointer: store.pointer }, selecting(first, second),
    );
    expect(published).toMatchObject({ task: 'publish', status: 'published' });

    // The entry was unpublished since, and no run has projected that yet.
    const run = await runWikiPublicationTask(takedown, { store, pointer: store.pointer }, selecting(second));

    expect(run).toMatchObject({ task: 'takedown', status: 'taken_down', catalogs: 1, remaining: 0 });
    expect([...store.values.values()].some(({ value }) => value.includes(first.entryId))).toBe(false);
  });

  it('passes a publish run\u2019s packages to the publication, and none for a takedown', async () => {
    const store = createMemoryWikiDatasetStore();
    const asked: Array<readonly string[] | undefined> = [];
    const publish = (datasets: WikiPublishedDatasets, packageIds?: readonly string[]) => {
      asked.push(packageIds);
      return selecting(second)(datasets);
    };

    await runWikiPublicationTask({ task: 'publish', origin: 'source_event', packageIds: [first.packageId] }, { store, pointer: store.pointer }, publish);
    await runWikiPublicationTask(takedown, { store, pointer: store.pointer }, publish);

    expect(asked).toEqual([[first.packageId], undefined]);
  });

  it('refuses a takedown of an entry the selections still publish, for good', async () => {
    const store = createMemoryWikiDatasetStore();
    const failure = await runWikiPublicationTask(takedown, { store, pointer: store.pointer }, selecting(first))
      .catch((error: unknown) => error);

    expect(failure).toBeInstanceOf(WikiTakedownRefusedError);
    expect(isRetryableWikiPublicationFailure(failure)).toBe(false);
    expect(isRetryableWikiPublicationFailure(new WikiPublicationSourceError('invalid document'))).toBe(false);
    expect(isRetryableWikiPublicationFailure(new Error('KV PUT failed: 429 Too Many Requests'))).toBe(true);
  });

  it('retains without reading selections', async () => {
    const store = createMemoryWikiDatasetStore();
    const run = await runWikiPublicationTask({ task: 'retain' }, { store, pointer: store.pointer }, () => {
      throw new Error('Retention must not start a publication');
    });
    expect(run).toEqual({ task: 'retain', status: 'no_catalog', scanned: 0, deleted: 0, remaining: 0 });
  });
});

describe('observeWikiPublicationRun', () => {
  const published: WikiPublicationRun = {
    task: 'publish',
    status: 'published',
    catalog: 'c'.repeat(64),
    fingerprint: 'f'.repeat(64),
    selections: 'packages',
    writes: 5,
    withoutSearch: false,
  };
  const execution = (lagMs: number) => ({ executionId: 'instance-1', requestedAt: 1_000, finishedAt: 1_000 + lagMs });
  const observe = (
    origin: Extract<WikiPublicationWorkflowInput, { task: 'publish' }>['origin'],
    run: WikiPublicationRun,
    lagMs = 4_000,
  ) => observeWikiPublicationRun({ task: 'publish', origin }, run, execution(lagMs));

  it('records every run with its origin and its lag from the request', () => {
    expect(observe('editor', published)).toEqual({
      record: { event: 'wiki.publication_run', executionId: 'instance-1', origin: 'editor', lagMs: 4_000, ...published },
      warnings: [],
    });
    const retained: WikiPublicationRun = { task: 'retain', status: 'retained', scanned: 9, deleted: 2, remaining: 0 };
    expect(observeWikiPublicationRun({ task: 'retain' }, retained, execution(700))).toEqual({
      record: { event: 'wiki.publication_run', executionId: 'instance-1', lagMs: 700, ...retained },
      warnings: [],
    });
  });

  it('warns when the scheduled run had to publish, and not when it found nothing to do', () => {
    expect(observe('scheduled', published).warnings).toEqual([
      expect.objectContaining({ operation: 'observe_wiki_publication_lag', kind: 'WikiPublicationReconciled' }),
    ]);
    expect(observe('scheduled', { ...published, status: 'unchanged', writes: 0 }).warnings).toEqual([]);
  });

  it('warns when a requested run published later than the lag bound', () => {
    expect(observe('generation', published, WIKI_PUBLICATION_LAG_WARNING_MS).warnings).toEqual([]);
    expect(observe('generation', published, WIKI_PUBLICATION_LAG_WARNING_MS + 1).warnings).toEqual([{
      operation: 'observe_wiki_publication_lag',
      message: expect.any(String),
      kind: 'WikiPublicationLagged',
      durationMs: WIKI_PUBLICATION_LAG_WARNING_MS + 1,
    }]);
    // A queued run that found its selections already published delayed nothing.
    expect(observe('generation', { ...published, status: 'unchanged' }, WIKI_PUBLICATION_LAG_WARNING_MS + 1).warnings)
      .toEqual([]);
  });

  it('warns when a catalog is published without Workshop search', () => {
    expect(observe('editor', { ...published, withoutSearch: true }).warnings).toEqual([
      expect.objectContaining({ operation: 'observe_wiki_publication_without_search' }),
    ]);
    expect(observe('editor', { ...published, status: 'unchanged', withoutSearch: true }).warnings).toEqual([]);
  });
});
