import type { DaoyuanWorkshopRuntime } from './contracts';
import type { createWorkshopTavernOwnerBridge } from '../entrypoint/owner-bridge';

const HOST_LIFECYCLE_KEY = Symbol.for('@daoyuan/workshop/tavern/host-lifecycle');

type HostLifecycle = Readonly<{
  runtime: DaoyuanWorkshopRuntime;
  createBridge: typeof createWorkshopTavernOwnerBridge;
  retireBridge(bridge: unknown): void;
  installSlashCommand(): void;
}>;
type HostWindow = Window & { [HOST_LIFECYCLE_KEY]?: HostLifecycle };

export function registerHostLifecycle(target: HostWindow, lifecycle: HostLifecycle): () => void {
  target[HOST_LIFECYCLE_KEY] = lifecycle;
  return () => {
    if (target[HOST_LIFECYCLE_KEY] === lifecycle) delete target[HOST_LIFECYCLE_KEY];
  };
}

export function getHostLifecycle(target: HostWindow, runtime: DaoyuanWorkshopRuntime): HostLifecycle | undefined {
  const lifecycle = target[HOST_LIFECYCLE_KEY];
  return lifecycle?.runtime === runtime && typeof lifecycle.createBridge === 'function' ? lifecycle : undefined;
}
