import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { moduleBoundaryConfig } from '../module-boundaries/config.ts';
import { createSourceAreas } from '../module-boundaries/rules.ts';
import { workspaceDirsAmong } from '../module-boundaries/workspaces.ts';
import {
  changedFilesBetween,
  commitsBroughtIn,
  commitsInRange,
  commitsInWindow,
  firstParentMerges,
  listFiles,
  mergeBase,
  readFiles,
  revisionExists,
  shortRevision,
  type GitRepository,
} from './git.ts';
import { buildWorkspaceGraph, parseGraphEdits, type GraphEdits, type WorkspaceGraph } from './invalidation.ts';
import { renderReplay, summarizeReplay, type MergedChange } from './replay.ts';
import {
  renderChangeSurface,
  renderHotspots,
  summarizeChange,
  summarizeHotspots,
} from './report.ts';

/**
 * Reports the change surface of one change, the co-change hotspots of a time
 * window, or a replay of the pull requests merged in a window. It is a
 * measurement, not a gate: the output never depends on a threshold and the
 * command fails only when it cannot read the history or the graph.
 */
const usage = `Usage:
  pnpm report:change-surface [--base <rev>] [--head <rev>]
  pnpm report:change-surface --range <base>..<head>
  pnpm report:change-surface --hotspots [--ref <rev>] [--since <date>] [--until <date>]
                             [--top <n>] [--min-pair-commits <n>]
  pnpm report:change-surface --replay <since> [--until <date>] [--ref <rev>]
                             [--graph-rev <rev>] [--edits <file>] [--top <n>]

A change compares <head> (default HEAD) with its merge base with <base>
(default dev-cf), then reports each of its commits, flags integration merges
and commits that share no production area, and reports its invalidation in
<head>'s workspace graph. Hotspots default to the last 90 days of dev-cf.

Invalidation: typecheck, lint and test:unit depend on transit, which depends
on ^transit, so a change reruns them in every workspace that owns a changed
file (both paths of a rename) and in every workspace that depends on one of
those, directly or transitively, through any package.json dependency kind.
A workspace's test weight is its *.test.* and *.spec.* files, at least 1.
Files outside every workspace are not counted.

A replay takes each first-parent merge on <ref> (default dev-cf) committed
from <since> to <until> (default today; bare dates are whole days) and
replays the diff from its parents' merge base to its second parent against
the working tree's workspace graph and test files. With --graph-rev, --edits
or both, it replays twice and prints the change: before uses the graph at
<graph-rev> (default the working tree), after the working tree with the
edits applied. To measure a step before committing it, pass --graph-rev
HEAD, with --edits that relocate the paths it moved or mark the paths it
removed from transit inputs as local; to measure a proposal, pass --edits
alone.

An edits file, a path relative to the directory pnpm runs in, is a JSON
object with these optional keys, applied in this order:
  "create":   ["tooling/new"]                    new workspaces
  "remove":   { "apps/wiki": ["tooling/old"] }   dependencies to remove
  "add":      { "apps/wiki": ["tooling/new"] }   dependencies to add
  "relocate": { "tooling/old/src/app/**": "tooling/new" }
              historical paths counted against another workspace; the first
              matching pattern wins and test files move their weight too
  "local":    ["packages/*/src/**/*.css"]
              paths that are not transit inputs: they rerun only their owner
Workspaces are directories and patterns are path.matchesGlob globs over
project-relative paths. Every workspace an edit names and every dependency it
removes must exist; a dependency it adds must not.`;

const repositoryRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const dayMs = 24 * 60 * 60 * 1000;

