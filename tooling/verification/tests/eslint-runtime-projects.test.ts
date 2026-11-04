import { fileURLToPath } from 'node:url';

import { ESLint } from 'eslint';
import { expect, it } from 'vitest';

const projectRoot = fileURLToPath(new URL('../../../', import.meta.url));

it('preserves the Wiki Cloudflare project when general typed boundary rules apply', async () => {
  const eslint = new ESLint({ cwd: projectRoot });
  for (const path of [
    'apps/wiki/src/app/cloudflare-worker.ts',
    'apps/wiki/src/platform/providers/cloudflare/notifications/actors.ts',
  ]) {
    const config = await eslint.calculateConfigForFile(`${projectRoot}${path}`);
    expect(config.languageOptions.parserOptions.projectService).toBe(false);
    expect(config.languageOptions.parserOptions.project).toEqual(['./apps/wiki/tsconfig.cloudflare.json']);
  }
});
