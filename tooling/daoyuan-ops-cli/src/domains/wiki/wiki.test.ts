import { createHash } from 'node:crypto';

import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  wikiCatalogCodec,
  wikiCurrentPointerCodec,
  wikiDatasetKeys,
  wikiWorkshopCharacterIndexCodec,
  wikiWorkshopEntryIndexCodec,
  wikiWorkshopLoreIndexCodec,
} from '@daoyuan/content/wiki-dataset';

import type { WikiBuiltinDataset, WikiPublicationProvision } from '@daoyuan/app-manifest/provisions';
import { createTestCapabilityContext } from '../../kernel/testing/capability-context';
import publishSdk from '../storage/wiki-sdk/publish';
import { KV_BULK_LIMITS } from './cloudflare';
import exportReferences from './export-references';
import publish from './publish';
import status from './status';
import takedown from './takedown';
import { runPromise } from '@daoyuan/effect-kit/run';

const accountId = 'a'.repeat(32);
const namespaceId = 'b'.repeat(32);
const workflowName = 'wiki-publication-test';
const DAY = 24 * 60 * 60 * 1_000;

const sha256 = (value: string) => createHash('sha256').update(value, 'utf8').digest('hex');

/** A builtin Dataset whose manifest reaches one entry, the shared changelog and `extra` resources. */
function dataset(version: string, body: string, extra = 0): WikiBuiltinDataset {
  const entry = `{"entry":"${version}:${body}"}`;
  const changelog = '{"changelog":true}';
  const extras = Array.from({ length: extra }, (_, index) => `{"extra":${index}}`);
  const manifest = JSON.stringify({ version, entry: sha256(entry), changelog: sha256(changelog), extras: extras.map(sha256) });
  return {
    datasetId: `builtin:${version}`,
    manifestRevision: sha256(manifest),
    entryCount: 1,
    resources: [
      { key: wikiDatasetKeys.dataset(sha256(manifest)), value: manifest },
      { key: wikiDatasetKeys.entry(sha256(entry)), value: entry },
      { key: wikiDatasetKeys.resource(sha256(changelog)), value: changelog },
      ...extras.map((value) => ({ key: wikiDatasetKeys.resource(sha256(value)), value })),
    ],
  };
}

type Remote = Readonly<{
  kv: Map<string, Readonly<{ value: string; metadata?: unknown }>>;
  /** Values of deleted keys that reads still return, as KV does for a while. */
  stale: Map<string, string>;
  bulk: { key: string; metadata: unknown }[][];
  starts: unknown[];
  events: string[];
  failStart: boolean;
}>;

