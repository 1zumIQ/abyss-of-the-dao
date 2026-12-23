import type { SourceArea } from '../module-boundaries/import-policy.ts';
import {
  classifyFile,
  fileCategories,
  type ChangedFile,
  type ClassifiedFile,
  type FileCategory,
} from './classify.ts';
import { invalidationOf, type Invalidation, type WorkspaceGraph } from './invalidation.ts';

type AreaFiles = {
  area: string;
  workspace: string;
  files: readonly string[];
};

type CommitSurface = {
  sha: string;
  subject: string;
  /** Set for a merge: the commits it brings in that the base does not have. */
  broughtIn?: number;
  files: number;
  productionFiles: number;
  areas: readonly string[];
  workspaces: readonly string[];
};

export type ChangeSurface = {
  files: readonly ClassifiedFile[];
  counts: Readonly<Record<FileCategory, number>>;
  /** Production files grouped by area, largest first. */
  areas: readonly AreaFiles[];
  /** The area with the most production files; null without production files. */
  mainArea: string | null;
  workspaces: readonly string[];
  /** Each commit's own surface, oldest first. */
  commits: readonly CommitSurface[];
  /**
   * Non-merge commits grouped by shared production areas. More than one group
   * means the change bundles work that touches no common area.
   */
  independentGroups: readonly (readonly CommitSurface[])[];
  /** The workspaces whose `transit` closure the change reaches, when a graph is given. */
  invalidation?: Invalidation;
};

export function summarizeChange(
  changedFiles: readonly ChangedFile[],
  areas: readonly SourceArea[],
  {
    commits: commitRecords = [],
    graph,
  }: {
    commits?: readonly (CommitRecord & { broughtIn?: number })[];
    graph?: WorkspaceGraph;
  } = {},
): ChangeSurface {
  const files = changedFiles
    .map((file) => classifyFile(file, areas))
    .sort((left, right) => left.path.localeCompare(right.path));
  const counts = countCategories(files);
  const byArea = new Map<string, { workspace: string; files: string[] }>();
  for (const file of files) {
    if (!file.area) continue;
    const group = byArea.get(file.area) ?? { workspace: file.workspace, files: [] };
    group.files.push(file.path);
    byArea.set(file.area, group);
  }
  const areaFiles = [...byArea]
    .map(([area, group]) => ({ area, ...group }))
    .sort((left, right) => right.files.length - left.files.length
      || left.area.localeCompare(right.area));
  const commits = commitRecords.map((commit) => summarizeCommit(commit, areas));
  return {
    files,
    counts,
    areas: areaFiles,
    mainArea: areaFiles[0]?.area ?? null,
    workspaces: [...new Set(areaFiles.map(({ workspace }) => workspace))].sort(),
    commits,
    independentGroups: groupBySharedArea(commits.filter((commit) => (
      commit.broughtIn === undefined && commit.areas.length > 0
    ))),
    ...(graph ? { invalidation: invalidationOf(graph, changedFiles) } : {}),
  };
}

function summarizeCommit(
  commit: CommitRecord & { broughtIn?: number },
  areas: readonly SourceArea[],
): CommitSurface {
  const classified = commit.files.map((file) => classifyFile(file, areas));
  const production = classified.filter(({ area }) => area !== undefined);
  return {
    sha: commit.sha,
    subject: commit.subject,
    ...(commit.parents.length > 1 ? { broughtIn: commit.broughtIn ?? 0 } : {}),
    files: classified.length,
    productionFiles: production.length,
    areas: [...new Set(production.map(({ area }) => area!))].sort(),
    workspaces: [...new Set(production.map(({ workspace }) => workspace))].sort(),
  };
}

