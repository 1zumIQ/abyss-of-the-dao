import 'server-only';

import { randomUUID } from 'node:crypto';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';

import { createSingleVersionEnvelopeCodec } from '@daoyuan/schema/versioned-envelope';
import sharp from 'sharp';
import { z } from 'zod';

import {
  WORKSHOP_RAW_IMAGE_MAX_BYTES,
  WorkshopImageError,
} from '@daoyuan/domain/assets';
import {
  normalizeWorkshopImage,
} from './image-normalizer';
import * as Duration from 'effect/Duration';
import * as Effect from 'effect/Effect';
import * as Schedule from 'effect/Schedule';
import { portStep } from '@daoyuan/effect-kit/ports';
import { runPromise } from '@daoyuan/effect-kit/run';

const FIXTURE_WIDTH = 8_000;
const FIXTURE_HEIGHT = 5_000;
const FIXTURE_TILE_EDGE = 16;
const MAX_PEAK_RSS_BYTES = 704 * 1024 * 1024;
const MAX_DURATION_MS = 15_000;
const MAX_CHILD_OUTPUT_BYTES = 64 * 1024;

const resourceMeasurementDataSchema = z.object({
  fixturePixels: z.number().int().positive(),
  sourceBytes: z.number().int().positive(),
  durationMs: z.number().int().nonnegative(),
  startRssBytes: z.number().int().positive(),
  peakRssBytes: z.number().int().positive(),
  peakDeltaBytes: z.number().int().nonnegative(),
  outcome: z.enum(['ready', 'normalized-size-exceeded']),
});

const resourceMeasurementCodec = createSingleVersionEnvelopeCodec({
  schemaVersion: 1,
  dataSchema: resourceMeasurementDataSchema,
});

type ResourceMeasurement = z.infer<typeof resourceMeasurementDataSchema>;

function deterministicNoiseTile(): Buffer {
  const bytes = Buffer.allocUnsafe(FIXTURE_TILE_EDGE * FIXTURE_TILE_EDGE * 3);
  let state = 0x12345678;
  for (let index = 0; index < bytes.byteLength; index += 1) {
    state = (Math.imul(state, 1_664_525) + 1_013_904_223) >>> 0;
    bytes[index] = state >>> 24;
  }
  return bytes;
}

const createFortyMegapixelFixture = Effect.fn('assets.create-forty-megapixel-fixture')(function* (pathname: string) {
  const tile = yield* portStep(() => sharp(deterministicNoiseTile(), {
    raw: {
      width: FIXTURE_TILE_EDGE,
      height: FIXTURE_TILE_EDGE,
      channels: 3,
    },
  }).png().toBuffer());
  const metadata = yield* portStep(() => sharp({
    create: {
      width: FIXTURE_WIDTH,
      height: FIXTURE_HEIGHT,
      channels: 3,
      background: '#000000',
    },
  }).composite([{ input: tile, tile: true }]).png().toFile(pathname));
  if (metadata.size <= 0 || metadata.size > WORKSHOP_RAW_IMAGE_MAX_BYTES) {
    return yield* Effect.fail(new Error('The 40 MP image budget fixture exceeds the production source-byte contract'));
  }
  return metadata.size;
});

const measureChild = Effect.fn('assets.measure-image-normalizer-child')(function* (pathname: string) {
  const source = yield* portStep(() => readFile(pathname));
  globalThis.gc?.();
  const startRssBytes = process.memoryUsage().rss;
  let peakRssBytes = startRssBytes;
  // Samples the resident set every 2 ms of real time while the normalizer runs.
  const sampler = Effect.repeat(
    Effect.sync(() => {
      peakRssBytes = Math.max(peakRssBytes, process.memoryUsage().rss);
    }),
    Schedule.spaced(Duration.millis(2)),
  );
  const startedAt = performance.now();
  const outcome: ResourceMeasurement['outcome'] = yield* portStep(() => normalizeWorkshopImage({
    bytes: source,
    declaredMediaType: 'image/png',
  })).pipe(
    Effect.as('ready' as const),
    Effect.catchIf(
      (error) => error instanceof WorkshopImageError && error.code === 'NORMALIZED_SIZE_EXCEEDED',
      () => Effect.succeed('normalized-size-exceeded' as const),
    ),
    Effect.raceFirst(Effect.andThen(sampler, Effect.never)),
  );
  peakRssBytes = Math.max(
    peakRssBytes,
    process.memoryUsage().rss,
    process.resourceUsage().maxRSS * 1024,
  );
  const measurement = resourceMeasurementCodec.encode({
    fixturePixels: FIXTURE_WIDTH * FIXTURE_HEIGHT,
    sourceBytes: source.byteLength,
    durationMs: Math.ceil(performance.now() - startedAt),
    startRssBytes,
    peakRssBytes,
    peakDeltaBytes: peakRssBytes - startRssBytes,
    outcome,
  });
  process.stdout.write(`${JSON.stringify(measurement)}\n`);
});

