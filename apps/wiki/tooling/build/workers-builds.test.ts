import { execFileSync } from 'node:child_process';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { readSentryBuildMetadata } from '@daoyuan/cli/sentry';
import { describe, expect, it, vi } from 'vitest';

import {
  parseWikiWorkersBuildInput,
  prepareWikiWorkersBuild,
  publishWikiWorkersBuild,
  recordDeployedWikiRelease,
  resolveWikiWorkersBuildArtifactPath,
  wikiBrowserSentryEnabled,
  wikiServerSentryEnabled,
  wikiWorkersBuildCheckArguments,
  wikiWorkersBuildEnvironment,
  wikiWorkersDeployArguments,
  wikiWranglerOutputFile,
} from './workers-builds';

const BUILD_INPUT = Object.freeze({
  DAOYUAN_ENVIRONMENT: 'preview',
  DAOYUAN_WIKI_PLATFORM_PROVIDER: 'cloudflare',
  DAOYUAN_ASSET_ORIGIN: 'https://assets.example',
  DAOYUAN_ENABLE_AGENT_FRIENDLY: 'true',
  NEXT_PUBLIC_SITE_URL: 'https://preview.daoyuan.mayuworld.com',
  NEXT_PUBLIC_CANONICAL_ORIGIN: 'https://preview.daoyuan.mayuworld.com',
  NEXT_PUBLIC_LEGACY_ORIGINS: '',
  APPLAUSE_ALLOWED_ORIGINS: '',
  CLOUDFLARE_WEB_ANALYTICS_TOKEN: 'analytics-token',
} as const);

