import 'server-only';

import type { ConcreteVersionKey } from '@daoyuan/content/versioning';
import * as Effect from 'effect/Effect';
import { awaitPort } from '@daoyuan/effect-kit/ports';
import {
  termSummaryFileCodec,
  type TermSummaryFile,
} from '../term-summaries/contracts';
import { termSummaryLoaders } from '../../generated/catalog/manifest';

// The generated files never change while a process reads them, so their
// decoded form can live for the process lifetime. Only the
// decoded file is kept: a load in progress belongs to the request that started it.
const decodedFiles = new Map<ConcreteVersionKey, TermSummaryFile>();

/** The generated term summary file of one version. */
export const loadGeneratedTermSummaryFile = Effect.fn('data.load-generated-term-summary-file')(function* (version: ConcreteVersionKey): Effect.fn.Return<TermSummaryFile, unknown> {
  const cached = decodedFiles.get(version);
  if (cached) return cached;

  const decoded = termSummaryFileCodec.safeDecode((yield* awaitPort(termSummaryLoaders[version]())));
  if (!decoded.success) {
    return yield* Effect.fail(new Error(`Invalid term summary file for ${version}`, {
      cause: decoded.error,
    }));
  }

  const file = decoded.data.data;
  if (file.version !== version) {
    return yield* Effect.fail(new Error(`Invalid term summary version for ${version}`));
  }
  decodedFiles.set(version, file);
  return file;
});
