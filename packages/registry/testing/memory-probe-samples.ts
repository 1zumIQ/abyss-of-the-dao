// The memory probes' shared reporting: each stage records the heap and
// ArrayBuffer usage, and DAOYUAN_MEMORY_PROBE_VERBOSE=true streams every
// sample to stderr as it is taken.
export function createMemoryProbeSamples() {
  const samples: Array<{ stage: string; heap: number; arrayBuffers: number }> = [];
  function sample(stage: string) {
    const { heapUsed, arrayBuffers } = process.memoryUsage();
    samples.push({ stage, heap: heapUsed, arrayBuffers });
    if (process.env.DAOYUAN_MEMORY_PROBE_VERBOSE === 'true') process.stderr.write(`${JSON.stringify(samples.at(-1))}\n`);
  }
  return { samples, sample };
}
