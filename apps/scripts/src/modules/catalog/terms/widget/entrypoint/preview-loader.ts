import { findAccessibleParentWindow } from '@/platform/embedded';
import { findAccessibleParentTavernWindow } from '../adapters/silly-tavern/tavern-window-bridge';
import { loadTermWidget } from './loader-core';
import { createPreviewTermWidgetDiagnostics } from './preview-diagnostics/controller';
import {
  runtimeModuleUrlFor,
  termIndexUrlFor,
} from './runtime-url';

const sourceWindow = window;
const loaderUrl = import.meta.url;
const runtimeUrl = runtimeModuleUrlFor(loaderUrl);
const indexUrl = termIndexUrlFor(loaderUrl);
const displayWindow = findAccessibleParentTavernWindow(sourceWindow)
  ?? findAccessibleParentWindow(sourceWindow)
  ?? sourceWindow;

let diagnostics: Awaited<ReturnType<typeof createPreviewTermWidgetDiagnostics>> | undefined;
try {
  diagnostics = await createPreviewTermWidgetDiagnostics({
    sourceWindow,
    displayWindow,
    indexUrl,
  });
} catch (error) {
  console.warn('[daoyuan-term-widget] Preview diagnostics failed to mount.', error);
}

let activeRun: Promise<void> | undefined;
const run = (): Promise<void> => {
  activeRun ??= (async () => {
    diagnostics?.begin();
    try {
      await loadTermWidget({
        sourceWindow,
        runtimeUrl,
        observer: diagnostics?.observer,
      });
    } catch (error) {
      diagnostics?.fail('loader', error);
      throw error;
    }
  })().finally(() => {
    activeRun = undefined;
  });
  return activeRun;
};

diagnostics?.setRetry(async () => {
  try {
    await run();
  } catch {
    // The panel already owns the error state; keep retry failures visible there.
  }
});

await run();
