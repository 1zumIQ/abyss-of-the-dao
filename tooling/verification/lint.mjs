import { spawnSync } from 'node:child_process';
import { delimiter, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

import { checkBaselineEntries } from './lint-baseline/baseline.mjs';
import { withOxlintConfig } from './lint-config/oxlint.mjs';

// Keep each workspace's existing targets and warning threshold for both engines.
const args = process.argv.slice(2);
const repoRoot = fileURLToPath(new URL('../../', import.meta.url));
// Oxlint rejects parent-relative targets such as E2E's ../playwright.config.ts.
// Describe Oxlint's value-taking options so their values stay untouched.
// Other flags pass through; the engines still own option validation.
const { tokens } = parseArgs({
  args,
  allowPositionals: true,
  strict: false,
  tokens: true,
  options: {
    config: { type: 'string', short: 'c' },
    tsconfig: { type: 'string' },
    allow: { type: 'string', short: 'A' },
    warn: { type: 'string', short: 'W' },
    deny: { type: 'string', short: 'D' },
    'ignore-path': { type: 'string' },
    'ignore-pattern': { type: 'string' },
    'max-warnings': { type: 'string' },
    format: { type: 'string', short: 'f' },
    debug: { type: 'string' },
    threads: { type: 'string' },
    'report-unused-disable-directives-severity': { type: 'string' },
  },
});
const nativeArgs = [...args];
if (process.env.DAOYUAN_STATIC_WORKERS && !tokens.some((token) => token.kind === 'option' && token.name === 'threads')) {
  nativeArgs.push(`--threads=${process.env.DAOYUAN_STATIC_WORKERS}`);
}
const positionals = [];
for (const token of tokens) {
  if (token.kind !== 'positional') continue;
  nativeArgs[token.index] = resolve(token.value);
  positionals.push(resolve(token.value));
}
// ESLint lets callers override the workspace's --max-warnings=0 default.
// Oxlint rejects repetitions, so send only the final threshold to that engine.
const warningOptions = tokens.filter((token) => token.kind === 'option' && token.name === 'max-warnings');
for (const token of warningOptions.slice(0, -1).reverse()) {
  nativeArgs.splice(token.index, token.inlineValue ? 1 : 2);
}
const fromStdin = tokens.some((token) => token.kind === 'option' && token.name === 'stdin');
// No rule visits a baselined file that is gone or no longer linted, so check those entries here.
if (!fromStdin) {
  const stale = checkBaselineEntries(process.cwd(), tokens
    .filter((token) => token.kind === 'positional')
    .map((token) => token.value));
  for (const problem of stale) console.error(problem);
  if (stale.length > 0) process.exit(1);
}
const env = {
  ...process.env,
  PATH: `${fileURLToPath(new URL('./node_modules/.bin/', import.meta.url))}${delimiter}${process.env.PATH}`,
};
function run(command, options, commandEnv) {
  const result = spawnSync(command, options, { stdio: 'inherit', env: commandEnv });
  if (result.error) throw result.error;
  return result.status ?? 1;
}
// Oxlint loads the root configuration plus the overrides of the workspaces it
// lints: those owning the targets, which is the workspace itself for every
// lint task, so the configuration read is the one its Turbo inputs hash.
const lintedPaths = (positionals.length > 0 ? positionals : [process.cwd()])
  .map((target) => relative(repoRoot, target).split(sep).join('/'));
const nativeStatus = withOxlintConfig({ paths: lintedPaths }, (config) => run('oxlint', ['--config', config, '--no-ignore', ...nativeArgs], env));
if (nativeStatus !== 0) process.exit(nativeStatus);
const residualStatus = run('eslint', args, {
  ...env,
  // The optimization reads imports from disk; editors retain eager type services.
  DAOYUAN_LINT_DISK_FILES: String(!fromStdin),
});
if (residualStatus !== 0) process.exit(residualStatus);
