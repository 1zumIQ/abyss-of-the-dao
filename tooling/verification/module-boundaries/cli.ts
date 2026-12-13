import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { moduleBoundaryConfig, moduleBoundarySourceRoots } from './config';
import { buildImportGraph } from '@daoyuan/build-analysis/import-graph';
import { computeEffectFreeFiles, syncEffectFreeFiles } from './effect-free';
import { evaluateModuleBoundaries } from './rules';

const monorepoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');

export function validateModuleBoundaries(projectRoot = monorepoRoot, { writeEffectFree = false } = {}): number {
  const buildGraph = (sourceRoots: readonly string[]) => buildImportGraph({
    projectRoot: path.resolve(projectRoot),
    tsconfigPath: 'tsconfig.json',
    sourceRoots,
  });
  const production = buildGraph(moduleBoundarySourceRoots.production);
  const report = evaluateModuleBoundaries(
    production,
    moduleBoundaryConfig,
    buildGraph(moduleBoundarySourceRoots.tooling),
  );
  // The Effect lint rules read which files are Effect-free from this list.
  const effectFreeCurrent = syncEffectFreeFiles(computeEffectFreeFiles(production, moduleBoundaryConfig), writeEffectFree);
  if (!effectFreeCurrent) {
    console.error('The Effect-free file list no longer matches the entry closures that forbid `effect`. Run `pnpm validate:module-boundaries --write-effect-free` and commit tooling/verification/module-boundaries/effect-free-files.json.');
  }

  if (report.issues.length === 0) {
    console.log(`Module boundaries passed for ${report.sourceFileCount} production sources.`);
    return effectFreeCurrent ? 0 : 1;
  }

  console.error(`Module boundary validation failed with ${report.issues.length} issue(s):`);
  for (const issue of report.issues) {
    const edge = issue.from
      ? ` ${issue.from}${issue.to ? ` -> ${issue.to}` : ''}`
      : '';
    console.error(`- [${issue.rule}]${edge}: ${issue.message}`);
  }
  return 1;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exitCode = validateModuleBoundaries(monorepoRoot, { writeEffectFree: process.argv.includes('--write-effect-free') });
}
