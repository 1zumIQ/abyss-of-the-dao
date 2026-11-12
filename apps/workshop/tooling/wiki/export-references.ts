import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';

import { AGENT_SDK_DESCRIPTOR } from '@daoyuan/agent-runtime/sdk';
import { VERSION_DEFINITIONS } from '@daoyuan/content/versioning/cards';
import { wikiDatasetKeys, wikiEntryDocumentCodec, type WikiEntryDocument } from '@daoyuan/content/wiki-dataset';
import type { ProducedBuiltinWikiDataset } from '@daoyuan/data/wiki-datasets';
import { wikiBuiltinReferenceTree, type WikiBuiltinReferenceVersion } from '@daoyuan/wiki-authoring/agent/references';
import { WIKI_SDK_REFERENCE_ROOT, wikiSdk } from '@daoyuan/wiki-authoring/agent/sdk';

/** What an export wrote. */
export type WikiReferenceExport = Readonly<{
  /** The reference tree's directory in the SDK checkout. */
  directory: string;
  files: number;
  versions: readonly Readonly<{ version: string; characters: number; lore: number }>[];
}>;

/** The builtin documents of each produced Dataset, with the game cards its catalog version describes. */
function wikiBuiltinReferenceVersions(
  datasets: readonly ProducedBuiltinWikiDataset[],
): WikiBuiltinReferenceVersion[] {
  return datasets.map(({ datasetId, version, resources }) => {
    const documents: WikiEntryDocument[] = [];
    for (const { key, value } of resources) {
      if (!key.startsWith(wikiDatasetKeys.entryPrefix)) continue;
      const decoded = wikiEntryDocumentCodec.safeDecode(JSON.parse(value) as unknown);
      if (!decoded.success) throw new Error(`${datasetId} holds an invalid entry document at ${key}`);
      documents.push(decoded.data.data);
    }
    return {
      version,
      coreVersions: VERSION_DEFINITIONS.cards
        .filter(({ catalogVersion }) => catalogVersion === version)
        .map(({ coreVersion }) => coreVersion),
      documents,
    };
  });
}

/**
 * Replaces the builtin reference tree of a Wiki SDK checkout with the one this
 * monorepo checkout produces. The directory must be an SDK checkout of this
 * Workshop's contract; the result is reviewed and committed there, and
 * nothing in the SDK records where it came from.
 */
export async function exportWikiBuiltinReferences(
  sdkDirectory: string,
  datasets: readonly ProducedBuiltinWikiDataset[],
): Promise<WikiReferenceExport> {
  let descriptor: unknown;
  try {
    descriptor = JSON.parse(await readFile(join(sdkDirectory, AGENT_SDK_DESCRIPTOR), 'utf8'));
  } catch (error) {
    throw new Error(`${sdkDirectory} is not a Wiki SDK checkout: it has no readable ${AGENT_SDK_DESCRIPTOR}`, { cause: error });
  }
  const parsed = wikiSdk.descriptorSchema.safeParse(descriptor);
  if (!parsed.success || parsed.data.contract !== wikiSdk.contract) {
    throw new Error(`${sdkDirectory} is not a Wiki SDK checkout of contract ${wikiSdk.contract}`);
  }

  const versions = wikiBuiltinReferenceVersions(datasets);
  const tree = wikiBuiltinReferenceTree(versions);
  const directory = join(sdkDirectory, WIKI_SDK_REFERENCE_ROOT);
  // Entries a version no longer holds must leave with it.
  await rm(directory, { recursive: true, force: true });
  for (const { path, content } of tree) {
    const file = join(directory, path);
    await mkdir(dirname(file), { recursive: true });
    await writeFile(file, content, 'utf8');
  }
  return {
    directory,
    files: tree.length,
    versions: versions.map(({ version, documents }) => ({
      version,
      characters: documents.filter(({ kind }) => kind === 'character').length,
      lore: documents.filter(({ kind }) => kind === 'lore').length,
    })),
  };
}