/** The Cloudflare KV and Workflows REST API over one in-memory namespace. */
function cloudflare(options: Partial<Pick<Remote, 'failStart'>> = {}): Remote {
  const remote: Remote = {
    kv: new Map(),
    stale: new Map(),
    bulk: [],
    starts: [],
    events: [],
    failStart: options.failStart ?? false,
  };
  const namespace = `/client/v4/accounts/${accountId}/storage/kv/namespaces/${namespaceId}`;
  const envelope = (result: unknown, result_info?: unknown) => Response.json({ success: true, errors: [], result, result_info });
  vi.stubGlobal('fetch', vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(String(input));
    expect(new Headers(init?.headers).get('authorization')).toBe('Bearer test-token');
    if (url.pathname === `${namespace}/keys`) {
      const names = [...remote.kv.keys()].filter((name) => name.startsWith(url.searchParams.get('prefix') ?? '')).sort();
      const start = Number(url.searchParams.get('cursor') ?? 0);
      const page = names.slice(start, start + 2);
      return envelope(
        page.map((name) => ({ name, metadata: remote.kv.get(name)?.metadata })),
        { count: page.length, cursor: start + 2 < names.length ? String(start + 2) : '' },
      );
    }
    if (url.pathname.startsWith(`${namespace}/values/`)) {
      const key = decodeURIComponent(url.pathname.slice(`${namespace}/values/`.length));
      const value = remote.kv.get(key)?.value ?? remote.stale.get(key);
      return value === undefined
        ? Response.json({ success: false, errors: [{ code: 10009, message: 'key not found' }] }, { status: 404 })
        : new Response(value);
    }
    if (url.pathname === `${namespace}/bulk` && init?.method === 'PUT') {
      const pairs = JSON.parse(String(init.body)) as { key: string; value: string; metadata: unknown }[];
      remote.bulk.push(pairs.map(({ key, metadata }) => ({ key, metadata })));
      remote.events.push('upload');
      for (const { key, value, metadata } of pairs) remote.kv.set(key, { value, metadata });
      return envelope({ successful_key_count: pairs.length, unsuccessful_keys: [] });
    }
    if (url.pathname === `/client/v4/accounts/${accountId}/workflows/${workflowName}/instances` && init?.method === 'POST') {
      remote.events.push('start');
      if (remote.failStart) {
        return Response.json({ success: false, errors: [{ code: 10000, message: 'Internal error' }] }, { status: 500 });
      }
      remote.starts.push((JSON.parse(String(init.body)) as { params: unknown }).params);
      return envelope({ id: `instance-${remote.starts.length}`, status: 'queued' });
    }
    throw new Error(`Unexpected request: ${init?.method ?? 'GET'} ${url.pathname}`);
  }));
  return remote;
}

/** What the publication Workflow would write for the given builtin selections. */
function publishCatalog(remote: Remote, selections: ReadonlyMap<string, string>): string {
  const catalog = wikiCatalogCodec.encodeJson({
    fingerprint: sha256(JSON.stringify([...selections])),
    datasets: [...selections].map(([datasetId, manifest]) => ({ datasetId, source: 'builtin' as const, manifest })),
  });
  const metadata = { writtenAt: new Date().toISOString() };
  remote.kv.set(wikiDatasetKeys.catalog(sha256(catalog)), { value: catalog, metadata });
  remote.kv.set(wikiDatasetKeys.current, { value: wikiCurrentPointerCodec.encodeJson({ catalog: sha256(catalog) }), metadata });
  return sha256(catalog);
}

/**
 * The Workshop provision over in-memory selections. `beforeSelect` simulates
 * a concurrent writer; `events` may be the remote's log, to order selections
 * among requests.
 */
function provision(
  produced: readonly WikiBuiltinDataset[],
  options: Readonly<{
    beforeSelect?: (selections: Map<string, string>) => void;
    events?: string[];
    /** Stored manifests that publish the produced content apart from provenance. */
    provenanceOnly?: ReadonlySet<string>;
  }> = {},
) {
  const selections = new Map<string, string>();
  const events = options.events ?? [];
  const wiki: WikiPublicationProvision = {
    retentionMs: 7 * DAY,
    credentials: () => Promise.resolve({ accountId, apiToken: 'test-token' }),
    destination: () => Promise.resolve({ namespaceId, workflowName }),
    produce: () => Promise.resolve(produced),
    // Judged from the stored manifest, as the producer does.
    publishesProduced: async ({ manifestRevision, read }) => (
      (await read(wikiDatasetKeys.dataset(manifestRevision))) !== null && (options.provenanceOnly?.has(manifestRevision) ?? false)
    ),
    database: () => Promise.resolve({}),
    readSelections: () => Promise.resolve([...selections].map(([datasetId, manifestRevision]) => ({ datasetId, manifestRevision }))),
    select: (_database, { datasetId, expected, manifestRevision }) => {
      options.beforeSelect?.(selections);
      events.push(`select:${datasetId}`);
      const current = selections.get(datasetId) ?? null;
      if (current === manifestRevision) return Promise.resolve('unchanged');
      if (current !== expected) return Promise.resolve('conflict');
      selections.set(datasetId, manifestRevision);
      return Promise.resolve('selected');
    },
    // The fingerprint `publishCatalog` writes for the same selections.
    readSelectionFingerprint: () => Promise.resolve(sha256(JSON.stringify([...selections]))),
    workflowParams: (run) => ({ schemaVersion: 1, data: run }),
    exportReferences: ({ sdkDirectory }) => {
      events.push(`export:${sdkDirectory}`);
      return Promise.resolve({
        directory: `${sdkDirectory}/references/builtin`,
        files: 3,
        versions: [{ version: 'v55', characters: 1, lore: 0 }],
      });
    },
    publishSdk: ({ target, commit, apply }) => {
      events.push(`sdk:${target}:${commit}:${apply}`);
      return Promise.resolve({ revision: commit, applied: apply });
    },
  };
  return { wiki, selections, events };
}

