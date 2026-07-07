import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from '@jest/globals';

type PackageJson = {
  scripts?: Record<string, string>;
};

const packageJson = JSON.parse(readFileSync(resolve(process.cwd(), 'package.json'), 'utf8')) as PackageJson;

describe('package scripts', () => {
  it('uses script build and publish commands for the external term widget release flow', () => {
    expect(packageJson.scripts?.['build:script']).toBe('tsx scripts/build-script-assets.ts');
    expect(packageJson.scripts?.['publish:script']).toBe('tsx scripts/publish-script-assets.ts');
    expect(packageJson.scripts?.['release:script:prod']).toBe('tsx scripts/release-script-assets.ts --channel prod');
    expect(packageJson.scripts?.['release:script:preview']).toBe('tsx scripts/release-script-assets.ts --channel preview');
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
});
