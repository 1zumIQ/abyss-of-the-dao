import { strict as assert } from 'node:assert';
import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';

import { createBlankAuthoringDraft } from '@daoyuan/editor/domain/blank-draft';
import { createDraftEntry } from '@daoyuan/editor/domain/entry-mutations';
import {
  requireWorkshopAuthoringDraftSectionSizes,
  WORKSHOP_AUTHORING_STYLE_SOURCE_MAX_BYTES,
} from '@daoyuan/editor/domain/section-size';
import { readAuthoringDashboardPage } from '@daoyuan/editor/authoring/server/dashboard-query';
import { DEFAULT_AUTHORING_DASHBOARD_QUERY } from '@daoyuan/editor/authoring/domain/dashboard-page';
import {
  readAuthoringEditorPageBundle,
  readAuthoringEditorShell,
} from '@daoyuan/editor/authoring/server/editor-query';
import {
  readAuthoringAssets,
  readAuthoringEditorBasic,
  readAuthoringEditorRelations,
  readAuthoringEntry,
  readAuthoringEntryList,
  readAuthoringOpeningPresets,
  readAuthoringReadme,
  readAuthoringStyle,
  readAuthoringStyleList,
} from '@daoyuan/editor/authoring/server/section-read-query';
import type { AuthoringDraftData } from '@daoyuan/domain/mod-content/draft';
import { readMaterializedAuthoringDraft } from '@daoyuan/editor/drafts/drizzle-draft-slices';
import { encodeAuthoringDraftForStorage } from '@daoyuan/editor/drafts/draft-storage';
import type { WorkshopActor } from '@daoyuan/workshop-governance/identity/domain';
import * as workshopSchema from '@daoyuan/database/workshop/schema';
import type {
  WorkshopDatabase,
  WorkshopDatabaseTransaction,
} from '@daoyuan/database/workshop/contract';
import { requireCanonicalJson } from '@daoyuan/schema/canonical-json';
import { PGlite } from '@electric-sql/pglite';
import { eq } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/pglite';

import { createWorkshopPGliteTestDatabase } from '@daoyuan/database/tooling/workshop/local-pglite';
import { createDrizzleWorkshopValidationCatalogPort } from '@daoyuan/validation/server/drizzle-catalog';

// The profile reads the trusted catalog from its local database under a fixed cache namespace.
const editorQueryOptions = {
  validationCatalog: createDrizzleWorkshopValidationCatalogPort(() => 'profile-authoring-reads'),
};

// Synthetic local data only. Run separately from builds, tests, and other
// benchmarks. The optional data-dir file lets baseline/current processes reuse
// byte-identical persisted rows, including their timestamps.
const fixturePath = process.env.WORKSHOP_AUTHORING_READ_PROFILE_FIXTURE;
const entryCount = 4096;
const targetPayloadBytes = 8 * 1024 * 1024 - 64 * 1024;
const warmupCount = 2;
const sampleCount = 8;
const ids = {
  profile: '01890d57-02d8-7cc1-98a1-123456789abc',
  package: '01890d57-02d8-7cc1-98a1-123456789abd',
  workItem: '01890d57-02d8-7cc1-98a1-123456789abe',
  draft: '01890d57-02d8-7cc1-98a1-123456789abf',
} as const;
const entryId = (index: number) => (
  `entry_01890d57-02d8-7cc1-98a1-${(index + 1).toString(16).padStart(12, '0')}`
);
const actor: WorkshopActor = {
  profileId: ids.profile,
  publisherId: `pub_v1_${'a'.repeat(32)}`,
  status: 'active',
  roles: [],
};
// Keep the local PGlite benchmark focused on authoring read allocations. The
// default shared_buffers value reserves a large native buffer on this machine,
// which otherwise dominates RSS before a read operation starts.
const PROFILE_PGLITE_START_PARAMS = [
  ...PGlite.defaultStartParams,
  '-c',
  'shared_buffers=16MB',
];
type Query = Readonly<{ query: string; params: unknown[] }>;
type ReadOperation = (transaction: WorkshopDatabaseTransaction) => Promise<unknown>;

