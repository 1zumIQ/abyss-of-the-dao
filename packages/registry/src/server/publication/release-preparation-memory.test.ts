import { execFile } from 'node:child_process';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

import { build } from 'esbuild';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import * as z from 'zod';

import type { ServerOwnedBlobPathname } from '@daoyuan/blob/workshop';
import { releaseArtifactPathname } from '@daoyuan/publication/domain/shared';
import {
  closePublicationDatabase,
  createObservableStepService,
  ids,
  initialPublicationAddress,
  openPublicationDatabase,
  publishPreparedAssets,
  seedCatalogHeavyApprovalPlan,
  seedPublicationAsset,
  sourceLineage,
  testDatabase,
} from '@daoyuan/publication/testing/persistence-fixture';

import { registryPublicationHandoff } from './handoff';

let directory: string;
let probe: string;
let approvalCatalogBytes: number;
let buildPayloadBytes: number;
// A bounded Node heap is a regression guard, not a Worker memory measurement:
// old space excludes ArrayBuffers, Postgres row buffers and PGlite's WASM heap.
// Preparation and its replay first passed 3 consecutive runs at 113 MiB before
// #758 read each frozen payload once, and at 97 MiB after it; the cap is 15%
// above the latter. It bounds preparation's peak but does not reliably catch a
// revert of #758: the cap is 1 MiB under the pre-#758 figure, and the passing
// minimum varies by several MiB between runs.
const prepareHeapLimitMiB = 112;
const reportSchema = z.object({
  registryRequestId: z.string(),
  replayRequestId: z.string(),
  pendingRequestIds: z.array(z.string()),
});

beforeAll(async () => {
  // The bundle's external PGlite resolves from this package's node_modules.
  directory = await mkdtemp(join(fileURLToPath(new URL('../../../', import.meta.url)), '.registry-preparation-memory-'));
  probe = join(directory, 'probe.mjs');
  await build({
    entryPoints: [fileURLToPath(new URL('../../../testing/registry-preparation-memory-probe.ts', import.meta.url))],
    outfile: probe, bundle: true, platform: 'node', format: 'esm',
    conditions: ['react-server'], mainFields: ['module', 'main'], external: ['node:*', '@electric-sql/pglite'],
    banner: { js: 'import { createRequire } from "node:module"; const require = createRequire(import.meta.url);' },
    logLevel: 'silent',
  });
  // The earlier publication steps run here, uncapped; the probe loads their
  // database dump, so its cap bounds Registry preparation alone.
  await openPublicationDatabase();
  try {
    const asset = await seedPublicationAsset();
    ({ approvalCatalogBytes } = await seedCatalogHeavyApprovalPlan({ minimumApprovalCatalogBytes: 4_800_000 }));
    const { services, blobPlatform, publicKey, signingKeyId } = createObservableStepService({
      registryHandoff: registryPublicationHandoff,
      generatedObjectIds: [ids.assetObject, ids.artifactObject, ids.build],
      privateSource: { pathname: asset.sourcePathname, bytes: asset.sourceBytes },
    });
    const fence = initialPublicationAddress();
    await services.registerAndClaimAttempt(fence);
    await services.buildAndPublishArtifact(fence);
    await publishPreparedAssets(services, fence);
    const { rows: [stored] } = await testDatabase.database.query<{ bytes: number }>(`
      select octet_length(build_envelope::text) as bytes from workshop_publication_builds
      where release_publication_id = $1
    `, [ids.publication]);
    buildPayloadBytes = stored!.bytes;
    const artifact = await blobPlatform.privateStore.get(
      releaseArtifactPathname(ids.packageRecord, sourceLineage.version) as ServerOwnedBlobPathname,
    );
    if (artifact === null) throw new Error('The publication fixture stored no artifact');
    await writeFile(join(directory, 'artifact.bin'), new Uint8Array(await new Response(artifact.stream).arrayBuffer()));
    await writeFile(join(directory, 'input.json'), JSON.stringify({
      fence,
      manifestKey: {
        keyId: signingKeyId,
        spkiBase64: publicKey.export({ format: 'der', type: 'spki' }).toString('base64'),
      },
      artifact: artifact.metadata,
    }));
    const dump = await testDatabase.database.dumpDataDir('none');
    await writeFile(join(directory, 'pglite.tar'), new Uint8Array(await dump.arrayBuffer()));
  } finally {
    await closePublicationDatabase();
  }
}, 240_000);

afterAll(async () => {
  if (directory !== undefined) await rm(directory, { recursive: true, force: true });
});

describe('Registry preparation memory regressions', () => {
  it(`prepares a catalog-heavy release's Registry handoff with a ${prepareHeapLimitMiB} MiB old-space cap`, async () => {
    const { stdout } = await promisify(execFile)(process.execPath, [
      `--max-old-space-size=${prepareHeapLimitMiB}`, probe, 'first-release', directory,
    ], { timeout: 240_000, maxBuffer: 1_024 * 1_024 });
    const report = reportSchema.parse(JSON.parse(stdout));
    // Production builds embed a ~4.7 MB approval catalog.
    expect(approvalCatalogBytes).toBeGreaterThan(4_700_000);
    expect(buildPayloadBytes).toBeGreaterThan(4_700_000);
    expect(report.registryRequestId).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u);
    expect(report.replayRequestId).toBe(report.registryRequestId);
    expect(report.pendingRequestIds).toEqual([report.registryRequestId]);
  }, 240_000);
});
