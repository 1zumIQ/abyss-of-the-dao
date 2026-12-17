import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { workshopCardOriginalsDocumentPublicPathname, workshopCardOriginalsPartPublicPathname } from '@daoyuan/card-data/card-originals';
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

function listFiles(directory: string): string[] {
  if (!existsSync(directory)) return [];
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = join(directory, entry.name);
    return entry.isDirectory() ? listFiles(path) : [path];
  });
}

export async function generateWorkshopCardOriginals(): Promise<readonly string[]> {
  const targets = new Set<string>();
  const root = join(publicRoot, 'workshop', 'cards');
  function write(pathname: string, body: string) {
    const path = join(publicRoot, pathname);
    targets.add(path);
    if (existsSync(path) && readFileSync(path, 'utf8') === body) return;
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, body, 'utf8');
  }
  // Derive one card at a time so that the build never holds every parsed source at once.
  for (const coreVersion of CARD_MANIFEST_CORE_VERSIONS) {
    const { cardManifestHash, json, parts } = await buildRegisteredCardOriginalsDocument(
      coreVersion, await readRegisteredCardSourceFile(coreVersion),
    );
    write(workshopCardOriginalsDocumentPublicPathname(cardManifestHash), json);
    for (const [part, body] of parts) write(workshopCardOriginalsPartPublicPathname(cardManifestHash, part), body);
  }
  // A document no registered card names any more is not served.
  for (const resource of ['originals', 'original-parts']) {
    for (const path of listFiles(join(root, resource, 'v1'))) {
      if (!targets.has(path)) rmSync(path, { force: true });
    }
  }
  return [...targets].map((path) => relative(workshopRoot, path));
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  void generateWorkshopCardOriginals().then((written) => {
    console.log(`Generated ${written.length} card originals documents`);
  }, (error: unknown) => {
    console.error(error instanceof Error ? error.message : 'Card originals generation failed');
    process.exitCode = 1;
  });
}
