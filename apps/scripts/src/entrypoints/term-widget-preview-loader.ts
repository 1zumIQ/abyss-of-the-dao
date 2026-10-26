import { runPreviewTermWidgetLoader } from '@daoyuan/terms-widget/loader/preview-diagnostics';
import {
  runtimeModuleUrlFor,
  termIndexUrlFor,
} from '@daoyuan/terms-widget/loader/runtime-url';

const sourceWindow = window;
const loaderUrl = import.meta.url;
const runtimeUrl = runtimeModuleUrlFor(loaderUrl);
const indexUrl = termIndexUrlFor(loaderUrl);
await runPreviewTermWidgetLoader({ sourceWindow, runtimeUrl, indexUrl });
