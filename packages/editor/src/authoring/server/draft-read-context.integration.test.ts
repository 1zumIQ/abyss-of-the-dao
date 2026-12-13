import { beforeEach, describe, expect, it } from 'vitest';

import { authoringDraftDataSchema } from '@daoyuan/domain/mod-content/draft';
import type { WorkshopActor } from '@daoyuan/workshop-governance/identity/domain';
import { inLoggedTransaction, type QueryLogEntry } from '@daoyuan/database/testing/workshop/query-log';
import { withReplicaFixtureWrites } from '@daoyuan/database/testing/workshop/pglite';
import { shareWorkshopPGliteDatabaseAcrossFile } from '@daoyuan/database/testing/workshop/file-database';
import type { WorkshopPGliteTestDatabase } from '@daoyuan/database/tooling/workshop/local-pglite';
import { dymodTestContentVersion } from '@daoyuan/domain/mod-content/testing/fixtures';
import {
  seedWorkshopPackage,
  seedWorkshopPublisherProfile,
  seedWorkshopVersionWorkflow,
} from '@daoyuan/database/testing/workshop/fixtures';

import { seedEncodedAuthoringDraft, seedPackageRelease } from './__fixtures__/authoring-seed';
import { loadAuthoringDraftContext } from './draft-read-context';
import { runPromise } from '@daoyuan/effect-kit/run';

const ids = {
  owner: '019b1022-8a8e-7a86-96e8-3d458ac3a001',
  unpublishedPackage: '019b1022-8a8e-7a86-96e8-3d458ac3a002',
  unpublishedWorkItem: '019b1022-8a8e-7a86-96e8-3d458ac3a003',
  unpublishedDraft: '019b1022-8a8e-7a86-96e8-3d458ac3a004',
  publishedPackage: '019b1022-8a8e-7a86-96e8-3d458ac3a005',
  publishedWorkItem: '019b1022-8a8e-7a86-96e8-3d458ac3a006',
  publishedDraft: '019b1022-8a8e-7a86-96e8-3d458ac3a007',
} as const;

const publisherId = `pub_v1_${'a'.repeat(32)}`;
const owner: WorkshopActor = {
  profileId: ids.owner,
  publisherId,
  status: 'active',
  roles: [],
};

// Versions are inserted out of semver order; lexical ordering would choose 1.9.3.
const ownReleases = [
  { releaseId: '019b1022-8a8e-7a86-96e8-3d458ac3a101', version: '1.2.0', at: '2026-07-19T01:00:00.000Z' },
  { releaseId: '019b1022-8a8e-7a86-96e8-3d458ac3a102', version: '1.10.0', at: '2026-07-19T02:00:00.000Z' },
  { releaseId: '019b1022-8a8e-7a86-96e8-3d458ac3a103', version: '1.9.3', at: '2026-07-19T03:00:00.000Z' },
] as const;
const latestOwnRelease = ownReleases[1];

const UNRELATED_PACKAGES = 2_000;
const RELEASES_PER_UNRELATED_PACKAGE = 3;
const UNRELATED_RELEASES = UNRELATED_PACKAGES * RELEASES_PER_UNRELATED_PACKAGE;
/** Base-release and work-item-release probes plus index boundary reads. */
const LOOKUP_SLACK_ROWS = 4;

let testDatabase: WorkshopPGliteTestDatabase;
let database: WorkshopPGliteTestDatabase['database'];

async function insertPackage(
  packageRecordId: string,
  slug: string,
  firstPublishedAt: string | null,
): Promise<void> {
  await seedWorkshopPackage(testDatabase, {
    packageRecordId,
    slug,
    ownerProfileId: ids.owner,
    publisherId,
    firstPublishedAt: firstPublishedAt === null ? null : new Date(firstPublishedAt),
  });
}