/** Connected components of commits, joined whenever two share an area. */
function groupBySharedArea(commits: readonly CommitSurface[]): CommitSurface[][] {
  const groups: { commits: CommitSurface[]; areas: Set<string> }[] = [];
  for (const commit of commits) {
    const overlapping = groups.filter((group) => commit.areas.some((area) => group.areas.has(area)));
    const merged = {
      commits: [...overlapping.flatMap((group) => group.commits), commit],
      areas: new Set([...overlapping.flatMap((group) => [...group.areas]), ...commit.areas]),
    };
    for (const group of overlapping) groups.splice(groups.indexOf(group), 1);
    groups.push(merged);
  }
  const position = new Map(commits.map((commit, index) => [commit.sha, index]));
  return groups
    .map((group) => [...group.commits].sort((left, right) => position.get(left.sha)! - position.get(right.sha)!))
    .sort((left, right) => position.get(left[0].sha)! - position.get(right[0].sha)!);
}

export type CommitChange = {
  sha: string;
  files: readonly ChangedFile[];
};

export type CommitRecord = CommitChange & {
  parents: readonly string[];
  subject: string;
};

type FileHotspot = {
  path: string;
  category: FileCategory;
  commits: number;
};

type AreaHotspot = {
  area: string;
  workspace: string;
  commits: number;
};

type AreaPair = {
  left: AreaHotspot;
  right: AreaHotspot;
  /** Commits that changed production files in both areas. */
  commits: number;
};

export type HotspotReport = {
  commitCount: number;
  files: readonly FileHotspot[];
  /** Registration, configuration and lockfiles, which every kind of change can reach. */
  sharedFiles: readonly FileHotspot[];
  areas: readonly AreaHotspot[];
  /** Area pairs that changed together in more than `minPairCommits` commits. */
  pairs: readonly AreaPair[];
};

const sharedCategories = new Set<FileCategory>(['registration', 'configuration', 'lockfile']);

export function summarizeHotspots(
  commits: readonly CommitChange[],
  areas: readonly SourceArea[],
  { minPairCommits }: { minPairCommits: number },
): HotspotReport {
  const fileStats = new Map<string, { commits: number; categories: Map<FileCategory, number> }>();
  const areaStats = new Map<string, AreaHotspot>();
  const pairCounts = new Map<string, number>();

  for (const commit of commits) {
    const classified = commit.files.map((file) => classifyFile(file, areas));
    for (const file of classified) {
      const stats = fileStats.get(file.path) ?? { commits: 0, categories: new Map() };
      stats.commits += 1;
      stats.categories.set(file.category, (stats.categories.get(file.category) ?? 0) + 1);
      fileStats.set(file.path, stats);
    }
    const commitAreas = new Map<string, string>();
    for (const file of classified) {
      if (file.area) commitAreas.set(file.area, file.workspace);
    }
    for (const [area, workspace] of commitAreas) {
      const stats = areaStats.get(area) ?? { area, workspace, commits: 0 };
      stats.commits += 1;
      areaStats.set(area, stats);
    }
    const sortedAreas = [...commitAreas.keys()].sort();
    for (let leftIndex = 0; leftIndex < sortedAreas.length; leftIndex += 1) {
      for (let rightIndex = leftIndex + 1; rightIndex < sortedAreas.length; rightIndex += 1) {
        const key = `${sortedAreas[leftIndex]}\0${sortedAreas[rightIndex]}`;
        pairCounts.set(key, (pairCounts.get(key) ?? 0) + 1);
      }
    }
  }

  const files = [...fileStats]
    .map(([filePath, stats]) => ({
      path: filePath,
      category: mostFrequent(stats.categories),
      commits: stats.commits,
    }))
    .sort(byCommitsThen((hotspot) => hotspot.path));
  const pairs = [...pairCounts]
    .filter(([, count]) => count > minPairCommits)
    .map(([key, count]) => {
      const [left, right] = key.split('\0');
      return { left: areaStats.get(left)!, right: areaStats.get(right)!, commits: count };
    })
    .sort(byCommitsThen((pair) => `${pair.left.area}\0${pair.right.area}`));

  return {
    commitCount: commits.length,
    files,
    sharedFiles: files.filter(({ category }) => sharedCategories.has(category)),
    areas: [...areaStats.values()].sort(byCommitsThen((hotspot) => hotspot.area)),
    pairs,
  };
}

