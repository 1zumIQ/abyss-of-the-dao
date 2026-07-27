import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { describe, expect, it } from 'vitest';

const root = resolve(import.meta.dirname, '../../..');
const qualityWorkflow = readFileSync(
  resolve(root, '.github/workflows/quality.yml'),
  'utf8',
);
const workshopHttpVerifier = readFileSync(
  resolve(
    root,
    'apps/workshop/tooling/http/verify-public-route-semantics.ts',
  ),
  'utf8',
);
const workshopHttpRegistryFixture = readFileSync(
  resolve(
    root,
    'apps/workshop/tooling/http/public-route-registry-fixture.ts',
  ),
  'utf8',
);
const workshopProductionServerHarness = readFileSync(
  resolve(
    root,
    'apps/workshop/tooling/http/public-route-production-server.ts',
  ),
  'utf8',
);
const workshopHttpDispatcher = readFileSync(
  resolve(
    root,
    'apps/workshop/tooling/http/install-loopback-fetch-dispatcher.mjs',
  ),
  'utf8',
);

const expectedActionReferences = [
  'actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7',
  'pnpm/action-setup@0ebf47130e4866e96fce0953f49152a61190b271 # v6',
  'actions/setup-node@249970729cb0ef3589644e2896645e5dc5ba9c38 # v6',
] as const;
const expectedRunCommands = [
  'pnpm install --frozen-lockfile',
  'pnpm check:ci',
  'pnpm --filter @daoyuan/workshop db:check',
  'pnpm --filter @daoyuan/workshop db:verify-rebaseline',
  'pnpm --filter @daoyuan/workshop db:verify-current-lineage',
  'pnpm --filter @daoyuan/workshop verify:resolver-wasm',
  'pnpm --filter @daoyuan/workshop exec playwright install --with-deps chromium',
  'pnpm --filter @daoyuan/workshop test:e2e:navigation',
  'pnpm build:ci',
  'pnpm --filter @daoyuan/workshop verify:next-build-budgets',
  'pnpm --filter @daoyuan/workshop verify:http-semantics',
  'pnpm --filter @daoyuan/workshop test:e2e:public-production',
] as const;

