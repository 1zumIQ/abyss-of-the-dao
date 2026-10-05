import { createSignedPublicRouteRegistryFixture, PUBLIC_ROUTE_FIXTURE_PACKAGE_ID } from './public-route-registry-fixture';
import { decodeRegistryIndexWire, registryIndexCurrentSchema } from '@/modules/registry/domain/snapshot-index';
import { createPublicIndexQuery } from '@/modules/registry/domain/public-index-query';
import { packageListQueryCodec } from '@/modules/registry/domain/contracts';

// Synthetic, already-verified public metadata. Provider I/O and signature/index
// verification are deliberately excluded from this projection CPU comparison.
const fixture = await createSignedPublicRouteRegistryFixture();
const wire: unknown = JSON.parse(Buffer.from(fixture.indexBytes).toString('utf8'));
const fixtureIndex = decodeRegistryIndexWire(wire);
const seed = fixtureIndex.packages[0];
if (seed.availability !== 'available' || seed.publisher === null) throw new Error('Benchmark requires a published MOD seed');
const publisherId = seed.publisher.publisherId;
const index = registryIndexCurrentSchema.parse({
  ...fixtureIndex,
  packages: [seed, ...Array.from({ length: 1_999 }, (_, ordinal) => ({
    ...seed, packageId: `mod:${publisherId}.z_cost_${String(ordinal).padStart(4, '0')}`,
  }))],
});
const tasks = {
  exact: () => createPublicIndexQuery(index, fixture.contentBaseUrl).getExactRelease(PUBLIC_ROUTE_FIXTURE_PACKAGE_ID, '1.0.0'),
  directory: () => createPublicIndexQuery(index, fixture.contentBaseUrl).getConsumerDirectoryPage(packageListQueryCodec.encode({ query: null, type: 'all', tag: null, cursor: null, limit: 60 })),
};
for (const [task, operation] of Object.entries(tasks)) {
  for (let warmup = 0; warmup < 10; warmup++) await operation();
  const samples = [];
  for (let sample = 0; sample < 5; sample++) {
    const start = process.cpuUsage();
    for (let request = 0; request < 100; request++) await operation();
    const elapsed = process.cpuUsage(start);
    samples.push((elapsed.user + elapsed.system) / 1_000 / 100);
  }
  samples.sort((left, right) => left - right);
  console.log(JSON.stringify({ task, packages: index.packages.length, requestsPerSample: 100, samplesCpuMsPerRequest: samples, medianCpuMsPerRequest: samples[2] }));
}
