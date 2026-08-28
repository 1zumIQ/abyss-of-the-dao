import type { WorkshopCharacters } from './content';
import type { DaoyuanWorkshopPublicApi } from './public-api';

export const WORKSHOP_TAVERN_BRIDGE_KEY =
  '__DaoYuanWorkshopTavernBridge__' as const;
export const WORKSHOP_TAVERN_RUNTIME_KEY =
  '__DaoyuanWorkshopRuntime__' as const;
export const DAOYUAN_WORKSHOP_PUBLIC_API_KEY =
  'DaoyuanWorkshopAPI' as const;

export type WorkshopTavernRuntimeRegistration = Readonly<{
  releaseId: string;
  channel: 'prod' | 'preview';
  workshopOrigin: string;
}>;

export type WorkshopTavernHostApi = Readonly<{
  registerBridge(registration: WorkshopTavernRuntimeRegistration): void;
  open(): void;
  close(): void;
  uninstall(): void;
}>;

export type DaoyuanWorkshopRuntime = WorkshopTavernHostApi & Readonly<{
  api: DaoyuanWorkshopPublicApi;
  characters: WorkshopCharacters;
}>;

export function readOwnedDaoyuanWorkshopRuntime(
  runtime: unknown,
): DaoyuanWorkshopRuntime | null {
  try {
    if (
      typeof runtime !== 'object'
      || runtime === null
      || !Object.isFrozen(runtime)
    ) {
      return null;
    }
    const runtimeValue = runtime as Record<PropertyKey, unknown>;
    const publicApi = runtimeValue.api;
    if (
      typeof publicApi !== 'object'
      || publicApi === null
      || !Object.isFrozen(publicApi)
    ) {
      return null;
    }
    const publicApiValue = publicApi as Record<PropertyKey, unknown>;
    if (
      typeof runtimeValue.registerBridge !== 'function'
      || typeof runtimeValue.open !== 'function'
      || typeof runtimeValue.close !== 'function'
      || typeof runtimeValue.uninstall !== 'function'
      || typeof publicApiValue.open !== 'function'
      || publicApiValue.open !== runtimeValue.open
      || typeof publicApiValue.getEntry !== 'function'
      || typeof publicApiValue.getImages !== 'function'
      || Reflect.ownKeys(publicApi).length !== 3
      || !Object.hasOwn(publicApi, 'open')
      || !Object.hasOwn(publicApi, 'getEntry')
      || !Object.hasOwn(publicApi, 'getImages')
    ) {
      return null;
    }
    return runtime as DaoyuanWorkshopRuntime;
  } catch {
    return null;
  }
}

export type { DaoyuanWorkshopPublicApi };
