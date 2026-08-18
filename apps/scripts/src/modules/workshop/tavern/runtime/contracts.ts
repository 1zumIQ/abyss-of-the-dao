import type {
  DaoyuanWorkshopPublicApi,
  WorkshopCharacters,
} from './characters';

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

export type { DaoyuanWorkshopPublicApi };
