import {
  bootstrapWorkshopTavern,
  controllerUrlForBootstrap,
} from '@/modules/workshop/tavern/entrypoint';

declare const __DAOYUAN_WORKSHOP_APP_ORIGIN__: string;
declare const __DAOYUAN_WORKSHOP_CHANNEL__: 'prod' | 'preview';
declare const __DAOYUAN_WORKSHOP_RELEASE_ID__: string;

void bootstrapWorkshopTavern({
  sourceWindow: window,
  moduleUrl: controllerUrlForBootstrap(import.meta.url),
  registration: {
    releaseId: __DAOYUAN_WORKSHOP_RELEASE_ID__,
    channel: __DAOYUAN_WORKSHOP_CHANNEL__,
    workshopOrigin: __DAOYUAN_WORKSHOP_APP_ORIGIN__,
  },
});
