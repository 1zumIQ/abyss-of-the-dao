import { defineOperationContract, switchFlag } from '@daoyuan/cli/operation';
import { targetSchema } from '@daoyuan/cli/target';
import { z } from 'zod';

import { implementedBy } from '../owners';

/** Character Creator operations; contracts only, so `--help` loads no Vite build graph. */
export const creatorBuildContract = defineOperationContract({
  id: 'scripts.creator.build',
  summary: 'Build the Character Creator Regex artifact bound to the target Workshop origin (local only)',
  input: z.strictObject({
    target: targetSchema,
    outDir: z.string().min(1).optional()
      .describe('Output directory, relative to the repository root (default: the run directory)'),
    skipDebug: switchFlag('Skip the local debug.html demo and its runtimes'),
  }),
  mutating: false,
  runtime: implementedBy('scripts', ['creator', 'build']),
  timeoutMs: 300_000,
});
