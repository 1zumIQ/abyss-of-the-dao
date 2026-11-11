import { createSingleVersionEnvelopeCodec } from '@daoyuan/schema/versioned-envelope';
import { z } from 'zod';

import { packageIdSchemaV1 } from '@daoyuan/domain/resolution/contracts';

/**
 * Whether the public Wiki lists a package's Dataset, which is when the Wiki
 * serves the package's pages. The package page reads it after load, so the
 * stored page never carries it. The Registry knows nothing of the Wiki, so the
 * contract stays with the Workshop composition that links the two.
 */
export const wikiPackagePublicationCodec = createSingleVersionEnvelopeCodec({
  schemaVersion: 1,
  dataSchema: z.object({
    packageId: packageIdSchemaV1,
    published: z.boolean(),
  }),
});

export const wikiPackagePublicationEnvelopeSchemaV1 = wikiPackagePublicationCodec.currentSchema;

/** Encodes a package ID the caller has already validated; it does not validate again. */
export function wikiPackagePublicationApiPath(packageId: string): string {
  return `/workshop/api/registry/packages/${encodeURIComponent(packageId)}/wiki`;
}