async function run(
  operation: typeof publish | typeof status | typeof takedown | typeof exportReferences | typeof publishSdk,
  wiki: WikiPublicationProvision,
  input: Readonly<Record<string, unknown>>,
) {
  const { context } = await createTestCapabilityContext({ provision: wiki });
  const targeted = 'target' in operation.input.shape ? { target: 'preview', ...input } : input;
  return runPromise(operation.run(operation.input.parse(targeted) as never, context as never));
}

afterEach(() => vi.unstubAllGlobals());

describe('wiki publish', () => {
  it('plans against the selections without writing anything', async () => {
    cloudflare();
    const produced = [dataset('v54', 'same'), dataset('v55', 'new body')];
    const { wiki, selections, events } = provision(produced);
    selections.set('builtin:v54', produced[0]!.manifestRevision);
    selections.set('builtin:v55', 'c'.repeat(64));

    const result = await run(publish, wiki, {});

    expect(result).toMatchObject({
      status: 'passed',
      data: {
        applied: false,
        namespaceId,
        workflowName,
        datasets: [
          { datasetId: 'builtin:v54', state: 'unchanged', entries: 1, resources: 3 },
          { datasetId: 'builtin:v55', state: 'changed', selected: 'c'.repeat(64), produced: produced[1]!.manifestRevision },
        ],
        // The shared changelog counts once.
        resources: { keys: 5 },
      },
    });
    expect(vi.mocked(fetch)).not.toHaveBeenCalled();
    expect(events).toEqual([]);
  });

  it('uploads every resource with its write time, then selects, then starts one publication', async () => {
    const remote = cloudflare();
    const produced = [dataset('v54', 'a'), dataset('v55', 'b')];
    const { wiki, selections } = provision(produced, { events: remote.events });

    const before = Date.now();
    const result = await run(publish, wiki, { apply: true });

    expect(result).toMatchObject({
      status: 'passed',
      data: {
        applied: true,
        upload: { keys: 5, reused: 0, requests: 1 },
        datasets: [{ state: 'new', selection: 'selected' }, { state: 'new', selection: 'selected' }],
        publication: { state: 'started', instanceId: 'instance-1' },
      },
    });
    expect(remote.events).toEqual(['upload', 'select:builtin:v54', 'select:builtin:v55', 'start']);
    expect(new Set(remote.bulk.flat().map(({ key }) => key)))
      .toEqual(new Set(produced.flatMap(({ resources }) => resources.map(({ key }) => key))));
    for (const { metadata } of remote.bulk.flat()) {
      expect(Date.parse((metadata as { writtenAt: string }).writtenAt)).toBeGreaterThanOrEqual(before - 1_000);
    }
    expect(remote.starts).toEqual([{ schemaVersion: 1, data: { task: 'publish' } }]);
    expect(Object.fromEntries(selections)).toEqual({
      'builtin:v54': produced[0]!.manifestRevision,
      'builtin:v55': produced[1]!.manifestRevision,
    });
  });

  it('keeps every bulk request within its pair budget', async () => {
    const remote = cloudflare();
    const { wiki } = provision([dataset('v55', 'large', KV_BULK_LIMITS.pairs + 10)]);

    await run(publish, wiki, { apply: true });

    expect(remote.bulk.length).toBe(2);
    expect(remote.bulk.every((batch) => batch.length <= KV_BULK_LIMITS.pairs)).toBe(true);
    expect(remote.bulk.flat()).toHaveLength(KV_BULK_LIMITS.pairs + 13);
  });

  it('does nothing when an identical run finds everything uploaded, selected and published', async () => {
    const remote = cloudflare();
    const produced = [dataset('v54', 'a'), dataset('v55', 'b')];
    const { wiki, selections, events } = provision(produced);
    await run(publish, wiki, { apply: true });
    publishCatalog(remote, selections);
    const uploads = remote.bulk.length;
    events.length = 0;

    const result = await run(publish, wiki, { apply: true });

    expect(result).toMatchObject({
      status: 'passed',
      data: { upload: { keys: 0, reused: 5 }, publication: { state: 'current' } },
    });
    expect(remote.bulk).toHaveLength(uploads);
    expect(events).toEqual([]);
    expect(remote.starts).toHaveLength(1);
  });

  it('keeps a published selection that differs from the checkout only in provenance', async () => {
    const remote = cloudflare();
    const earlier = [dataset('v54', 'a'), dataset('v55', 'commit 1')];
    await run(publish, provision(earlier, { events: remote.events }).wiki, { apply: true });
    const produced = [dataset('v54', 'a'), dataset('v55', 'commit 2')];
    const { wiki, selections, events } = provision(produced, { provenanceOnly: new Set([earlier[1]!.manifestRevision]) });
    for (const { datasetId, manifestRevision } of earlier) selections.set(datasetId, manifestRevision);
    const catalog = publishCatalog(remote, selections);
    const uploads = remote.bulk.length;

    const result = await run(publish, wiki, { apply: true });

    expect(result).toMatchObject({
      status: 'passed',
      data: {
        upload: { keys: 0 },
        datasets: [
          { datasetId: 'builtin:v54', state: 'unchanged', selection: 'unchanged' },
          { datasetId: 'builtin:v55', state: 'provenance-only', selection: 'unchanged' },
        ],
        publication: { state: 'current', catalog },
      },
    });
    expect(remote.bulk).toHaveLength(uploads);
    expect(events).toEqual([]);
    expect(selections.get('builtin:v55')).toBe(earlier[1]!.manifestRevision);
    expect(await run(status, wiki, {})).toMatchObject({
      data: { inSync: true, datasets: [{ state: 'in-sync' }, { datasetId: 'builtin:v55', state: 'provenance-only' }] },
    });
  });

  it('selects a changed Dataset whose stored manifest publishes other content', async () => {
    const remote = cloudflare();
    const earlier = [dataset('v55', 'old body')];
    await run(publish, provision(earlier, { events: remote.events }).wiki, { apply: true });
    const produced = [dataset('v55', 'new body')];
    const { wiki, selections } = provision(produced);
    selections.set('builtin:v55', earlier[0]!.manifestRevision);
    publishCatalog(remote, selections);

    const result = await run(publish, wiki, { apply: true });

    expect(result).toMatchObject({
      data: { datasets: [{ state: 'changed', selection: 'selected' }], publication: { state: 'started' } },
    });
    expect(selections.get('builtin:v55')).toBe(produced[0]!.manifestRevision);
  });

  it('starts a run for selections the catalog lacks, with nothing to upload or select', async () => {
    const remote = cloudflare();
    const produced = [dataset('v55', 'b')];
    const { wiki, selections, events } = provision(produced);
    await run(publish, wiki, { apply: true });
    publishCatalog(remote, selections);
    events.length = 0;
    // A Workshop selection, or a new projection format, since that catalog was written.
    wiki.readSelectionFingerprint = () => Promise.resolve('d'.repeat(64));

    const result = await run(publish, wiki, { apply: true });

    expect(result).toMatchObject({
      status: 'passed',
      data: { upload: { keys: 0 }, datasets: [{ selection: 'unchanged' }], publication: { state: 'started' } },
    });
    expect(events).toEqual([]);
    expect(remote.starts).toHaveLength(2);
  });

  it('reuses old keys of a published Dataset and uploads again old keys retention could delete', async () => {
    const remote = cloudflare();
    const produced = [dataset('v54', 'a'), dataset('v55', 'b')];
    const { wiki, selections } = provision(produced);
    await run(publish, wiki, { apply: true });
    // Only v54 is published; v55 is selected but no catalog references it yet.
    publishCatalog(remote, new Map([['builtin:v54', selections.get('builtin:v54')!]]));
    const old = { writtenAt: new Date(Date.now() - 6.5 * DAY).toISOString() };
    for (const [key, { value }] of remote.kv) {
      if (key !== wikiDatasetKeys.current) remote.kv.set(key, { value, metadata: old });
    }
    const uploads = remote.bulk.length;

    const result = await run(publish, wiki, { apply: true });

    // The changelog is shared with the published v54 and stays.
    expect(result).toMatchObject({ status: 'passed', data: { upload: { keys: 2, reused: 3 }, publication: { state: 'started' } } });
    expect(remote.bulk.slice(uploads).flat().map(({ key }) => key).sort())
      .toEqual(produced[1]!.resources.slice(0, 2).map(({ key }) => key).sort());
  });

  it('rebuilds an emptied namespace from unchanged selections and publishes it', async () => {
    const remote = cloudflare();
    const produced = [dataset('v55', 'b')];
    const { wiki, events } = provision(produced);
    await run(publish, wiki, { apply: true });
    remote.kv.clear();
    events.length = 0;

    const result = await run(publish, wiki, { apply: true });

    expect(result).toMatchObject({
      status: 'passed',
      data: { upload: { keys: 3 }, datasets: [{ state: 'unchanged' }], publication: { state: 'started', instanceId: 'instance-2' } },
    });
    expect(events).toEqual([]);
  });

  it('rebuilds an emptied namespace whose deleted pointer and catalog are still readable', async () => {
    const remote = cloudflare();
    const produced = [dataset('v55', 'b')];
    const { wiki, selections } = provision(produced);
    await run(publish, wiki, { apply: true });
    publishCatalog(remote, selections);
    for (const [key, { value }] of remote.kv) remote.stale.set(key, value);
    remote.kv.clear();

    expect(await run(status, wiki, {})).toMatchObject({ data: { inSync: false, catalog: null } });
    const result = await run(publish, wiki, { apply: true });

    expect(result).toMatchObject({
      status: 'passed',
      data: { upload: { keys: 3, reused: 0 }, datasets: [{ state: 'unchanged' }], publication: { state: 'started', instanceId: 'instance-2' } },
    });
  });

  it('stops before publication when a selection changed since it was read', async () => {
    const remote = cloudflare();
    const produced = [dataset('v54', 'a'), dataset('v55', 'b')];
    const { wiki, selections } = provision(produced, {
      beforeSelect: (current) => {
        if (current.size === 0) current.set('builtin:v55', 'd'.repeat(64));
      },
    });

    const result = await run(publish, wiki, { apply: true });

    expect(result).toMatchObject({
      status: 'failed',
      reason: expect.stringContaining('builtin:v55'),
      data: {
        datasets: [{ datasetId: 'builtin:v54', selection: 'selected' }, { datasetId: 'builtin:v55', selection: 'conflict' }],
        publication: { state: 'not-started', cause: 'conflict', conflicts: ['builtin:v55'] },
      },
    });
    expect(remote.events).not.toContain('start');
    expect(selections.get('builtin:v55')).toBe('d'.repeat(64));
  });

  it('reports saved but unpublished selections when the Workflow does not start', async () => {
    cloudflare({ failStart: true });
    const produced = [dataset('v55', 'b')];
    const { wiki, selections } = provision(produced);

    const result = await run(publish, wiki, { apply: true });

    expect(result).toMatchObject({
      status: 'failed',
      reason: expect.stringContaining('saved but unpublished'),
      data: { datasets: [{ selection: 'selected' }], publication: { state: 'not-started', cause: 'start-failed' } },
    });
    expect(selections.get('builtin:v55')).toBe(produced[0]!.manifestRevision);
  });
});

