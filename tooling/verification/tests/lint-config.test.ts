import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import { composeOxlintConfig, readWorkspaceOverrides, withOxlintConfig } from '../lint-config/oxlint.mjs';
import { readWorkspacePatterns, workspaceOf } from '../workspace-dirs.mjs';

const repositoryRoot = path.resolve('.');
const oxlint = path.resolve('tooling/verification/node_modules/.bin/oxlint');
const effectPlugin = path.resolve('tooling/verification/effect-rules/oxlint-plugin.mjs');

const temporary: string[] = [];
afterEach(() => {
  for (const dir of temporary.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function fixtureRepo(files: Readonly<Record<string, unknown>>): string {
  const root = realpathSync(mkdtempSync(path.join(tmpdir(), 'daoyuan-lint-config-')));
  temporary.push(root);
  const tree: Record<string, unknown> = {
    'pnpm-workspace.yaml': 'packages:\n  - packages/*\n',
    '.oxlintrc.json': {
      plugins: [],
      categories: { correctness: 'off' },
      options: { typeAware: false },
      rules: { 'no-debugger': 'error' },
      overrides: [{ files: ['packages/*/src/**'], rules: { 'no-console': 'error' } }],
      jsPlugins: [{ name: 'daoyuan-effect', specifier: path.relative(root, effectPlugin) }],
    },
    'packages/finished/package.json': {},
    'packages/other/package.json': {},
    ...files,
  };
  for (const [file, content] of Object.entries(tree)) {
    mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    writeFileSync(path.join(root, file), typeof content === 'string' ? content : JSON.stringify(content));
  }
  return root;
}

const finishedOverrides = {
  overrides: [{
    files: ['src/**/*.ts'],
    excludeFiles: ['**/*.test.ts'],
    rules: { 'daoyuan-effect/no-async-outside-effect': 'error' },
  }],
};

describe('workspace Oxlint overrides', () => {
  it('rebases a workspace’s globs onto its directory', () => {
    const root = fixtureRepo({ 'packages/finished/oxlint-overrides.json': finishedOverrides });

    expect(readWorkspaceOverrides('packages/finished', root)).toEqual([{
      files: ['packages/finished/src/**/*.ts'],
      excludeFiles: ['packages/finished/**/*.test.ts'],
      rules: { 'daoyuan-effect/no-async-outside-effect': 'error' },
    }]);
    expect(readWorkspaceOverrides('packages/other', root)).toEqual([]);
  });

  it.each([
    ['shared settings', { plugins: ['react'], overrides: finishedOverrides.overrides }, /only a non-empty "overrides" list/u],
    ['an empty list', { overrides: [] }, /only a non-empty "overrides" list/u],
    ['other override keys', { overrides: [{ files: ['src/**'], env: { browser: true }, rules: {} }] }, /unsupported env/u],
    ['a parent glob', { overrides: [{ files: ['../other/src/**'], rules: {} }] }, /stay inside it/u],
    ['an absolute glob', { overrides: [{ files: ['/src/**'], rules: {} }] }, /stay inside it/u],
    ['a negated glob', { overrides: [{ files: ['src/**'], excludeFiles: ['!src/a.ts'], rules: {} }] }, /stay inside it/u],
    ['no files', { overrides: [{ files: [], rules: {} }] }, /at least one glob/u],
  ])('rejects %s', (_name, overrides, message) => {
    const root = fixtureRepo({ 'packages/finished/oxlint-overrides.json': overrides });

    expect(() => readWorkspaceOverrides('packages/finished', root)).toThrow(message);
  });

  it('rejects overrides at the repository root', () => {
    const root = fixtureRepo({ 'oxlint-overrides.json': finishedOverrides });

    expect(() => composeOxlintConfig([], root)).toThrow(/belongs to a workspace/u);
  });

  it('appends only the named workspaces’ overrides after the shared ones', () => {
    const root = fixtureRepo({
      'packages/finished/oxlint-overrides.json': finishedOverrides,
      'packages/other/oxlint-overrides.json': { overrides: [{ files: ['src/**'], rules: { 'no-alert': 'error' } }] },
    });

    const config = composeOxlintConfig(['packages/finished', '.'], root);

    expect(config.overrides.map(({ files }) => files)).toEqual([['packages/*/src/**'], ['packages/finished/src/**/*.ts']]);
    expect(config.jsPlugins).toEqual([{ name: 'daoyuan-effect', specifier: effectPlugin }]);
    expect(config).not.toHaveProperty('$schema');
  });

  it('names the workspace that contains a path, the directory itself included', () => {
    const root = fixtureRepo({});
    const patterns = readWorkspacePatterns(root);

    expect(workspaceOf('packages/finished', root, patterns)).toBe('packages/finished');
    expect(workspaceOf('packages/finished/src/a.ts', root, patterns)).toBe('packages/finished');
    expect(workspaceOf('packages/missing/src/a.ts', root, patterns)).toBe('.');
    expect(workspaceOf('playwright.config.ts', root, patterns)).toBe('.');
  });

  it('lints with the root file alone until a linted workspace has overrides', () => {
    const root = fixtureRepo({ 'packages/finished/oxlint-overrides.json': finishedOverrides });

    expect(withOxlintConfig({ paths: ['packages/other/src'], repoRoot: root }, (config) => config))
      .toBe(path.join(root, '.oxlintrc.json'));
    const composed = withOxlintConfig({ paths: ['packages/finished/src'], repoRoot: root }, (config) => {
      // Next to the root file, where its globs resolve the same way, and named to stay out of Git and Turbo.
      expect(path.dirname(config)).toBe(root);
      expect(path.basename(config)).toMatch(/^\.oxlintrc\..+\.json$/u);
      return { config, overrides: (JSON.parse(readFileSync(config, 'utf8')) as { overrides: unknown[] }).overrides.length };
    });
    expect(composed.overrides).toBe(2);
    expect(existsSync(composed.config)).toBe(false);
  });

  it('fails a violation in the workspace that holds the rule and nowhere else', () => {
    const asyncSource = 'export async function read(): Promise<number> { return 1; }\n';
    const root = fixtureRepo({
      'packages/finished/oxlint-overrides.json': finishedOverrides,
      'packages/finished/src/read.ts': asyncSource,
      'packages/finished/src/read.test.ts': asyncSource,
      'packages/other/src/read.ts': asyncSource,
    });
    const files = ['packages/finished/src/read.ts', 'packages/finished/src/read.test.ts', 'packages/other/src/read.ts'];

    const directory = `${root}-link`;
    symlinkSync(root, directory, 'junction');
    temporary.push(directory);
    const result = withOxlintConfig({ paths: files, repoRoot: root, directory }, (config) => spawnSync(oxlint, [
      '--config', config, '--no-ignore', '--format=json', ...files,
    ], { cwd: directory, encoding: 'utf8' }));

    const { diagnostics } = JSON.parse(result.stdout) as { diagnostics: Array<{ filename: string; code: string }> };
    expect(diagnostics.map(({ filename, code }) => [filename, code])).toEqual([
      ['packages/finished/src/read.ts', 'daoyuan-effect(no-async-outside-effect)'],
    ]);
  });
});

describe('the shared Oxlint configuration', () => {
  type Override = { files: string[]; rules?: Record<string, unknown> };
  const shared = JSON.parse(readFileSync(path.join(repositoryRoot, '.oxlintrc.json'), 'utf8')) as { overrides: Override[] };
  const patterns = readWorkspacePatterns(repositoryRoot);
  // The literal segments before a glob's first wildcard name the workspace it is confined to, if any.
  const confinedTo = (glob: string) => {
    const segments = glob.split('/');
    const wildcard = segments.findIndex((segment) => /[*?{[]/u.test(segment));
    return workspaceOf((wildcard === -1 ? segments : segments.slice(0, wildcard)).join('/'), repositoryRoot, patterns);
  };

  it('keeps every override that applies to one workspace in that workspace', () => {
    const local = shared.overrides.flatMap(({ files }) => {
      const owners = new Set(files.map(confinedTo));
      return owners.size === 1 && !owners.has('.') ? [`${[...owners][0]}: ${files.join(', ')}`] : [];
    });

    expect(local, 'Move these to the workspace’s oxlint-overrides.json').toEqual([]);
  });

  // Every workspace finished the Effect migration, so the shared file holds the
  // rules without a baseline, and a workspace may only switch them off for named files.
  const effectRules = [
    'daoyuan-effect/no-timer-seam',
    'daoyuan-effect/no-promise-plumbing',
    'daoyuan-effect/no-try-await',
    'daoyuan-effect/no-async-outside-effect',
  ];
  const workspaces = patterns.flatMap((pattern) => {
    if (!pattern.endsWith('/*')) return [pattern];
    const parent = pattern.slice(0, -2);
    return readdirSync(path.join(repositoryRoot, parent)).map((name) => `${parent}/${name}`);
  }).filter((dir) => existsSync(path.join(repositoryRoot, dir, 'package.json')));

  it('holds every workspace to the finished Effect migration', () => {
    const holding = shared.overrides.filter(({ rules = {} }) => effectRules.some((rule) => rule in rules));

    expect(holding.map(({ rules }) => rules)).toEqual([{
      'daoyuan-effect/no-timer-seam': ['error', { baseline: false }],
      'daoyuan-effect/no-promise-plumbing': ['error', { baseline: false }],
      'daoyuan-effect/no-try-await': ['error', { baseline: false }],
      'daoyuan-effect/no-async-outside-effect': 'error',
    }]);
  });

  it('lets a workspace exempt only named files from the Effect rules', () => {
    const widened = workspaces.flatMap((dir) => readWorkspaceOverrides(dir, repositoryRoot))
      .filter(({ files, rules }) => Object.entries(rules).some(([rule, setting]) => effectRules.includes(rule)
        && (setting !== 'off' || files.some((glob) => /[*?{[]/u.test(glob)))))
      .map(({ files }) => files.join(', '));

    expect(widened, 'Fix the code, or switch the rules off for the one file that cannot use Effect').toEqual([]);
  });

  it('keeps no baseline for the finished rules', () => {
    const finishedRules = shared.overrides.flatMap(({ rules = {} }) => Object.entries(rules)
      .filter(([, setting]) => Array.isArray(setting) && (setting[1] as { baseline?: boolean } | undefined)?.baseline === false)
      .map(([rule]) => rule));
    expect(finishedRules).toEqual(expect.arrayContaining(['daoyuan-errors/no-defect-as-failure', 'daoyuan-errors/no-silent-swallow']));

    const recorded = workspaces.flatMap((dir) => {
      const file = path.join(repositoryRoot, dir, 'lint-baseline.json');
      if (!existsSync(file)) return [];
      const baseline = JSON.parse(readFileSync(file, 'utf8')) as Record<string, unknown>;
      return Object.keys(baseline).filter((rule) => finishedRules.includes(rule)).map((rule) => `${dir}: ${rule}`);
    });

    expect(recorded).toEqual([]);
  });
});
