'use client';

// 卡片安装命令的会话级外部存储:标题行(状态)与操作区(按钮)是两个
// 独立挂载的区域,通过同一 packageId 键共享 pending/failed 命令状态,
// 使「重试」能够编排进主按钮而不是独立控件。

import { useCallback, useSyncExternalStore } from 'react';
import {
  useWorkshopPreviewClient,
  type WorkshopPreviewPackageIntent,
} from './WorkshopPreviewProvider';

export type PackageIntentCommandStatus = 'idle' | 'pending' | 'failed';

export type PackageIntentCommandState = Readonly<{
  lastIntent: WorkshopPreviewPackageIntent | null;
  status: PackageIntentCommandStatus;
  /**
   * 每次成功命令自增。失败不自增;依赖它的局部状态(如版本选择)
   * 在任一命令成功后复位,失败时保留用户选择以便重试。
   */
  successToken: number;
}>;

const INITIAL_COMMAND_STATE: PackageIntentCommandState = Object.freeze({
  lastIntent: null,
  status: 'idle',
  successToken: 0,
});

const commandStates = new Map<string, PackageIntentCommandState>();
const commandListeners = new Map<string, Set<() => void>>();

function getCommandState(packageId: string): PackageIntentCommandState {
  return commandStates.get(packageId) ?? INITIAL_COMMAND_STATE;
}

function setCommandState(
  packageId: string,
  state: PackageIntentCommandState,
): void {
  commandStates.set(packageId, Object.freeze(state));
  commandListeners.get(packageId)?.forEach((listener) => listener());
}

function subscribeCommandState(packageId: string, listener: () => void): () => void {
  let listeners = commandListeners.get(packageId);
  if (!listeners) {
    listeners = new Set();
    commandListeners.set(packageId, listeners);
  }
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0) commandListeners.delete(packageId);
  };
}

export function usePackageIntentCommand(packageId: string) {
  const { actions } = useWorkshopPreviewClient();
  const subscribe = useCallback(
    (listener: () => void) => subscribeCommandState(packageId, listener),
    [packageId],
  );
  const getSnapshot = useCallback(() => getCommandState(packageId), [packageId]);
  const state = useSyncExternalStore(
    subscribe,
    getSnapshot,
    () => INITIAL_COMMAND_STATE,
  );
  const execute = useCallback(async (
    intent: WorkshopPreviewPackageIntent,
  ): Promise<boolean> => {
    if (getCommandState(packageId).status === 'pending') return false;
    setCommandState(packageId, { lastIntent: intent, status: 'pending', successToken: getCommandState(packageId).successToken });
    try {
      const succeeded = await actions.setPackageIntent(packageId, intent);
      setCommandState(packageId, {
        lastIntent: intent,
        status: succeeded ? 'idle' : 'failed',
        successToken: succeeded
          ? getCommandState(packageId).successToken + 1
          : getCommandState(packageId).successToken,
      });
      return succeeded;
    } catch {
      setCommandState(packageId, {
        lastIntent: intent,
        status: 'failed',
        successToken: getCommandState(packageId).successToken,
      });
      return false;
    }
  }, [actions, packageId]);
  const retry = useCallback((): Promise<boolean> => {
    const current = getCommandState(packageId);
    if (current.status !== 'failed' || current.lastIntent === null) {
      return Promise.resolve(false);
    }
    return execute(current.lastIntent);
  }, [execute, packageId]);
  return { execute, retry, state } as const;
}