export function runChangeSurfaceReport(argv: readonly string[]): number {
  const { values } = parseArgs({
    args: [...argv],
    options: {
      base: { type: 'string' },
      head: { type: 'string' },
      range: { type: 'string' },
      hotspots: { type: 'boolean', default: false },
      replay: { type: 'string' },
      'graph-rev': { type: 'string' },
      edits: { type: 'string' },
      ref: { type: 'string' },
      since: { type: 'string' },
      until: { type: 'string' },
      top: { type: 'string', default: '15' },
      'min-pair-commits': { type: 'string', default: '10' },
      help: { type: 'boolean', default: false },
    },
    allowPositionals: false,
  });
  if (values.help) {
    console.log(usage);
    return 0;
  }

  const repository: GitRepository = { root: repositoryRoot };
  const areas = createSourceAreas(moduleBoundaryConfig);

  if (values.replay !== undefined) {
    const ref = values.ref ?? defaultTrunk(repository);
    const until = values.until ?? isoDate(new Date());
    const top = nonNegativeInteger(values.top, '--top');
    const changes: MergedChange[] = firstParentMerges(repository, {
      ref,
      since: wholeDay(values.replay, 'T00:00:00'),
      until: wholeDay(until, 'T23:59:59'),
    }).map(({ sha, parents: [first, second], subject }) => ({
      sha,
      subject,
      files: changedFilesBetween(repository, mergeBase(repository, first, second), second),
    }));
    const title = `${ref}, ${values.replay} to ${until}`;
    const graphRevision = values['graph-rev'];
    const beforeGraph = readWorkspaceGraph(repository, graphRevision ?? null);
    // The edited graph keeps the baseline's threshold for a wide change.
    const options = { wideThreshold: Math.ceil(beforeGraph.workspaces.length / 2) };
    const baseline = {
      graph: graphRevision === undefined ? 'the working tree' : `the graph at ${graphRevision}`,
      summary: summarizeReplay(changes, beforeGraph, areas, options),
    };
    if (graphRevision === undefined && values.edits === undefined) {
      console.log(renderReplay(title, baseline, { top }));
      return 0;
    }
    const edits = values.edits === undefined ? undefined : readEdits(values.edits);
    const run = {
      graph: edits ? `the working tree with ${values.edits}` : 'the working tree',
      summary: summarizeReplay(changes, readWorkspaceGraph(repository, null, edits), areas, options),
    };
    console.log(renderReplay(title, run, { top, baseline }));
    return 0;
  }
  if (values['graph-rev'] !== undefined || values.edits !== undefined) {
    throw new Error('--graph-rev and --edits apply only to --replay.');
  }

  if (values.hotspots) {
    const ref = values.ref ?? defaultTrunk(repository);
    const until = values.until ?? isoDate(new Date());
    const since = values.since ?? isoDate(new Date(Date.parse(until) - 90 * dayMs));
    const top = nonNegativeInteger(values.top, '--top');
    const minPairCommits = nonNegativeInteger(values['min-pair-commits'], '--min-pair-commits');
    const report = summarizeHotspots(
      commitsInWindow(repository, {
        ref,
        since: wholeDay(since, 'T00:00:00'),
        until: wholeDay(until, 'T23:59:59'),
      }),
      areas,
      { minPairCommits },
    );
    console.log(renderHotspots(report, { title: `${ref}, ${since} to ${until}`, top, minPairCommits }));
    return 0;
  }

  const [rangeBase, rangeHead] = values.range?.split(/\.{2,3}/u) ?? [];
  if (values.range && (!rangeBase || !rangeHead)) {
    throw new Error(`--range must have the form <base>..<head>, not ${values.range}.`);
  }
  const base = rangeBase ?? values.base ?? defaultTrunk(repository);
  const head = rangeHead ?? values.head ?? 'HEAD';
  const forkPoint = mergeBase(repository, base, head);
  const commits = commitsInRange(repository, forkPoint, head)
    // A pull request's merge commit, including the merge ref a CI checkout
    // builds, merges the whole change into the base; it is not an
    // integration merge within the change.
    .filter((commit, index, all) => !(
      index === all.length - 1 && commit.parents.length > 1 && commit.parents[0] === forkPoint
    ))
    .map((commit) => (
      commit.parents.length > 1
        ? { ...commit, broughtIn: commitsBroughtIn(repository, commit, forkPoint) }
        : commit
    ));
  const surface = summarizeChange(changedFilesBetween(repository, forkPoint, head), areas, {
    commits,
    graph: readWorkspaceGraph(repository, head),
  });
  console.log(renderChangeSurface(
    surface,
    `${shortRevision(repository, forkPoint)}..${shortRevision(repository, head)}`,
  ));
  return 0;
}

/** The workspace graph and test weights of `revision`, or of the working tree when it is null. */
function readWorkspaceGraph(
  repository: GitRepository,
  revision: string | null,
  edits?: GraphEdits,
): WorkspaceGraph {
  const files = listFiles(repository, revision);
  const [workspaceManifest] = readFiles(repository, revision, ['pnpm-workspace.yaml']);
  if (workspaceManifest === null) throw new Error(`No pnpm-workspace.yaml in ${revision ?? 'the working tree'}.`);
  const dirs = workspaceDirsAmong(workspaceManifest, files);
  const manifests = readFiles(repository, revision, dirs.map((dir) => `${dir}/package.json`));
  return buildWorkspaceGraph(dirs.map((dir, index) => ({ dir, content: manifests[index]! })), files, edits);
}

/** pnpm runs the script in its workspace; INIT_CWD is where pnpm was invoked. */
function readEdits(file: string): GraphEdits {
  const resolved = path.resolve(process.env.INIT_CWD ?? process.cwd(), file);
  return parseGraphEdits(readFileSync(resolved, 'utf8'), file);
}

/** CI checkouts have only the remote-tracking trunk. */
function defaultTrunk(repository: GitRepository): string {
  return revisionExists(repository, 'dev-cf') ? 'dev-cf' : 'origin/dev-cf';
}

function nonNegativeInteger(value: string, option: string): number {
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed < 0) throw new Error(`${option} must be a non-negative integer.`);
  return parsed;
}

/** A bare date would otherwise mean that date at the current time of day. */
function wholeDay(value: string, time: string): string {
  return /^\d{4}-\d{2}-\d{2}$/u.test(value) ? `${value}${time}` : value;
}

function isoDate(date: Date): string {
  return date.toISOString().slice(0, 10);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    process.exitCode = runChangeSurfaceReport(process.argv.slice(2));
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
    console.error(usage);
    process.exitCode = 1;
  }
}
