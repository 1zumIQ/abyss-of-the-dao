import fs from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { OPENING_CORE_VERSIONS } from '@daoyuan/catalog/versioning/cards';
import { catalogDataCardSourcePath } from '@daoyuan/catalog-data/paths';
import { buildReviewedCardManifestEnvelope } from '../../workshop/card-manifests/build/generate-published-manifests';
import { computeCardManifestHash } from '@daoyuan/catalog-data/workshop-card-manifests/definition';
import { extractOpeningSourceData } from './extract';
import { openingBuiltinSnapshotSchema } from '@daoyuan/catalog-data/opening/contracts';

const builtinDataPath = fileURLToPath(new URL('../builtin-data.json', import.meta.url));
const cardIdentitiesPath = fileURLToPath(new URL('../card-identities.json', import.meta.url));

async function renderOpeningArtifacts(): Promise<readonly (readonly [string, string])[]> {
  const versions = await Promise.all(OPENING_CORE_VERSIONS.map(async (coreVersion) => {
    const source: unknown = JSON.parse(await fs.readFile(catalogDataCardSourcePath(coreVersion), 'utf8'));
    const envelope = buildReviewedCardManifestEnvelope(coreVersion);
    return {
      coreVersion,
      data: extractOpeningSourceData(source),
      identity: {
        coreVersion,
        cardManifestHash: await computeCardManifestHash(envelope),
        formalName: envelope.data.source.formalName,
        aliases: envelope.data.source.aliases,
      },
    };
  }));
  const snapshots = openingBuiltinSnapshotSchema.parse(Object.fromEntries(versions.map(({ coreVersion, data }) => [coreVersion, data])));
  return [
    [builtinDataPath, `${JSON.stringify(snapshots, null, 2)}\n`],
    [cardIdentitiesPath, `${JSON.stringify(versions.map(({ identity }) => identity), null, 2)}\n`],
  ];
}

/** Build both projections from reviewed sources before replacing either artifact. */
export async function writeOpeningArtifacts(): Promise<void> {
  const artifacts = await renderOpeningArtifacts();
  for (const [target, contents] of artifacts) await fs.writeFile(target, contents, 'utf8');
}

export async function assertOpeningArtifactsCurrent(): Promise<void> {
  const stale: string[] = [];
  for (const [target, expected] of await renderOpeningArtifacts()) {
    const current = await fs.readFile(target, 'utf8').catch((error: unknown) => {
      if (error instanceof Error && 'code' in error && error.code === 'ENOENT') return null;
      throw error;
    });
    if (current !== expected) stale.push(target);
  }
  if (stale.length) throw new Error(`Opening artifacts are stale: ${stale.join(', ')}`);
}