async function insertDraftWorkflow(
  packageRecordId: string,
  workItemId: string,
  draftId: string,
  baseReleaseId: string | null,
): Promise<void> {
  await seedWorkshopVersionWorkflow(testDatabase, {
    workItemId, packageRecordId, status: 'draft', baseReleaseId, createdByProfileId: ids.owner,
  });
  await seedEncodedAuthoringDraft(testDatabase, {
    draftId,
    workItemId,
    createdByProfileId: ids.owner,
    draft: authoringDraftDataSchema.parse({
      contentVersion: dymodTestContentVersion,
      openingPresets: {},
      version: '2.0.0',
      displayName: 'Snow',
      summary: 'A small Workshop test package.',
      tags: [],
      dependencies: {},
      conflicts: {},
      entries: {},
      ordering: { openingPresetOrder: [], worldbookOrder: [], regexOrder: [], styleOrder: [], scriptOrder: [] },
      readme: null,
      styles: {},
      assets: {},
    }),
  });
}

const releaseColumns = `
  release_id, release_publication_id, build_id, package_record_id,
  content_hash, version, display_name, summary, tags, environment,
  manifest_envelope, manifest_hash, manifest_byte_length,
  signature_algorithm, signing_key_id, trust_domain, artifact_object_id,
  published_at
`;
const releaseConstants = `
  'Snow', 'A small Workshop test package.', array[]::text[], 'preview',
  '{"schemaVersion":1,"payload":{},"signature":{}}'::jsonb,
  repeat('a', 64), 1, 'Ed25519', 'test-key', 'preview'
`;

/** UUIDv7-shaped id whose fourth group distinguishes the fixture column. */
function fixtureUuidSql(kind: number, index: string): string {
  return `('019b2000-0000-7000-8${kind}00-' || lpad(to_hex(${index}), 12, '0'))::uuid`;
}

/** The id `fixtureUuidSql` gives one row. */
function fixtureUuid(kind: number, index: number): string {
  return `019b2000-0000-7000-8${kind}00-${index.toString(16).padStart(12, '0')}`;
}

async function seed(): Promise<void> {
  await withReplicaFixtureWrites(database, async () => {
    await seedWorkshopPublisherProfile(testDatabase, {
      profileId: ids.owner, publisherId, lastKnownUsername: 'owner', lastKnownDisplayName: 'Owner',
    });

    await insertPackage(ids.unpublishedPackage, 'unpublished', null);
    await insertDraftWorkflow(
      ids.unpublishedPackage,
      ids.unpublishedWorkItem,
      ids.unpublishedDraft,
      null,
    );

    await insertPackage(ids.publishedPackage, 'published', ownReleases[0].at);
    await insertDraftWorkflow(
      ids.publishedPackage,
      ids.publishedWorkItem,
      ids.publishedDraft,
      latestOwnRelease.releaseId,
    );
    for (const [index, release] of ownReleases.entries()) {
      await seedPackageRelease(testDatabase, {
        releaseId: release.releaseId,
        releasePublicationId: fixtureUuid(6, index),
        buildId: fixtureUuid(7, index),
        packageRecordId: ids.publishedPackage,
        contentHash: 'a'.repeat(64),
        version: release.version,
        displayName: 'Snow',
        summary: 'A small Workshop test package.',
        artifactObjectId: fixtureUuid(8, index),
        publishedAt: new Date(release.at),
      });
    }

    // Site-wide history of unrelated packages: the release table is the only
    // relation the ranking reads, so their package rows are not needed here.
    await database.query(`
      insert into workshop_package_releases (${releaseColumns})
      select
        ${fixtureUuidSql(1, 'i')}, ${fixtureUuidSql(2, 'i')}, ${fixtureUuidSql(3, 'i')},
        ${fixtureUuidSql(5, `i / ${RELEASES_PER_UNRELATED_PACKAGE}`)},
        repeat('a', 64), '1.' || (i % ${RELEASES_PER_UNRELATED_PACKAGE}) || '.0',
        ${releaseConstants}, ${fixtureUuidSql(4, 'i')},
        timestamptz '2026-07-01T00:00:00Z' + make_interval(secs => i)
      from generate_series(0, ${UNRELATED_RELEASES - 1}) as i
    `);
  });
  await database.exec('analyze');
}