describe('Wiki Workers Builds boundary', () => {
  it.each(['preview', 'production'] as const)('prepares restored %s artifacts with the current source and private source maps', async target => {
    const projectRoot = await mkdtemp(join(tmpdir(), 'wiki-cached-build-'));
    try {
      await writeFile(join(projectRoot, 'wrangler.jsonc'), JSON.stringify({ name: 'wiki-live', env: { preview: { name: 'wiki-test' } } }));
      await writeFile(join(projectRoot, '.gitignore'), 'dist/\n.sentry-sourcemaps/\n.env.sentry-build-plugin\n');
      await writeFile(join(projectRoot, '.env.sentry-build-plugin'), 'SENTRY_AUTH_TOKEN=test-token\n');
      const git = (args: string[]) => execFileSync('git', args, { cwd: projectRoot, encoding: 'utf8' }).trim();
      git(['init', '--quiet']);
      git(['add', '.gitignore', 'wrangler.jsonc']);
      git(['-c', 'user.name=Test', '-c', 'user.email=test@example.com', 'commit', '--quiet', '-m', 'fixture']);
      const commit = git(['rev-parse', 'HEAD']);
      const input = parseWikiWorkersBuildInput({
        ...BUILD_INPUT, DAOYUAN_ENVIRONMENT: target, DAOYUAN_WIKI_SENTRY_ENABLED: 'true',
        NEXT_PUBLIC_DAOYUAN_WIKI_SENTRY_ENABLED: 'true', NEXT_PUBLIC_SENTRY_DSN: 'https://public_key@sentry.example/42',
      });
      const environment = wikiWorkersBuildEnvironment({
        NODE_ENV: 'production', WORKERS_CI: '1', TURBO_API: 'https://cache.example', TURBO_TEAM: `workers-${target}`,
        WORKERS_BUILD_CACHE_TOKEN: 'cache-token', TURBO_REMOTE_CACHE_SIGNATURE_KEY: 'signature-key',
      }, input);
      await prepareWikiWorkersBuild(input, environment, {
        projectRoot, monorepoRoot: projectRoot,
        runCommand: async (_command, args, options) => {
          expect(args).toContain('--cache=local:rw,remote:rw');
          expect(options.environment.TURBO_TOKEN).toBe('cache-token');
          expect(options.environment.CLOUDFLARE_ENV).toBe(target === 'preview' ? 'preview' : '');
          if (!args.includes('build:cloudflare:compile')) return;
          // Stand in for Turbo restoring raw compilation, including its original BUILD_ID.
          for (const output of ['client', 'server']) {
            await mkdir(join(projectRoot, `dist/${output}`), { recursive: true });
            await writeFile(join(projectRoot, `dist/${output}/index.js`), 'export default {};\n//# sourceMappingURL=index.js.map\n');
            await writeFile(join(projectRoot, `dist/${output}/index.js.map`), JSON.stringify({
              version: 3, sources: ['source.ts'], sourcesContent: ['export default {};'], names: [], mappings: 'AAAA',
            }));
          }
          await writeFile(join(projectRoot, 'dist/server/BUILD_ID'), 'cached-build-id');
          await writeFile(join(projectRoot, 'dist/server/wrangler.json'), JSON.stringify({
            name: target === 'preview' ? 'wiki-test' : 'wiki-live',
            keep_vars: true, main: 'index.js', assets: { directory: '../client' },
          }));
        },
      });
      expect(await readSentryBuildMetadata(projectRoot)).toEqual({ browserRelease: 'cached-build-id', browserEnabled: true, commit });
      expect(await readFile(join(projectRoot, '.sentry-sourcemaps/client/index.js.map'), 'utf8')).toContain('debugId');
      await expect(readFile(join(projectRoot, 'dist/client/index.js.map'))).rejects.toMatchObject({ code: 'ENOENT' });
      expect(await readFile(join(projectRoot, 'dist/server/index.js.map'), 'utf8')).toContain('debugId');
    } finally {
      await rm(projectRoot, { recursive: true, force: true });
    }
  });

  it('accepts only the target-explicit public build input', () => {
    expect(parseWikiWorkersBuildInput(BUILD_INPUT)).toEqual(BUILD_INPUT);
    // Operator-facing error with no code or field detail.
    expect(() => parseWikiWorkersBuildInput({
      ...BUILD_INPUT,
      NEXT_PUBLIC_CANONICAL_ORIGIN: 'https://cross-wired.example',
    })).toThrow('Invalid Wiki Workers Builds input');
  });

  it('defaults explicitly disabled origin lists without loading dotenv', () => {
    const input: Record<string, string> = { ...BUILD_INPUT };
    delete input.NEXT_PUBLIC_LEGACY_ORIGINS;
    delete input.APPLAUSE_ALLOWED_ORIGINS;

    expect(parseWikiWorkersBuildInput(input)).toMatchObject({
      NEXT_PUBLIC_LEGACY_ORIGINS: '',
      APPLAUSE_ALLOWED_ORIGINS: '',
    });
  });

  it('removes inherited runtime secrets from the build process', () => {
    const environment = wikiWorkersBuildEnvironment({
      NODE_ENV: 'production',
      PATH: '/bin',
      DAOYUAN_AUTH_SESSION_SECRET: 'must-not-survive',
      KV_REST_API_TOKEN: 'must-not-survive',
      VERCEL_ENV: 'production',
    }, BUILD_INPUT);

    expect(environment).toMatchObject(BUILD_INPUT);
    expect(environment).not.toHaveProperty('DAOYUAN_AUTH_SESSION_SECRET');
    expect(environment).not.toHaveProperty('KV_REST_API_TOKEN');
    expect(environment).not.toHaveProperty('VERCEL_ENV');
  });

  it('builds hidden source maps only for an enabled browser reporter and keeps the upload token out', () => {
    const disabled = wikiWorkersBuildEnvironment({ NODE_ENV: 'production', PATH: '/bin', SENTRY_AUTH_TOKEN: 'must-not-survive' }, BUILD_INPUT);
    expect(disabled).not.toHaveProperty('SENTRY_AUTH_TOKEN');
    expect(disabled).not.toHaveProperty('DAOYUAN_SENTRY_SOURCE_MAPS');

    const input = parseWikiWorkersBuildInput({
      ...BUILD_INPUT,
      NEXT_PUBLIC_DAOYUAN_WIKI_SENTRY_ENABLED: 'true',
      NEXT_PUBLIC_SENTRY_DSN: 'https://public_key@sentry.example/42',
    });
    expect(wikiBrowserSentryEnabled(input)).toBe(true);
    const enabled = wikiWorkersBuildEnvironment({ NODE_ENV: 'production', PATH: '/bin', SENTRY_AUTH_TOKEN: 'must-not-survive' }, input);
    expect(enabled).toMatchObject({
      DAOYUAN_SENTRY_SOURCE_MAPS: 'true',
      NEXT_PUBLIC_DAOYUAN_WIKI_SENTRY_ENABLED: 'true',
      NEXT_PUBLIC_SENTRY_DSN: 'https://public_key@sentry.example/42',
    });
    expect(enabled).not.toHaveProperty('SENTRY_AUTH_TOKEN');
    expect(wikiBrowserSentryEnabled({ ...input, NEXT_PUBLIC_SENTRY_DSN: 'invalid' })).toBe(false);
    expect(wikiBrowserSentryEnabled({ ...input, NEXT_PUBLIC_DAOYUAN_WIKI_SENTRY_ENABLED: 'false' })).toBe(false);
  });

  it('enables Worker source-map upload only for the exact server flag', () => {
    const input = parseWikiWorkersBuildInput({ ...BUILD_INPUT, DAOYUAN_WIKI_SENTRY_ENABLED: 'true' });
    expect(wikiServerSentryEnabled(input)).toBe(true);
    expect(wikiBrowserSentryEnabled(input)).toBe(false);
    // Server maps are always generated; the browser-map build input stays off.
    expect(wikiWorkersBuildEnvironment({ NODE_ENV: 'production', PATH: '/bin' }, input)).not.toHaveProperty('DAOYUAN_SENTRY_SOURCE_MAPS');
    expect(wikiServerSentryEnabled(parseWikiWorkersBuildInput(BUILD_INPUT))).toBe(false);
    expect(wikiServerSentryEnabled({ ...input, DAOYUAN_WIKI_SENTRY_ENABLED: 'TRUE' })).toBe(false);
  });

  it('preserves dashboard runtime bindings for deploys and preview uploads', () => {
    for (const action of ['deploy', 'upload'] as const) {
      const arguments_ = wikiWorkersDeployArguments(action);
      expect(arguments_).toContain('--keep-vars');
      expect(arguments_).not.toContain('--strict');
      expect(arguments_).not.toContain('--secrets-file');
    }
  });

  it('keeps test-only toolchains outside the hosted build', () => {
    expect(wikiWorkersBuildCheckArguments()).toEqual([
      'run',
      'typecheck',
      'lint',
      '--filter=@daoyuan/wiki...',
    ]);
  });

  it('accepts Vinext sibling assets without allowing dist traversal', () => {
    expect(resolveWikiWorkersBuildArtifactPath('../client', 'dist'))
      .toMatch(/\/apps\/wiki\/dist\/client$/);
    // Operator-facing error with no code.
    expect(() => resolveWikiWorkersBuildArtifactPath('../../outside', 'dist'))
      .toThrow('artifact path is invalid');
  });
});

