import { setTimeout as pause } from 'node:timers/promises';
import { appendFileSync } from 'node:fs';
import { maintainR2 } from './r2.mjs';

const repo = '1zumIQ/abyss-of-the-dao';
const apply = process.env.APPLY === 'true';
const hour = 3_600_000;

async function github(path, options = {}) {
  const response = await fetch('https://api.github.com' + path, {
    redirect: 'error',
    signal: AbortSignal.timeout(30_000),
    headers: { Authorization: 'Bearer ' + process.env.GH_TOKEN, 'Content-Type': 'application/json' },
    ...options,
  });
  if (!response.ok) throw Error('GitHub request failed');
  return response.status === 204 ? null : response.json();
}

// Trust GitHub's ref and merge time. Cache keys and filenames can come from PR code.
export function actionsPR(ref) {
  return /^refs\/pull\/([1-9]\d*)\/merge$/.exec(ref)?.[1];
}

export async function mergedPRs(numbers, query = github, now = Date.now()) {
  const ids = [...new Set(numbers.filter(id => /^[1-9]\d*$/.test(id)))];
  const merged = new Set();
  for (let i = 0; i < ids.length; i += 50) {
    const batch = ids.slice(i, i + 50);
    const fields = batch.map(n => 'p' + n + ':pullRequest(number:' + n + '){mergedAt}').join(' ');
    const result = await query('/graphql', {
      method: 'POST',
      body: JSON.stringify({ query: 'query{repository(owner:"1zumIQ",name:"abyss-of-the-dao"){' + fields + '}}' }),
    });
    if (result.errors?.length) throw Error('PR lookup failed');
    for (const id of batch) {
      const date = result.data.repository['p' + id]?.mergedAt;
      if (date && Date.parse(date) <= now - hour) merged.add(id);
    }
  }
  return merged;
}

async function maintainActions() {
  const path = '/repos/' + repo + '/actions/caches';
  const candidates = [];
  // Finish pagination before deleting by immutable ID, including on busy days.
  for (let page = 1; ; page++) {
    const { actions_caches: caches } = await github(path + '?per_page=100&page=' + page);
    for (const cache of caches) {
      const pr = actionsPR(cache.ref);
      if (pr && Number.isSafeInteger(cache.id)) candidates.push({ ...cache, pr });
    }
    if (caches.length < 100) break;
  }
  const merged = await mergedPRs(candidates.map(c => c.pr));
  const eligible = candidates.filter(c => merged.has(c.pr));
  // Budget the job token and reclaim the largest entries first.
  const batch = eligible.sort((a, b) => b.size_in_bytes - a.size_in_bytes).slice(0, 500);
  if (apply) {
    for (const cache of batch) {
      await github(path + '/' + cache.id, { method: 'DELETE' });
      await pause(1000);
    }
  }
  report('Actions', batch.length, batch.reduce((n, c) => n + c.size_in_bytes, 0), eligible.length - batch.length);
}

function report(label, objects, bytes, deferred = 0) {
  const line = label + ' — ' + (apply ? 'deleted ' : 'planned ') + objects
    + ' objects (' + bytes + ' bytes), deferred ' + deferred + '.';
  console.log(line);
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, line + '\n\n');
}

if (import.meta.main) {
  try {
    if (process.argv[2] === 'actions') await maintainActions();
    else if (process.argv[2] === 'r2') await maintainR2({ apply, mergedPRs, report });
    else throw Error('Unknown scope');
  } catch {
    // Service responses, command lines and cache keys must stay out of public logs.
    console.error('Cache maintenance failed. Check permissions and repeat the inventory before retrying.');
    process.exitCode = 1;
  }
}
