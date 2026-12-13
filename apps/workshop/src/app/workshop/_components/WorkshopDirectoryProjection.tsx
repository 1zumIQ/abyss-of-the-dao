import { ConsumerDirectoryPage } from '@daoyuan/registry/ui/client/directory/ConsumerDirectoryPage';
import {
  waitForWorkshopPublicDirectoryRequest,
} from '#workshop/provider/public-directory-request';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { portStep } from '@daoyuan/effect-kit/ports';

import {
  loadPublicPackageDirectory,
} from '../_lib/public-registry';
import { publicRegistryPageRead } from '../_lib/public-registry-page-read';

/**
 * Reads only the default directory projection, inside the directory page's Suspense boundary, so the Workshop
 * shell and directory chrome stream before the Registry read completes. Filters and search live in the client
 * URL state (nuqs); the client then walks the Registry cursor chain for one virtualized collection.
 */
export function WorkshopDirectoryProjection() {
  return runPromise(Effect.gen(function* () {
    yield* portStep(() => waitForWorkshopPublicDirectoryRequest());
    const result = yield* publicRegistryPageRead(() => loadPublicPackageDirectory(null, 'all', null, null));
    return <ConsumerDirectoryPage initialProjection={result} />;
  }));
}