const COMMIT = 'a'.repeat(40);
const BROWSER_RELEASE = '60f4b33e-0101-4173-ac05-dde01d6587d1';
const VERSION = 'e5f34595-f76f-4ae1-ae37-e53a217d23f4';
const SENTRY = Object.freeze({ org: 'mayuworld', project: 'daoyuan-workshop', authToken: 'sentry-test-token' });
const DEPLOY_OUTPUT = [
  JSON.stringify({ type: 'wrangler-session', version: 1 }),
  JSON.stringify({ type: 'deploy', version: 1, version_id: VERSION }),
].join('\n');

function recordPublication(output = DEPLOY_OUTPUT, browserEnabled = false) {
  const calls: unknown[][] = [];
  const steps = {
    readSentryConfiguration: async () => SENTRY,
    uploadSourceMaps: async () => { calls.push(['upload source maps']); },
    readBuildMetadata: async () => ({ browserRelease: BROWSER_RELEASE, browserEnabled, commit: COMMIT }),
    runWrangler: async (outputPath: string | undefined) => { calls.push(['wrangler', outputPath]); },
    readWranglerOutput: async () => output,
    recordRelease: async (_configuration: unknown, version: string, commit: string | null, keepExistingCommits?: boolean) => {
      calls.push(['record release', version, commit, ...(keepExistingCommits ? [true] : [])]);
    },
    removeWranglerOutput: async (path: string) => { calls.push(['remove output', path]); },
  };
  return { calls, steps };
}

