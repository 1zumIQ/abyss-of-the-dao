import { writeFileSync } from 'node:fs';
import path from 'node:path';
import {
  analyzeWorkspace,
  formatJson,
  groupedWorkspaces,
  listSuites,
  readTransitInputs,
  writeGroups,
} from './plan.ts';

/**
 * `pnpm check:ci groups`: rewrites each grouped workspace's `test:unit:<name>`
 * Turbo tasks and scripts from what its groups load, and returns the exit
 * status. Run it after changing a group or what its suites import;
 * Verification fails until the written tasks match.
 */
export function writeTestGroups(repository: string): number {
  const transit = readTransitInputs(repository);
  let failed = false;
  for (const workspace of groupedWorkspaces) {
    const analysis = analyzeWorkspace(repository, workspace, listSuites(repository, workspace));
    const { turbo, manifest, problems } = writeGroups(repository, analysis, transit);
    for (const problem of problems) process.stderr.write(`${problem}\n`);
    if (problems.length > 0) {
      failed = true;
      continue;
    }
    writeFileSync(path.join(repository, workspace, 'turbo.json'), formatJson(turbo));
    writeFileSync(path.join(repository, workspace, 'package.json'), formatJson(manifest));
    for (const [name, suites] of analysis.groups) process.stdout.write(`${workspace} unit:${name}: ${suites.length} suites\n`);
  }
  return failed ? 1 : 0;
}
