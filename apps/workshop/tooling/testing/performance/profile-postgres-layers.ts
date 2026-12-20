import { readFile } from 'node:fs/promises';
import { Client } from 'pg';

type NodeName = 'production' | 'historical' | 'current';
type Sample = Readonly<{
  wallMs: number;
  cpuMs: number;
  rssBytes: number;
  explain: unknown;
}>;

const nodeNames: readonly NodeName[] = ['production', 'historical', 'current'];
const runs = Number(process.env.DAOYUAN_BENCHMARK_RUNS ?? 5);
const warmups = Number(process.env.DAOYUAN_BENCHMARK_WARMUPS ?? 2);
if (!Number.isInteger(runs) || runs < 3 || !Number.isInteger(warmups) || warmups < 0) {
  throw new Error('DAOYUAN_BENCHMARK_RUNS must be an integer >= 3 and WARMUPS must be >= 0.');
}

function percentile(values: readonly number[], ratio: number): number {
  const sorted = [...values].sort((left, right) => left - right);
  return sorted[Math.max(0, Math.ceil(sorted.length * ratio) - 1)]!;
}

function readOnlyQuery(sql: string): string {
  const query = sql.trim().replace(/;\s*$/u, '');
  if (!query || /[;]/u.test(query) || !/^(select|with|values)\b/iu.test(query)) {
    throw new Error('The benchmark SQL must be one SELECT, WITH, or VALUES statement without a semicolon.');
  }
  return query;
}

async function queryText(): Promise<string> {
  const file = process.env.DAOYUAN_BENCHMARK_SQL_FILE;
  return readOnlyQuery(file ? await readFile(file, 'utf8') : process.env.DAOYUAN_BENCHMARK_SQL ?? 'SELECT 1');
}

function connectionFor(node: NodeName): string | undefined {
  return process.env[`DAOYUAN_BENCHMARK_${node.toUpperCase()}_DATABASE_URL`];
}

async function measure(client: Client, query: string): Promise<Sample> {
  const cpuStart = process.cpuUsage();
  const rssStart = process.memoryUsage().rss;
  const wallStart = performance.now();
  const plan = await client.query<{ 'QUERY PLAN': unknown }>(`EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON) ${query}`);
  const cpu = process.cpuUsage(cpuStart);
  return {
    wallMs: performance.now() - wallStart,
    cpuMs: (cpu.user + cpu.system) / 1_000,
    rssBytes: Math.max(rssStart, process.memoryUsage().rss),
    explain: plan.rows[0]?.['QUERY PLAN'],
  };
}

async function profileNode(node: NodeName, query: string) {
  const connectionString = connectionFor(node);
  if (!connectionString) return { node, skipped: 'missing connection URL' } as const;
  if (node === 'production' && process.env.DAOYUAN_BENCHMARK_ALLOW_PRODUCTION_READ !== 'true') {
    return { node, skipped: 'set DAOYUAN_BENCHMARK_ALLOW_PRODUCTION_READ=true for the explicit read-only production sample' } as const;
  }
  const client = new Client({ connectionString, application_name: `daoyuan-benchmark-${node}` });
  await client.connect();
  try {
    await client.query('BEGIN READ ONLY');
    for (let index = 0; index < warmups; index += 1) await measure(client, query);
    const samples: Sample[] = [];
    for (let index = 0; index < runs; index += 1) samples.push(await measure(client, query));
    const result = {
      node,
      database: (await client.query<{ version: string }>('SELECT current_setting(\'server_version\') AS version')).rows[0]?.version,
      runs,
      warmups,
      wallP50Ms: percentile(samples.map((sample) => sample.wallMs), 0.5),
      wallP95Ms: percentile(samples.map((sample) => sample.wallMs), 0.95),
      clientCpuP50Ms: percentile(samples.map((sample) => sample.cpuMs), 0.5),
      peakRssBytes: Math.max(...samples.map((sample) => sample.rssBytes)),
      databaseCpuMs: null,
      samples,
      limitation: 'CPU and RSS are measured in the benchmark client. PostgreSQL EXPLAIN exposes execution time and buffers, but not per-query CPU or backend peak memory.',
    };
    await client.query('ROLLBACK');
    return result;
  } finally {
    await client.end();
  }
}

const query = await queryText();
const results = [];
for (const node of nodeNames) results.push(await profileNode(node, query));
process.stdout.write(`${JSON.stringify({
  layer: 'production-postgresql',
  nodes: results,
  dataSource: {
    production: 'DAOYUAN_BENCHMARK_PRODUCTION_DATABASE_URL',
    historical: 'DAOYUAN_BENCHMARK_HISTORICAL_DATABASE_URL',
    current: 'DAOYUAN_BENCHMARK_CURRENT_DATABASE_URL',
  },
  codeCommits: {
    historical: process.env.DAOYUAN_BENCHMARK_HISTORICAL_COMMIT ?? null,
    current: process.env.DAOYUAN_BENCHMARK_CURRENT_COMMIT ?? null,
  },
}, null, 2)}\n`);