describe('Wiki Sentry release registration', () => {
  const server = parseWikiWorkersBuildInput({ ...BUILD_INPUT, DAOYUAN_ENVIRONMENT: 'production', DAOYUAN_WIKI_SENTRY_ENABLED: 'true' });
  const output = { path: '/tmp/wrangler-output.json', temporary: true };

  it('uploads source maps before deploying, then registers both exact producer versions', async () => {
    const { calls, steps } = recordPublication(DEPLOY_OUTPUT, true);

    await publishWikiWorkersBuild('deploy', server, steps, output);

    expect(calls).toEqual([
      ['upload source maps'],
      ['wrangler', output.path],
      ['record release', VERSION, COMMIT],
      ['record release', BROWSER_RELEASE, COMMIT, true],
      ['remove output', output.path],
    ]);
  });

  it('records a browser-only deployment, but not uploads or disabled reporters', async () => {
    const upload = recordPublication();
    await publishWikiWorkersBuild('upload', server, upload.steps, output);
    expect(upload.calls).toEqual([['upload source maps'], ['wrangler', undefined]]);

    const browserOnly = recordPublication(DEPLOY_OUTPUT, true);
    await publishWikiWorkersBuild('deploy', parseWikiWorkersBuildInput({
      ...BUILD_INPUT,
      NEXT_PUBLIC_DAOYUAN_WIKI_SENTRY_ENABLED: 'true',
      NEXT_PUBLIC_SENTRY_DSN: 'https://public_key@sentry.example/42',
    }), browserOnly.steps, output);
    expect(browserOnly.calls).toEqual([['upload source maps'], ['wrangler', undefined], ['record release', BROWSER_RELEASE, COMMIT, true]]);

    const disabled = recordPublication();
    await publishWikiWorkersBuild('deploy', parseWikiWorkersBuildInput(BUILD_INPUT), disabled.steps, output);
    expect(disabled.calls).toEqual([['wrangler', undefined]]);
  });

  it('never records releases after a failed publication and identifies post-publication browser tracking failures', async () => {
    const failedDeploy = recordPublication(DEPLOY_OUTPUT, true);
    const deploymentFailure = new Error('deployment rejected');
    failedDeploy.steps.runWrangler = async () => { throw deploymentFailure; };
    await expect(publishWikiWorkersBuild('deploy', server, failedDeploy.steps, output)).rejects.toBe(deploymentFailure);
    expect(failedDeploy.calls.some(([operation]) => operation === 'record release')).toBe(false);

    const failedTracking = recordPublication(DEPLOY_OUTPUT, true);
    const trackingFailure = new Error('Sentry unavailable');
    failedTracking.steps.recordRelease = async (_configuration, version) => {
      if (version === BROWSER_RELEASE) throw trackingFailure;
    };
    // The operator message names the browser release to reconcile.
    await expect(publishWikiWorkersBuild('deploy', server, failedTracking.steps, output))
      .rejects.toMatchObject({ cause: trackingFailure, message: expect.stringContaining(BROWSER_RELEASE) });
  });

  it('keeps an output destination supplied by Workers Builds', async () => {
    const { calls, steps } = recordPublication();
    const inherited = wikiWranglerOutputFile({ WRANGLER_OUTPUT_FILE_PATH: '/builds/output.json' });

    await publishWikiWorkersBuild('deploy', server, steps, inherited);

    expect(inherited).toEqual({ path: '/builds/output.json', temporary: false });
    expect(calls).not.toContainEqual(['remove output', '/builds/output.json']);
    expect(wikiWranglerOutputFile({ WRANGLER_OUTPUT_FILE_DIRECTORY: '/builds' }))
      .toMatchObject({ path: expect.stringMatching(/^\/builds\/wrangler-output-.+\.json$/u), temporary: false });
    expect(wikiWranglerOutputFile({})).toMatchObject({ temporary: true });
  });

  it('reports a failed registration as a completed deployment without a rollback', async () => {
    const cause = new Error('Command releases set-commits failed with exit code 1');
    const failure = await recordDeployedWikiRelease(async () => DEPLOY_OUTPUT, async () => { throw cause; })
      .catch((error: unknown) => error);

    expect(failure).toMatchObject({ cause, message: expect.stringContaining(VERSION) });
    // The message is the operator's remedy: the reconcile command, never a rollback.
    expect((failure as Error).message).toContain('daoyuan sentry reconcile');
    expect((failure as Error).message).not.toMatch(/roll/iu);
  });

  it('does not register a version Wrangler did not report as deployed', async () => {
    const record = vi.fn(async () => undefined);
    const uploadOnly = JSON.stringify({ type: 'version-upload', version_id: VERSION });

    // Operator-facing message with no code; it is the only failure that lacks a version.
    await expect(recordDeployedWikiRelease(async () => uploadOnly, record))
      .rejects.toThrow('its version could not be read');
    expect(record).not.toHaveBeenCalled();
  });
});