describe('Quality workflow', () => {
  it('runs for pull requests and pushes to main and dev', () => {
    expect(qualityWorkflow).toContain(
      [
        'on:',
        '  pull_request:',
        '  push:',
        '    branches:',
        '      - main',
        '      - dev',
      ].join('\n'),
    );
  });

  it('has read-only repository access and no application environment inputs', () => {
    expect(qualityWorkflow).toContain('permissions:\n  contents: read\n');
    expect(qualityWorkflow).not.toMatch(/permissions:\s*write-all/u);
    expect(qualityWorkflow).not.toMatch(/^\s+\w[\w-]*:\s*write\s*$/mu);
    expect(qualityWorkflow).not.toMatch(/^\s*(?:env|environment):/mu);
    expect(qualityWorkflow).not.toMatch(/\b(?:secrets|vars)\./u);
    const localHttpSources = [
      workshopHttpVerifier,
      workshopProductionServerHarness,
    ].join('\n');
    expect(localHttpSources).not.toContain('...process.env');
    expect(localHttpSources).not.toContain('VERCEL_TOKEN');
    expect(localHttpSources).not.toContain('DATABASE_URL');
    const inheritedEnvironmentNames = [
      ...localHttpSources.matchAll(/process\.env\.([A-Z][A-Z0-9_]*)/gu),
    ].map((match) => match[1] ?? '');
    expect(inheritedEnvironmentNames).toEqual([
      'PATH',
      'LANG',
      'LC_ALL',
      'TMPDIR',
    ]);
    expect(workshopProductionServerHarness).toContain(
      "__NEXT_PROCESSED_ENV: 'true'",
    );
    expect(workshopProductionServerHarness).toContain(
      "DAOYUAN_WORKSHOP_ZONE_ENABLED: zoneEnabled ? 'true' : 'false'",
    );
    expect(workshopHttpVerifier).toContain(
      "origin.protocol === 'http:'",
    );
  });

  it('uses pinned Actions and only deterministic local verification commands', () => {
    const actionReferences = [
      ...qualityWorkflow.matchAll(/^\s+uses:\s*(.+)$/gmu),
    ].map((match) => match[1] ?? '');
    expect(actionReferences).toEqual(expectedActionReferences);

    expect(qualityWorkflow).not.toMatch(/^\s+run:\s*[>|]\s*$/mu);
    expect(qualityWorkflow).not.toMatch(/\bdocker\b|:pg17\b/u);
    const runCommands = [...qualityWorkflow.matchAll(/^\s+run:\s*(.+)$/gmu)]
      .map((match) => match[1] ?? '');
    expect(runCommands).toEqual(expectedRunCommands);
    expect(readFileSync(resolve(root, 'package.json'), 'utf8')).toContain(
      '"check:ci": "pnpm check:root'
      + ' && pnpm --filter @daoyuan/workshop lint:ci'
      + " && turbo run lint --filter='!@daoyuan/workshop' --concurrency=2"
      + ' && pnpm --filter @daoyuan/workshop typecheck:ci'
      + " && turbo run typecheck --filter='!@daoyuan/workshop' --concurrency=2"
      + ' && turbo run test --only --concurrency=2'
      + ' && pnpm validate:module-boundaries"',
    );
    expect(readFileSync(resolve(root, 'package.json'), 'utf8')).toContain(
      '"build:ci": "turbo run build --concurrency=2"',
    );
  });

  it('probes real missing Registry routes through a loopback signed fixture', () => {
    for (const label of [
      'a valid but missing package',
      'a valid but missing release',
      'a valid but missing publisher',
    ]) {
      expect(workshopHttpVerifier).toContain(label);
    }
    expect(workshopHttpVerifier).toContain(
      'startPublicRouteRegistryFixture()',
    );
    expect(workshopHttpVerifier).toContain(
      'the signed Registry fixture package',
    );
    expect(workshopHttpVerifier).toContain(
      'the signed Registry fixture publisher',
    );
    expect(workshopHttpVerifier).toContain(
      'the signed Registry fixture exact release',
    );
    expect(workshopHttpVerifier).toContain(
      'fixture-package=${result.controlStatuses.fixturePackage}',
    );
    expect(workshopHttpVerifier).toContain(
      'metadata.status === undefined || metadata.status === 200',
    );
    expect(workshopHttpVerifier).toContain(
      "metadata.headers['x-nextjs-prerender'] === '1'",
    );
    expect(workshopHttpVerifier).toContain(
      'verifyDisabledWorkshopGate(fixture)',
    );
    expect(workshopHttpVerifier).toContain(
      'Disabled Workshop gate performed Registry provider I/O',
    );
    expect(workshopHttpVerifier).toContain(
      'workshopExactReleasePagePath(',
    );
    expect(workshopHttpVerifier).toContain(
      'fixtureMetrics.currentReads > 0',
    );
    expect(workshopHttpVerifier).toContain(
      'fixtureMetrics.indexReads > 0',
    );
    expect(workshopHttpRegistryFixture).toContain(
      'createRegistrySnapshotProtectedSignatureBytesV1',
    );
    expect(workshopHttpRegistryFixture).toContain(
      'BLOB_PRIVATE_WORKSHOP_PREVIEW_READ_WRITE_TOKEN',
    );
    expect(workshopHttpRegistryFixture).toContain(
      'not-a-credential',
    );
    expect(workshopHttpDispatcher).toContain(
      'if (!targetOrigins.has(target.origin))',
    );
    expect(workshopHttpDispatcher).toContain(
      "fixtureOrigin.protocol !== 'http:'",
    );
    expect(qualityWorkflow).not.toContain('httpsemanticsprivate');
    expect(qualityWorkflow).not.toContain('not-a-credential');
  });
});
