export const WORKSHOP_TAVERN_BRIDGE_KEY =
  '__DaoYuanWorkshopTavernBridge__' as const;
export const WORKSHOP_TAVERN_HOST_API_KEY = 'DaoYuanWorkshop' as const;
export const WORKSHOP_TAVERN_NAMESPACE_KEY = 'workshop' as const;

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
