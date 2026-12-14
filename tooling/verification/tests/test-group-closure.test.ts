import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { createProjectModuleResolver } from '@daoyuan/build-analysis/module-resolver';
import { groupSuites } from '@daoyuan/config/testing/vitest-config';
import { suiteClosure } from '../test-groups/closure.ts';
import { groupDefinition, turboLiteral } from '../test-groups/plan.ts';

const repository = mkdtempSync(path.join(tmpdir(), 'test-groups-'));
const workspace = path.join(repository, 'apps/site');

function write(file: string, text = ''): void {
  mkdirSync(path.dirname(path.join(repository, file)), { recursive: true });
  writeFileSync(path.join(repository, file), text);
}

write('package.json', JSON.stringify({ name: 'root', private: true }));
write('tsconfig.json', JSON.stringify({ compilerOptions: { module: 'esnext', moduleResolution: 'bundler', allowImportingTsExtensions: true } }));
write('apps/site/package.json', JSON.stringify({ name: '@site/app' }));
write('apps/site/src/[locale]/page.ts', "export * from '../lib/format.ts';");
write('apps/site/src/lib/format.ts', "export const format = (value: string) => value.trim();");
write('apps/site/src/lib/config.ts', "import { readFileSync } from 'node:fs';\nexport const config = () => readFileSync('config.json', 'utf8');");
write('apps/site/src/lib/temporary.ts', "import { mkdtemp, writeFile } from 'node:fs/promises';\nexport const save = async () => writeFile(await mkdtemp('x'), '');");
write('apps/site/src/lib/run.ts', "import * as process from 'node:child_process';\nexport const run = () => process.spawnSync('true');");
write('apps/site/src/[locale]/page.test.ts', "import { format } from './page.ts';\nformat(' a ');");
write('apps/site/src/lib/config.test.ts', "import { config } from './config.ts';\nconfig();");
write('apps/site/src/lib/temporary.test.ts', "import { save } from './temporary.ts';\nvoid save();");
write('apps/site/src/lib/run.test.ts', "import { run } from './run.ts';\nrun();");
write('apps/site/src/lib/named.test.ts', [
  "import { pathToFileURL } from 'node:url';",
  "await import(pathToFileURL(`${process.cwd()}/${'src/lib/format.ts'}`).href);",
  "vi.mock('./temporary.ts');",
].join('\n'));
write('apps/site/src/lib/computed.test.ts', "const name = 'format';\nawait import(`./${name}.ts`);");
write('apps/site/src/lib/directory.test.ts', "export const root = new URL('../', import.meta.url);");
write('packages/kit/package.json', JSON.stringify({ name: '@site/kit', exports: { '.': './index.ts' } }));
write('packages/kit/index.ts', "export const kit = 1;");
write('packages/kit/helper.test-support.ts', "export const helper = 1;");
write('apps/site/src/lib/kit.test.ts', "import { kit } from '@site/kit';\nimport { helper } from '../../../../packages/kit/helper.test-support.ts';\nvoid kit; void helper;");

afterAll(() => rmSync(repository, { recursive: true, force: true }));

const context = { repository, workspace, resolver: createProjectModuleResolver(repository, 'tsconfig.json') };
const closureOf = (suite: string) => suiteClosure(context, [path.join(workspace, suite)]);
const reasons = (suite: string) => Object.fromEntries([...closureOf(suite).unsafe]
  .map(([file, why]) => [file, [...new Set(why)]]));

describe('what a grouped suite loads', () => {
  it('follows imports and keeps suites that only import modules groupable', () => {
    expect([...closureOf('src/[locale]/page.test.ts').files].sort()).toEqual([
      'apps/site/src/[locale]/page.test.ts', 'apps/site/src/[locale]/page.ts', 'apps/site/src/lib/format.ts',
    ]);
    expect(reasons('src/[locale]/page.test.ts')).toEqual({});
  });

  it('flags file reads and processes anywhere in the workspace, but not temporary writes', () => {
    expect(reasons('src/lib/config.test.ts')).toEqual({ 'apps/site/src/lib/config.ts': ['calls readFileSync'] });
    expect(reasons('src/lib/run.test.ts')).toEqual({ 'apps/site/src/lib/run.ts': ['calls spawnSync'] });
    expect(reasons('src/lib/temporary.test.ts')).toEqual({});
  });

  it('follows modules a computed import or a mock names, and flags one no string names', () => {
    expect([...closureOf('src/lib/named.test.ts').files]).toEqual(expect.arrayContaining([
      'apps/site/src/lib/format.ts', 'apps/site/src/lib/temporary.ts',
    ]));
    expect(reasons('src/lib/named.test.ts')).toEqual({});
    expect(reasons('src/lib/computed.test.ts')).toEqual({
      'apps/site/src/lib/computed.test.ts': ['loads a computed module at line 2'],
    });
    expect(reasons('src/lib/directory.test.ts')).toEqual({
      'apps/site/src/lib/directory.test.ts': ['names the directory ../'],
    });
  });

  it('hashes loaded directories, its own suites by name and other workspaces through transit', () => {
    const closure = suiteClosure(context, ['src/[locale]/page.test.ts', 'src/lib/kit.test.ts'].map((file) => path.join(workspace, file)));
    const transit = new Map([['packages/kit', { name: '@site/kit', files: new Set(['packages/kit/index.ts']) }]]);
    expect(groupDefinition(repository, 'apps/site', closure, transit)).toEqual({
      dependsOn: ['@site/kit#transit'],
      env: ['CI', 'NODE_ENV'],
      inputs: [
        'src/\\[locale\\]/*',
        'src/lib/*',
        '!**/*.test.*',
        // The test support file is no transit input, so the group hashes it itself.
        '$TURBO_ROOT$/packages/kit/helper.test-support.ts',
        'package.json',
        'src/\\[locale\\]/page.test.ts',
        'src/lib/kit.test.ts',
      ],
    });
    expect(turboLiteral('src/app/[id]/(site)/*.ts')).toBe('src/app/\\[id\\]/\\(site\\)/\\*.ts');
  });
});

describe('unit test group membership', () => {
  const groups = (suites: Record<string, string[]>) => groupSuites(workspace, ['src/**/*.test.ts'], ['**/run.test.ts'], suites);

  it('assigns each suite by pattern, exclusion and the configuration exclude', () => {
    expect(groups({ pages: ['src/[[]locale]/**'], lib: ['src/lib/**', '!src/lib/config.test.ts'] })).toEqual({
      pages: ['src/[locale]/page.test.ts'],
      lib: [
        'src/lib/computed.test.ts', 'src/lib/directory.test.ts', 'src/lib/kit.test.ts',
        'src/lib/named.test.ts', 'src/lib/temporary.test.ts',
      ],
    });
  });

  it('rejects a suite in two groups and a pattern that matches nothing', () => {
    expect(() => groups({ one: ['src/lib/**'], two: ['src/lib/config.test.ts'] }))
      .toThrow('src/lib/config.test.ts is in groups one, two');
    expect(() => groups({ stale: ['src/gone/**'] })).toThrow('stale: src/gone/** matches no suite');
  });
});
