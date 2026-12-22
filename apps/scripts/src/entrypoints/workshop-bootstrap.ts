import {
  controllerUrlForBootstrap,
  runWorkshopTavernBootstrap,
} from '@daoyuan/tavern-runtime/entrypoint';

import { workshopRegistration } from './workshop-registration';

declare const initializeGlobal: unknown;

runWorkshopTavernBootstrap({
  sourceWindow: window,
  moduleUrl: controllerUrlForBootstrap(import.meta.url),
  initializeGlobal: typeof initializeGlobal === 'function'
    ? initializeGlobal
    : undefined,
  registration: workshopRegistration,
});
