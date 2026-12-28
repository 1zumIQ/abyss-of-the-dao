import 'server-only';

import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { WORLD_MAP_VISIBILITY_PATH } from '@/features/gallery/world-map-visibility-path';
import { boundaryPathname } from './boundary-path';
import { visibilityResponse } from './boundary-response';
import { wikiFlagEnabled, type WikiFlags } from './wiki-flags';

/**
 * Tells a version gallery whether to offer the world map. The gallery's stored page is the same either way, so the
 * switch works at once and purges nothing.
 */
export function serveWorldMapVisibility(request: Request, flags: WikiFlags | undefined): Promise<Response | undefined> {
  return runPromise(Effect.gen(function* () {
    if (boundaryPathname(request) !== WORLD_MAP_VISIBILITY_PATH) return;
    // Every gallery asks as it loads, and a browser reports a 404 as an error of the page, so off is a 200.
    return visibilityResponse(request, (yield* wikiFlagEnabled(flags, 'world-map')) ? 204 : 200);
  }));
}
