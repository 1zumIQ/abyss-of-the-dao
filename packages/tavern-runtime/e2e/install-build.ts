import { build } from 'esbuild';
import { WORKSHOP_REGISTRY_BUILD_TRUST_ENVIRONMENT_VARIABLES as trust } from '@daoyuan/registry/client';
import type { InstallVariant } from '../src/entrypoint/__fixtures__/install-input';

export async function buildInstallWorker(packageRoot: string, fixture: Pick<InstallVariant, 'publicKeyRegistry' | 'contentBaseUrl'>) {
  const worker = await build({ absWorkingDir: packageRoot, stdin: { resolveDir: packageRoot, contents: `
    import wasmModuleUrl from '@daoyuan/previewer/resolver-wasm-url';
    import { startInstallPreview } from './e2e/install-preview.worker';
    startInstallPreview(wasmModuleUrl);
  ` }, bundle: true, define: {
    [`process.env.${trust.publicKeyRegistry}`]: JSON.stringify(JSON.stringify(fixture.publicKeyRegistry)),
    [`process.env.${trust.contentBaseUrl}`]: JSON.stringify(fixture.contentBaseUrl),
  }, loader: { '.wasm': 'dataurl' }, write: false, platform: 'browser', format: 'esm', target: 'es2022' });
  return worker.outputFiles[0]!.text;
}
