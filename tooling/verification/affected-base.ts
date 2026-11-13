import { mergeBase, trunk } from './change-surface/git.ts';

// Prints the commit `pnpm check:affected` compares the working tree with: the
// merge base of HEAD and the trunk. pnpm runs it from the repository root.
const repository = { root: process.cwd() };

try {
  process.stdout.write(`${mergeBase(repository, trunk(repository), 'HEAD')}\n`);
} catch (error) {
  process.stderr.write(`check:affected: ${error instanceof Error ? error.message : String(error)}\n`);
  process.exitCode = 1;
}