describe('wiki status', () => {
  it('compares produced, selected and published revisions per Dataset', async () => {
    const remote = cloudflare();
    const produced = [dataset('v53', 'a'), dataset('v54', 'b'), dataset('v55', 'c')];
    const { wiki, selections } = provision(produced);
    selections.set('builtin:v53', produced[0]!.manifestRevision);
    selections.set('builtin:v54', produced[1]!.manifestRevision);
    selections.set('builtin:v55', 'e'.repeat(64));
    selections.set('builtin:v48', 'f'.repeat(64));
    const catalog = publishCatalog(remote, new Map([
      ['builtin:v53', produced[0]!.manifestRevision],
      ['builtin:v48', 'f'.repeat(64)],
    ]));

    const result = await run(status, wiki, {});

    expect(result).toMatchObject({
      status: 'passed',
      data: {
        inSync: false,
        catalog: { revision: catalog },
        datasets: [
          { datasetId: 'builtin:v48', produced: null, state: 'not-produced' },
          { datasetId: 'builtin:v53', state: 'in-sync' },
          { datasetId: 'builtin:v54', selected: produced[1]!.manifestRevision, published: null, state: 'unpublished' },
          { datasetId: 'builtin:v55', selected: 'e'.repeat(64), state: 'unselected' },
        ],
      },
    });
    expect(remote.bulk).toEqual([]);
  });

  it('reports a published, fully selected checkout as in sync', async () => {
    const remote = cloudflare();
    const produced = [dataset('v55', 'c')];
    const { wiki, selections } = provision(produced);
    expect(await run(status, wiki, {})).toMatchObject({
      data: { inSync: false, catalog: null, publication: { published: null, pending: true } },
    });

    selections.set('builtin:v55', produced[0]!.manifestRevision);
    publishCatalog(remote, selections);

    expect(await run(status, wiki, {})).toMatchObject({
      data: { inSync: true, datasets: [{ state: 'in-sync' }], publication: { pending: false } },
    });
  });

  it('reports publication as pending while the catalog was projected from other selections', async () => {
    const remote = cloudflare();
    const produced = [dataset('v55', 'c')];
    const { wiki, selections } = provision(produced);
    selections.set('builtin:v55', produced[0]!.manifestRevision);
    publishCatalog(remote, selections);
    // A Workshop selection changes the fingerprint and no builtin Dataset.
    wiki.readSelectionFingerprint = () => Promise.resolve('d'.repeat(64));

    expect(await run(status, wiki, {})).toMatchObject({
      data: { inSync: true, publication: { selected: 'd'.repeat(64), pending: true } },
    });
  });

});

