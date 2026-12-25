import 'server-only';

import { readWorkshopSessionKey } from '@daoyuan/workshop-governance/identity/server/read-only-identity';
import * as Effect from 'effect/Effect';
import { portStep } from '@daoyuan/effect-kit/ports';
import { runPromise } from '@daoyuan/effect-kit/run';

import { privateWorkshopPageLoader } from './private-page-loader';
import { createPrivateWorkshopPageRequest } from './private-page-request';

/** The session this render's cookie verifies: it names a browser cache scope and authorizes nothing. */
export const loadPrivateWorkshopSessionKey = privateWorkshopPageLoader(
  (): Promise<string | null> => runPromise(
    portStep(() => createPrivateWorkshopPageRequest('/workshop')).pipe(
      Effect.flatMap((request) => portStep(() => readWorkshopSessionKey(request))),
    ),
  ),
);