function createFixtureDraft(): AuthoringDraftData {
  const blank = createBlankAuthoringDraft('Authoring reads profile');
  const template = createDraftEntry(blank, { type: 'worldbook', label: 'Profile entry' }, {
    entryId: () => entryId(0),
    regexId: () => '00000000-0000-4000-8000-000000000001',
  }).draft.entries[entryId(0)];
  assert(template && template.type === 'worldbook' && template.operation === 'add');
  const entries = Object.fromEntries(Array.from({ length: entryCount }, (_, index) => [
    entryId(index),
    {
      ...template,
      content: {
        ...template.content,
        displayName: `Entry ${index + 1}`,
        worldbook: {
          ...template.content.worldbook,
          id: index,
          comment: `Entry ${index + 1}`,
          content: `Synthetic source for entry ${index + 1}.`,
        },
      },
    },
  ]));
  const draft: AuthoringDraftData = {
    ...blank,
    summary: 'A synthetic near-quota read profile.',
    entries,
    readme: 'r'.repeat(1024 * 1024),
    styles: { 'assets/profile-small.css': 'body { color: red; }' },
    ordering: {
      ...blank.ordering,
      worldbookOrder: Object.keys(entries),
      styleOrder: ['assets/profile-small.css'],
    },
  };
  let remaining = targetPayloadBytes - encodeAuthoringDraftForStorage(draft).payloadBytes;
  assert(remaining > WORKSHOP_AUTHORING_STYLE_SOURCE_MAX_BYTES,
    'Fixture must have room for large unrelated CSS files');
  for (let index = 0; remaining > 256; index += 1) {
    const path = `assets/profile-large-${index}.css`;
    draft.styles[path] = '/* */';
    draft.ordering.styleOrder.push(path);
    const overhead = encodeAuthoringDraftForStorage(draft).payloadBytes;
    const contentBytes = Math.min(
      WORKSHOP_AUTHORING_STYLE_SOURCE_MAX_BYTES,
      targetPayloadBytes - overhead + draft.styles[path]!.length,
    );
    draft.styles[path] = `/*${'s'.repeat(contentBytes - 4)}*/`;
    remaining = targetPayloadBytes - encodeAuthoringDraftForStorage(draft).payloadBytes;
  }
  requireWorkshopAuthoringDraftSectionSizes(draft);
  return draft;
}

async function seed(database: WorkshopDatabase): Promise<void> {
  const draft = createFixtureDraft();
  const encoded = encodeAuthoringDraftForStorage(draft);
  // Seed the same initial full-base storage shape used by database integration
  // fixtures. All real constraints/triggers remain enabled; no replica writes.
  await database.transaction(async (transaction) => {
    await transaction.insert(workshopSchema.workshopPublisherProfiles).values({
      profileId: actor.profileId,
      discordSubjectKey: `dsk_v1_${'b'.repeat(64)}`,
      publisherId: actor.publisherId,
      lastKnownUsername: 'read-profile',
      lastKnownDisplayName: 'Read Profile',
      publicDisplayName: 'Read Profile',
    });
    await transaction.insert(workshopSchema.workshopProfileUsage).values({
      profileId: actor.profileId,
    });
    await transaction.insert(workshopSchema.workshopPackages).values({
      packageRecordId: ids.package,
      type: 'mod',
      slug: 'authoring_reads_profile',
      ownerProfileId: actor.profileId,
      publisherId: actor.publisherId,
      createdByProfileId: actor.profileId,
    });
    await transaction.insert(workshopSchema.workshopPackageEntryIdentities).values(
      Object.keys(draft.entries).map((id) => ({
        entryId: id.slice('entry_'.length),
        packageRecordId: ids.package,
      })),
    );
    await transaction.insert(workshopSchema.workshopPackageVersionWorkflows).values({
      workItemId: ids.workItem,
      packageRecordId: ids.package,
      createdByProfileId: actor.profileId,
    });
    await transaction.insert(workshopSchema.workshopAuthoringDrafts).values({
      draftId: ids.draft,
      workItemId: ids.workItem,
      contentEnvelope: encoded.envelope,
      contentHash: encoded.contentHash,
      payloadBytes: encoded.payloadBytes,
      baseContentHash: encoded.contentHash,
      basePayloadBytes: encoded.payloadBytes,
      createdByProfileId: actor.profileId,
      updatedByProfileId: actor.profileId,
    });
    await transaction.insert(workshopSchema.workshopUnpublishedQuotaAllocations).values({
      packageRecordId: ids.package,
      workItemId: ids.workItem,
      contentOwnerProfileId: actor.profileId,
      contentBytes: encoded.payloadBytes,
    });
  });
}

