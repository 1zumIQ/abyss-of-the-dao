import { execFileSync } from 'node:child_process';

type Run = {
  id: number;
  event: string;
  repository?: { private: boolean };
  head_sha: string;
  created_at: string;
  run_started_at: string;
  run_attempt: number;
  conclusion: string | null;
};
type Step = { name: string; started_at: string; completed_at: string; conclusion: string };
type Job = Step & {
  created_at: string;
  runner_name: string | null;
  labels: string[];
  steps: Step[];
};

// Historical Jog runs used these USD rates per minute before credits.
const legacyRates = new Map([['jog', 0.0012], ['jog-4vcpu', 0.0024]]);
const seconds = (from: string, to: string) => Math.max(0, Date.parse(to) - Date.parse(from)) / 1000;
const setup = /^(Set up |Run actions\/checkout|Run \.\/\.github\/actions\/|Check for a warm |Restore |Install )/u;
const checks = /^(Plan$|Run pnpm check$|Verify |Require |Audit |Report change surface|Report duplicate code|Check for unused code)/u;

export function measureAttempt(run: Run, input: Job[]) {
  if (!run.conclusion) throw new Error(`Run ${run.id} is still active.`);
  const started = run.run_attempt === 1 ? run.created_at : run.run_started_at;
  const assigned = input.filter((job) => job.runner_name && job.conclusion !== 'skipped');
  const jobs = assigned.map((job) => {
    const runnerSeconds = seconds(job.started_at, job.completed_at);
    // Standard GitHub-hosted minutes are free for public repositories.
    const rate = run.repository?.private === false && job.labels.length === 1 && job.labels[0] === 'ubuntu-24.04'
      ? 0
      : job.runner_name?.startsWith('jog-') ? legacyRates.get(job.labels[0]) : undefined;
    let setupSeconds = 0;
    let executionSeconds = 0;
    for (const step of job.steps) {
      if (step.conclusion === 'skipped') continue;
      const duration = seconds(step.started_at, step.completed_at);
      if (setup.test(step.name)) setupSeconds += duration;
      else if (step.name === `Run ${job.name}` || checks.test(step.name)) executionSeconds += duration;
    }
    return {
      name: job.name, conclusion: job.conclusion, runner: job.runner_name, label: job.labels[0],
      queueSeconds: seconds(job.created_at, job.started_at), setupSeconds, executionSeconds, runnerSeconds,
      estimatedUsd: rate === undefined ? null : Number((runnerSeconds * rate / 60).toFixed(6)),
    };
  });
  // A cancelled attempt may have no aggregate. Never bill skipped matrix placeholders.
  const end = input.filter((job) => job.conclusion !== 'skipped').map((job) => job.completed_at).sort().at(-1);
  return {
    run: run.id, attempt: run.run_attempt, event: run.event, sha: run.head_sha, conclusion: run.conclusion,
    elapsedSeconds: end ? seconds(run.created_at, end) : null,
    attemptSeconds: end ? seconds(started, end) : null,
    // Workflow concurrency can delay the first job's creation.
    initialWaitSeconds: jobs.length ? Math.min(...assigned.map((job) => seconds(started, job.started_at))) : null,
    maxQueueSeconds: Math.max(0, ...jobs.map((job) => job.queueSeconds)),
    runnerSeconds: jobs.reduce((sum, job) => sum + job.runnerSeconds, 0),
    setupSeconds: jobs.reduce((sum, job) => sum + job.setupSeconds, 0),
    executionSeconds: jobs.reduce((sum, job) => sum + job.executionSeconds, 0),
    estimatedUsd: jobs.some((job) => job.estimatedUsd === null) ? null
      : Number(jobs.reduce((sum, job) => sum + job.estimatedUsd!, 0).toFixed(6)),
    jobs,
  };
}

function github<T>(endpoint: string, ...args: string[]): T {
  return JSON.parse(execFileSync('gh', ['api', `repos/{owner}/{repo}/actions/runs/${endpoint}`, ...args], {
    encoding: 'utf8', maxBuffer: 8 * 1024 * 1024,
  })) as T;
}

if (import.meta.main) {
  const ids = [...new Set(process.argv.slice(2))];
  if (!ids.length || ids.some((id) => !/^\d+$/u.test(id))) {
    throw new Error('Supply one or more GitHub Actions run IDs.');
  }
  const attempts = ids.flatMap((id) => {
    const latest = github<Run>(id);
    return Array.from({ length: latest.run_attempt }, (_, index) => {
      const path = `${id}/attempts/${index + 1}`;
      const run = index + 1 === latest.run_attempt ? latest : github<Run>(path);
      const pages = github<Array<{ jobs: Job[] }>>(`${path}/jobs?per_page=100`, '--paginate', '--slurp');
      return measureAttempt(run, pages.flatMap((page) => page.jobs));
    });
  });
  process.stdout.write(`${JSON.stringify(attempts, null, 2)}\n`);
}
