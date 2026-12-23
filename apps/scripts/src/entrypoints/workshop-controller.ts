import { installWorkshopTavernHost } from '@daoyuan/tavern-runtime/runtime';

import { workshopRegistration } from './workshop-registration';

export { createWorkshopTavernOwnerBridge } from '@daoyuan/tavern-runtime/runtime';

declare const __DAOYUAN_WORKSHOP_DYMOD_PUBLIC_KEY_REGISTRY__: unknown;
declare const __DAOYUAN_WORKSHOP_SENTRY_DSN__: string | null;

export function installWorkshopTavernController() {
  return installWorkshopTavernHost(workshopRegistration, window, __DAOYUAN_WORKSHOP_DYMOD_PUBLIC_KEY_REGISTRY__, __DAOYUAN_WORKSHOP_SENTRY_DSN__);
}
