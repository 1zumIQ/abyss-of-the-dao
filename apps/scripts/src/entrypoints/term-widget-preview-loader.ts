import { findAccessibleParentWindow } from '@daoyuan/ui/embed/parent-window';
import { findAccessibleParentTavernWindow } from '@daoyuan/terms-widget/adapters/silly-tavern/window-bridge';
import { loadTermWidget } from '@daoyuan/terms-widget/loader';
import { createPreviewTermWidgetDiagnostics } from '@daoyuan/terms-widget/loader/preview-diagnostics';
import {
  runtimeModuleUrlFor,
  termIndexUrlFor,
} from '@daoyuan/terms-widget/loader/runtime-url';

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
