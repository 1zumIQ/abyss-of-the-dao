import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';
import { describe, expect, it } from '@jest/globals';

const root = resolve(import.meta.dirname, '../..');
const flagName = 'DAOYUAN_ENABLE_AGENT_FRIENDLY';
const inspectRewrites = [
  "import config from './next.config.mjs';",
  'process.stdout.write(JSON.stringify(await config.rewrites()));',
].join(' ');
const inspectTurbopackIconRule = [
  "import config from './next.config.mjs';",
  "const rule = config.turbopack.rules['*'];",
  "const pathCondition = rule.condition.all.find((condition) => condition.path instanceof RegExp)?.path;",
  "const queryCondition = rule.condition.all.find((condition) => condition.query instanceof RegExp)?.query;",
  'process.stdout.write(JSON.stringify({',
  'root: config.turbopack.root,',
  'type: rule.type,',
  "excludesForeign: rule.condition.all.some((condition) => condition.not === 'foreign'),",
  "matchesWikiIcon: pathCondition?.test('apps/wiki/src/modules/catalog/publishing/server/assets/icon-192.png') ?? false,",
  "matchesLegacyRootPath: pathCondition?.test('src/modules/catalog/publishing/server/assets/icon-192.png') ?? false,",
  "matchesInlineQuery: queryCondition?.test('?inline') ?? false,",
  "matchesPlainQuery: queryCondition?.test('') ?? false,",
  '}));',
].join('\n');

function runWithFlag(value: string | undefined) {
  const env = { ...process.env };
  if (value === undefined) delete env[flagName];
  else env[flagName] = value;

  return spawnSync(process.execPath, ['--input-type=module', '--eval', inspectRewrites], {
    cwd: root,
    encoding: 'utf8',
    env,
  });
}

describe('agent-friendly Next build configuration', () => {
  it('keeps the precise negotiation rewrites when enabled', () => {
    const result = runWithFlag('true');

    expect(result.status).toBe(0);
    const rewrites = JSON.parse(result.stdout ?? '') as { beforeFiles: Array<{ destination: string }> };
    expect(rewrites.beforeFiles.map((rewrite) => rewrite.destination)).toEqual([
      '/md/negotiated/:version/characters/:name',
      '/md/negotiated/:version/lore/:category/:entry',
    ]);
  });

  it('omits negotiation rewrites when disabled', () => {
    const result = runWithFlag('false');

    expect(result.status).toBe(0);
    const rewrites = JSON.parse(result.stdout ?? '') as { beforeFiles: unknown[] };
    expect(rewrites.beforeFiles).toEqual([]);
  });

  it('fails configuration loading for an invalid value', () => {
    const result = runWithFlag('enabled');

    expect(result.status).not.toBe(0);
    expect(result.stderr).toContain(flagName);
  });

  it('matches the OG icon inline rule relative to the monorepo Turbopack root', () => {
    const result = spawnSync(process.execPath, ['--input-type=module', '--eval', inspectTurbopackIconRule], {
      cwd: root,
      encoding: 'utf8',
      env: process.env,
    });

    expect(result.status).toBe(0);
    expect(JSON.parse(result.stdout ?? '')).toEqual({
      root: resolve(root, '../..'),
      type: 'bytes',
      excludesForeign: true,
      matchesWikiIcon: true,
      matchesLegacyRootPath: false,
      matchesInlineQuery: true,
      matchesPlainQuery: false,
    });
  });
});