function countCategories(files: readonly ClassifiedFile[]): Record<FileCategory, number> {
  const counts = Object.fromEntries(fileCategories.map((category) => [category, 0])) as Record<FileCategory, number>;
  for (const file of files) counts[file.category] += 1;
  return counts;
}

function mostFrequent(categories: ReadonlyMap<FileCategory, number>): FileCategory {
  return [...categories].sort((left, right) => right[1] - left[1]
    || fileCategories.indexOf(left[0]) - fileCategories.indexOf(right[0]))[0][0];
}

function byCommitsThen<T extends { commits: number }>(key: (value: T) => string) {
  return (left: T, right: T) => right.commits - left.commits || key(left).localeCompare(key(right));
}

const categoryLabels: Record<FileCategory, string> = {
  production: 'Production',
  test: 'Tests',
  fixture: 'Fixtures',
  tooling: 'Tooling',
  configuration: 'Configuration',
  registration: 'Registration',
  docs: 'Docs',
  data: 'Data',
  lockfile: 'Lockfiles',
};

export function renderChangeSurface(surface: ChangeSurface, title: string): string {
  const lines = [`## Change surface: ${title}`, ''];
  if (surface.files.length === 0) return [...lines, 'No committed changes.', ''].join('\n');
  const production = surface.counts.production;
  lines.push(
    `${plural(surface.files.length, 'file')} changed. `
      + `${plural(production, 'production file')} in ${plural(surface.areas.length, 'area')} `
      + `across ${plural(surface.workspaces.length, 'workspace')}.`,
    '',
    '| Category | Files |',
    '| --- | ---: |',
    ...fileCategories
      .filter((category) => surface.counts[category] > 0)
      .map((category) => `| ${categoryLabels[category]} | ${surface.counts[category]} |`),
    '',
    ...renderFlags(surface),
    ...(surface.invalidation ? renderInvalidation(surface.invalidation) : []),
  );

  if (surface.areas.length > 0) {
    const [main, ...outside] = surface.areas;
    lines.push(
      '### Production files by area',
      '',
      `Main area: \`${main.area}\` (${main.workspace}, ${plural(main.files.length, 'file')}).`,
      outside.length > 0
        ? `${plural(outside.length, 'other area')} touched outside it, in ${plural(
          new Set(outside.map(({ workspace }) => workspace)).size,
          'workspace',
        )}.`
        : 'No other area touched.',
      '',
      '| Area | Workspace | Files |',
      '| --- | --- | ---: |',
      ...surface.areas.map(({ area, workspace, files }) => (
        `| \`${area}\`${area === main.area ? ' (main)' : ''} | ${workspace} | ${files.length} |`
      )),
      '',
      ...surface.areas.flatMap(({ area, files }) => [
        `- \`${area}\``,
        ...files.map((file) => `  - ${file}`),
      ]),
      '',
    );
  }

  const registration = surface.files.filter(({ category }) => category === 'registration');
  if (registration.length > 0) {
    lines.push(
      '### Shared registration files',
      '',
      ...registration.map(({ path: filePath }) => `- ${filePath}`),
      '',
    );
  }

  lines.push(...renderCommits(surface));

  const otherCategories = fileCategories.filter((category) => (
    category !== 'production' && category !== 'registration' && surface.counts[category] > 0
  ));
  if (otherCategories.length > 0) {
    lines.push('### Other files', '');
    for (const category of otherCategories) {
      lines.push(
        `- ${categoryLabels[category]}`,
        ...surface.files
          .filter((file) => file.category === category)
          .map(({ path: filePath }) => `  - ${filePath}`),
      );
    }
    lines.push('');
  }
  return lines.join('\n');
}

