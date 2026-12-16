import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { workshopCardOriginalsDocumentPublicPathname } from '@daoyuan/card-data/card-originals';
import {
  buildRegisteredCardOriginalsDocument,
} from '@daoyuan/card-data/source-originals';
import { readRegisteredCardSourceFile } from '@daoyuan/card-data/source-originals/files';
import { CARD_MANIFEST_CORE_VERSIONS } from '@daoyuan/content/versioning/cards';

/**
 * Writes the card originals document of every registered card version below
 * the Workshop's public directory, where the build ships it as an immutable
 * static asset (`public/_headers`) at its public pathname. The documents are
 * generated from `@daoyuan/data` on every build and development start, and
 * the directory is ignored by Git. Run with the `react-server` condition: the
 * originals are derived by a server-only module.
 */

const workshopRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const publicRoot = join(workshopRoot, 'public');

/** The directory every document lives below, derived from the shared public pathname. */
function documentsRoot(pathnames: readonly string[]): string {
  const [first] = pathnames;
  if (first === undefined) throw new Error('No registered card has an originals document');
  // `/workshop/cards/originals/v1/<hash>.json` → `public/workshop/cards`
  const root = join(publicRoot, ...first.split('/').filter(Boolean).slice(0, 2));
  if (relative(publicRoot, root) !== join('workshop', 'cards')) {
    throw new Error('Refusing to write card originals outside public/workshop/cards');
  }
  return root;
}

function listFiles(directory: string): string[] {
  if (!existsSync(directory)) return [];
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = join(directory, entry.name);
    return entry.isDirectory() ? listFiles(path) : [path];
  });
}

export async function generateWorkshopCardOriginals(): Promise<readonly string[]> {
  const documents = await Promise.all(CARD_MANIFEST_CORE_VERSIONS.map(async (coreVersion) => (
    buildRegisteredCardOriginalsDocument(coreVersion, await readRegisteredCardSourceFile(coreVersion))
  )));
  const targets = new Map(documents.map((document) => [
    join(publicRoot, workshopCardOriginalsDocumentPublicPathname(document.cardManifestHash)),
    document.json,
  ] as const));
  const root = documentsRoot(documents.map(({ cardManifestHash }) => (
    workshopCardOriginalsDocumentPublicPathname(cardManifestHash)
  )));
  // A document no registered card names any more is not served.
  for (const stale of listFiles(root).filter((path) => !targets.has(path))) {
    rmSync(stale, { force: true });
  }
  for (const [path, json] of targets) {
    // Unchanged documents keep their files, so a watching development server sees no change.
    if (existsSync(path) && readFileSync(path, 'utf8') === json) continue;
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, json, 'utf8');
  }
  return [...targets.keys()].map((path) => relative(workshopRoot, path));
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  void generateWorkshopCardOriginals().then((written) => {
    console.log(`Generated ${written.length} card originals documents`);
  }, (error: unknown) => {
    console.error(error instanceof Error ? error.message : 'Card originals generation failed');
    process.exitCode = 1;
  });
}
