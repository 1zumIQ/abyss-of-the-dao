import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { classifyFile } from '../change-surface/classify';
import { changedFilesBetween, commitsInWindow } from '../change-surface/git';
import {
  renderChangeSurface,
  renderHotspots,
  summarizeChange,
  summarizeHotspots,
} from '../change-surface/report';
import type { SourceArea } from '../module-boundaries/rules';

const areas: SourceArea[] = [
  { id: 'workshop.shell.ui', sourceRoot: 'apps/workshop/src/modules/shell/ui', runtimeKind: 'client' },
  { id: 'workshop.observability', sourceRoot: 'apps/workshop/src/platform/observability', runtimeKind: 'browser-safe' },
  { id: 'platform.observability.client', sourceRoot: 'apps/wiki/src/platform/observability', runtimeKind: 'client' },
  { id: 'ui.diagnostics', sourceRoot: 'packages/ui/src/components/diagnostics.tsx', runtimeKind: 'client' },
];

describe('change surface classification', () => {
  it.each([
    ['apps/workshop/src/modules/shell/ui/RouteError.tsx', 'production', 'workshop.shell.ui'],
    ['apps/wiki/src/app/composition/WikiRouteError.tsx', 'production', 'apps/wiki/src/app'],
    ['apps/workshop/drizzle/20260813170247_baseline.sql', 'production', 'apps/workshop'],
    ['apps/workshop/src/app/global-error.test.tsx', 'test', undefined],
    ['packages/config/testing/vitest-setup.ts', 'test', undefined],
    ['apps/wiki/tooling/browser-fixtures/error-pages/observability-stub.ts', 'fixture', undefined],
    ['apps/workshop/src/modules/review/__fixtures__/review.json', 'fixture', undefined],
    ['tooling/dev/error-pages-preview.ts', 'tooling', undefined],
    ['tooling/dev/error-pages/README.md', 'docs', undefined],
    ['docs/architecture/project-structure.md', 'docs', undefined],
    ['packages/notifications/vitest.config.ts', 'configuration', undefined],
    ['apps/workshop/vitest.workers.config.ts', 'configuration', undefined],
    ['apps/workshop/wrangler.jsonc', 'configuration', undefined],
    ['.github/workflows/check.yml', 'configuration', undefined],
    ['tooling/verification/module-boundaries/config.ts', 'registration', undefined],
    ['pnpm-lock.yaml', 'lockfile', undefined],
    ['packages/catalog-data/data/catalog/character-overrides.json', 'data', undefined],
  ])('classifies %s as %s', (file, category, area) => {
    const classified = classifyFile({ path: file }, areas);
    expect([classified.category, classified.area]).toEqual([category, area]);
  });

  it('counts a package manifest as registration only when its entry maps changed', () => {
    expect(classifyFile({ path: 'packages/ui/package.json', entryMapChanged: true }, areas).category)
      .toBe('registration');
    expect(classifyFile({ path: 'packages/ui/package.json' }, areas).category).toBe('configuration');
  });
});

describe('change surface report', () => {
  it('groups production files by area and names the main area', () => {
    const surface = summarizeChange([
      { path: 'apps/workshop/src/modules/shell/ui/RouteError.tsx' },
      { path: 'apps/workshop/src/modules/shell/ui/FailureDetails.tsx' },
      { path: 'apps/wiki/src/platform/observability/client-failure.ts' },
      { path: 'apps/workshop/src/app/global-error.test.tsx' },
      { path: 'packages/ui/package.json', entryMapChanged: true },
      { path: 'tooling/verification/module-boundaries/config.ts' },
    ], areas);

    expect(surface.mainArea).toBe('workshop.shell.ui');
    expect(surface.workspaces).toEqual(['apps/wiki', 'apps/workshop']);
    expect(surface.counts).toEqual(expect.objectContaining({ production: 3, test: 1, registration: 2 }));
    expect(surface.areas.map(({ area, files }) => [area, files.length])).toEqual([
      ['workshop.shell.ui', 2],
      ['platform.observability.client', 1],
    ]);

    const rendered = renderChangeSurface(surface, 'base..head');
    expect(rendered).toContain('Main area: `workshop.shell.ui`');
    expect(rendered).toContain('### Shared registration files');
    expect(rendered).toContain('- packages/ui/package.json');
  });

  it('ranks hotspots and reports area pairs above the threshold', () => {
    const wiki = 'apps/wiki/src/platform/observability/client-failure.ts';
    const workshop = 'apps/workshop/src/platform/observability/browser-reporter.ts';
    const registry = 'tooling/verification/module-boundaries/config.ts';
    const report = summarizeHotspots([
      { sha: 'a', files: [{ path: wiki }, { path: workshop }, { path: registry }] },
      { sha: 'b', files: [{ path: wiki }, { path: workshop }] },
      { sha: 'c', files: [{ path: workshop }, { path: registry }] },
      { sha: 'd', files: [{ path: 'docs/architecture/project-structure.md' }] },
    ], areas, { minPairCommits: 1 });

    expect(report.commitCount).toBe(4);
    expect(report.files.slice(0, 3).map(({ path: file, commits }) => [file, commits])).toEqual([
      [workshop, 3],
      [wiki, 2],
      [registry, 2],
    ]);
    expect(report.sharedFiles.map(({ path: file }) => file)).toEqual([registry]);
    expect(report.areas.map(({ area, commits }) => [area, commits])).toEqual([
      ['workshop.observability', 3],
      ['platform.observability.client', 2],
    ]);
    expect(report.pairs).toEqual([expect.objectContaining({
      commits: 2,
      left: expect.objectContaining({ area: 'platform.observability.client' }),
      right: expect.objectContaining({ area: 'workshop.observability' }),
    })]);

    expect(summarizeHotspots([
      { sha: 'a', files: [{ path: wiki }, { path: workshop }] },
    ], areas, { minPairCommits: 1 }).pairs).toEqual([]);

    const rendered = renderHotspots(report, { title: 'window', top: 5, minPairCommits: 1 });
    expect(rendered).toContain(`| ${workshop} | Production | 3 | 75% |`);
    expect(rendered).toContain('| `platform.observability.client` | `workshop.observability` | 2 | 100% | 67% |');
  });
});