function percentile(samples: readonly number[], ratio: number): number {
  const sorted = [...samples].sort((left, right) => left - right);
  return sorted[Math.max(0, Math.ceil(sorted.length * ratio) - 1)]!;
}

function outputIdentity(value: unknown) {
  const bytes = Buffer.from(requireCanonicalJson(value));
  return {
    outputBytes: bytes.byteLength,
    outputSha256: createHash('sha256').update(bytes).digest('hex'),
  };
}

async function main(): Promise<void> {
  let fixture: Uint8Array | undefined;
  if (fixturePath) {
    try {
      fixture = await readFile(fixturePath);
    } catch (error) {
      if (!(error instanceof Error && 'code' in error && error.code === 'ENOENT')) throw error;
    }
  }
  const local = await createWorkshopPGliteTestDatabase(fixture
    ? new PGlite({
        loadDataDir: new Blob([new Uint8Array(fixture)]),
        startParams: PROFILE_PGLITE_START_PARAMS,
      })
    : new PGlite({ startParams: PROFILE_PGLITE_START_PARAMS }));
  try {
    if (!fixture) {
      await local.execute(seed);
      if (fixturePath) {
        const data = await local.database.dumpDataDir('none');
        await writeFile(fixturePath, new Uint8Array(await data.arrayBuffer()));
      }
    }
    const stored = await local.execute(async (database) => database.transaction(async (transaction) => {
      const [row] = await transaction.select().from(workshopSchema.workshopAuthoringDrafts)
        .where(eq(workshopSchema.workshopAuthoringDrafts.draftId, ids.draft));
      assert(row, 'Saved synthetic fixture must contain the expected draft');
      const materialized = await readMaterializedAuthoringDraft(transaction, row);
      assert.equal(Object.keys(materialized.data.entries).length, entryCount);
      assert.equal(row.revision, 0);
      requireWorkshopAuthoringDraftSectionSizes(materialized.data);
      return { row, data: materialized.data };
    }));

    const queries: Query[] = [];
    const loggedDatabase = drizzle(local.database, {
      schema: workshopSchema,
      logger: { logQuery(query, params) { queries.push({ query, params: [...params] }); } },
    }) as unknown as WorkshopDatabase;
    const inReadTransaction = <Result>(operation: (transaction: WorkshopDatabaseTransaction) => Promise<Result>) => (
      loggedDatabase.transaction(operation, { isolationLevel: 'repeatable read', accessMode: 'read only' })
    );
    const readOperations: Record<string, ReadOperation> = {
      dashboard: (transaction: WorkshopDatabaseTransaction) => readAuthoringDashboardPage(transaction, actor, DEFAULT_AUTHORING_DASHBOARD_QUERY),
      basic: (transaction: WorkshopDatabaseTransaction) => readAuthoringEditorBasic(transaction, actor, ids.draft),
      relations: (transaction: WorkshopDatabaseTransaction) => readAuthoringEditorRelations(transaction, actor, ids.draft),
      'entry-list': (transaction: WorkshopDatabaseTransaction) => readAuthoringEntryList(transaction, actor, ids.draft),
      'single-entry': (transaction: WorkshopDatabaseTransaction) => readAuthoringEntry(transaction, actor, { draftId: ids.draft, entryId: entryId(0) }),
      'style-list': (transaction: WorkshopDatabaseTransaction) => readAuthoringStyleList(transaction, actor, ids.draft),
      'single-style': (transaction: WorkshopDatabaseTransaction) => readAuthoringStyle(transaction, actor, { draftId: ids.draft, path: 'assets/profile-small.css' }),
      readme: (transaction: WorkshopDatabaseTransaction) => readAuthoringReadme(transaction, actor, ids.draft),
      assets: (transaction: WorkshopDatabaseTransaction) => readAuthoringAssets(transaction, actor, ids.draft),
      'opening-presets': (transaction: WorkshopDatabaseTransaction) => readAuthoringOpeningPresets(transaction, actor, ids.draft),
      'editor-shell': (transaction: WorkshopDatabaseTransaction) => readAuthoringEditorShell(transaction, actor, ids.draft, editorQueryOptions),
      'actual-leaf-basic': (transaction: WorkshopDatabaseTransaction) => readAuthoringEditorPageBundle(transaction, actor, ids.draft, { section: 'basic' }, editorQueryOptions),
      'actual-leaf-entries': (transaction: WorkshopDatabaseTransaction) => readAuthoringEditorPageBundle(transaction, actor, ids.draft, { section: 'entries', entryId: entryId(0) }, editorQueryOptions),
    };
    const operations = [
      ...Object.entries(readOperations).map(([name, operation]) => ({
        name,
        transactionCount: 1,
        measurement: name.startsWith('actual-leaf-') ? 'selected-leaf' : 'read',
        execute: () => inReadTransaction(operation),
      })),
      {
        name: 'initial-shell-plus-basic',
        transactionCount: 2,
        measurement: 'layout-and-leaf',
        execute: async () => {
          const editor = await inReadTransaction((transaction) => readAuthoringEditorShell(transaction, actor, ids.draft, editorQueryOptions));
          const bundle = await inReadTransaction((transaction) => readAuthoringEditorPageBundle(transaction, actor, ids.draft, { section: 'basic' }, editorQueryOptions));
          assert(editor && bundle);
          return { editor, leaf: bundle };
        },
      },
      {
        name: 'initial-shell-plus-entry',
        transactionCount: 2,
        measurement: 'layout-and-leaf',
        execute: async () => {
          const editor = await inReadTransaction((transaction) => readAuthoringEditorShell(transaction, actor, ids.draft, editorQueryOptions));
          const bundle = await inReadTransaction((transaction) => readAuthoringEditorPageBundle(transaction, actor, ids.draft, { section: 'entries', entryId: entryId(0) }, editorQueryOptions));
          assert(editor && bundle);
          return { editor, leaf: bundle };
        },
      },
    ];
    const results: Record<string, unknown> = {};
    for (const { name, execute, transactionCount, measurement } of operations) {
      for (let index = 0; index < warmupCount; index += 1) await execute();
      const samples: number[] = [];
      let expectedIdentity: ReturnType<typeof outputIdentity> | undefined;
      for (let index = 0; index < sampleCount; index += 1) {
        queries.length = 0;
        const startedAt = performance.now();
        const output = await execute();
        samples.push(performance.now() - startedAt);
        const identity = outputIdentity(output);
        if (expectedIdentity) assert.deepEqual(identity, expectedIdentity, `${name} output must stay stable`);
        expectedIdentity = identity;
      }
      const selects = queries.filter(({ query }) => /^select\s/iu.test(query));
      // Replay stationary fixture SELECTs outside all timed samples. This is
      // the UTF-8 JSON size of returned SQL row arrays, not network wire bytes.
      let databaseResultJsonBytes = 0;
      for (const { query, params } of selects) {
        const result = await local.database.query(query, params, { rowMode: 'array' });
        databaseResultJsonBytes += Buffer.byteLength(JSON.stringify(result.rows));
      }
      results[name] = {
        transactionCount,
        measurement,
        p50Ms: Number(percentile(samples, 0.5).toFixed(3)),
        p95Ms: Number(percentile(samples, 0.95).toFixed(3)),
        selectCount: selects.length,
        databaseResultJsonBytes,
        ...expectedIdentity,
      };
    }
    process.stdout.write(`${JSON.stringify({
      scenario: 'near-quota-authoring-dashboard-and-section-reads',
      database: 'PGlite with current Workshop migrations, schema/section budgets, and database guards enabled',
      timingScope: 'read operation plus repeatable-read transaction; excludes auth, HTTP, output hashing, and SQL payload measurement',
      initialLayoutTimingScope: 'shell plus active leaf in two sequential repeatable-read transactions; a conservative local bound because RSC can overlap them; excludes auth, HTTP, and real network latency',
      fixtureReused: Boolean(fixture),
      warmupCount,
      sampleCount,
      fixture: {
        contentHash: stored.row.contentHash,
        payloadBytes: stored.row.payloadBytes,
        entryCount,
        styleCount: Object.keys(stored.data.styles).length,
        readmeBytes: Buffer.byteLength(stored.data.readme ?? ''),
        persistedRevision: stored.row.revision,
      },
      operations: results,
    }, null, 2)}\n`);
  } finally {
    await local.close();
  }
}

await main();
