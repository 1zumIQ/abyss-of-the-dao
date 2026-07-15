import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from '@jest/globals';

type PackageJson = {
  scripts?: Record<string, string>;
};

type VercelJson = {
  buildCommand?: string;
};

const packageJson = JSON.parse(readFileSync(resolve(process.cwd(), 'package.json'), 'utf8')) as PackageJson;
const vercelJson = JSON.parse(readFileSync(resolve(process.cwd(), 'vercel.json'), 'utf8')) as VercelJson;

describe('package scripts', () => {
  it('uses script build and publish commands for the external term widget release flow', () => {
    expect(packageJson.scripts?.['build:script']).toBe('tsx scripts/build-script-assets.ts');
    expect(packageJson.scripts?.['generate:term-summaries'])
      .toBe('tsx scripts/catalog/terms/generate-term-summaries.ts');
    expect(packageJson.scripts?.['publish:script']).toBe('tsx scripts/publish-script-assets.ts');
    expect(packageJson.scripts?.['release:script:prod']).toBe('tsx scripts/release-script-assets.ts --channel prod');
    expect(packageJson.scripts?.['release:script:preview']).toBe('tsx scripts/release-script-assets.ts --channel preview');
    expect(packageJson.scripts?.['validate:agent-friendly']).toBe('node scripts/validate-agent-friendly.mjs');
    expect(packageJson.scripts?.['generate:redis-scripts'])
      .toBe('tsx scripts/catalog/applause/generate-redis-scripts.ts');
    expect(packageJson.scripts?.['validate:redis-scripts'])
      .toBe('tsx scripts/catalog/applause/generate-redis-scripts.ts --check');
    expect(packageJson.scripts?.['build:data']).toBe('tsx scripts/catalog/data/build-data.ts');
    expect(packageJson.scripts?.['sync:images:r2']).toBe('tsx scripts/catalog/images/sync-r2-images.ts');
    expect(packageJson.scripts?.['sync:applause:waf'])
      .toBe('tsx scripts/operations/applause/sync-applause-firewall.ts');
    expect(packageJson.scripts?.['migrate:applause:global-limiter'])
      .toBe('tsx scripts/operations/applause/retire-applause-global-limiter.ts');
    expect(packageJson.scripts?.['validate:catalog-versions']).toBe(
      'tsx scripts/catalog/versions/validate-catalog-versions.ts',
    );
    expect(packageJson.scripts?.build).toContain(
      'pnpm validate:agent-friendly && pnpm validate:redis-scripts && pnpm validate:catalog-versions && pnpm build:data',
    );
    expect(packageJson.scripts?.build).toContain('pnpm build:script');
    expect(packageJson.scripts?.build).not.toContain('build:widget');
  });

  it('provides a clean Vercel dev restart for stale Next dev cache', () => {
    const script = packageJson.scripts?.['dev:clean'] ?? '';

    expect(script).toContain('pnpm kill 3000');
    expect(script).toContain('mv .next/dev "/tmp/daoyuan-next-dev-$(date +%Y%m%d%H%M%S)"');
    expect(script).toContain('pnpm exec vercel dev --listen 127.0.0.1:3000');
    expect(script).not.toContain('rm -rf');
  });

  it('gates production builds and deployment Redis access in the required order', () => {
    expect(packageJson.scripts?.['validate:runtime-env']).toBe('tsx scripts/validate-runtime-env.ts');
    expect(packageJson.scripts?.build).toBe(
      'pnpm validate:runtime-env && pnpm validate:agent-friendly && pnpm validate:redis-scripts && pnpm validate:catalog-versions && pnpm build:data && pnpm build:script && next build',
    );
    expect(packageJson.scripts?.['test:applause:redis']).toBe(
      'tsx scripts/verification/run-redis-provider-tests.ts',
    );
    expect(packageJson.scripts?.['test:redis:provider']).toBe(
      'tsx scripts/verification/run-redis-provider-tests.ts',
    );
    expect(packageJson.scripts?.['build:deploy']).toBe(
      'pnpm test:redis:provider && pnpm build',
    );
    expect(vercelJson.buildCommand).toBe('pnpm build:deploy');
    expect(packageJson.scripts?.build).not.toContain('test:redis:provider');
  });

  it('exposes architecture checks without making baseline updates implicit', () => {
    expect(packageJson.scripts?.lint).toBe(
      'eslint src scripts tests e2e next.config.mjs playwright*.config.ts --max-warnings=0',
    );
    expect(packageJson.scripts?.['validate:module-boundaries']).toBe(
      'tsx scripts/verification/module-boundaries/cli.ts',
    );
    expect(packageJson.scripts?.['validate:architecture-baselines']).toBe(
      'tsx scripts/verification/architecture-baselines/index.ts',
    );
    expect(packageJson.scripts?.['update:architecture-baselines']).toBe(
      'tsx scripts/verification/architecture-baselines/index.ts --update',
    );
    expect(packageJson.scripts?.['validate:architecture-baselines']).not.toContain('--update');
  });

  it('keeps real term-summary provider tests opt-in', () => {
    const script = packageJson.scripts?.['test:term-summaries:provider'] ?? '';

    expect(script).toContain('DAOYUAN_TEST_OPENAI_PROVIDER=1');
    expect(script).toContain('scripts/catalog/terms/generate-term-summaries.provider.test.ts');
    expect(packageJson.scripts?.test).not.toContain('DAOYUAN_TEST_OPENAI_PROVIDER');
    expect(packageJson.scripts?.test).not.toContain('generate-term-summaries.provider');
  });

  it('exposes streaming perf compare and isolated harness e2e scripts', () => {
    expect(packageJson.scripts?.['perf:streaming-compare']).toBe('tsx scripts/run-streaming-perf-compare.ts');
    expect(packageJson.scripts?.['test:e2e:streaming-perf']).toBe(
      'playwright test -c playwright.streaming-perf.config.ts',
    );
  });
});
