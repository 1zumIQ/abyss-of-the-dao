import 'server-only';

import * as Effect from 'effect/Effect';
import { notFound } from 'next/navigation';
import { cache } from 'react';

import { portStep } from '@daoyuan/effect-kit/ports';
import { runPromise } from '@daoyuan/effect-kit/run';
import { normalizeShareId } from '@daoyuan/sharing/domain';

import { loadExactPublicPackageRelease, loadLatestPublicPackage, loadPublicPackageCover } from './public-registry';
import { publicRegistryPageRead } from './public-registry-page-read';
import { workshopShareStore } from './share-store';

/**
 * What a share link opens: the package or release its page shows now, or null
 * once the share expired. An address that names no share, a share the Wiki
 * lands, and a subject the Registry no longer shows answer the page's 404,
 * which says nothing of the message. Metadata and page read it once.
 */
export const loadWorkshopShareLanding = cache((shareIdSegment: string) => runPromise(Effect.gen(function* () {
  const shareId = normalizeShareId(shareIdSegment);
  if (!shareId) return notFound();
  const share = yield* portStep(() => workshopShareStore().get(shareId));
  if (!share) return null;
  switch (share.kind) {
    case 'package': {
      const page = yield* publicRegistryPageRead(() => loadLatestPublicPackage(share.packageId));
      const cover = yield* portStep(() => loadPublicPackageCover(share.packageId));
      return { kind: share.kind, shareId, share, page, cover };
    }
    case 'release': {
      const page = yield* publicRegistryPageRead(() => loadExactPublicPackageRelease(share.packageId, share.version));
      const cover = yield* portStep(() => loadPublicPackageCover(share.packageId));
      return { kind: share.kind, shareId, share, page, cover };
    }
    default:
      return notFound();
  }
})));
