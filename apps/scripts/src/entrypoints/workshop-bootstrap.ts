import {
  controllerUrlForBootstrap,
  runWorkshopTavernBootstrap,
} from '@/modules/workshop/tavern/entrypoint';

declare const __DAOYUAN_WORKSHOP_APP_ORIGIN__: string;
declare const __DAOYUAN_WORKSHOP_CHANNEL__: 'prod' | 'preview';
declare const __DAOYUAN_WORKSHOP_RELEASE_ID__: string;
declare const __DAOYUAN_WORKSHOP_BUILD_ID__: string | undefined;
declare const initializeGlobal: unknown;

runWorkshopTavernBootstrap({
  sourceWindow: window,
  moduleUrl: controllerUrlForBootstrap(import.meta.url),
  initializeGlobal: typeof initializeGlobal === 'function'
    ? initializeGlobal
    : undefined,
  registration: {
    releaseId: __DAOYUAN_WORKSHOP_RELEASE_ID__,
    ...(typeof __DAOYUAN_WORKSHOP_BUILD_ID__ === 'string'
      ? { buildId: __DAOYUAN_WORKSHOP_BUILD_ID__ } : {}),
    channel: __DAOYUAN_WORKSHOP_CHANNEL__,
    workshopOrigin: __DAOYUAN_WORKSHOP_APP_ORIGIN__,
  },
});
