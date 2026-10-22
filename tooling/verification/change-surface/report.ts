import type { SourceArea } from '../module-boundaries/rules.ts';
import {
  classifyFile,
  fileCategories,
  type ChangedFile,
  type ClassifiedFile,
  type FileCategory,
} from './classify.ts';

export type AreaFiles = {
  area: string;
  workspace: string;
  files: readonly string[];
};

export type ChangeSurface = {
  files: readonly ClassifiedFile[];
  counts: Readonly<Record<FileCategory, number>>;
  /** Production files grouped by area, largest first. */
  areas: readonly AreaFiles[];
  /** The area with the most production files; null without production files. */
  mainArea: string | null;
  workspaces: readonly string[];
};

export function summarizeChange(
  changedFiles: readonly ChangedFile[],
  areas: readonly SourceArea[],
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
  return {
    files,
    counts,
    areas: areaFiles,
    mainArea: areaFiles[0]?.area ?? null,
    workspaces: [...new Set(areaFiles.map(({ workspace }) => workspace))].sort(),
  };
}

export type CommitChange = {
  sha: string;
  files: readonly ChangedFile[];
};

export type FileHotspot = {
  path: string;
  category: FileCategory;
  commits: number;
};

export type AreaHotspot = {
  area: string;
  workspace: string;
  commits: number;
};

export type AreaPair = {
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

function plural(count: number, noun: string): string {
  return `${count.toLocaleString('en-US')} ${noun}${count === 1 ? '' : 's'}`;
}
