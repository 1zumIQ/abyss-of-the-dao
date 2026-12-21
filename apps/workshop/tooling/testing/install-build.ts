import { build } from 'esbuild';
import { WORKSHOP_REGISTRY_BUILD_TRUST_ENVIRONMENT_VARIABLES as trust } from '@daoyuan/registry/client';
import type { InstallVariant } from '@daoyuan/tavern-runtime/testing/install-input';

export async function buildInstallPreview(outputPath: string, fixture: Pick<InstallVariant, 'publicKeyRegistry' | 'contentBaseUrl'>) {
  const worker = await build({ stdin: { resolveDir: import.meta.dirname, contents: `
    import wasmModuleUrl from '@daoyuan/previewer/resolver-wasm-url';
    import { startInstallPreview } from './install-preview.worker';
    startInstallPreview(wasmModuleUrl);
  ` }, bundle: true, define: {
    [`process.env.${trust.publicKeyRegistry}`]: JSON.stringify(JSON.stringify(fixture.publicKeyRegistry)),
    [`process.env.${trust.contentBaseUrl}`]: JSON.stringify(fixture.contentBaseUrl),
  }, loader: { '.wasm': 'dataurl' }, write: false, platform: 'browser', format: 'esm', target: 'es2022' });
  await build({
    entryPoints: [import.meta.dirname + '/install-preview.ts'], outfile: outputPath + '.preview.js',
    define: { workerSource: JSON.stringify(worker.outputFiles[0]!.text) },
    bundle: true, platform: 'browser', format: 'iife', globalName: 'InstallPreview', target: 'es2022',
  });
}
