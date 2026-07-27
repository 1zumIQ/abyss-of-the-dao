import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

type PackageJson = Readonly<{
  dependencies?: Readonly<Record<string, string>>;
  devDependencies?: Readonly<Record<string, string>>;
  scripts?: Readonly<Record<string, string>>;
}>;

type TurboConfig = Readonly<{
  tasks?: Readonly<Record<string, Readonly<{ outputs?: readonly string[] }>>>;
}>;

const root = process.cwd();
const workspaceSource = readFileSync(resolve(root, 'pnpm-workspace.yaml'), 'utf8');
const gitignoreSource = readFileSync(resolve(root, '.gitignore'), 'utf8');
const nextConfigSource = readFileSync(resolve(root, 'apps/workshop/next.config.mjs'), 'utf8');
const proxySource = readFileSync(
  resolve(root, 'apps/workshop/src/proxy.ts'),
  'utf8',
);
const accessProxySource = readFileSync(resolve(
  root,
  'apps/workshop/src/modules/access/server/proxy.ts',
), 'utf8');
const wikiNextConfigSource = readFileSync(resolve(root, 'apps/wiki/next.config.mjs'), 'utf8');
const dispatcherSource = readFileSync(resolve(
  root,
  'apps/workshop/src/modules/publication/workflow/dispatcher.ts',
), 'utf8');
const dispatcherCoreSource = readFileSync(resolve(
  root,
  'apps/workshop/src/modules/publication/workflow/dispatcher-core.ts',
), 'utf8');
const workflowSource = readFileSync(resolve(
  root,
  'apps/workshop/src/modules/publication/workflow/release-publication.ts',
), 'utf8');
const stepsSource = readFileSync(resolve(
  root,
  'apps/workshop/src/modules/publication/workflow/steps.ts',
), 'utf8');
const workflowVitestConfigSource = readFileSync(resolve(
  root,
  'apps/workshop/vitest.workflow.config.ts',
), 'utf8');
const workflowStepServiceDoubleSource = readFileSync(resolve(
  root,
  'apps/workshop/tooling/testing/publication-workflow-step-service.ts',
), 'utf8');
const workflowRuntimePreparationSource = readFileSync(resolve(
  root,
  'apps/workshop/tooling/testing/prepare-publication-workflow-runtime.ts',
), 'utf8');
const workflowRuntimeCleanupSource = readFileSync(resolve(
  root,
  'apps/workshop/tooling/testing/cleanup-publication-workflow-runtime.ts',
), 'utf8');
const workflowIntegrationSources = [
  'success',
  'terminal',
  'retry-success',
  'retry-exhausted',
  'invalid-input',
  'registry-retry',
  'recovered',
].map((scenario) => readFileSync(resolve(
  root,
  `apps/workshop/src/modules/publication/workflow/release-publication-${scenario}.workflow.integration.test.ts`,
), 'utf8'));
const reviewDecisionRouteSource = readFileSync(resolve(
  root,
  'apps/workshop/src/app/workshop/api/review/submissions/[submissionId]/decisions/route.ts',
), 'utf8');
const reviewDecisionRuntimeHandlerSource = readFileSync(resolve(
  root,
  'apps/workshop/src/app/workshop/api/review/_lib/decision-runtime-handler.ts',
), 'utf8');
const reviewAuthoringRuntimeSource = readFileSync(resolve(
  root,
  'apps/workshop/src/modules/authoring/server/rejected-revision-review-runtime.ts',
), 'utf8');
const reviewServerIndexSource = readFileSync(resolve(
  root,
  'apps/workshop/src/modules/review/server/index.ts',
), 'utf8');
const reviewRuntimeSource = readFileSync(resolve(
  root,
  'apps/workshop/src/modules/review/server/runtime.ts',
), 'utf8');
const workshopPackage = JSON.parse(
  readFileSync(resolve(root, 'apps/workshop/package.json'), 'utf8'),
) as PackageJson;
const turboConfig = JSON.parse(
  readFileSync(resolve(root, 'turbo.json'), 'utf8'),
) as TurboConfig;
const projectStructure = readFileSync(
  resolve(root, 'docs/architecture/project-structure.md'),
  'utf8',
);
const multiZoneDecision = readFileSync(
  resolve(root, 'docs/decisions/2026-07-16-monorepo-turborepo-multi-zone.md'),
  'utf8',
);