describe('wiki takedown', () => {
  const entry = { package: 'dlc:daoyuan.pack', entry: '0198c0de-0000-7000-8000-000000000001' };

  /** A published catalog whose Workshop entry index lists these entries, beside empty character and Lore indexes. */
  function publishWorkshopCatalog(remote: Remote, entryIds: readonly string[]): string {
    const index = wikiWorkshopEntryIndexCodec.encodeJson({
      datasets: Object.fromEntries(entryIds.map((id) => [`workshop:${id}`, 'workshop:dlc:daoyuan.pack'])),
    });
    const characters = wikiWorkshopCharacterIndexCodec.encodeJson({ packages: [], characters: [] });
    const lore = wikiWorkshopLoreIndexCodec.encodeJson({ packages: [], lore: [] });
    const catalog = wikiCatalogCodec.encodeJson({
      fingerprint: sha256(index),
      datasets: [{ datasetId: 'workshop:dlc:daoyuan.pack', source: 'workshop', manifest: 'e'.repeat(64) }],
      workshopEntries: sha256(index),
      workshopCharacters: sha256(characters),
      workshopLore: sha256(lore),
    });
    for (const value of [index, characters, lore]) remote.kv.set(wikiDatasetKeys.resource(sha256(value)), { value });
    remote.kv.set(wikiDatasetKeys.catalog(sha256(catalog)), { value: catalog });
    remote.kv.set(wikiDatasetKeys.current, { value: wikiCurrentPointerCodec.encodeJson({ catalog: sha256(catalog) }) });
    return sha256(catalog);
  }

  it('plans by reporting whether the public catalog lists the entry, and starts nothing', async () => {
    const remote = cloudflare();
    const { wiki } = provision([]);
    const catalog = publishWorkshopCatalog(remote, [entry.entry]);

    expect(await run(takedown, wiki, entry)).toMatchObject({
      status: 'passed',
      data: { applied: false, catalog, listed: true, entry: { packageId: entry.package, entryId: entry.entry }, workflowName },
    });

    publishWorkshopCatalog(remote, ['0198c0de-0000-7000-8000-000000000002']);
    expect(await run(takedown, wiki, entry)).toMatchObject({ data: { applied: false, listed: false } });
    expect(remote.starts).toEqual([]);
  });

  it('starts one takedown run of the publication Workflow', async () => {
    const remote = cloudflare();
    const { wiki } = provision([]);
    publishCatalog(remote, new Map());

    expect(await run(takedown, wiki, { ...entry, apply: true })).toMatchObject({
      status: 'passed',
      data: { applied: true, listed: false, takedown: { state: 'started', instanceId: 'instance-1' } },
    });
    expect(remote.starts).toEqual([{
      schemaVersion: 1,
      data: { task: 'takedown', entry: { packageId: entry.package, entryId: entry.entry } },
    }]);
    expect(remote.bulk).toEqual([]);
  });

  it('refuses an ID that names no package or entry', () => {
    expect(takedown.input.safeParse({ target: 'preview', package: 'pack', entry: entry.entry }).success).toBe(false);
    expect(takedown.input.safeParse({ target: 'preview', ...entry, entry: 'workshop:1' }).success).toBe(false);
  });
});

