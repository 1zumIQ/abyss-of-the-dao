import { execFileSync } from 'node:child_process';

import { fingerprintAffectedUnitState } from './state';

const comparisonCommit = process.argv[2];

if (!comparisonCommit) {
  throw new Error('Expected the resolved affected comparison commit.');
}

const repositoryRoot = execFileSync(
  'git',
  ['rev-parse', '--show-toplevel'],
  { encoding: 'utf8' },
).trim();
process.stdout.write(fingerprintAffectedUnitState({
  comparisonCommit,
  repositoryRoot,
}));
