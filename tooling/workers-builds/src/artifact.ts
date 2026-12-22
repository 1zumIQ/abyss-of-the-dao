import { readFile, stat } from 'node:fs/promises';
import { isAbsolute, relative, resolve, sep } from 'node:path';

import * as Effect from 'effect/Effect';
import { parse as parseJsonc } from 'jsonc-parser';
import { z } from 'zod';

import { portStep } from '@daoyuan/effect-kit/ports';
import { runPromise } from '@daoyuan/effect-kit/run';

/** The fields every vinext Worker artifact's generated `dist/server/wrangler.json` carries. */
export const generatedWranglerConfigSchema = z.looseObject({
  name: z.string(),
  keep_vars: z.literal(true),
  main: z.string(),
  assets: z.looseObject({ directory: z.string() }),
  env: z.never().optional(),
});

export type GeneratedWranglerConfig = z.infer<typeof generatedWranglerConfigSchema>;

/** One App's built Worker; `label` names it in failures ("Wiki", "Check IP"). */
export type WorkersBuildArtifact = Readonly<{ projectRoot: string; label: string }>;

export function generatedWranglerConfigPath(projectRoot: string): string {
  return resolve(projectRoot, 'dist/server/wrangler.json');
}

const generatedWranglerConfig = Effect.fn('workers-builds.read-generated-config')(function* (
  artifact: WorkersBuildArtifact,
): Effect.fn.Return<GeneratedWranglerConfig, unknown> {
  const source = yield* portStep(() => readFile(generatedWranglerConfigPath(artifact.projectRoot), 'utf8'));
  const errors: Array<{ error: number; offset: number; length: number }> = [];
  const decoded: unknown = parseJsonc(source, errors, { allowTrailingComma: true });
  const parsed = generatedWranglerConfigSchema.safeParse(decoded);
  if (errors.length > 0 || !parsed.success) {
    return yield* Effect.fail(new Error(`Generated ${artifact.label} Workers Builds configuration is invalid`));
  }
  return parsed.data;
});

export function readGeneratedWranglerConfig(
  artifact: WorkersBuildArtifact,
): Promise<GeneratedWranglerConfig> {
  return runPromise(generatedWranglerConfig(artifact));
}

/**
 * `path` resolved against `baseDirectory`, or `null` unless it lies strictly
 * inside `allowedRoot`: escapes and the root itself are never a Worker entry,
 * asset directory or build input. Names that merely start with `..` stay inside.
 */
export function containedArtifactPath(baseDirectory: string, allowedRoot: string, path: string): string | null {
  const absolutePath = resolve(baseDirectory, path);
  const relativePath = relative(allowedRoot, absolutePath);
  return relativePath === '' || relativePath === '..' || relativePath.startsWith(`..${sep}`) || isAbsolute(relativePath)
    ? null
    : absolutePath;
}

/**
 * A path from the generated configuration, resolved against `dist/server` and
 * contained in `dist/server` (the Worker entry) or `dist` (the assets).
 */
export function resolveWorkersBuildArtifactPath(
  artifact: WorkersBuildArtifact,
  path: string,
  boundary: 'dist' | 'server',
): string {
  const distRoot = resolve(artifact.projectRoot, 'dist');
  const serverRoot = resolve(distRoot, 'server');
  const absolutePath = containedArtifactPath(serverRoot, boundary === 'server' ? serverRoot : distRoot, path);
  if (absolutePath === null) throw new Error(`Generated ${artifact.label} Workers Builds artifact path is invalid`);
  return absolutePath;
}

/** Fails unless the built artifact targets `workerName` and its entry and assets exist. */
export function assertWorkersBuildArtifact(
  artifact: WorkersBuildArtifact,
  workerName: string,
): Promise<void> {
  return runPromise(Effect.gen(function* () {
    const config = yield* generatedWranglerConfig(artifact);
    if (config.name !== workerName) {
      return yield* Effect.fail(new Error(`Generated ${artifact.label} artifact targets another Workers Builds project`));
    }
    const [mainPath, assetsPath] = yield* Effect.try({
      try: () => [
        resolveWorkersBuildArtifactPath(artifact, config.main, 'server'),
        resolveWorkersBuildArtifactPath(artifact, config.assets.directory, 'dist'),
      ] as const,
      catch: (error) => error,
    });
    const [main, assets] = yield* Effect.all([
      portStep(() => stat(mainPath)),
      portStep(() => stat(assetsPath)),
    ], { concurrency: 'unbounded' }).pipe(Effect.mapError((cause) => (
      new Error(`Generated ${artifact.label} Workers Builds artifact is unavailable`, { cause })
    )));
    if (!main.isFile() || !assets.isDirectory()) {
      return yield* Effect.fail(new Error(`Generated ${artifact.label} Workers Builds artifact is unavailable`));
    }
  }));
}

/** Wrangler arguments publishing the generated artifact, keeping dashboard variables. */
export function workersDeployArguments(
  artifact: WorkersBuildArtifact,
  action: 'deploy' | 'upload',
): readonly string[] {
  return [
    ...(action === 'deploy' ? ['deploy'] : ['versions', 'upload']),
    '--config',
    generatedWranglerConfigPath(artifact.projectRoot),
    '--cwd',
    artifact.projectRoot,
    '--keep-vars',
  ];
}
