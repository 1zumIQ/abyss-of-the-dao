import type { SourceArea } from '../module-boundaries/import-policy.ts';
import { classifyFile, type ChangedFile } from './classify.ts';
import {
  invalidationOf,
  ownerOf,
  transitiveDependentCounts,
  type WorkspaceGraph,
} from './invalidation.ts';
import { formatNumber, plural } from './report.ts';

/** A merged pull request: the files its branch changed since its merge base. */
export type MergedChange = {
  sha: string;
  subject: string;
  files: readonly ChangedFile[];
};

const metrics = [
  'files',
  'workspaces',
  'productionWorkspaces',
  'productionAreas',
  'registrationFiles',
  'invalidated',
  'weighted',
] as const;

type Metric = typeof metrics[number];

type Distribution = { median: number; p75: number; p90: number };

type WorkspaceCost = {
  workspace: string;
  /** Pull requests that change one of the workspace's `transit` inputs. */
  edits: number;
  dependents: number;
  /** `edits` × `dependents`. */
  product: number;
};

type ReplaySummary = {
  pullRequests: number;
  workspaceCount: number;
  /** Per pull request; each percentile is the value at rank ⌊n·q⌋ of the sorted values. */
  distributions: Readonly<Record<Metric, Distribution>>;
  /** Pull requests with production files in three or more workspaces. */
  multiWorkspace: number;
  /** Pull requests that edit a registration file. */
  registering: number;
  /** Pull requests that invalidate at least `threshold` workspaces. */
  wide: Readonly<{ threshold: number; pullRequests: number }>;
  totals: Readonly<{ invalidated: number; weighted: number }>;
  /** Every workspace, largest product first. */
  costs: readonly WorkspaceCost[];
};

/**
 * Replays merged changes against one workspace graph. A wide change
 * invalidates at least half of the workspaces; a comparison passes the
 * baseline's threshold so that adding a workspace does not move it.
 */
export function summarizeReplay(
  changes: readonly MergedChange[],
  graph: WorkspaceGraph,
  areas: readonly SourceArea[],
  { wideThreshold = Math.ceil(graph.workspaces.length / 2) }: { wideThreshold?: number } = {},
): ReplaySummary {
  const values = Object.fromEntries(metrics.map((metric) => [metric, [] as number[]])) as Record<Metric, number[]>;
  const edits = new Map<string, number>();
  let wide = 0;
  for (const change of changes) {
    const invalidation = invalidationOf(graph, change.files);
    const classified = change.files.map((file) => classifyFile(file, areas));
    const production = classified.filter(({ category }) => category === 'production');
    values.files.push(change.files.length);
    values.workspaces.push(invalidation.changed.length);
    values.productionWorkspaces.push(new Set(production.flatMap((file) => ownerOf(graph, file.path) ?? [])).size);
    values.productionAreas.push(new Set(production.map(({ area }) => area)).size);
    values.registrationFiles.push(classified.filter(({ category }) => category === 'registration').length);
    values.invalidated.push(invalidation.invalidated.length);
    values.weighted.push(invalidation.weight);
    if (invalidation.invalidated.length >= wideThreshold) wide += 1;
    for (const workspace of invalidation.transitChanged) edits.set(workspace, (edits.get(workspace) ?? 0) + 1);
  }
  const costs = [...transitiveDependentCounts(graph)]
    .map(([workspace, dependents]) => {
      const edited = edits.get(workspace) ?? 0;
      return { workspace, edits: edited, dependents, product: edited * dependents };
    })
    .sort((left, right) => right.product - left.product || left.workspace.localeCompare(right.workspace));
  return {
    pullRequests: changes.length,
    workspaceCount: graph.workspaces.length,
    distributions: Object.fromEntries(metrics.map((metric) => [metric, distribution(values[metric])])) as Record<Metric, Distribution>,
    multiWorkspace: values.productionWorkspaces.filter((count) => count >= 3).length,
    registering: values.registrationFiles.filter((count) => count > 0).length,
    wide: { threshold: wideThreshold, pullRequests: wide },
    totals: { invalidated: sum(values.invalidated), weighted: sum(values.weighted) },
    costs,
  };
}

function distribution(values: readonly number[]): Distribution {
  const sorted = [...values].sort((left, right) => left - right);
  const at = (quantile: number) => sorted[Math.floor(sorted.length * quantile)] ?? 0;
  return { median: at(0.5), p75: at(0.75), p90: at(0.9) };
}

function sum(values: readonly number[]): number {
  return values.reduce((total, value) => total + value, 0);
}

/** One replay and the graph it used, such as "the graph at HEAD". */
type ReplayRun = {
  graph: string;
  summary: ReplaySummary;
};