describe('change surface history', () => {
  it('reads changed files and detects entry map changes in package manifests', () => {
    usingRepository((repository, commit) => {
      const base = commit({
        'packages/ui/package.json': manifest({ './button': './src/button.tsx' }),
        'apps/wiki/package.json': manifest(undefined, '1.0.0'),
        'apps/wiki/src/app/page.tsx': 'export default 1;\n',
      }, '2026-07-01T12:00:00Z');
      const head = commit({
        'packages/ui/package.json': manifest({ './button': './src/button.tsx', './badge': './src/badge.tsx' }),
        'apps/wiki/package.json': manifest(undefined, '1.0.1'),
        'apps/wiki/src/app/page.tsx': 'export default 2;\n',
      }, '2026-07-02T12:00:00Z');

      expect(changedFilesBetween(repository, base, head)).toEqual([
        { path: 'apps/wiki/package.json' },
        { path: 'apps/wiki/src/app/page.tsx' },
        { path: 'packages/ui/package.json', entryMapChanged: true },
      ]);
      expect(commitsInWindow(repository, {
        ref: 'HEAD',
        since: '2026-07-02T00:00:00Z',
        until: '2026-07-03T00:00:00Z',
      })).toEqual([{ sha: head, files: changedFilesBetween(repository, base, head) }]);
      expect(commitsInWindow(repository, {
        ref: 'HEAD',
        since: '2026-06-01T00:00:00Z',
        until: '2026-07-01T23:59:59Z',
      })).toEqual([{
        sha: base,
        files: [
          { path: 'apps/wiki/package.json' },
          { path: 'apps/wiki/src/app/page.tsx' },
          { path: 'packages/ui/package.json', entryMapChanged: true },
        ],
      }]);
    });
  });
});

function manifest(exports: Record<string, string> | undefined, version = '0.1.0'): string {
  return `${JSON.stringify({ name: 'fixture', version, ...(exports ? { exports } : {}) }, null, 2)}\n`;
}

function usingRepository(
  assertion: (
    repository: { root: string },
    commit: (files: Record<string, string>, date: string) => string,
  ) => void,
): void {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'daoyuan-change-surface-'));
  const run = (args: string[], env: NodeJS.ProcessEnv = {}) => execFileSync('git', args, {
    cwd: root,
    env: { ...process.env, ...env },
    stdio: ['ignore', 'pipe', 'pipe'],
  }).toString('utf8').trim();
  try {
    run(['init', '--quiet', '--initial-branch=main']);
    run(['config', 'user.email', 'fixture@example.invalid']);
    run(['config', 'user.name', 'Fixture']);
    run(['config', 'commit.gpgsign', 'false']);
    assertion({ root }, (files, date) => {
      for (const [file, contents] of Object.entries(files)) {
        const target = path.join(root, file);
        fs.mkdirSync(path.dirname(target), { recursive: true });
        fs.writeFileSync(target, contents);
      }
      run(['add', '--all']);
      run(['commit', '--quiet', '--message', `change at ${date}`], {
        GIT_AUTHOR_DATE: date,
        GIT_COMMITTER_DATE: date,
      });
      return run(['rev-parse', 'HEAD']);
    });
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
}
