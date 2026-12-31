import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { moduleBoundaryConfig } from '../module-boundaries/config.ts';
import { createSourceAreas } from '../module-boundaries/import-policy.ts';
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
  shortRevision,
  trunk,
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
file (both paths of a rename). When the file is one of that workspace's
transit inputs, the change also reruns them in every workspace that depends
on it, directly or transitively, through any package.json dependency kind.
The inputs are those of the transit task in the graph's turbo.json files: the
root's, or the workspace's own, where $TURBO_EXTENDS$ stands for the root's.
$TURBO_DEFAULT$ includes tracked files. Workspace globs include dotfiles and
brace alternatives. A leading ! excludes matches. $TURBO_ROOT$/ globs match
repository-relative paths and invalidate each workspace that includes them
in transit, plus its dependents. Other files, such as tests, rerun only their
owner. A workspace's test weight is its *.test.* and *.spec.* files, at least
1. The report omits $TURBO_ROOT$ inputs of other tasks, such as
packages/config/testing in every test:unit.

A replay takes each first-parent merge on <ref> (default dev-cf) committed
from <since> to <until> (default today; bare dates are whole days) and
replays the diff from its parents' merge base to its second parent against
the working tree's workspace graph, transit inputs and test files. With
--graph-rev, --edits or both, it replays twice and prints the change: before
uses the graph and turbo.json files at <graph-rev> (default the working
tree), after the working tree with the edits applied. To measure a step
before committing it, pass --graph-rev HEAD, with --edits that relocate the
paths it moved; a change to transit inputs is read from the working tree's
turbo.json files. To measure a proposal, pass --edits alone, or edit
turbo.json and pass --graph-rev HEAD.

An edits file, a path relative to the directory pnpm runs in, is a JSON
object with these optional keys, applied in this order:
  "create":   ["tooling/new"]                    new workspaces
  "remove":   { "apps/wiki": ["tooling/old"] }   dependencies to remove
  "add":      { "apps/wiki": ["tooling/new"] }   dependencies to add
  "relocate": { "tooling/old/src/app/**": "tooling/new" }
              historical paths counted against another workspace; the first
              matching pattern wins and test files move their weight too
Workspaces are directories and patterns are path.matchesGlob globs over
project-relative paths. A created workspace has the root's transit inputs. A
relocated path is matched against its new owner's at its place in the
workspace directory that holds it, and is an input outside every workspace
directory. Every workspace an edit names and every dependency it removes must
exist; a dependency it adds must not.`;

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
    const ref = values.ref ?? trunk(repository);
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
    const ref = values.ref ?? trunk(repository);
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
  const base = rangeBase ?? values.base ?? trunk(repository);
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

/**
 * The workspace graph, transit inputs and test weights of `revision`, or of
 * the working tree when it is null.
 */
function readWorkspaceGraph(
  repository: GitRepository,
  revision: string | null,
  edits?: GraphEdits,
): WorkspaceGraph {
  const files = listFiles(repository, revision);
  const tree = revision ?? 'the working tree';
  const [workspaceManifest, rootTurbo] = readFiles(repository, revision, ['pnpm-workspace.yaml', 'turbo.json']);
  if (workspaceManifest === null) throw new Error(`No pnpm-workspace.yaml in ${tree}.`);
  if (rootTurbo === null) throw new Error(`No turbo.json in ${tree}.`);
  const dirs = workspaceDirsAmong(workspaceManifest, files);
  const sources = readFiles(repository, revision, dirs.flatMap((dir) => [`${dir}/package.json`, `${dir}/turbo.json`]));
  return buildWorkspaceGraph({
    rootTurbo,
    workspaces: dirs.map((dir, index) => ({ dir, manifest: sources[index * 2]!, turbo: sources[index * 2 + 1] })),
    files,
  }, edits);
}

/** pnpm runs the script in its workspace; INIT_CWD is where pnpm was invoked. */
function readEdits(file: string): GraphEdits {
  const resolved = path.resolve(process.env.INIT_CWD ?? process.cwd(), file);
  return parseGraphEdits(readFileSync(resolved, 'utf8'), file);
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
