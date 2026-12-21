/**
 * One #1308 Save cycle over production-scale host data, run by
 * `pnpm benchmark:tavern-save` in a fresh process per sample. It drives the
 * real controller, owner bridge and Tavern Helper host fixture through
 * capture → install prepare → install apply → Worker decode → recapture →
 * toggle prepare → toggle apply, and reads a production-scale settings
 * response the way a binding read does. It writes one JSON sample to
 * `DAOYUAN_BENCHMARK_OUTPUT`; it asserts no thresholds.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { Session } from 'node:inspector/promises';
import { dirname } from 'node:path';
import { getHeapStatistics } from 'node:v8';
import { Worker } from 'node:worker_threads';

import { decodeWorkshopTavernSnapshotBytes, workshopTavernExternalRegexLocatorV1 } from '@daoyuan/domain/tavern';
import { it } from 'vitest';

import {
  applyPreparedMessage, capturedSnapshots, frameBase, plan, prepare, resetControllerFixtures, scriptHarness,
} from '../../src/controller/__fixtures__/controller';
import { BindingSettings } from '../../src/entrypoint/owner-host';
import { isLargeHostScaleName, LARGE_HOST_SCALES, LARGE_HOST_SEED, largeHost, largeSettingsResponse } from './large-host';

const output = process.env.DAOYUAN_BENCHMARK_OUTPUT;
const scaleName = process.env.DAOYUAN_BENCHMARK_SCALE ?? 'production';
const profilePhases = new Set((process.env.DAOYUAN_BENCHMARK_PROFILE_PHASES ?? '').split(',').filter(Boolean));
const MiB = 1_048_576;

type Harness = ReturnType<typeof scriptHarness>['harness'];
type Sampler = ReturnType<typeof startSampler>;
type PhaseSample = Readonly<{
  phase: string;
  wallMs: number;
  cpuMs: number;
  rssPeakRiseMiB: number;
  heapEndMiB: number;
  retainedMiB: number;
  rssSamples: number;
}>;

const collector = (globalThis as { gc?: () => void }).gc;
function collect(): void {
  if (!collector) throw new Error('The Save benchmark needs --expose-gc');
  collector();
  collector();
}

const settle = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const mib = (bytes: number) => Math.round((bytes / MiB) * 10) / 10;

/** Samples process RSS from another thread, so synchronous main-thread work cannot hide a peak. */
function startSampler() {
  const shared = new Float64Array(new SharedArrayBuffer(16));
  const worker = new Worker(`
    const { workerData } = require('node:worker_threads');
    const view = new Float64Array(workerData);
    setInterval(() => { const rss = process.memoryUsage.rss(); if (rss > view[0]) view[0] = rss; view[1] += 1; }, 1);
  `, { eval: true, workerData: shared.buffer });
  return {
    reset() {
      shared[0] = process.memoryUsage.rss();
      shared[1] = 0;
    },
    peak: () => shared[0]!,
    samples: () => shared[1]!,
    stop: () => worker.terminate(),
  };
}

async function measure<T>(
  samples: PhaseSample[],
  sampler: Sampler,
  phase: string,
  work: () => T | Promise<T>,
): Promise<T> {
  collect();
  await settle(20);
  const rssStart = process.memoryUsage.rss();
  const heapStart = getHeapStatistics().used_heap_size;
  sampler.reset();
  await settle(5);
  const session = profilePhases.has(phase) && output ? new Session() : null;
  if (session) {
    session.connect();
    await session.post('Profiler.enable');
    await session.post('Profiler.setSamplingInterval', { interval: 100 });
    await session.post('Profiler.start');
  }
  const cpu = process.cpuUsage();
  const started = performance.now();
  const result = await work();
  const wall = performance.now() - started;
  const cpuUsed = process.cpuUsage(cpu);
  if (session && output) {
    const { profile } = await session.post('Profiler.stop');
    writeFileSync(output.replace(/\.json$/u, `-${phase}.cpuprofile`), JSON.stringify(profile));
    session.disconnect();
  }
  await settle(5);
  const peak = sampler.peak();
  const heapEnd = getHeapStatistics().used_heap_size;
  collect();
  const retained = getHeapStatistics().used_heap_size;
  samples.push({
    phase,
    wallMs: Math.round(wall * 10) / 10,
    cpuMs: Math.round((cpuUsed.user + cpuUsed.system) / 100) / 10,
    rssPeakRiseMiB: mib(peak - rssStart),
    heapEndMiB: mib(heapEnd - heapStart),
    retainedMiB: mib(retained - heapStart),
    rssSamples: sampler.samples(),
  });
  return result;
}

/** The capture action alone; decoding the emitted bytes is a separate phase. */
async function captureBytes(harness: Harness, actionId: string): Promise<Uint8Array> {
  await harness.send({ ...frameBase(), type: 'capture-snapshot', actionId });
  const event = harness.emitted.at(-1);
  if (event?.type !== 'snapshot') throw new TypeError(`Expected snapshot, got ${event?.type}`);
  harness.emitted.length = 0;
  return event.snapshotBytes;
}

