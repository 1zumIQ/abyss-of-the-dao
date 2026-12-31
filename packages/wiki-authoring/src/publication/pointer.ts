import 'server-only';

import {
  wikiCatalogPointerAdvanceCodec,
  wikiCatalogPointerAdvanceResultCodec,
  wikiCurrentPointerCodec,
  type WikiCatalogPointerService,
  type WikiResourceRevision,
} from '@daoyuan/content/wiki-dataset';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { portStep } from '@daoyuan/effect-kit/ports';

/**
 * The Wiki's catalog pointer as publication uses it. The Wiki keeps it in a
 * Durable Object, so a read is strongly consistent: the catalog a publish
 * run reads is the one it replaces, and every superseded catalog is one the
 * Wiki was told about. The publication Workflow is its only writer.
 */
export type WikiCatalogPointerPort = Readonly<{
  /** The catalog the Wiki serves, or null while nothing is published. */
  read(): Promise<WikiResourceRevision | null>;
  /**
   * Points the Wiki at `to` if it still serves `from`, which is what `read`
   * answered. The Wiki then refreshes the pages the change makes stale.
   * Advancing to the catalog it already serves moves nothing; a run with
   * nothing new to publish sends one so the Wiki can restore that catalog's
   * refresh if an earlier alarm write was lost.
   * Throws `WikiCatalogPointerConflictError` when it serves another catalog.
   */
  advance(from: WikiResourceRevision | null, to: WikiResourceRevision): Promise<void>;
}>;

/** The pointer moved since the run read it; a retry reads it again. */
export class WikiCatalogPointerConflictError extends Error {
  readonly _tag = 'WikiCatalogPointerConflictError';

  constructor(readonly current: WikiResourceRevision | null, options?: ErrorOptions) {
    super('The Wiki catalog pointer names another catalog than this run read', options);
    this.name = 'WikiCatalogPointerConflictError';
  }
}

/** The pointer over the Wiki's binding, decoding what crosses it. */
export function createWikiCatalogPointerPort(service: WikiCatalogPointerService): WikiCatalogPointerPort {
  return Object.freeze({
    read() {
      return runPromise(Effect.gen(function* () {
        const json = yield* portStep(() => service.read());
        if (json === null) return null;
        const decoded = wikiCurrentPointerCodec.safeDecodeJson(json);
        if (!decoded.success) return yield* Effect.fail(new Error('The Wiki answered an invalid catalog pointer', { cause: decoded.error }));
        return decoded.data.data.catalog;
      }));
    },
    advance(from, to) {
      return runPromise(Effect.gen(function* () {
        const answer = yield* portStep(() => service.advance(wikiCatalogPointerAdvanceCodec.encodeJson({ from, to })));
        const decoded = wikiCatalogPointerAdvanceResultCodec.safeDecodeJson(answer);
        if (!decoded.success) return yield* Effect.fail(new Error('The Wiki answered an invalid catalog pointer advance', { cause: decoded.error }));
        const { outcome, catalog } = decoded.data.data;
        if (outcome === 'conflict') return yield* Effect.fail(new WikiCatalogPointerConflictError(catalog));
      }));
    },
  });
}
