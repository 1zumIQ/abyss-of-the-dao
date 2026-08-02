import { spawnSync } from 'node:child_process';
import { describe, expect, it } from 'vitest';

type LintFixture = {
  name: string;
  file: string;
  code: string;
};

const vitestModuleLoaderMethods = [
  'mock',
  'doMock',
  'unmock',
  'doUnmock',
  'importActual',
  'importMock',
] as const;

const vitestDeepImportFixtures = vitestModuleLoaderMethods.map((method) => ({
  name: `Vitest ${method} loader deep import`,
  file: `tooling/architecture/tests/fixtures/deep-${method}.test.ts`,
  code: `import { vi } from 'vitest';\nvi.${method}('@daoyuan/catalog/applause/domain/character-registry.json');\n`,
}));

const applauseDomainPublicEntryMessage =
  'Use an exact public entry: @daoyuan/catalog/applause/domain, @daoyuan/catalog/applause/domain/contracts, @daoyuan/catalog/applause/domain/periods, @daoyuan/catalog/applause/domain/ranking, @daoyuan/catalog/applause/domain/registry.';

const fixtures: LintFixture[] = [
  {
    name: 'external test deep import',
    file: 'tooling/architecture/tests/fixtures/external-consumer.test.ts',
    code: "import registry from '@daoyuan/catalog/applause/domain/character-registry.json';\nvoid registry;\n",
  },
  {
    name: 'external test private import',
    file: 'tooling/architecture/tests/fixtures/external-private.test.ts',
    code: "import { quotaScript } from '@/modules/catalog/applause/server/redis/scripts/quota';\nvoid quotaScript;\n",
  },
  {
    name: 'external test app import',
    file: 'tooling/architecture/tests/fixtures/external-app.test.ts',
    code: "import { AuthClientComposition } from '@/app/composition/AuthClientComposition';\nvoid AuthClientComposition;\n",
  },
  {
    name: 'production deep import',
    // Type-aware ESLint requires lintText paths to belong to the active TS project.
    file: 'apps/wiki/src/modules/catalog/applause/client/display.ts',
    code: "import registry from '@daoyuan/catalog/applause/domain/character-registry.json';\nvoid registry;\n",
  },
  ...vitestDeepImportFixtures,
  {
    name: 'exact public entry from an external test',
    file: 'tooling/architecture/tests/fixtures/public-consumer.test.ts',
    code: "import { getBeijingPeriods } from '@daoyuan/catalog/applause/domain';\nvoid getBeijingPeriods;\n",
  },
  {
    name: 'same-module implementation from a colocated test',
    file: 'packages/catalog/src/applause/domain/fixture.test.ts',
    code: "import { getBeijingPeriods } from './periods';\nvoid getBeijingPeriods;\n",
  },
  {
    name: 'app composition from an app integration test',
    file: 'apps/wiki/src/app/testing/integration/fixture.test.ts',
    code: "import { AuthClientComposition } from '@/app/composition/AuthClientComposition';\nimport { getBeijingPeriods } from '@daoyuan/catalog/applause/domain';\nvoid AuthClientComposition;\nvoid getBeijingPeriods;\n",
  },
  {
    name: 'same-package unregistered build internals',
    file: 'packages/catalog-data/src/build/fixture.test.ts',
    code: "import type { ImageAssetManifest } from '../images/sync-r2-images';\nvoid (null as unknown as ImageAssetManifest);\n",
  },
  {
    name: 'external unowned package import',
    file: 'tooling/architecture/tests/fixtures/unowned-package.test.ts',
    code: "import type { ImageAssetManifest } from '@daoyuan/catalog-data/src/images/sync-r2-images';\nvoid (null as unknown as ImageAssetManifest);\n",
  },
  {
    name: 'exact Catalog Data build entry',
    file: 'tooling/architecture/tests/fixtures/catalog-data-paths.test.ts',
    code: "import { catalogDataPath } from '@daoyuan/catalog-data/paths';\nvoid catalogDataPath;\n",
  },
  {
    name: 'exact public entry from e2e',
    file: 'e2e/public-consumer.spec.ts',
    code: "import { getBeijingPeriods } from '@daoyuan/catalog/applause/domain';\nvoid getBeijingPeriods;\n",
  },
  {
    name: 'exact public entry from app-owned e2e',
    file: 'apps/wiki/e2e/public-consumer.spec.ts',
    code: "import { getBeijingPeriods } from '@daoyuan/catalog/applause/domain';\nvoid getBeijingPeriods;\n",
  },
  {
    name: 'exact public entry from a Vitest loader',
    file: 'tooling/architecture/tests/fixtures/public-mock.test.ts',
    code: "import { vi } from 'vitest';\nvi.mock('@daoyuan/catalog/applause/domain');\n",
  },
  {
    name: 'additional Workshop Registry public entry',
    file: 'apps/workshop/src/app/workshop/_lib/request-identity-runtime.ts',
    code: "import { createWorkshopRegistryAvailabilityGovernanceProducer } from '@/modules/registry/server/governance';\nvoid createWorkshopRegistryAvailabilityGovernanceProducer;\n",
  },
];

const expectedViolations = new Map([
  ['external test deep import', applauseDomainPublicEntryMessage],
  [
    'external test private import',
    'External consumer imports private area catalog.applause.server.redis.scripts.',
  ],
  [
    'external test app import',
    'Only tests and composition code under apps/wiki/src/app may import app implementation files.',
  ],
  ['production deep import', applauseDomainPublicEntryMessage],
  [
    'external unowned package import',
    'External consumer imports unowned source path packages/catalog-data/src/images/sync-r2-images.ts.',
  ],
  ...vitestDeepImportFixtures.map(({ name }) => [
    name,
    applauseDomainPublicEntryMessage,
  ] as const),
]);

describe('ESLint module boundary integration', () => {
  const results = runLintFixtures(fixtures);

  it.each([...expectedViolations])('rejects %s', (name, expectedMessage) => {
    expect(results.get(name)).toEqual([expectedMessage]);
  });

  it.each(fixtures.filter(({ name }) => !expectedViolations.has(name)))(
    'allows $name',
    ({ name }) => {
      expect(results.get(name)).toEqual([]);
    },
  );
});

function runLintFixtures(cases: readonly LintFixture[]): Map<string, string[]> {
  const runner = `
    import { ESLint } from 'eslint';
    const eslint = new ESLint({ cwd: process.cwd() });
    const fixtures = JSON.parse(process.env.DAOYUAN_ESLINT_FIXTURES ?? '[]');
    const output = [];
    for (const fixture of fixtures) {
      const results = await eslint.lintText(fixture.code, { filePath: fixture.file });
      output.push({
        name: fixture.name,
        messages: results.flatMap((result) => result.messages)
          .filter((message) => message.ruleId === 'daoyuan-boundaries/path-imports')
          .map((message) => message.message),
      });
    }
    process.stdout.write(JSON.stringify(output));
  `;
  const result = spawnSync(process.execPath, ['--input-type=module', '--eval', runner], {
    cwd: process.cwd(),
    encoding: 'utf8',
    env: {
      ...process.env,
      DAOYUAN_ESLINT_FIXTURES: JSON.stringify(cases),
    },
  });
  if (result.status !== 0) {
    throw new Error(`ESLint fixture runner failed:\n${result.stderr}`);
  }
  const parsed = JSON.parse(result.stdout) as Array<{ name: string; messages: string[] }>;
  return new Map(parsed.map(({ name, messages }) => [name, messages]));
}