describe('Workshop Workflow integration contract', () => {
  it('pins the stable Workflow SDK through the workspace catalog', () => {
    expect(workspaceSource).toMatch(/^  workflow: 4\.6\.0$/mu);
    expect(workspaceSource).toMatch(/^  '@workflow\/vitest': /mu);
    expect(workspaceSource).toMatch(/^  '@swc\/core': true$/mu);
    expect(workspaceSource).toMatch(/^  cbor-extract: false$/mu);
    expect(workshopPackage.dependencies?.workflow).toBe('catalog:');
    expect(workshopPackage.devDependencies?.['@workflow/vitest']).toBe('catalog:');
    expect(Object.values(workshopPackage.scripts ?? {})).not.toEqual(
      expect.arrayContaining([expect.stringContaining('workflow build')]),
    );
  });

  it('always builds Workflow routes behind the exact zone enablement gate', () => {
    expect(nextConfigSource).toContain("import { withWorkflow } from 'workflow/next';");
    expect(nextConfigSource).toContain(
      'const withWorkshopWorkflow = withWorkflow(nextConfig);',
    );
    expect(nextConfigSource).toContain(
      'return withWorkshopWorkflow(phase, context);',
    );
    expect(nextConfigSource).not.toContain('workflowEnabled');
    expect(nextConfigSource).not.toContain('rmSync');
    expect(proxySource).toContain("'/.well-known/workflow/:path*'");
    expect(nextConfigSource).toContain(
      'DAOYUAN_WORKSHOP_DYMOD_TRUSTED_PUBLIC_KEY_REGISTRY',
    );
    expect(accessProxySource).toContain(
      ".DAOYUAN_WORKSHOP_ZONE_ENABLED !== 'true'",
    );
    expect(accessProxySource).toContain('return disabledZoneResponse();');
    expect(nextConfigSource).not.toContain('sourcemap');
  });

  it('uses the exact imported-workflow API and keeps I/O inside steps', () => {
    expect(dispatcherSource).toContain("import { start } from 'workflow/api';");
    expect(dispatcherSource).toContain(
      'start(releasePublicationWorkflow, [input])',
    );
    expect(dispatcherCoreSource).toContain('service.recordWorkflowStarted({');
    expect(dispatcherSource).not.toContain('deploymentId');

    expect(workflowSource).toContain("'use workflow';");
    expect(workflowSource).toContain('decodeDurableWorkflowBoundary(');
    expect(workflowSource).toMatch(
      /const claim = decodeDurableWorkflowBoundary\([\s\S]*?if \(claim\.status ===/u,
    );
    expect(workflowSource).toMatch(
      /const plan = decodeDurableWorkflowBoundary\([\s\S]*?if \(plan\.status ===/u,
    );
    expect(workflowSource).toMatch(
      /const assetWork = decodeDurableWorkflowBoundary\([\s\S]*?if \(assetWork\.status ===/u,
    );
    expect(workflowSource).toContain(
      'offset += PUBLICATION_ASSET_WORK_CONCURRENCY',
    );
    expect(workflowSource).toContain(
      'const persistedAssets: unknown[] = await Promise.all(objectIds.map(',
    );
    expect(workflowSource).toMatch(
      /const assets = persistedAssets\.map\([\s\S]*?decodeDurableWorkflowBoundary\([\s\S]*?const failed = assets\.find\([\s\S]*?if \(failed\?\.status === 'failed'\)/u,
    );
    expect(workflowSource).toMatch(
      /const artifact = decodeDurableWorkflowBoundary\([\s\S]*?if \(artifact\.status ===/u,
    );
    expect(workflowSource).toMatch(
      /const prepared = decodeDurableWorkflowBoundary\([\s\S]*?if \(prepared\.status ===/u,
    );
    expect(workflowSource).toMatch(
      /const published = decodeDurableWorkflowBoundary\([\s\S]*?published\.status === 'failed'/u,
    );
    expect(workflowSource).toContain(
      'publicationWorkflowClaimedStepInputCodec.encode({',
    );
    expect(workflowSource).toContain(
      'publicationWorkflowPublishRegistryStepInputCodec.encode(',
    );
    expect(workflowSource).toContain('publicationWorkflowResultCodec.encode({');
    expect(workflowSource).not.toContain('getWorkflowMetadata');

    expect(stepsSource.match(/'use step';/gu)).toHaveLength(8);
    expect(stepsSource.match(/\.\.\.rawArguments: unknown\[\]/gu)).toHaveLength(8);
    expect(stepsSource.match(/getWorkflowMetadata\(\)\.workflowRunId/gu)).toHaveLength(8);
    expect(stepsSource).toContain(
      'publicationWorkflowClaimedStepInputCodec.safeDecode(persisted)',
    );
    expect(stepsSource).toContain(
      'publicationWorkflowFailureStepInputCodec.safeDecode(persisted)',
    );
    expect(stepsSource).not.toContain('workflow/api');
    expect(stepsSource).not.toContain('start(');
  });

  it('runs Local World scenarios while replacing only the Workflow service port', () => {
    expect(workflowVitestConfigSource).toContain(
      "import { workflow } from '@workflow/vitest';",
    );
    expect(workflowVitestConfigSource).toContain('workflow({');
    expect(workflowVitestConfigSource).toContain(
      '/^@\\/modules\\/publication\\/workflow\\/step-service$/u',
    );
    expect(workflowVitestConfigSource).not.toContain(
      '/^@\\/modules\\/publication\\/server$/u',
    );
    expect(workflowStepServiceDoubleSource).toContain(
      'getWorkshopPublicationWorkflowStepService',
    );
    expect(workflowStepServiceDoubleSource).toContain(
      'getWorkshopRegistryPublicationWorkflowStepService',
    );
    expect(workflowStepServiceDoubleSource).not.toContain(
      'WorkshopPublicationError',
    );
    expect(workflowVitestConfigSource).toContain(
      "globalSetup: ['./tooling/testing/cleanup-publication-workflow-runtime.ts']",
    );
    expect(workflowRuntimePreparationSource).toContain(
      'cleanupPublicationWorkflowTestRoot(options);',
    );
    expect(workflowRuntimeCleanupSource).toContain(
      'return () => cleanupPublicationWorkflowTestRoot({ tempRoot, testRoot });',
    );
    expect(stepsSource).toContain(
      "from '@/modules/publication/workflow/step-service';",
    );
    for (const source of workflowIntegrationSources) {
      expect(source).toContain("from 'workflow/api';");
      expect(source).not.toContain("vi.mock('workflow");
      expect(source).not.toContain("vi.mock('./release-publication");
      expect(source).not.toContain("vi.mock('./steps");
    }
  });

  it('keeps the committed review decision route connected to the Workflow starter', () => {
    expect(reviewDecisionRouteSource).toContain(
      "} from '../../../_lib/decision-runtime-handler';",
    );
    expect(reviewDecisionRuntimeHandlerSource).toContain(
      "} from '@/modules/authoring/server/rejected-revision-review-runtime';",
    );
    expect(reviewAuthoringRuntimeSource).toContain(
      "} from '@/modules/review/server/runtime';",
    );
    expect(reviewServerIndexSource).toContain("export * from './runtime';");
    expect(reviewRuntimeSource).toContain(
      'createVercelWorkshopPublicationWorkflowDispatcher(',
    );
    expect(reviewRuntimeSource).toContain(
      ').dispatchRegisteredAttempt(releasePublicationId)',
    );
    expect(dispatcherSource).toContain(
      'start(releasePublicationWorkflow, [input])',
    );
  });

  it('caches generated internal routes without making them public zone routes', () => {
    expect(turboConfig.tasks?.build?.outputs).toContain(
      'src/app/.well-known/workflow/**',
    );
    expect(gitignoreSource).toContain(
      '/apps/workshop/src/app/.well-known/workflow/',
    );
    expect(wikiNextConfigSource).not.toContain('.well-known/workflow');
    for (const source of [projectStructure, multiZoneDecision]) {
      expect(source).toContain('/.well-known/workflow/**');
      expect(source).toContain('Wiki');
      expect(source).toContain('rewrite');
      expect(source).toContain('DAOYUAN_WORKSHOP_ZONE_ENABLED');
    }
  });
});
