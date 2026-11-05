import { fileURLToPath } from 'node:url';

import { ESLint } from 'eslint';
import { expect, it } from 'vitest';

const projectRoot = fileURLToPath(new URL('../../../', import.meta.url));

it('preserves the Wiki Cloudflare project when general typed boundary rules apply', async () => {
  const eslint = new ESLint({ cwd: projectRoot });
  const config = await eslint.calculateConfigForFile(`${projectRoot}apps/wiki/src/app/cloudflare-worker.ts`);
  expect(config.languageOptions.parserOptions.projectService).toBe(false);
  expect(config.languageOptions.parserOptions.project).toEqual(['./apps/wiki/tsconfig.cloudflare.json']);
});
