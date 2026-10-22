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
  file: `tooling/verification/tests/fixtures/deep-${method}.test.ts`,
  code: `import { vi } from 'vitest';\nvi.${method}('@daoyuan/catalog/applause/domain/character-registry.json');\n`,
}));

const fixtures: LintFixture[] = [
  {
    name: 'owning app Proxy integration test',
    file: 'apps/wiki/tooling/platform/locale-fixture.test.ts',
    code: "import { proxy } from '@/proxy';\nvoid proxy;\n",
  },
  {
    name: 'external test Proxy import',
    file: 'tooling/verification/tests/fixtures/proxy-consumer.test.ts',
    code: "import { proxy } from '@/proxy';\nvoid proxy;\n",
  },
  {
    name: 'production Proxy import',
    file: 'apps/wiki/src/modules/catalog/applause/client/display.ts',
    code: "import { proxy } from '@/proxy';\nvoid proxy;\n",
  },
  {
    name: 'external test deep import',
    file: 'tooling/verification/tests/fixtures/external-consumer.test.ts',
    code: "import registry from '@daoyuan/catalog/applause/domain/character-registry.json';\nvoid registry;\n",
  },
  {
    name: 'external test private import',
    file: 'tooling/verification/tests/fixtures/external-private.test.ts',
    code: "import { quotaScript } from '@/modules/catalog/applause/server/redis/scripts/quota';\nvoid quotaScript;\n",
  },
  {
    name: 'external test app import',
    file: 'tooling/verification/tests/fixtures/external-app.test.ts',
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
    file: 'tooling/verification/tests/fixtures/public-consumer.test.ts',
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
    code: "import type { ImageAssetManifest } from '../images/image-manifest';\nvoid (null as unknown as ImageAssetManifest);\n",
  },
  {
    name: 'external unowned package import',
    file: 'tooling/verification/tests/fixtures/unowned-package.test.ts',
    code: "import type { ImageAssetManifest } from '@daoyuan/catalog-data/src/images/image-manifest';\nvoid (null as unknown as ImageAssetManifest);\n",
  },
  {
    name: 'exact Catalog Data build entry',
    file: 'tooling/verification/tests/fixtures/catalog-data-paths.test.ts',
    code: "import { catalogDataPath } from '@daoyuan/catalog-data/paths';\nvoid catalogDataPath;\n",
  },
  {
    name: 'exact public entry from e2e',
    // Type-aware fixture paths must already belong to the active TS project.
    file: 'e2e/applause-quota.spec.ts',
    code: "import { getBeijingPeriods } from '@daoyuan/catalog/applause/domain';\nvoid getBeijingPeriods;\n",
  },
  {
    name: 'exact public entry from app-owned e2e',
    file: 'apps/wiki/e2e/public-consumer.spec.ts',
    code: "import { getBeijingPeriods } from '@daoyuan/catalog/applause/domain';\nvoid getBeijingPeriods;\n",
  },
  {
    name: 'exact public entry from a Vitest loader',
    file: 'tooling/verification/tests/fixtures/public-mock.test.ts',
    code: "import { vi } from 'vitest';\nvi.mock('@daoyuan/catalog/applause/domain');\n",
  },
  {
    name: 'design-system entry new to a Workshop UI module',
    file: 'apps/workshop/src/modules/registry/ui/PackageTags.tsx',
    code: "import { DiagnosticsDisclosure } from '@daoyuan/ui/diagnostics';\nvoid DiagnosticsDisclosure;\n",
  },
  {
    name: 'i18n entry new to a Workshop UI module',
    file: 'apps/workshop/src/modules/registry/ui/PackageTags.tsx',
    code: "import { localizedPathname } from '@daoyuan/i18n/routing';\nvoid localizedPathname;\n",
  },
  {
    name: 'design-system import from a package without an edge',
    file: 'packages/monitoring/src/browser-sentry.ts',
    code: "import { Button } from '@daoyuan/ui/button';\nvoid Button;\n",
  },
  {
    name: 'i18n import from a package without an edge',
    file: 'packages/ui/src/components/state-panel.tsx',
    code: "import { useI18n } from '@daoyuan/i18n/react';\nvoid useI18n;\n",
  },
  {
    name: 'unregistered cross-module import inside an app',
    file: 'apps/workshop/src/modules/registry/ui/PackageTags.tsx',
    code: "import { ReviewPage } from '@/modules/review/ui/review-page';\nvoid ReviewPage;\n",
  },
  {
    name: 'additional Workshop Registry public entry',
    file: 'apps/workshop/src/app/workshop/_lib/request-identity-runtime.ts',
    code: "import { createWorkshopRegistryAvailabilityGovernanceProducer } from '@/modules/registry/server/governance';\nvoid createWorkshopRegistryAvailabilityGovernanceProducer;\n",
  },
];

const rejectedFixtures = new Set([
  'external test Proxy import',
  'production Proxy import',
  'external test deep import',
  'external test private import',
  'external test app import',
  'production deep import',
  'external unowned package import',
  'unregistered cross-module import inside an app',
  'design-system import from a package without an edge',
  'i18n import from a package without an edge',
  ...vitestDeepImportFixtures.map(({ name }) => name),
]);

type LintDiagnostic = { ruleId: string; severity: number };

describe('ESLint module boundary integration', () => {
  const results = runLintFixtures(fixtures);

  it.each([...rejectedFixtures])('rejects %s', (name) => {
    expect(results.get(name)).toEqual([{
      ruleId: 'daoyuan-boundaries/path-imports',
      severity: 2,
    }]);
  });

  it.each(fixtures.filter(({ name }) => !rejectedFixtures.has(name)))(
    'allows $name',
    ({ name }) => {
      expect(results.get(name)).toEqual([]);
    },
  );
});

function runLintFixtures(cases: readonly LintFixture[]): Map<string, LintDiagnostic[]> {
  const runner = `
    import { ESLint } from 'eslint';
    const eslint = new ESLint({ cwd: process.cwd() });
    const fixtures = JSON.parse(process.env.DAOYUAN_ESLINT_FIXTURES ?? '[]');
    const output = [];
    for (const fixture of fixtures) {
      const results = await eslint.lintText(fixture.code, { filePath: fixture.file });
      const messages = results.flatMap((result) => result.messages);
      if (messages.some((message) => message.fatal || message.ruleId === null)) {
        throw new Error('Lint fixture could not be analyzed: ' + fixture.name);
      }
      output.push({
        name: fixture.name,
        messages: messages
          .filter((message) => message.ruleId === 'daoyuan-boundaries/path-imports')
          .map(({ ruleId, severity }) => ({ ruleId, severity })),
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
  const parsed = JSON.parse(result.stdout) as Array<{ name: string; messages: LintDiagnostic[] }>;
  return new Map(parsed.map(({ name, messages }) => [name, messages]));
}
