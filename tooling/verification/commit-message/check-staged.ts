import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const source = /\.[cm]?[jt]sx?$/u;

/** One Oxlint process for the entire change. Unix diagnostics omit source excerpts. */
export function lintSources(paths: readonly string[], cwd = process.cwd()): number {
  const files = paths.filter((file) => source.test(file)).map((file) => `./${file}`);
  if (!files.length) return 0;
  const result = spawnSync('oxlint', [
    '--config', '.oxlintrc.json', '--no-ignore', '--max-warnings=0', '--format=unix', '--no-error-on-unmatched-pattern', ...files,
  ], {
    cwd,
    stdio: 'inherit',
    env: { ...process.env, PATH: `${resolve('tooling/verification/node_modules/.bin')}${delimiter}${process.env.PATH}` },
  });
  if (result.error) throw result.error;
  return result.status ?? 1;
}

function checkStaged(): number {
  const changes = execFileSync('git', [
    'diff', '--cached', '--no-renames', '--raw', '-z', '--diff-filter=AMT',
  ], { encoding: 'utf8' }).split('\0');
  const paths: string[] = [];
  for (let index = 0; index < changes.length - 1; index += 2) {
    // Only regular blobs. A staged symlink may point outside the checkout.
    if (changes[index].split(' ')[1].startsWith('100')) paths.push(changes[index + 1]);
  }
  if (!paths.length) return 0;
  if (paths.some((file) => /(^|\/)\.(env(\..*)?|dev\.vars.*)$/u.test(file) && !file.endsWith('.example'))) {
    console.error('Remove local environment files from the index before committing.');
    return 1;
  }
  const secrets = spawnSync('git', [
    '--literal-pathspecs', 'grep', '--cached', '-IlE',
    '(^-----BEGIN ([A-Z0-9 ]+ )?PRIVATE KEY-----|gh[pousr]_[a-zA-Z0-9]{36}|github_pat_[a-zA-Z0-9_]{82})',
    '--', ...paths,
  ], { stdio: 'inherit' });
  if (secrets.status !== 1) {
    console.error('Could not clear staged files for private keys or GitHub credentials.');
    return 1;
  }
  const whitespace = spawnSync('git', ['diff', '--cached', '--check', '--no-color'], { encoding: 'utf8' });
  if (whitespace.status !== 0) {
    console.error(whitespace.stdout.split('\n').filter((line) => !line.startsWith('+')).join('\n'));
    return 1;
  }
  const files = paths.filter((file) => source.test(file));
  if (!files.length) return 0;
  const diff = spawnSync('git', ['--literal-pathspecs', 'diff', '--quiet', '--', ...files]);
  if (diff.status === 0) return lintSources(files);
  if (diff.status !== 1) return 1;

  // Oxlint reads paths from disk. For partial stages use a private index
  // snapshot with the same relative rule globs, leaving the worktree intact.
  const snapshot = mkdtempSync(join(tmpdir(), 'daoyuan-staged-'));
  try {
    execFileSync('git', ['checkout-index', `--prefix=${snapshot}/`, '--', ...files]);
    const config = JSON.parse(readFileSync('.oxlintrc.json', 'utf8')) as { jsPlugins: { specifier: string }[] };
    for (const plugin of config.jsPlugins) plugin.specifier = resolve(plugin.specifier);
    writeFileSync(join(snapshot, '.oxlintrc.json'), JSON.stringify(config));
    return lintSources(files, snapshot);
  } finally {
    rmSync(snapshot, { recursive: true, force: true });
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exitCode = checkStaged();
}
