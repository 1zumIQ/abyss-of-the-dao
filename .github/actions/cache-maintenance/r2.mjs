import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const turboPrefix = 'daoyuan-ci-pr-';

function turboPR(key) {
  return /^daoyuan-ci-pr-([1-9]\d*)\/[0-9a-f]{16}$/.exec(key)?.[1];
}

// Bucket-scoped credentials require S3. Pass only the derived S3 credentials to the runner's AWS CLI.
function storage(account, token, directory) {
  const input = join(directory, 'input.json');
  const env = {
    PATH: process.env.PATH,
    AWS_ACCESS_KEY_ID: process.env.CACHE_R2_ACCESS_KEY_ID,
    AWS_SECRET_ACCESS_KEY: createHash('sha256').update(token).digest('hex'),
    AWS_EC2_METADATA_DISABLED: 'true',
    AWS_REQUEST_CHECKSUM_CALCULATION: 'when_required',
  };
  function s3(command, body) {
    writeFileSync(input, JSON.stringify(body), { mode: 0o600 });
    const data = execFileSync('aws', [
      's3api', command, '--cli-input-json', 'file://' + input, '--region', 'auto',
      '--endpoint-url', 'https://' + account + '.r2.cloudflarestorage.com',
      '--no-paginate', '--output', 'json', '--no-cli-pager',
    ], { env, stdio: ['ignore', 'pipe', 'pipe'], timeout: 90_000, maxBuffer: 8_000_000 });
    return JSON.parse(data.toString() || '{}');
  }
  return {
    list(Bucket, Prefix) {
      const items = [];
      let ContinuationToken;
      do {
        const page = s3('list-objects-v2', { Bucket, Prefix, ContinuationToken, MaxKeys: 1000 });
        if (page.IsTruncated && !page.NextContinuationToken) throw Error('Missing listing cursor');
        items.push(...(page.Contents ?? []));
        ContinuationToken = page.NextContinuationToken;
      } while (ContinuationToken);
      return items;
    },
    remove(Bucket, Objects) {
      const result = s3('delete-objects', { Bucket, Delete: { Objects, Quiet: false } });
      if (result.Errors?.length || result.Deleted?.length !== Objects.length) throw Error('Incomplete batch');
    },
  };
}

export async function cleanTurbo(store, mergedPRs, apply, report) {
  const bucket = 'daoyuan-turbo-cache';
  const objects = store.list(bucket, turboPrefix);
  const merged = await mergedPRs(objects.map(o => turboPR(o.Key)));
  const targets = objects.filter(o => merged.has(turboPR(o.Key)));
  if (apply && targets.length) {
    for (let i = 0; i < targets.length; i += 1000) {
      store.remove(bucket, targets.slice(i, i + 1000).map(({ Key }) => ({ Key })));
    }
    const keys = new Set(targets.map(o => o.Key));
    if (store.list(bucket, turboPrefix).some(o => keys.has(o.Key))) throw Error('Turbo keys remain');
  }
  report('Turbo PRs', targets.length, targets.reduce((n, o) => n + o.Size, 0));
}

export async function maintainR2({ apply, mergedPRs, report }) {
  const { CLOUDFLARE_ACCOUNT_ID: account, CACHE_CLEANUP_TOKEN: token, CACHE_R2_ACCESS_KEY_ID: key } = process.env;
  if (!/^[a-f0-9]{32}$/.test(account) || !token || !key) throw Error('Missing credentials');
  const directory = mkdtempSync(join(tmpdir(), 'cache-maintenance-'));
  try {
    const store = storage(account, token, directory);
    await cleanTurbo(store, mergedPRs, apply, report);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}
