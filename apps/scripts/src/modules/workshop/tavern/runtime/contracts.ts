import type { WorkshopCharacters } from './characters';
import type { DaoyuanWorkshopPublicApi } from './public-api';

export const WORKSHOP_TAVERN_BRIDGE_KEY =
  '__DaoYuanWorkshopTavernBridge__' as const;
export const WORKSHOP_TAVERN_RUNTIME_KEY =
  '__DaoyuanWorkshopRuntime__' as const;
export const DAOYUAN_WORKSHOP_PUBLIC_API_KEY =
  'DaoyuanWorkshopAPI' as const;
export const WORKSHOP_TAVERN_RUNTIME_PUBLIC_API_OWNER = Symbol.for(
  'daoyuan.workshop.runtime.public-api-owner',
);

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
  characters: WorkshopCharacters;
}>;

export function readOwnedDaoyuanWorkshopRuntime(
  runtime: unknown,
  publicApi: unknown,
): DaoyuanWorkshopRuntime | null {
  try {
    if (
      typeof runtime !== 'object'
      || runtime === null
      || typeof publicApi !== 'object'
      || publicApi === null
      || !Object.isFrozen(runtime)
      || !Object.isFrozen(publicApi)
    ) {
      return null;
    }
    const runtimeValue = runtime as Record<PropertyKey, unknown>;
    const publicApiValue = publicApi as Record<PropertyKey, unknown>;
    const imagesDescriptor = Object.getOwnPropertyDescriptor(
      publicApi,
      'images',
    );
    if (
      runtimeValue[WORKSHOP_TAVERN_RUNTIME_PUBLIC_API_OWNER] !== publicApi
      || typeof runtimeValue.registerBridge !== 'function'
      || typeof runtimeValue.open !== 'function'
      || typeof runtimeValue.close !== 'function'
      || typeof runtimeValue.uninstall !== 'function'
      || typeof publicApiValue.open !== 'function'
      || publicApiValue.open !== runtimeValue.open
      || imagesDescriptor === undefined
      || typeof imagesDescriptor.get !== 'function'
      || imagesDescriptor.set !== undefined
    ) {
      return null;
    }
    return runtime as DaoyuanWorkshopRuntime;
  } catch {
    return null;
  }
}

export type { DaoyuanWorkshopPublicApi };