const metricLabels: Record<Metric, string> = {
  files: 'Files',
  workspaces: 'Workspaces touched',
  productionWorkspaces: 'Production workspaces',
  productionAreas: 'Production areas',
  registrationFiles: 'Registration files',
  invalidated: 'Workspaces invalidated',
  weighted: 'Test-weighted invalidation',
};

/**
 * Renders a replay. With a baseline, every value reads `before → after`
 * where the two differ, and totals carry their change.
 */
export function renderReplay(
  title: string,
  run: ReplayRun,
  { top, baseline }: { top: number; baseline?: ReplayRun },
): string {
  const after = run.summary;
  const before = baseline?.summary ?? after;
  const cell = (pick: (summary: ReplaySummary) => number) => change(pick(before), pick(after));
  const lines = [
    `## Change replay: ${title}`,
    '',
    `${plural(after.pullRequests, 'merged pull request')}, each replayed as the diff from its merge base to its second parent. `
      + (baseline
        ? `Before: ${baseline.graph} (${plural(before.workspaceCount, 'workspace')}). `
          + `After: ${run.graph} (${plural(after.workspaceCount, 'workspace')}). Values read before → after where they differ.`
        : `Graph: ${run.graph} (${plural(after.workspaceCount, 'workspace')}).`),
    '',
    '| Per pull request | Median | p75 | p90 |',
    '| --- | ---: | ---: | ---: |',
    ...metrics.map((metric) => {
      const label = metric === 'invalidated'
        ? `${metricLabels[metric]} (of ${cell(({ workspaceCount }) => workspaceCount)})`
        : metricLabels[metric];
      const value = (quantile: keyof Distribution) => cell(({ distributions }) => distributions[metric][quantile]);
      return `| ${label} | ${value('median')} | ${value('p75')} | ${value('p90')} |`;
    }),
    '',
    `- Pull requests with production files in three or more workspaces: ${cell(({ multiWorkspace }) => multiWorkspace)}; `
      + `that edit a registration file: ${cell(({ registering }) => registering)}.`,
    `- Pull requests that invalidate at least ${formatNumber(after.wide.threshold)} workspaces (half of ${formatNumber(before.workspaceCount)}): `
      + `${cell(({ wide }) => wide.pullRequests)} of ${formatNumber(after.pullRequests)}${delta(before.wide.pullRequests, after.wide.pullRequests)}.`,
    `- Invalidations in total: ${cell(({ totals }) => totals.invalidated)} workspaces${delta(before.totals.invalidated, after.totals.invalidated)}, `
      + `${cell(({ totals }) => totals.weighted)} test-weighted${delta(before.totals.weighted, after.totals.weighted)}.`,
    '',
    '### Invalidation cost by workspace',
    '',
    'Pull requests that change the workspace\'s `transit` inputs × its transitive dependents.',
    '',
    '| Workspace | Transit edits in PRs | Transitive dependents | Product |',
    '| --- | ---: | ---: | ---: |',
    ...costRows(before, after, top),
    '',
  ];
  return lines.join('\n');
}

/** The largest costs in either graph, so a cost an edit removes stays visible. */
function costRows(before: ReplaySummary, after: ReplaySummary, top: number): string[] {
  const empty = { edits: 0, dependents: 0, product: 0 };
  const beforeCosts = new Map(before.costs.map((cost) => [cost.workspace, cost]));
  const afterCosts = new Map(after.costs.map((cost) => [cost.workspace, cost]));
  const rows = [...new Set([...beforeCosts.keys(), ...afterCosts.keys()])].map((workspace) => ({
    workspace,
    old: beforeCosts.get(workspace) ?? empty,
    next: afterCosts.get(workspace) ?? empty,
  }));
  const largest = ({ old, next }: typeof rows[number]) => Math.max(old.product, next.product);
  return rows
    .filter((row) => largest(row) > 0)
    .sort((left, right) => largest(right) - largest(left)
      || right.next.product - left.next.product
      || left.workspace.localeCompare(right.workspace))
    .slice(0, top)
    .map(({ workspace, old, next }) => (
      `| \`${workspace}\` | ${change(old.edits, next.edits)} | ${change(old.dependents, next.dependents)} | ${change(old.product, next.product)} |`
    ));
}

function change(before: number, after: number): string {
  return before === after ? formatNumber(after) : `${formatNumber(before)} → ${formatNumber(after)}`;
}

function delta(before: number, after: number): string {
  if (before === after) return '';
  const difference = after - before;
  const sign = difference > 0 ? '+' : '−';
  const percent = before === 0 ? '' : `, ${sign}${(Math.abs(difference) / before * 100).toFixed(1)}%`;
  return ` (${sign}${formatNumber(Math.abs(difference))}${percent})`;
}
