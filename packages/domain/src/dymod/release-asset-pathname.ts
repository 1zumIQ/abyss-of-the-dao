import { valid as validSemver } from 'semver';
import { z } from 'zod';

const lowercaseUuidV7Schema = z.uuidv7().refine(
  (value) => value === value.toLowerCase(),
  'Package record ID must be a lowercase UUIDv7',
);

const canonicalStableSemverSchema = z.string().regex(
  /^(?:0|[1-9][0-9]*)\.(?:0|[1-9][0-9]*)\.(?:0|[1-9][0-9]*)$/u,
).refine(
  (value) => validSemver(value) === value,
  'Release version must be a canonical stable SemVer',
);

const lowercaseSha256Schema = z.string().regex(/^[0-9a-f]{64}$/u);

const workshopDymodReleaseAssetPathnamePattern = /^packages\/(?<packageRecordId>[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12})\/releases\/(?<version>(?:0|[1-9][0-9]*)\.(?:0|[1-9][0-9]*)\.(?:0|[1-9][0-9]*))\/assets\/(?<sha256>[0-9a-f]{64})\.webp$/u;

export const workshopDymodReleaseAssetIdentitySchemaV1 = z.strictObject({
  packageRecordId: lowercaseUuidV7Schema,
  version: canonicalStableSemverSchema,
  sha256: lowercaseSha256Schema,
});

export type WorkshopDymodReleaseAssetIdentityV1 = z.infer<
  typeof workshopDymodReleaseAssetIdentitySchemaV1
>;

function decodeWorkshopDymodReleaseAssetPathnameV1(
  pathname: string,
): WorkshopDymodReleaseAssetIdentityV1 | null {
  const groups = workshopDymodReleaseAssetPathnamePattern.exec(pathname)?.groups;
  if (!groups) return null;
  const identity = workshopDymodReleaseAssetIdentitySchemaV1.safeParse({
    packageRecordId: groups.packageRecordId,
    version: groups.version,
    sha256: groups.sha256,
  });
  return identity.success ? Object.freeze(identity.data) : null;
}

export const workshopDymodReleaseAssetPathnameSchemaV1 = z.string()
  .max(512)
  .regex(
    workshopDymodReleaseAssetPathnamePattern,
    'Workshop Dymod release asset pathname must use the immutable V1 content pathname',
  )
  .refine(
    (pathname) => decodeWorkshopDymodReleaseAssetPathnameV1(pathname) !== null,
    'Workshop Dymod release asset pathname must contain a canonical V1 identity',
  );

export function buildWorkshopDymodReleaseAssetPathnameV1(
  input: WorkshopDymodReleaseAssetIdentityV1,
): string {
  const { packageRecordId, version, sha256 } =
    workshopDymodReleaseAssetIdentitySchemaV1.parse(input);
  return workshopDymodReleaseAssetPathnameSchemaV1.parse(
    `packages/${packageRecordId}/releases/${version}/assets/${sha256}.webp`,
  );
}

export function parseWorkshopDymodReleaseAssetPathnameV1(
  input: unknown,
): WorkshopDymodReleaseAssetIdentityV1 {
  const pathname = workshopDymodReleaseAssetPathnameSchemaV1.parse(input);
  const identity = decodeWorkshopDymodReleaseAssetPathnameV1(pathname);
  if (identity === null) {
    throw new TypeError('Workshop Dymod release asset pathname is invalid');
  }
  return identity;
}
