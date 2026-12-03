import { randomUUID } from 'node:crypto';
import { expect, it } from 'vitest';

import { requireRedisRestConfig } from '@daoyuan/redis/config';
import { createUpstashRedisStore } from '@daoyuan/redis/server';
import { assertRedisKeysCleaned, createRedisProviderClient, describeRedisProvider } from '@daoyuan/redis/testing';

import { createRedisArtifactDownloadCounts } from './artifact-download-metrics';

describeRedisProvider('DAOYUAN_TEST_PLATFORM_REDIS', 'artifact count Lua scripts', () => {
  it('leaves the rejected day untouched and counts concurrent issuances once per Redis day', async ({ onTestFinished }) => {
    const prefix = `registry:provider-test:${randomUUID()}:`;
    const keys = new Set<string>();
    const config = requireRedisRestConfig(process.env);
    const client = createRedisProviderClient(config);
    const store = createUpstashRedisStore({
      ...config, failurePhasePrefix: 'registry.provider-test', operationDeadlineMs: 10_000,
      automaticDeserialization: false, retry: { retries: 0 }, enableAutoPipelining: false,
    });
    const counts = createRedisArtifactDownloadCounts({
      environment: 'preview',
      redis: {
        runOperation: store.runOperation,
        createScript(source) {
          const script = store.createScript(source);
          return {
            execute(scriptKeys, args) {
              const scoped = scriptKeys.map((key) => prefix + key);
              for (const key of scoped) keys.add(key);
              return script.execute(scoped, args);
            },
          };
        },
      },
    });
    onTestFinished(async () => {
      if (keys.size) await assertRedisKeysCleaned(client, [...keys], prefix);
    });

    const input = {
      identifier: 'a'.repeat(64),
      packageId: `mod:pub_v1_${'b'.repeat(32)}.metrics`,
      version: '1.2.3',
      artifactSha256: 'c'.repeat(64),
      now: new Date(0), // Force the first attempt to use Beijing day zero.
    };
    expect((await counts.readSnapshot()).counts.size).toBe(0);
    await Promise.all([counts.record(input), counts.record(input)]);

    const oldMarker = [...keys].find((key) => key.includes(':dedupe:0:'))!;
    expect(await client.exists(oldMarker)).toBe(0);
    // Redis may itself cross midnight during the two concurrent issuances.
    const days = new Set([...keys].flatMap((key) => {
      const day = /:dedupe:([1-9]\d*):/u.exec(key)?.[1];
      return day ? [day] : [];
    }));
    expect((await counts.readSnapshot()).counts.get(input.packageId)).toBe(days.size);
  });
});