function childEnvironment(): NodeJS.ProcessEnv {
  const environment: NodeJS.ProcessEnv = {
    NODE_ENV: 'test',
    DAOYUAN_ENVIRONMENT: 'development',
    DAOYUAN_WORKSHOP_ZONE_ENABLED: 'true',
  };
  for (const name of ['PATH', 'TMPDIR', 'TMP', 'TEMP', 'SystemRoot']) {
    const value = process.env[name];
    if (value !== undefined) environment[name] = value;
  }
  return environment;
}

const runMeasurementChild = Effect.fn('assets.run-image-normalizer-child')(function* (pathname: string) {
  const scriptPathname = fileURLToPath(import.meta.url);
  const child = spawn(process.execPath, [
    '--conditions=react-server',
    '--expose-gc',
    '--import',
    'tsx',
    scriptPathname,
    '--child',
    pathname,
  ], {
    cwd: process.cwd(),
    env: childEnvironment(),
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let stdout = '';
  let stderr = '';
  child.stdout.setEncoding('utf8');
  child.stderr.setEncoding('utf8');
  child.stdout.on('data', (chunk: string) => {
    stdout += chunk;
    if (Buffer.byteLength(stdout, 'utf8') > MAX_CHILD_OUTPUT_BYTES) child.kill();
  });
  child.stderr.on('data', (chunk: string) => {
    stderr += chunk;
    if (Buffer.byteLength(stderr, 'utf8') > MAX_CHILD_OUTPUT_BYTES) child.kill();
  });
  const exitCode = yield* Effect.callback<number | null, Error>((resume) => {
    child.once('error', (error) => resume(Effect.fail(error)));
    child.once('exit', (code) => resume(Effect.succeed(code)));
  });
  if (exitCode !== 0) {
    return yield* Effect.fail(new Error(`Image resource measurement child failed: ${stderr.trim()}`));
  }
  const decoded = yield* Effect.try({
    try: (): unknown => JSON.parse(stdout),
    catch: (error) => new Error('Image resource measurement child returned invalid JSON', { cause: error }),
  });
  return resourceMeasurementCodec.decode(decoded).data;
});

const verifyBudget = Effect.fn('assets.verify-image-normalizer-budget')(function* () {
  const temporaryDirectory = yield* portStep(() => mkdtemp(join(tmpdir(), 'daoyuan-image-budget-')));
  const fixturePathname = join(temporaryDirectory, `${randomUUID()}.png`);
  yield* Effect.gen(function* () {
    const sourceBytes = yield* createFortyMegapixelFixture(fixturePathname);
    const measurement = yield* runMeasurementChild(fixturePathname);
    if (
      measurement.fixturePixels !== FIXTURE_WIDTH * FIXTURE_HEIGHT
      || measurement.sourceBytes !== sourceBytes
    ) {
      return yield* Effect.fail(new Error('Image resource measurement identity does not match its fixture'));
    }
    if (measurement.peakRssBytes > MAX_PEAK_RSS_BYTES) {
      return yield* Effect.fail(new Error(
        `40 MP normalization peak RSS ${measurement.peakRssBytes} exceeds ${
          MAX_PEAK_RSS_BYTES
        } bytes (start ${measurement.startRssBytes}, delta ${
          measurement.peakDeltaBytes
        }, duration ${measurement.durationMs}ms)`,
      ));
    }
    if (measurement.durationMs > MAX_DURATION_MS) {
      return yield* Effect.fail(new Error(
        `40 MP normalization duration ${measurement.durationMs}ms exceeds ${
          MAX_DURATION_MS
        }ms`,
      ));
    }
    process.stdout.write(
      `40 MP image normalization verified: peak RSS ${
        Math.ceil(measurement.peakRssBytes / (1024 * 1024))
      } MiB / ${MAX_PEAK_RSS_BYTES / (1024 * 1024)} MiB (start ${
        Math.ceil(measurement.startRssBytes / (1024 * 1024))
      } MiB, delta ${Math.ceil(measurement.peakDeltaBytes / (1024 * 1024))} MiB), duration ${
        measurement.durationMs
      }ms / ${MAX_DURATION_MS}ms, outcome ${measurement.outcome}.\n`,
    );
  }).pipe(Effect.ensuring(Effect.orDie(portStep(() => rm(temporaryDirectory, { recursive: true, force: true })))));
});

const childIndex = process.argv.indexOf('--child');
if (childIndex >= 0) {
  const pathname = process.argv[childIndex + 1];
  if (!pathname) throw new Error('Image resource measurement child pathname is missing');
  await runPromise(measureChild(pathname));
} else {
  await runPromise(verifyBudget());
}
