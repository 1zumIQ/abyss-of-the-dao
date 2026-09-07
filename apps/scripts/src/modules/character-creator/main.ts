import { createApp } from 'vue';
import { createCharacterCreatorHost } from './host/character-creator-host';
import { createOpeningDirectoryClient } from './directory/client';
import type { CharacterCreatorOptions } from './composables/use-character-creator';
import CharacterCreatorApp from './ui/CharacterCreatorApp.vue';
import './ui/character-creator.css';

declare const __DAOYUAN_WORKSHOP_ORIGIN__: string;

export function mountCharacterCreator(element: HTMLElement, options: CharacterCreatorOptions) {
  const app = createApp(CharacterCreatorApp, { options });
  app.mount(element);
  let disposed = false;
  return {
    dispose() { if (disposed) return; disposed = true; app.unmount(); options.directoryClient.dispose(); options.host.dispose(); },
  };
}

export async function bootstrapCharacterCreator(frameWindow: Window = window) {
  const element = frameWindow.document.getElementById('daoyuan-character-creator');
  if (!element) throw new Error('未找到重塑仙缘挂载位置。');
  const workshopOrigin = __DAOYUAN_WORKSHOP_ORIGIN__;
  let active: ReturnType<typeof mountCharacterCreator> | undefined;
  let unsubscribe: (() => void) | undefined;
  let disposed = false;
  async function mountCurrentChat() {
    const host = await createCharacterCreatorHost(frameWindow);
    if (disposed) { host.dispose(); return; }
    const directoryClient = createOpeningDirectoryClient({ workshopOrigin, frameWindow });
    active = mountCharacterCreator(element!, { host, directoryClient, workshopOrigin });
    unsubscribe = host.subscribe((event) => {
      if (event.type !== 'target-changed' || disposed) return;
      unsubscribe?.(); active?.dispose(); active = undefined;
      element!.textContent = '正在恢复当前聊天的草稿…';
      void mountCurrentChat().catch((error: unknown) => {
        element!.textContent = error instanceof Error ? error.message : '无法恢复当前聊天，请重新打开创建器。';
      });
    });
  }
  function dispose() { disposed = true; unsubscribe?.(); active?.dispose(); frameWindow.removeEventListener('pagehide', dispose); }
  frameWindow.addEventListener('pagehide', dispose, { once: true });
  await mountCurrentChat();
  return { dispose };
}

export type { CharacterCreatorOptions };
