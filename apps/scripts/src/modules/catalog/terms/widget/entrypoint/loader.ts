import { loadTermWidget } from './loader-core';
import { runtimeModuleUrlFor } from './runtime-url';

await loadTermWidget({
  sourceWindow: window,
  runtimeUrl: runtimeModuleUrlFor(import.meta.url),
});