type PlanNode = Readonly<{
  'Node Type': string;
  'Relation Name'?: string;
  'Actual Rows': number;
  'Actual Loops': number;
  Plans?: readonly PlanNode[];
}>;

function planNodes(node: PlanNode): PlanNode[] {
  return [node, ...(node.Plans ?? []).flatMap(planNodes)];
}

function readsReleases(node: PlanNode): boolean {
  return node['Relation Name'] === 'workshop_package_releases';
}

async function loadWithPlan(draftId: string) {
  const entries: QueryLogEntry[] = [];
  const context = await inLoggedTransaction(database, entries, (transaction) => (
    runPromise(loadAuthoringDraftContext(transaction, owner, draftId))
  ));
  const statements = entries.filter(({ query }) => query.includes('row_number()'));
  expect(statements).toHaveLength(1);
  const [{ query, params }] = statements as [QueryLogEntry];
  const result = await database.query<{ 'QUERY PLAN': readonly [{ Plan: PlanNode }] }>(
    `explain (analyze, format json) ${query}`,
    [...params],
  );
  const nodes = planNodes(result.rows[0]!['QUERY PLAN'][0].Plan);
  const processed = (node: PlanNode) => node['Actual Rows'] * node['Actual Loops'];
  return {
    context,
    releaseRowsRead: nodes
      .filter(readsReleases)
      .reduce((total, node) => total + processed(node), 0),
    // A window run condition stops pulling early, so measure what each
    // sort/window node consumed from its inputs rather than what it emitted.
    rankingInputRows: Math.max(0, ...nodes
      .filter((node) => /Sort|WindowAgg/u.test(node['Node Type']))
      .filter((node) => planNodes(node).some(readsReleases))
      .map((node) => (node.Plans ?? []).reduce((total, child) => total + processed(child), 0))),
  };
}

const fileDatabase = shareWorkshopPGliteDatabaseAcrossFile();

beforeEach(async () => {
  testDatabase = await fileDatabase.reset();
  database = testDatabase.database;
  await seed();
});

describe('loadAuthoringDraftContext release ranking', () => {
  it('reads a never-published Draft without scanning unrelated release history', async () => {
    const { context, releaseRowsRead, rankingInputRows } = await loadWithPlan(ids.unpublishedDraft);

    expect(context?.row).toMatchObject({
      packageRecordId: ids.unpublishedPackage,
      draftId: ids.unpublishedDraft,
      baseReleaseId: null,
      latestReleaseId: null,
      latestReleaseVersion: null,
      latestReleasePublishedAt: null,
    });
    // An index range scan may read one neighbouring row to find its boundary.
    expect(releaseRowsRead).toBeLessThanOrEqual(LOOKUP_SLACK_ROWS);
    expect(rankingInputRows).toBe(0);
  });

  it('selects the semver-latest release from only the requested package history', async () => {
    const { context, releaseRowsRead, rankingInputRows } = await loadWithPlan(ids.publishedDraft);

    expect(context?.row).toMatchObject({
      packageRecordId: ids.publishedPackage,
      draftId: ids.publishedDraft,
      baseReleaseId: latestOwnRelease.releaseId,
      baseReleaseVersion: latestOwnRelease.version,
      baseReleasePublishedAt: new Date(latestOwnRelease.at),
      latestReleaseId: latestOwnRelease.releaseId,
      latestReleaseVersion: latestOwnRelease.version,
      latestReleasePublishedAt: new Date(latestOwnRelease.at),
      workItemReleaseId: null,
    });
    // The requested history is ranked in full and nothing else is.
    expect(rankingInputRows).toBe(ownReleases.length);
    expect(releaseRowsRead).toBeLessThanOrEqual(ownReleases.length + LOOKUP_SLACK_ROWS);
  });
});
