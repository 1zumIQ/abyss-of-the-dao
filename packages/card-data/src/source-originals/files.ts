import { readFile } from 'node:fs/promises';

import { catalogDataCardSourcePath } from '@daoyuan/data/paths';
import type { CardCoreVersion } from '@daoyuan/domain/card-manifest';
import { portStep } from '@daoyuan/effect-kit/ports';
import { runPromise } from '@daoyuan/effect-kit/run';
import * as Effect from 'effect/Effect';

const readSourceFile = Effect.fn('card-data.read-card-source-file')(function* (coreVersion: CardCoreVersion) {
  const text = yield* portStep(() => readFile(catalogDataCardSourcePath(coreVersion), 'utf8'));
  return JSON.parse(text) as unknown;
});

/**
 * The registered card source (`source.json`) of one exact core version, as
 * `@daoyuan/data` holds it. Build tooling and tests read it; deployed code
 * reads the card originals documents the build derives from it.
 */
export function readRegisteredCardSourceFile(coreVersion: CardCoreVersion): Promise<unknown> {
  return runPromise(readSourceFile(coreVersion));
}
