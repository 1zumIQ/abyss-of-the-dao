import 'server-only';

import {
  prepareReleaseImageOg,
  type ReleaseImageOgDeriver,
} from '@daoyuan/assets/server/release-image-og';
import { buildReleaseImageOgBlobPathname, type WorkshopBlobStorePort } from '@daoyuan/blob/workshop';
import type { ManagedImage } from '@daoyuan/content/images';
import type { WorkshopEntityEntryKind } from '@daoyuan/domain/entry-content/facts';
import type { ReleaseDocument } from '@daoyuan/domain/registry/release-document';
import {
  createReleaseImageProjector,
  type ReleaseManagedImageAsset,
} from '@daoyuan/domain/registry/release-managed-images';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { portStep } from '@daoyuan/effect-kit/ports';

import { isWikiSubjectEntry } from '../agent/source';

/** Derivations after which a call starts no more; a caller repeats until nothing is pending. */
export const WIKI_RELEASE_IMAGE_PREPARATION_BATCH = 24;
const PREPARATION_CONCURRENCY = 4;

export type WikiReleaseEntryImages = Readonly<{
  entryId: string;
  kind: WorkshopEntityEntryKind;
  /** The entry's release-owned images in the shared presentation type. */
  images: readonly ManagedImage[];
  /** Images hosted outside the release; they cannot be completed and are left out. */
  externalImageCount: number;
}>;

export type WikiReleaseImagePreparation = Readonly<{
  entries: readonly WikiReleaseEntryImages[];
  /** Distinct release images the entries use. */
  imageCount: number;
  created: number;
  reused: number;
  /**
   * Images without a derivative after this call: the ones a full batch did not
   * reach, or every missing one when the call only planned. `entries` is ready
   * for a reader only at zero.
   */
  pending: number;
}>;

/**
 * Completes the images of the character and Worldbook entries of one release
 * and prepares the OG derivatives they name. This is the step that runs before
 * a Wiki document carrying these images is selected or a view starts reading
 * them: old releases get their derivatives here, on use, and later calls reuse
 * them. `entryIds` narrows it to the entries a caller writes, so their images
 * alone are read and counted.
 */
export function prepareWikiReleaseImages(input: Readonly<{
  contentBaseUrl: string;
  document: ReleaseDocument;
  publicStore: Pick<WorkshopBlobStorePort<'public'>, 'head' | 'get' | 'put'>;
  derive: ReleaseImageOgDeriver;
  /** Only these entries, by their release key (`entry_<uuid>`); every entity entry by default. */
  entryIds?: ReadonlySet<string>;
  /** False only reports which derivatives exist; nothing is derived or written. */
  apply?: boolean;
  /** Pending count from a completed apply batch over this exact release and entry selection. */
  remaining?: number;
  limit?: number;
  signal?: AbortSignal;
}>): Promise<WikiReleaseImagePreparation> {
  return runPromise(Effect.gen(function* () {
    const assets = new Map<string, ReleaseManagedImageAsset>();
    const entries: WikiReleaseEntryImages[] = [];
    const projectImages = createReleaseImageProjector(input.contentBaseUrl, input.document);
    for (const [entryId, entry] of Object.entries(input.document.entries)) {
      if (!isWikiSubjectEntry(entry) || input.entryIds?.has(entryId) === false) continue;
      const projection = projectImages(entry.content.images);
      for (const asset of projection.assets) assets.set(asset.pathname, asset);
      entries.push({
        entryId,
        kind: entry.type,
        images: projection.images,
        externalImageCount: projection.external.length,
      });
    }

    const limit = input.limit ?? WIKI_RELEASE_IMAGE_PREPARATION_BATCH;
    // Keep the signed document's entry order and the first reference to each asset.
    // A successful apply waits for every claimed asset, leaving exactly this suffix.
    const queue = [...assets.values()];
    let next = input.apply === false || input.remaining === undefined ? 0 : queue.length - input.remaining;
    let created = 0;
    let reused = 0;
    let missing = 0;
    const worker = Effect.fn('wiki-authoring.prepare-release-image')(function* (): Effect.fn.Return<void, unknown> {
      // A reused derivative costs one HEAD, so only new derivations count against the batch.
      while (created < limit && next < queue.length) {
        const asset = queue[next++]!;
        if (input.apply === false) {
          const pathname = buildReleaseImageOgBlobPathname(asset.pathname);
          if ((yield* portStep(() => input.publicStore.head(pathname, { signal: input.signal }))) === null) missing += 1;
          else reused += 1;
          continue;
        }
        const outcome = yield* portStep(() => prepareReleaseImageOg({
          publicStore: input.publicStore,
          image: asset,
          derive: input.derive,
          signal: input.signal,
        }));
        if (outcome === 'created') created += 1;
        else reused += 1;
      }
    });
    yield* Effect.all(Array.from({ length: PREPARATION_CONCURRENCY }, () => worker()), { concurrency: 'unbounded', discard: true });

    return { entries, imageCount: assets.size, created, reused, pending: queue.length - next + missing };
  }));
}
