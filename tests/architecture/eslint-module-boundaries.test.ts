import { spawnSync } from 'node:child_process';

type LintFixture = {
  name: string;
  file: string;
  code: string;
};

const fixtures: LintFixture[] = [
  {
    name: 'external test deep import',
    file: 'tests/fixtures/external-consumer.test.ts',
    code: "import { getBeijingPeriods } from '@/modules/catalog/applause/domain/periods';\nvoid getBeijingPeriods;\n",
  },
  {
    name: 'external test private import',
    file: 'tests/fixtures/external-private.test.ts',
    code: "import { quotaScript } from '@/modules/catalog/applause/server/redis/scripts/quota';\nvoid quotaScript;\n",
  },
  {
    name: 'external test app import',
    file: 'tests/fixtures/external-app.test.ts',
    code: "import { AuthClientComposition } from '@/app/composition/AuthClientComposition';\nvoid AuthClientComposition;\n",
  },
  {
    name: 'production deep import',
    file: 'src/modules/catalog/applause/client/fixture.ts',
    code: "import { getBeijingPeriods } from '../domain/periods';\nvoid getBeijingPeriods;\n",
  },
  {
    name: 'e2e test-support import',
    file: 'e2e/external-support.spec.ts',
    code: "import { stubEnv } from '#test/environment';\nvoid stubEnv;\n",
  },
  {
    name: 'Jest loader deep import',
    file: 'tests/fixtures/deep-mock.test.ts',
    code: "jest.mock('@/modules/catalog/applause/domain/periods');\n",
  },
  {
    name: 'exact public entry from an external test',
    file: 'tests/fixtures/public-consumer.test.ts',
    code: "import { getBeijingPeriods } from '@/modules/catalog/applause/domain';\nvoid getBeijingPeriods;\n",
  },
  {
    name: 'same-module implementation from a colocated test',
    file: 'src/modules/catalog/applause/ui/fixture.test.ts',
    code: "import { getBeijingPeriods } from '../domain/periods';\nvoid getBeijingPeriods;\n",
  },
  {
    name: 'app composition from an app integration test',
    file: 'src/app/testing/integration/fixture.test.ts',
    code: "import { AuthClientComposition } from '@/app/composition/AuthClientComposition';\nimport { getBeijingPeriods } from '@/modules/catalog/applause/domain';\nvoid AuthClientComposition;\nvoid getBeijingPeriods;\n",
  },
  {
    name: 'registered test environment support',
    file: 'tests/fixtures/environment.test.ts',
    code: "import { stubEnv } from '#test/environment';\nvoid stubEnv;\n",
  },
  {
    name: 'exact public entry from e2e',
    file: 'e2e/public-consumer.spec.ts',
    code: "import { getBeijingPeriods } from '@/modules/catalog/applause/domain';\nvoid getBeijingPeriods;\n",
  },
  {
    name: 'exact public entry from a Jest loader',
    file: 'tests/fixtures/public-mock.test.ts',
    code: "jest.mock('@/modules/catalog/applause/domain');\n",
  },
];

const expectedViolations = new Map([
  ['external test deep import', 'Use the exact public entry @/modules/catalog/applause/domain.'],
  [
    'external test private import',
    'External consumer imports private area catalog.applause.server.redis.scripts.',
  ],
  [
    'external test app import',
    'Only tests and composition code under src/app may import app implementation files.',
  ],
  ['production deep import', 'Use the exact public entry @/modules/catalog/applause/domain.'],
  ['e2e test-support import', 'External consumer imports private area shared.testing.'],
  ['Jest loader deep import', 'Use the exact public entry @/modules/catalog/applause/domain.'],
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
