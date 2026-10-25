import { loadTermWidget } from '@daoyuan/terms-widget/loader';
import { runtimeModuleUrlFor } from '@daoyuan/terms-widget/loader/runtime-url';

await loadTermWidget({
  sourceWindow: window,
  runtimeUrl: runtimeModuleUrlFor(import.meta.url),
});
