import { installWorkshopTavernHost } from '@daoyuan/tavern-runtime/runtime';
export { createWorkshopTavernOwnerBridge } from '@daoyuan/tavern-runtime/runtime';

declare const __DAOYUAN_WORKSHOP_APP_ORIGIN__: string;
declare const __DAOYUAN_WORKSHOP_CHANNEL__: 'prod' | 'preview';
declare const __DAOYUAN_WORKSHOP_DYMOD_PUBLIC_KEY_REGISTRY__: unknown;
declare const __DAOYUAN_WORKSHOP_RELEASE_ID__: string;
declare const __DAOYUAN_WORKSHOP_BUILD_ID__: string | undefined;
declare const __DAOYUAN_WORKSHOP_SENTRY_DSN__: string | null;

export function installWorkshopTavernController() {
  return installWorkshopTavernHost({
    releaseId: __DAOYUAN_WORKSHOP_RELEASE_ID__,
    ...(typeof __DAOYUAN_WORKSHOP_BUILD_ID__ === 'string'
      ? { buildId: __DAOYUAN_WORKSHOP_BUILD_ID__ } : {}),
    channel: __DAOYUAN_WORKSHOP_CHANNEL__,
    workshopOrigin: __DAOYUAN_WORKSHOP_APP_ORIGIN__,
  }, window, __DAOYUAN_WORKSHOP_DYMOD_PUBLIC_KEY_REGISTRY__, __DAOYUAN_WORKSHOP_SENTRY_DSN__);
}
