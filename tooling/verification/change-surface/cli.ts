import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { moduleBoundaryConfig } from '../module-boundaries/config.ts';
import { createSourceAreas } from '../module-boundaries/rules.ts';
import {
  changedFilesBetween,
  commitsBroughtIn,
  commitsInRange,
  commitsInWindow,
  mergeBase,
  revisionExists,
  shortRevision,
  type GitRepository,
} from './git.ts';
import {
  renderChangeSurface,
  renderHotspots,
  summarizeChange,
  summarizeHotspots,
} from './report.ts';

/**
 * Reports the change surface of one change, or the co-change hotspots of a
 * time window. It is a measurement, not a gate: the output never depends on a
 * threshold and the command fails only when it cannot read the history.
 */
const usage = `Usage:
  pnpm report:change-surface [--base <rev>] [--head <rev>]
  pnpm report:change-surface --range <base>..<head>
  pnpm report:change-surface --hotspots [--ref <rev>] [--since <date>] [--until <date>]
                             [--top <n>] [--min-pair-commits <n>]

A change compares <head> (default HEAD) with its merge base with <base>
(default dev-cf), then reports each of its commits and flags integration
merges and commits that share no production area. Hotspots default to the
last 90 days of dev-cf.`;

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
  const surface = summarizeChange(changedFilesBetween(repository, forkPoint, head), areas, commits);
  console.log(renderChangeSurface(
    surface,
    `${shortRevision(repository, forkPoint)}..${shortRevision(repository, head)}`,
  ));
  return 0;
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
