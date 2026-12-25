import { DYMOD_ARTIFACT_MEDIA_TYPE } from '@daoyuan/domain/dymod/media-types';
import { registrySha256Schema } from '@daoyuan/domain/registry/authority';
import * as z from 'zod';

import { positiveSafeIntegerSchema } from './host-primitives';

export const workshopTavernArtifactIdentitySchemaV1 = z.strictObject({
  sha256: registrySha256Schema,
  byteLength: positiveSafeIntegerSchema,
  mediaType: z.literal(DYMOD_ARTIFACT_MEDIA_TYPE),
});
