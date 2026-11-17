import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { moduleBoundaryConfig } from './config';
import { buildImportGraph } from '@daoyuan/build-analysis/import-graph';
import { evaluateModuleBoundaries } from './rules';

const monorepoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');

export const moduleBoundaryProductionSourceRoots = [
  'apps/check-ip/src',
  'apps/notification-worker/src',
  'packages/ip-badge/src',
  'packages/database/src',
  'packages/database/tooling',
  'packages/workshop-observability/src',
  'packages/wiki-observability/src',
  'packages/http/src',
  'packages/cache/src',
  'packages/crypto/src',
  'packages/modal/src',
  'packages/workshop-client/src',
  'packages/workshop-governance/src',
  'packages/blob/src',
  'packages/assets/src',
  'packages/validation/src',
  'packages/agent-runtime/src',
  'packages/wiki-authoring/src',
  'packages/registry/src',
  'packages/review/src',
  'packages/script-review/src',
  'apps/wiki/src',
  'apps/workshop/src',
  'apps/scripts/src',
  'packages/applause/src',
  'packages/redis/src',
  'packages/previewer/generated',
  'packages/previewer/src',
  'packages/publication/src',
  'packages/editor/src',
  'packages/publishing/src',
  'packages/sharing/src',
  'packages/content/src',
  'packages/domain/src',
  'packages/rules/src',
  'packages/data/src',
  'packages/data/generated',
  'packages/card-data/src',
  'packages/tavern-runtime/src',
  'packages/terms-widget/src',
  'packages/character-creator/src',
  'packages/auth/src',
  'packages/monitoring/src',
  'packages/notifications/src',
  'packages/cloudflare-waf/src',
  'tooling/app-manifest/src',
  'tooling/build-analysis/src',
  'tooling/cli/src',
  'tooling/daoyuan-ops-cli/src',
  'tooling/response-store/src',
  'tooling/workers-builds/src',
  'packages/schema/src',
  'packages/i18n/src',
  'packages/rule-engine/src',
  'packages/search/src',
  'packages/webmcp/src',
  'packages/ui/src',
  'packages/config/testing',
] as const;

export const moduleBoundaryToolingSourceRoots = [
  'apps/check-ip/tooling',
  'apps/notification-worker/tooling',
  'apps/scripts/tooling',
  'apps/wiki/tooling',
  'apps/workshop/tooling',
] as const;

export function validateModuleBoundaries(projectRoot = monorepoRoot): number {
  const buildGraph = (sourceRoots: readonly string[]) => buildImportGraph({
    projectRoot: path.resolve(projectRoot),
    tsconfigPath: 'tsconfig.json',
    sourceRoots,
  });
  const report = evaluateModuleBoundaries(
    buildGraph(moduleBoundaryProductionSourceRoots),
    moduleBoundaryConfig,
    buildGraph(moduleBoundaryToolingSourceRoots),
  );

  if (report.issues.length === 0) {
    console.log(`Module boundaries passed for ${report.sourceFileCount} production sources.`);
    return 0;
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
  process.exitCode = validateModuleBoundaries();
}