function renderFlags(surface: ChangeSurface): string[] {
  const integrations = surface.commits.filter(({ broughtIn }) => broughtIn !== undefined && broughtIn > 0);
  const flags: string[] = [];
  if (integrations.length > 0) {
    const broughtIn = integrations.reduce((sum, { broughtIn: count }) => sum + count!, 0);
    flags.push(
      `- **Integration merge.** ${plural(integrations.length, 'merge')} ${integrations.length === 1 ? 'brings' : 'bring'} in ${plural(broughtIn, 'commit')} `
        + 'from other branches, so the totals above include their work. Read the per-commit surfaces below.',
    );
  }
  if (surface.independentGroups.length > 1) {
    flags.push(
      `- **Possibly bundled.** The commits form ${surface.independentGroups.length} groups that share no production area:`,
      ...surface.independentGroups.map((group) => {
        const groupAreas = [...new Set(group.flatMap(({ areas }) => areas))].sort();
        const shown = groupAreas.slice(0, 4).map((area) => `\`${area}\``).join(', ');
        const more = groupAreas.length > 4 ? `, and ${groupAreas.length - 4} more` : '';
        const commits = group.slice(0, 4).map(({ sha }) => `\`${shortSha(sha)}\``).join(', ');
        const moreCommits = group.length > 4 ? ` and ${group.length - 4} more` : '';
        return `  - ${plural(group.length, 'commit')} (${commits}${moreCommits}): ${shown}${more}`;
      }),
    );
  }
  return flags.length > 0 ? ['### Flags', '', ...flags, ''] : [];
}

function renderInvalidation(invalidation: Invalidation): string[] {
  const { changed, transitChanged, invalidated, weight, workspaceCount, unattributedFiles } = invalidation;
  const unattributed = unattributedFiles > 0
    ? [`${plural(unattributedFiles, 'changed file')} outside every workspace ${unattributedFiles === 1 ? 'is' : 'are'} not counted.`, '']
    : [];
  if (invalidated.length === 0) return ['### Invalidation', '', 'No workspace changed.', '', ...unattributed];
  const ownOnly = changed.filter((workspace) => !transitChanged.includes(workspace));
  const one = ownOnly.length === 1;
  return [
    '### Invalidation',
    '',
    changed.length === 0
      ? 'Only repository-level inputs changed.'
      : `${plural(changed.length, 'changed workspace')}: ${changed.map((workspace) => `\`${workspace}\``).join(', ')}.`,
    ...(ownOnly.length > 0
      ? [`${ownOnly.map((workspace) => `\`${workspace}\``).join(', ')} ${one ? 'changes' : 'change'} only files outside ${one ? 'its' : 'their'} \`transit\` inputs, such as tests, `
        + `so ${one ? 'its' : 'their'} dependents do not rerun for ${one ? 'it' : 'them'}.`]
      : []),
    `Through \`transit\`, the change reruns \`typecheck\`, \`lint\` and \`test:unit\` in ${formatNumber(invalidated.length)} of ${plural(workspaceCount, 'workspace')}, `
      + `weighted ${formatNumber(weight)} by test files.`,
    '',
    ...unattributed,
    `Invalidated, with test weights: ${invalidated.map(({ workspace, testWeight }) => `\`${workspace}\` (${formatNumber(testWeight)})`).join(', ')}.`,
    '',
  ];
}

function renderCommits(surface: ChangeSurface): string[] {
  if (surface.commits.length === 0) return [];
  const merges = surface.commits.filter(({ broughtIn }) => broughtIn !== undefined);
  const largest = [...surface.commits]
    .filter(({ broughtIn }) => broughtIn === undefined)
    .sort((left, right) => right.files - left.files)[0];
  return [
    '### Commits',
    '',
    `${plural(surface.commits.length, 'commit')}, ${plural(merges.length, 'merge')}.`
      + (largest ? ` Largest: \`${shortSha(largest.sha)}\`, ${plural(largest.files, 'file')} in ${plural(largest.areas.length, 'area')}.` : ''),
    '',
    '| Commit | Files | Production | Areas | Workspaces | Subject |',
    '| --- | ---: | ---: | ---: | ---: | --- |',
    ...surface.commits.map((commit) => (commit.broughtIn !== undefined
      ? `| \`${shortSha(commit.sha)}\` | merge | | | | ${tableText(commit.subject)} (${commit.broughtIn === 0 ? 'syncs with the base' : `brings ${plural(commit.broughtIn, 'commit')}`}) |`
      : `| \`${shortSha(commit.sha)}\` | ${commit.files} | ${commit.productionFiles} | ${commit.areas.length} | ${commit.workspaces.length} | ${tableText(commit.subject)} |`)),
    '',
  ];
}