describe('the Wiki SDK commands', () => {
  it('exports the reference tree into the cloned SDK checkout, or the one named', async () => {
    const { wiki, events } = provision([]);
    expect(await run(exportReferences, wiki, {})).toMatchObject({
      status: 'passed',
      data: { directory: 'third-party/daoyuan-wiki-sdk/references/builtin', files: 3, versions: [{ version: 'v55' }] },
    });
    await run(exportReferences, wiki, { out: 'tmp/sdk' });
    expect(events.map((event) => event.replace(/^export:.*\/(?=third-party|tmp)/u, 'export:'))).toEqual([
      'export:third-party/daoyuan-wiki-sdk',
      'export:tmp/sdk',
    ]);
  });

  it('plans and publishes one SDK commit through the Workshop provision', async () => {
    const { wiki, events } = provision([]);
    const commit = 'ce2ff60fb88551e927fe5f645aef80ef5b0b4aa8';
    expect(await run(publishSdk, wiki, { commit })).toMatchObject({ data: { target: 'preview', revision: commit, applied: false } });
    expect(await run(publishSdk, wiki, { commit, apply: true })).toMatchObject({ data: { applied: true } });
    expect(events).toEqual([`sdk:preview:${commit}:false`, `sdk:preview:${commit}:true`]);
  });
});
