import fs from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { getCardManifestRegistration, OPENING_CORE_VERSIONS } from '@daoyuan/content/versioning/cards';
import { catalogDataCardSourcePath } from '@daoyuan/data/paths';
import { extractOpeningSourceData } from './extract';

export { extractOpeningSourceData };
export { OPENING_CREATOR_GREETING } from '@daoyuan/card-data/opening/contracts';
import { openingBuiltinSnapshotSchema } from '@daoyuan/card-data/opening/contracts';

const builtinDataPath = fileURLToPath(new URL('../builtin-data.json', import.meta.url));
const cardIdentitiesPath = fileURLToPath(new URL('../card-identities.json', import.meta.url));

/** The opening projections, as path and contents pairs. */
export async function renderOpeningArtifacts(): Promise<readonly (readonly [string, string])[]> {
  const versions = await Promise.all(OPENING_CORE_VERSIONS.map(async (coreVersion) => {
    const source: unknown = JSON.parse(await fs.readFile(catalogDataCardSourcePath(coreVersion), 'utf8'));
    const registration = getCardManifestRegistration(coreVersion);
    if (!registration) throw new Error(`Opening card registration is missing: ${coreVersion}`);
    return {
      coreVersion,
      data: extractOpeningSourceData(source),
      identity: {
        coreVersion,
        formalName: registration.formalName,
        aliases: registration.aliases,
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
