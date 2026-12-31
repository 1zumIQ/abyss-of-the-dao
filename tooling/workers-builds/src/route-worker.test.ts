import { mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { beforeAll, describe, expect, it } from 'vitest';
import * as z from 'zod';

import {
  materializeRouteWorkerConfig,
  parseRouteWorkerBuildTarget,
  parseRouteWorkerInput,
  routeWorkerBuildArguments,
  routeWorkerCheckEnvironment,
  type RouteWorker,
} from './route-worker';

const ACCOUNT_ID = 'a'.repeat(32);
const config = {
  $schema: '../../node_modules/wrangler/config-schema.json',
  main: 'src/cloudflare-worker.ts',
  alias: { 'server-only': './src/server-only-marker.ts' },
  vars: { DAOYUAN_ENVIRONMENT: 'production' },
  env: { preview: { name: 'daoyuan-example-preview', vars: { DAOYUAN_ENVIRONMENT: 'preview' } } },
};
const input = (target: string) => ({ CLOUDFLARE_ACCOUNT_ID: ACCOUNT_ID, DAOYUAN_ENVIRONMENT: target, EXAMPLE_TOKEN: 'token-value' });

let worker: RouteWorker;
beforeAll(async () => {
  const projectRoot = await mkdtemp(join(tmpdir(), 'route-worker-'));
  await writeFile(join(projectRoot, 'wrangler.jsonc'), JSON.stringify(config));
  worker = {
    projectRoot,
    packageName: '@daoyuan/example-worker',
    label: 'Example Worker',
    variables: { EXAMPLE_TOKEN: z.string().min(1) },
  };
});

// Input errors are plain operator errors listing each invalid variable as "- NAME"
// (no code field), so the tests pin the variable name the operator must fix.
describe('parseRouteWorkerInput', () => {
  it('accepts a file matching its target and rejects another target\'s', () => {
    expect(parseRouteWorkerInput(worker, 'preview', input('preview')))
      .toEqual({ accountId: ACCOUNT_ID, variables: { EXAMPLE_TOKEN: 'token-value' } });
    expect(() => parseRouteWorkerInput(worker, 'production', input('preview'))).toThrow('- DAOYUAN_ENVIRONMENT');
  });

  it('names a missing variable and one the Worker does not use', () => {
    expect(() => parseRouteWorkerInput(worker, 'preview', { ...input('preview'), EXAMPLE_TOKEN: '' })).toThrow('- EXAMPLE_TOKEN');
    expect(() => parseRouteWorkerInput(worker, 'preview', { ...input('preview'), KV_REST_API_TOKEN: 'value' })).toThrow(/^- KV_REST_API_TOKEN$/mu);
  });
});

describe('materializeRouteWorkerConfig', () => {
  const materialize = (target: 'preview' | 'production') => (
    materializeRouteWorkerConfig(target, config, parseRouteWorkerInput(worker, target, input(target)), '/app')
  );

  it('adds the input to the variables of its target only', () => {
    expect(materialize('preview').env?.preview?.vars).toEqual({ DAOYUAN_ENVIRONMENT: 'preview', EXAMPLE_TOKEN: 'token-value' });
    expect(materialize('preview').vars).toEqual({ DAOYUAN_ENVIRONMENT: 'production' });
    expect(materialize('production').vars).toEqual({ DAOYUAN_ENVIRONMENT: 'production', EXAMPLE_TOKEN: 'token-value' });
    expect(materialize('production').env?.preview?.vars).toEqual({ DAOYUAN_ENVIRONMENT: 'preview' });
  });

  it('keeps paths valid from a temporary directory', () => {
    expect(materialize('preview')).toMatchObject({
      account_id: ACCOUNT_ID,
      main: '/app/src/cloudflare-worker.ts',
      alias: { 'server-only': '/app/src/server-only-marker.ts' },
    });
    expect(materialize('preview')).not.toHaveProperty('$schema');
  });
});

describe('a Workers Build', () => {
  it('reads its trigger target', () => {
    expect(parseRouteWorkerBuildTarget(worker, { DAOYUAN_ENVIRONMENT: 'production' })).toBe('production');
    expect(() => parseRouteWorkerBuildTarget(worker, { DAOYUAN_ENVIRONMENT: 'development' })).toThrow('Invalid Example Worker Workers Builds input');
  });

  it('withholds account and application variables from checks', () => {
    expect(routeWorkerCheckEnvironment(worker, {
      CLOUDFLARE_API_TOKEN: 'token',
      DAOYUAN_ENVIRONMENT: 'preview',
      EXAMPLE_TOKEN: 'token-value',
      NODE_OPTIONS: '--max-old-space-size=4096',
    })).toEqual({ NODE_OPTIONS: '--max-old-space-size=4096' });
  });

  it('selects the trigger target for each action', () => {
    expect(routeWorkerBuildArguments(worker, 'preview', 'prepare')).toEqual(['deploy', '--dry-run', '--outdir', 'dist', '--env=preview']);
    expect(routeWorkerBuildArguments(worker, 'preview', 'upload')).toEqual(['versions', 'upload', '--env=preview']);
    expect(routeWorkerBuildArguments(worker, 'production', 'deploy')).toEqual(['deploy', '--env=']);
  });
});
