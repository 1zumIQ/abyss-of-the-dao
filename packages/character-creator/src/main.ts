import { createApp } from 'vue';
import { createCharacterCreatorHost } from './host/character-creator-host';
import { createOpeningDirectoryClient } from './directory/client';
import type { CharacterCreatorOptions } from './composables/use-character-creator';
import CharacterCreatorApp from './ui/CharacterCreatorApp.vue';
import { creatorFailureOf } from './diagnostics';
import { ccText } from './i18n';
import { connectCharacterCreatorTheme } from './host/theme';
import '@daoyuan/ui/tokens.css';
import '@daoyuan/ui/segmented.css';
import './ui/character-creator.css';

export function mountCharacterCreator(element: HTMLElement, options: CharacterCreatorOptions) {
  const frameWindow = element.ownerDocument.defaultView;
  // Tavern auto-sizes message iframes from their content. Use its outer viewport
  // variable to avoid feeding the iframe's own height back into that measurement.
  if (frameWindow && frameWindow.parent !== frameWindow) {
    element.style.setProperty('--cc-viewport-height', 'calc(var(--TH-viewport-height, 100dvh) * .8)');
  }
  const disconnectTheme = connectCharacterCreatorTheme(element.ownerDocument);
  const app = createApp(CharacterCreatorApp, { options });
  app.mount(element);
  let disposed = false;
  return {
    dispose() { if (disposed) return; disposed = true; disconnectTheme(); app.unmount(); options.directoryClient.dispose(); options.host.dispose(); },
  };
}

export async function bootstrapCharacterCreator(
  frameWindow: Window,
  { workshopOrigin }: Readonly<{ workshopOrigin: string }>,
) {
  const element = frameWindow.document.getElementById('daoyuan-character-creator');
  if (!element) throw new Error('The character creator mount point was not found.');
  let active: ReturnType<typeof mountCharacterCreator> | undefined;
  let unsubscribe: (() => void) | undefined;
  let disposed = false;
  async function mountCurrentChat(): Promise<void> {
    // The session observes chat changes and draft conflicts from creation, and
    // keeps any that happen before the UI subscribes.
    const host = await createCharacterCreatorHost(frameWindow);
    if (disposed) { host.dispose(); return; }
    if (!host.isCurrent()) { host.dispose(); return mountCurrentChat(); }
    const directoryClient = createOpeningDirectoryClient({ workshopOrigin, frameWindow });
    active = mountCharacterCreator(element!, { host, directoryClient, workshopOrigin });
    unsubscribe = host.subscribe((event) => {
      if (event.type !== 'target-changed' || disposed) return;
      unsubscribe?.(); active?.dispose(); active = undefined;
      element!.textContent = ccText('Restoring the current chat draft…');
      void mountCurrentChat().catch((error: unknown) => {
        // The session reads the draft itself and keeps a storage failure, so this is the panel's own.
        const failure = creatorFailureOf(error, 'Could not restore the current chat. Reopen the creator.',
          { operation: 'restore-chat', outcome: 'draft-unchanged' });
        element!.textContent = ccText(failure.key, failure.params);
      });
    });
    // Book upkeep of a completed opening never delays the panel, and never rejects.
    void host.maintainCompletedOpening();
  }
  function dispose() { disposed = true; unsubscribe?.(); active?.dispose(); frameWindow.removeEventListener('pagehide', dispose); }
  frameWindow.addEventListener('pagehide', dispose, { once: true });
  await mountCurrentChat();
  return { dispose };
}

export { configureCharacterCreatorBuildIdentity } from './build-identity';
export type { CharacterCreatorOptions };
