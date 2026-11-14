import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { authoringDraftDataSchema } from '@daoyuan/domain/mod-content/draft';
import { encodeAuthoringDraftForStorage } from '@daoyuan/editor/drafts/draft-storage';
import type { WorkshopActor } from '@daoyuan/workshop-governance/identity/domain';
import { inLoggedTransaction, type QueryLogEntry } from '@daoyuan/database/testing/workshop/query-log';
import {
  withReplicaFixtureWrites,
  createWorkshopPGliteTestDatabase,
} from '@daoyuan/database/testing/workshop/pglite';
import type { WorkshopPGliteTestDatabase } from '@daoyuan/database/tooling/workshop/local-pglite';
import { dymodTestContentVersion } from '@daoyuan/domain/mod-content/testing/fixtures';

import { loadAuthoringDraftContext } from './draft-read-context';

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
  await database.query(`
    insert into workshop_packages (
      package_record_id, type, slug, owner_profile_id, publisher_id,
      created_by_profile_id, first_published_at
    ) values ($1, 'mod', $2, $3, $4, $3, $5)
  `, [packageRecordId, slug, ids.owner, publisherId, firstPublishedAt]);
}

async function insertDraftWorkflow(
  packageRecordId: string,
  workItemId: string,
  draftId: string,
  baseReleaseId: string | null,
): Promise<void> {
  await database.query(`
    insert into workshop_package_version_workflows (
      work_item_id, package_record_id, status, base_release_id, created_by_profile_id
    ) values ($1, $2, 'draft', $3, $4)
  `, [workItemId, packageRecordId, baseReleaseId, ids.owner]);
  const encoded = encodeAuthoringDraftForStorage(authoringDraftDataSchema.parse({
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
  }));
  await database.query(`
    insert into workshop_authoring_drafts (
      draft_id, work_item_id, content_envelope, content_hash, payload_bytes,
      base_content_hash, base_payload_bytes,
      created_by_profile_id, updated_by_profile_id
    ) values ($1, $2, $3::jsonb, $4, $5, $4, $5, $6, $6)
  `, [
    draftId,
    workItemId,
    JSON.stringify(encoded.envelope),
    encoded.contentHash,
    encoded.payloadBytes,
    ids.owner,
  ]);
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

async function seed(): Promise<void> {
  await withReplicaFixtureWrites(database, async () => {
    await database.query(`
      insert into workshop_publisher_profiles (
        profile_id, discord_subject_key, publisher_id,
        last_known_username, last_known_display_name, public_display_name
      ) values ($1, $2, $3, 'owner', 'Owner', 'Owner')
    `, [ids.owner, `dsk_v1_${'1'.repeat(64)}`, publisherId]);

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
      await database.query(`
        insert into workshop_package_releases (${releaseColumns})
        values (
          $1, ${fixtureUuidSql(6, '$4::int')}, ${fixtureUuidSql(7, '$4::int')}, $2,
          repeat('a', 64), $3, ${releaseConstants}, ${fixtureUuidSql(8, '$4::int')}, $5
        )
      `, [release.releaseId, ids.publishedPackage, release.version, index, release.at]);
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
    loadAuthoringDraftContext(transaction, owner, draftId)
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

beforeEach(async () => {
  testDatabase = await createWorkshopPGliteTestDatabase();
  database = testDatabase.database;
  await seed();
});

afterEach(async () => {
  await testDatabase.close();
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
