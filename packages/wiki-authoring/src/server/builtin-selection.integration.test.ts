import { beforeEach, describe, expect, it } from 'vitest';

import { shareWorkshopPGliteDatabaseAcrossFile } from '@daoyuan/database/testing/workshop/file-database';
import type { WorkshopPGliteTestDatabase } from '@daoyuan/database/tooling/workshop/local-pglite';

import {
  readWikiBuiltinSelections,
  selectWikiBuiltinDataset,
  type WikiBuiltinSelectionRequest,
} from '@daoyuan/wiki-authoring/server/builtin-selection';

type TestDatabase = WorkshopPGliteTestDatabase;

let testDatabase: TestDatabase;
const first = 'a'.repeat(64);
const second = 'b'.repeat(64);
const third = 'c'.repeat(64);

function select(request: WikiBuiltinSelectionRequest) {
  return testDatabase.execute((database) => selectWikiBuiltinDataset(database, request));
}

function read() {
  return testDatabase.execute(readWikiBuiltinSelections);
}

async function selectedAt(datasetId: string): Promise<unknown> {
  const { rows } = await testDatabase.database.query<{ selected_at: unknown }>(
    'select selected_at from workshop_wiki_builtin_datasets where dataset_id = $1',
    [datasetId],
  );
  return rows[0]?.selected_at;
}

const fileDatabase = shareWorkshopPGliteDatabaseAcrossFile();

beforeEach(async () => {
  testDatabase = await fileDatabase.reset();
});

describe('builtin Wiki Dataset selection', () => {
  it('inserts a first selection and reads selections in Dataset order', async () => {
    expect(await select({ datasetId: 'builtin:v55', expected: null, manifestRevision: first })).toBe('selected');
    expect(await select({ datasetId: 'builtin:v49', expected: null, manifestRevision: second })).toBe('selected');

    expect(await read()).toEqual([
      { datasetId: 'builtin:v49', manifestRevision: second },
      { datasetId: 'builtin:v55', manifestRevision: first },
    ]);
  });

  it('replaces the reference only while it is the expected one', async () => {
    await select({ datasetId: 'builtin:v55', expected: null, manifestRevision: first });

    expect(await select({ datasetId: 'builtin:v55', expected: first, manifestRevision: second })).toBe('selected');
    // The caller read `first`, but another selection has replaced it since.
    expect(await select({ datasetId: 'builtin:v55', expected: first, manifestRevision: third })).toBe('conflict');
    // A caller that expected no selection finds one.
    expect(await select({ datasetId: 'builtin:v55', expected: null, manifestRevision: third })).toBe('conflict');
    // A caller that expected a selection finds none.
    expect(await select({ datasetId: 'builtin:v54', expected: first, manifestRevision: third })).toBe('conflict');

    expect(await read()).toEqual([{ datasetId: 'builtin:v55', manifestRevision: second }]);
  });

  it('treats an identical or already committed selection as a no-op', async () => {
    await select({ datasetId: 'builtin:v55', expected: null, manifestRevision: first });
    const before = await selectedAt('builtin:v55');

    expect(await select({ datasetId: 'builtin:v55', expected: first, manifestRevision: first })).toBe('unchanged');
    // A retry whose first attempt committed but lost its response.
    expect(await select({ datasetId: 'builtin:v55', expected: null, manifestRevision: first })).toBe('unchanged');

    expect(await selectedAt('builtin:v55')).toEqual(before);
    expect(await read()).toEqual([{ datasetId: 'builtin:v55', manifestRevision: first }]);
  });

  it('rejects references that are not builtin manifest revisions', async () => {
    await expect(select({ datasetId: 'workshop:mod:a.b', expected: null, manifestRevision: first }))
      .rejects.toThrow('builtin');
    await expect(select({ datasetId: 'builtin:v55', expected: null, manifestRevision: 'short' }))
      .rejects.toThrow();
    expect(await read()).toEqual([]);
  });
});
