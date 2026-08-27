import { installWorkshopTavernHost } from '@/modules/workshop/tavern/runtime';

declare const __DAOYUAN_WORKSHOP_APP_ORIGIN__: string;
declare const __DAOYUAN_WORKSHOP_CHANNEL__: 'prod' | 'preview';
declare const __DAOYUAN_WORKSHOP_DYMOD_PUBLIC_KEY_REGISTRY__: unknown;
declare const __DAOYUAN_WORKSHOP_RELEASE_ID__: string;

export function installWorkshopTavernController() {
  return installWorkshopTavernHost({
    releaseId: __DAOYUAN_WORKSHOP_RELEASE_ID__,
    channel: __DAOYUAN_WORKSHOP_CHANNEL__,
    workshopOrigin: __DAOYUAN_WORKSHOP_APP_ORIGIN__,
  }, window, __DAOYUAN_WORKSHOP_DYMOD_PUBLIC_KEY_REGISTRY__);
}
