import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, join, relative } from 'node:path';

import * as Effect from 'effect/Effect';

import { formatJsonArtifact, type ArtifactWriter } from '@daoyuan/cli/operation';
import { portStep, promiseFunction } from '@daoyuan/effect-kit/ports';

/** Run artifacts under the run directory, reported relative to the repository. */
export function createArtifactWriter(runDirectory: string, repositoryRoot: string): ArtifactWriter {
  const write = promiseFunction(Effect.fn('cli.write-artifact')(function* (name: string, content: string | Uint8Array) {
    const path = join(runDirectory, name);
    yield* portStep(() => mkdir(dirname(path), { recursive: true }));
    yield* portStep(() => writeFile(path, content));
    return relative(repositoryRoot, path);
  }));
  return {
    path: (name) => join(runDirectory, name),
    write,
    writeJson: (name, value) => write(name, formatJsonArtifact(value)),
  };
}
