import { fileURLToPath } from 'node:url';

import { ESLint, Linter } from 'eslint';
import { expect, it } from 'vitest';

const projectRoot = fileURLToPath(new URL('../../../', import.meta.url));

it('preserves the Wiki Cloudflare project when general typed boundary rules apply', async () => {
  const eslint = new ESLint({ cwd: projectRoot });
  const config = await eslint.calculateConfigForFile(`${projectRoot}apps/wiki/src/app/cloudflare-worker.ts`);
  const parserOptions = config?.languageOptions.parserOptions as Readonly<{ projectService?: unknown; project?: unknown }> | undefined;
  expect(parserOptions?.projectService).toBe(false);
  expect(parserOptions?.project).toEqual(['./apps/wiki/tsconfig.cloudflare.json']);
});

it.each([
  'packages/agent-runtime/src/model-access.ts',
  'apps/workshop/src/platform/providers/cloudflare/wiki-generation.ts',
  'apps/wiki/src/platform/providers/cloudflare/wiki-datasets.ts',
])('guards RPC method dispatch in %s', async (file) => {
  const eslint = new ESLint({ cwd: projectRoot });
  const config = await eslint.calculateConfigForFile(projectRoot + file);
  const rule = 'no-restricted-syntax';
  const linter = new Linter();
  const messages = linter.verify([
    'const get = secret.get;',
    'get.call(secret);',
    'secret.get.apply(secret, []);',
    "get['bind'](secret);",
    'const { apply } = input;',
    'const method = methods[apply];',
    'secret.get();',
    'Reflect.apply(get, secret, []);',
  ].join('\n'), { rules: { [rule]: config!.rules![rule]! } });
  expect(messages.map(({ ruleId, line }) => [ruleId, line])).toEqual([[rule, 2], [rule, 3], [rule, 4]]);
});
