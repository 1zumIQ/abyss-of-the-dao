import 'server-only';

import { cache } from 'react';

import { hasWorkshopCapability } from '@daoyuan/workshop-governance/identity/domain';
import {
  hasWorkshopSession,
} from '@daoyuan/workshop-governance/identity/server/read-only-identity';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { portStep } from '@daoyuan/effect-kit/ports';

import { privateWorkshopPageLoader } from './private-page-loader';
import { createPrivateWorkshopPageRequest, workshopPageRequestIdentity } from './private-page-request';

export const loadAuthoringCreatePermissions = privateWorkshopPageLoader(
  cache(() => runPromise(Effect.gen(function* () {
    const request = yield* portStep(() => createPrivateWorkshopPageRequest('/workshop/create'));
    const [actor, hasSession] = yield* Effect.all([portStep(() => workshopPageRequestIdentity.readActor(request)), portStep(() => hasWorkshopSession(request))], { concurrency: 'unbounded' });
    return {
      canCreateMod: actor
        ? hasWorkshopCapability(actor, 'create_mod')
        : hasSession,
      canCreateDlc: actor
        ? hasWorkshopCapability(actor, 'manage_dlc')
        : false,
    };
  }))),
);
