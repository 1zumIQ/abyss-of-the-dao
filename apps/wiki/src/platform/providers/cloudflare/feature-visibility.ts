import 'server-only';

import * as Effect from 'effect/Effect';
import { WORKSHOP_SHARES_FLAG_KEY, WORKSHOP_SHARES_VISIBILITY_PATH } from '@daoyuan/sharing/domain';
import { WORLD_MAP_VISIBILITY_PATH } from '@/features/gallery/world-map-visibility-path';
import { boundaryPathname } from './boundary-path';
import { visibilityResponse } from './boundary-response';
import { wikiFlagEnabled, type WikiFlags } from './wiki-flags';

/** Stored pages ask only for the feature they offer. Off is a normal response, even with no binding. */
export const serveFeatureVisibility = Effect.fn('wiki.flags.visibility')(function* (request: Request, flags: WikiFlags | undefined) {
  const path = boundaryPathname(request);
  const key = path === WORLD_MAP_VISIBILITY_PATH ? 'world-map'
    : path === WORKSHOP_SHARES_VISIBILITY_PATH ? WORKSHOP_SHARES_FLAG_KEY : null;
  if (key === null) return;
  return visibilityResponse(request, (yield* wikiFlagEnabled(flags, key)) ? 204 : 200);
});
