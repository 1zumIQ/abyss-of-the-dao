import { requireWorkshopZone } from '@/app/workshop/_lib/private-page-loader';
import { createPrivateWorkshopPageRequest, workshopPageRequestIdentity } from '@/app/workshop/_lib/private-page-request';
import { requireNotificationAdministrationAccess } from '@daoyuan/workshop-administration/server/access-policy';
import { isAuthenticWorkshopIdentityError } from '@daoyuan/workshop-governance/identity/domain';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { portStep } from '@daoyuan/effect-kit/ports';

import { WorkshopNotificationAdministration } from './_components/WorkshopNotificationAdministration';

export default function NotificationsPage() {
  return runPromise(Effect.gen(function* () {
    requireWorkshopZone();
    const request = yield* portStep(() => createPrivateWorkshopPageRequest('/workshop/admin/notifications'));
    const refusal = yield* portStep(() => requireNotificationAdministrationAccess(request, workshopPageRequestIdentity)).pipe(
      Effect.as(null),
      Effect.catchIf(isAuthenticWorkshopIdentityError, (error) => Effect.succeed(error)),
    );
    if (refusal !== null) {
      return <WorkshopNotificationAdministration accessFailure={refusal.code === 'AUTHENTICATION_REQUIRED' ? 'loginRequired' : 'denied'} />;
    }
    return <WorkshopNotificationAdministration />;
  }));
}