function shortSha(sha: string): string {
  return sha.slice(0, 9);
}

function tableText(text: string): string {
  return text.replaceAll('|', '\\|');
}

export function renderHotspots(
  report: HotspotReport,
  { title, top, minPairCommits }: { title: string; top: number; minPairCommits: number },
): string {
  const share = (commits: number) => percentage(commits, report.commitCount);
  const crossWorkspacePairs = report.pairs.filter(({ left, right }) => left.workspace !== right.workspace);
  const lines = [
    `## Change hotspots: ${title}`,
    '',
    `${plural(report.commitCount, 'non-merge commit')}.`,
    '',
    '### Files changed by the most commits',
    '',
    '| File | Category | Commits | Share |',
    '| --- | --- | ---: | ---: |',
    ...report.files.slice(0, top).map(({ path: filePath, category, commits }) => (
      `| ${filePath} | ${categoryLabels[category]} | ${commits} | ${share(commits)} |`
    )),
    '',
    '### Shared registration and configuration files',
    '',
    '| File | Category | Commits | Share |',
    '| --- | --- | ---: | ---: |',
    ...report.sharedFiles.slice(0, top).map(({ path: filePath, category, commits }) => (
      `| ${filePath} | ${categoryLabels[category]} | ${commits} | ${share(commits)} |`
    )),
    '',
    '### Areas changed by the most commits',
    '',
    'Counts commits that changed production files in each area.',
    '',
    '| Area | Workspace | Commits | Share |',
    '| --- | --- | ---: | ---: |',
    ...report.areas.slice(0, top).map(({ area, workspace, commits }) => (
      `| \`${area}\` | ${workspace} | ${commits} | ${share(commits)} |`
    )),
    '',
    ...renderPairs(
      `Areas that changed together in more than ${plural(minPairCommits, 'commit')}`,
      report.pairs.slice(0, top),
    ),
    ...renderPairs(
      'The same, across workspaces',
      crossWorkspacePairs.slice(0, top),
    ),
  ];
  return lines.join('\n');
}

function renderPairs(heading: string, pairs: readonly AreaPair[]): string[] {
  if (pairs.length === 0) return [`### ${heading}`, '', 'None.', ''];
  return [
    `### ${heading}`,
    '',
    'Each share is the part of that area\'s commits that also changed the other area.',
    '',
    '| Area | Other area | Together | Share of area | Share of other |',
    '| --- | --- | ---: | ---: | ---: |',
    ...pairs.map(({ left, right, commits }) => (
      `| \`${left.area}\` | \`${right.area}\` | ${commits} | ${percentage(commits, left.commits)} | ${percentage(commits, right.commits)} |`
    )),
    '',
  ];
}

function percentage(part: number, whole: number): string {
  return whole === 0 ? '0%' : `${Math.round((part / whole) * 100)}%`;
}

export function formatNumber(value: number): string {
  return value.toLocaleString('en-US');
}

export function plural(value: number, noun: string): string {
  return `${formatNumber(value)} ${noun}${value === 1 ? '' : 's'}`;
}