/** Hand the page's decoded capture to the plan fixture, as the Worker would. */
function rememberCapture(bytes: Uint8Array): string {
  capturedSnapshots.clear();
  const snapshot = decodeWorkshopTavernSnapshotBytes(bytes);
  capturedSnapshots.set(snapshot.snapshotId, snapshot);
  return snapshot.snapshotId;
}

const utf16Units = (value: unknown) => JSON.stringify(value).length;

it('production-scale Tavern Save cycle', async () => {
  if (!output) throw new Error('Run the Save benchmark through `pnpm benchmark:tavern-save`');
  if (!isLargeHostScaleName(scaleName)) throw new Error(`Unknown benchmark scale ${scaleName}`);
  const scale = LARGE_HOST_SCALES[scaleName];
  mkdirSync(dirname(output), { recursive: true });
  const samples: PhaseSample[] = [];
  const sampler = startSampler();
  try {
    let settingsBody: string | null = largeSettingsResponse(scale);
    const settingsResponseBytes = Buffer.byteLength(settingsBody);
    // JSON.parse stands in for the frame's `response.json()`.
    await measure(samples, sampler, 'settings-read', () => new BindingSettings(JSON.parse(settingsBody!)).rows.length);
    settingsBody = null;

    resetControllerFixtures();
    const data = largeHost(scale);
    const { adapter, harness } = scriptHarness({ tavernHelper: { scripts: data.characterScripts } });
    adapter.state = {
      ...adapter.state,
      bindings: { primary: 'User Primary', additional: [] },
      worldbooks: [{ name: 'User Primary', entries: data.worldbookEntries }],
      regexes: data.characterRegexes,
      // The real adapter validates each stored item and keeps only its locator.
      externalRegexes: [
        ...data.globalRegexes.map((regex, index) => workshopTavernExternalRegexLocatorV1('global', index + 1, regex)),
        ...data.presetRegexes.map((regex, index) => workshopTavernExternalRegexLocatorV1('preset', index + 1, regex)),
      ],
    } as typeof adapter.state;
    const hostUtf16Units = {
      globalRegexes: utf16Units(data.globalRegexes),
      presetRegexes: utf16Units(data.presetRegexes),
      characterRegexes: utf16Units(data.characterRegexes),
      worldbook: utf16Units(data.worldbookEntries),
      characterScripts: utf16Units(data.characterScripts),
    };

    let snapshotBytes: Uint8Array | null = await measure(
      samples, sampler, 'capture', () => captureBytes(harness, 'capture_install'),
    );
    const installPlan = plan(rememberCapture(snapshotBytes));
    snapshotBytes = null;
    const prepared = await measure(samples, sampler, 'install-prepare', () => prepare(harness, installPlan));
    await measure(samples, sampler, 'install-apply', () => (
      harness.send(applyPreparedMessage(prepared.previewId, 'install'))
    ));
    const installed = harness.emitted.at(-1);
    if (installed?.type !== 'result') throw new TypeError(`Expected result, got ${installed?.type}`);
    const resultBytes = installed.snapshotBytes;
    harness.controller.acknowledgeResult('install');
    harness.emitted.length = 0;
    capturedSnapshots.clear();
    await measure(samples, sampler, 'worker-decode', () => decodeWorkshopTavernSnapshotBytes(resultBytes).snapshotId);
    // The page captures again before the next Save: the ACK released the controller's capture.
    snapshotBytes = await measure(samples, sampler, 'recapture', () => captureBytes(harness, 'capture_toggle'));
    const togglePlan = plan(rememberCapture(snapshotBytes), { enabled: false, bodyMode: 'preserve-current' });
    snapshotBytes = null;
    capturedSnapshots.clear();
    const togglePrepared = await measure(samples, sampler, 'toggle-prepare', () => prepare(harness, togglePlan, []));
    await measure(samples, sampler, 'toggle-apply', () => (
      harness.send(applyPreparedMessage(togglePrepared.previewId, 'toggle'))
    ));
    const toggled = harness.emitted.at(-1);
    if (toggled?.type !== 'result') throw new TypeError(`Expected toggle result, got ${toggled?.type}`);
    harness.controller.acknowledgeResult('toggle');
    harness.emitted.length = 0;

    writeFileSync(output, `${JSON.stringify({
      scale: scaleName,
      seed: LARGE_HOST_SEED,
      hostUtf16Units,
      settingsResponseBytes,
      resultSnapshotBytes: resultBytes.byteLength,
      profiledPhases: [...profilePhases],
      phases: samples,
    }, null, 2)}\n`);
  } finally {
    await sampler.stop();
  }
}, 600_000);
