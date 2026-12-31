import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

import { transform } from 'oxc-transform-react';
import { expect, it } from 'vitest';

// The production build drops memoization from a component the compiler refuses, without failing. The workbench then
// redraws whole on every keystroke and session update.
it.each([
  'ConfigurationWorkbench.tsx',
  'configuration/ConfigurationItemDetail.tsx',
  'configuration/ConfigurationCoreFrame.tsx',
  '../../workshop/panel/ConfigurationPageWorkbench.tsx',
])('React Compiler accepts every component of %s', async (relative) => {
  const file = fileURLToPath(new URL(relative, import.meta.url));
  const { errors } = await transform(file, await readFile(file, 'utf8'), {
    reactCompiler: { panicThreshold: 'all_errors' },
  });
  expect(errors.map(({ message }) => message)).toEqual([]);
});
