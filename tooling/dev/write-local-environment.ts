import { existsSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

import {
  formatLocalEnvironmentFile,
  localEnvironmentFallback,
  processInputNames,
  readLocalEnvironmentFile,
} from '@daoyuan/config/local-environment';

/**
 * Cloud setup: write each missing ignored env file from its template and the
 * environment's variables, the same values development reads when the file is
 * missing. A file stays unwritten while the environment sets none of its
 * inputs, so variables added later still reach development, and an existing
 * file is never replaced. Only names are printed.
 */
interface LocalFile {
  readonly file: string;
  readonly template: string;
  /** Another file whose settled values this template's empty names take first. */
  readonly localFrom?: LocalFile;
}

const root = resolve(import.meta.dirname, '../..');
const wikiLocal: LocalFile = { file: 'apps/wiki/.env.local', template: 'apps/wiki/.env.example' };
const files: readonly LocalFile[] = [
  wikiLocal,
  // Wiki's Worker variables take its development origins, as its Vite config does.
  { file: 'apps/wiki/.env.cloudflare.preview', template: 'apps/wiki/.env.cloudflare.example', localFrom: wikiLocal },
  { file: 'apps/workshop/.env.cloudflare.preview', template: 'apps/workshop/.env.cloudflare.example' },
];

for (const { file, template, localFrom } of files) {
  const path = resolve(root, file);
  const templatePath = resolve(root, template);
  if (existsSync(path)) {
    console.log(`kept ${file}`);
    continue;
  }
  const inputs = processInputNames(templatePath);
  if (inputs.length === 0) {
    console.log(`skipped ${file}: the environment sets none of its inputs`);
    continue;
  }
  const local = localFrom
    ? readLocalEnvironmentFile(resolve(root, localFrom.file), resolve(root, localFrom.template))
    : {};
  let text: string;
  try {
    text = formatLocalEnvironmentFile(localEnvironmentFallback(templatePath, { local }));
  } catch (error) {
    console.log(`skipped ${file}: ${error instanceof Error ? error.message : String(error)}; development reads the environment instead`);
    continue;
  }
  writeFileSync(path, text, { mode: 0o600, flag: 'wx' });
  console.log(`wrote ${file} with ${inputs.length} values from the environment`);
}
