import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import {
  lstatSync,
  readFileSync,
  readlinkSync,
} from 'node:fs';
import { resolve } from 'node:path';

import { WORKSHOP_UNIT_GIT_PATHS } from './affected-unit-contract';

const comparisonCommit = process.argv[2];

if (!comparisonCommit) {
  throw new Error('Expected the resolved affected comparison commit.');
}

const repositoryRoot = execFileSync(
  'git',
  ['rev-parse', '--show-toplevel'],
  { encoding: 'utf8' },
).trim();
const gitPathspecs = WORKSHOP_UNIT_GIT_PATHS.map(
  (pathname) => `:(top)${pathname}`,
);
const fingerprint = createHash('sha256');

function gitOutput(args: string[]): Buffer {
  return execFileSync('git', args, {
    cwd: repositoryRoot,
    encoding: 'buffer',
    maxBuffer: 256 * 1024 * 1024,
  });
}

function addRecord(label: string, value: Buffer | string): void {
  const bytes = typeof value === 'string' ? Buffer.from(value) : value;
  fingerprint.update(`${label}\0${bytes.byteLength}\0`);
  fingerprint.update(bytes);
}

addRecord('comparison-commit', comparisonCommit);
addRecord(
  'committed',
  gitOutput([
    'diff',
    '--binary',
    '--no-ext-diff',
    `${comparisonCommit}...HEAD`,
    '--',
    ...gitPathspecs,
  ]),
);
addRecord(
  'staged',
  gitOutput([
    'diff',
    '--cached',
    '--binary',
    '--no-ext-diff',
    '--',
    ...gitPathspecs,
  ]),
);
addRecord(
  'unstaged',
  gitOutput(['diff', '--binary', '--no-ext-diff', '--', ...gitPathspecs]),
);

const untrackedPaths = gitOutput([
  'ls-files',
  '--others',
  '--exclude-standard',
  '-z',
  '--',
  ...gitPathspecs,
])
  .toString('utf8')
  .split('\0')
  .filter(Boolean)
  .sort();

for (const pathname of untrackedPaths) {
  const absolutePath = resolve(repositoryRoot, pathname);
  const stat = lstatSync(absolutePath);
  addRecord('untracked-path', pathname);
  addRecord('untracked-mode', stat.mode.toString(8));
  addRecord(
    'untracked-content',
    stat.isSymbolicLink() ? readlinkSync(absolutePath) : readFileSync(absolutePath),
  );
}

process.stdout.write(fingerprint.digest('hex'));
